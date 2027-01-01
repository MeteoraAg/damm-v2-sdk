package dammv2

import (
	"context"
	"fmt"

	bin "github.com/gagliardetto/binary"
	"github.com/gagliardetto/solana-go"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"
	"github.com/gagliardetto/solana-go/rpc"
	"github.com/gagliardetto/solana-go/sysvar"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// FetchClock reads the clock that the program goes by.
func (c *Client) FetchClock(ctx context.Context) (sysvar.Clock, error) {
	accounts, err := c.fetchRaw(ctx, []solana.PublicKey{solana.SysVarClockPubkey})
	if err != nil {
		return sysvar.Clock{}, err
	}
	return decodeClock(accounts[0])
}

func decodeClock(account *rpc.Account) (sysvar.Clock, error) {
	var clock sysvar.Clock
	if isEmpty(account) {
		return clock, fmt.Errorf("%w: clock sysvar", ErrAccountNotFound)
	}
	if err := bin.NewBinDecoder(account.Data.GetBinary()).Decode(&clock); err != nil {
		return clock, fmt.Errorf("decode clock: %w", err)
	}
	return clock, nil
}

// CurrentPoint returns the slot or the time, whichever a pool with the
// activation type goes by.
func CurrentPoint(clock sysvar.Clock, activationType ActivationType) uint64 {
	if activationType == ActivationTypeSlot {
		return clock.Slot
	}
	return uint64(clock.UnixTimestamp)
}

// IsSwapEnabled tells if anyone can swap in a pool at currentPoint.
func IsSwapEnabled(pool cpamm.Pool, currentPoint uint64) bool {
	return PoolStatus(pool.PoolStatus) == PoolStatusEnable && currentPoint >= pool.ActivationPoint
}

// TransferFees are the Token-2022 transfer fees of a pool's tokens. The zero
// value is for tokens without one.
type TransferFees struct {
	TokenA, TokenB token2022.TransferFee
}

// FetchTransferFees reads the transfer fees of a pool's tokens in the current
// epoch. It makes no request for a pool without Token-2022 tokens.
func (c *Client) FetchTransferFees(ctx context.Context, pool cpamm.Pool) (TransferFees, error) {
	if pool.TokenAFlag == 0 && pool.TokenBFlag == 0 {
		return TransferFees{}, nil
	}
	return c.fetchTransferFees(ctx, pool.TokenAMint, pool.TokenBMint)
}

func (c *Client) fetchTransferFees(ctx context.Context, mintA, mintB solana.PublicKey) (TransferFees, error) {
	accounts, err := c.fetchRaw(ctx, []solana.PublicKey{solana.SysVarClockPubkey, mintA, mintB})
	if err != nil {
		return TransferFees{}, err
	}
	clock, err := decodeClock(accounts[0])
	if err != nil {
		return TransferFees{}, err
	}
	var fees TransferFees
	if fees.TokenA, err = mintTransferFee(mintA, accounts[1], clock.Epoch); err != nil {
		return TransferFees{}, err
	}
	fees.TokenB, err = mintTransferFee(mintB, accounts[2], clock.Epoch)
	return fees, err
}

func mintTransferFee(mint solana.PublicKey, account *rpc.Account, epoch uint64) (token2022.TransferFee, error) {
	if isEmpty(account) {
		return token2022.TransferFee{}, fmt.Errorf("%w: mint %s", ErrAccountNotFound, mint)
	}
	if account.Owner != solana.Token2022ProgramID {
		return token2022.TransferFee{}, nil
	}
	decoded, err := token2022.DecodeMintWithExtensions(account.Data.GetBinary())
	if err != nil {
		return token2022.TransferFee{}, fmt.Errorf("decode mint %s: %w", mint, err)
	}
	if decoded.TransferFeeConfig == nil {
		return token2022.TransferFee{}, nil
	}
	return decoded.TransferFeeConfig.GetEpochFee(epoch), nil
}

// includeTransferFee returns what has to be sent for amount to arrive.
func includeTransferFee(fee token2022.TransferFee, amount uint64) (uint64, error) {
	charged, err := fee.CalculateInverseFee(amount)
	if err != nil {
		return 0, err
	}
	return addU64(amount, charged)
}
