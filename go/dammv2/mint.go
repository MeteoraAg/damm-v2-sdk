package dammv2

import (
	"context"
	"fmt"
	"math/big"

	"github.com/gagliardetto/solana-go"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"
)

// FetchMint reads a mint of either token program. Only a Token-2022 mint can
// have extensions.
func (c *Client) FetchMint(ctx context.Context, address solana.PublicKey) (*token2022.MintWithExtensions, error) {
	accounts, err := c.fetchRaw(ctx, []solana.PublicKey{address})
	if err != nil {
		return nil, err
	}
	account := accounts[0]
	if isEmpty(account) {
		return nil, fmt.Errorf("%w: mint %s", ErrAccountNotFound, address)
	}
	if account.Owner != solana.TokenProgramID && account.Owner != solana.Token2022ProgramID {
		return nil, fmt.Errorf("%w: %s is not a mint", ErrInvalidParameter, address)
	}
	mint, err := token2022.DecodeMintWithExtensions(account.Data.GetBinary())
	if err != nil {
		return nil, fmt.Errorf("decode mint %s: %w", address, err)
	}
	return mint, nil
}

// PriceMultiplier returns what a price of token A in token B is multiplied by
// to get the price that wallets show for mints with scaled amounts. Divide a
// shown price by it before using it with this package. tokenA and tokenB are the
// ScaledUiAmount of the mints, nil for a mint without one.
func PriceMultiplier(tokenA, tokenB *token2022.ScaledUiAmountState, unixTimestamp int64) (*big.Rat, error) {
	multiplierA, err := amountMultiplier(tokenA, unixTimestamp)
	if err != nil {
		return nil, err
	}
	multiplierB, err := amountMultiplier(tokenB, unixTimestamp)
	if err != nil {
		return nil, err
	}
	return multiplierB.Quo(multiplierB, multiplierA), nil
}

func amountMultiplier(state *token2022.ScaledUiAmountState, unixTimestamp int64) (*big.Rat, error) {
	if state == nil {
		return big.NewRat(1, 1), nil
	}
	current := state.CurrentMultiplier(unixTimestamp)
	// SetFloat64 returns nil for a value that is not finite.
	multiplier := new(big.Rat).SetFloat64(current)
	if multiplier == nil || multiplier.Sign() <= 0 {
		return nil, fmt.Errorf("%w: ScaledUiAmount multiplier %g", ErrInvalidParameter, current)
	}
	return multiplier, nil
}
