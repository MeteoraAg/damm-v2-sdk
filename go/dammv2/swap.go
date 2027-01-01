package dammv2

import (
	"fmt"
	"slices"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// SwapParams are the parameters of [Client.Swap].
type SwapParams struct {
	Pool Pool
	// Owner signs the swap. The input comes from its token account and the
	// output goes to the other one.
	Owner solana.PublicKey
	// Payer pays for the token accounts that have to be created. It defaults to
	// Owner.
	Payer     solana.PublicKey
	InputMint solana.PublicKey
	Mode      SwapMode
	// Amount is the input of an exact-in or partial-fill swap, and the output of
	// an exact-out swap.
	Amount uint64
	// Threshold is the least output to accept, or the most input to pay in an
	// exact-out swap.
	Threshold uint64
	// ReferralTokenAccount receives the referral share of the fee. Optional.
	ReferralTokenAccount solana.PublicKey
}

// Swap builds a swap. When one of the tokens is SOL, the owner's wrapped SOL
// account is closed at the end, and any balance it held arrives as SOL.
func (c *Client) Swap(params SwapParams) ([]solana.Instruction, error) {
	owner, payer, err := signers(params.Owner, params.Payer)
	if err != nil {
		return nil, err
	}
	if params.Amount == 0 {
		return nil, fmt.Errorf("%w: swap amount is 0", ErrInvalidParameter)
	}
	pool := params.Pool.Data
	inputIsA, err := isTokenA(pool, params.InputMint)
	if err != nil {
		return nil, err
	}
	maxInput := params.Amount
	if params.Mode == SwapModeExactOut {
		maxInput = params.Threshold
	}
	var lamportsA, lamportsB uint64
	if inputIsA {
		lamportsA = maxInput
	} else {
		lamportsB = maxInput
	}
	accounts, err := openPairAccounts(poolTokens(pool), payer, owner, lamportsA, lamportsB)
	if err != nil {
		return nil, err
	}
	input, output := accounts.tokenA, accounts.tokenB
	if !inputIsA {
		input, output = output, input
	}
	eventAuthority, err := findEventAuthority()
	if err != nil {
		return nil, err
	}

	builder := cpamm.NewSwap2InstructionBuilder().
		SetParams(cpamm.SwapParameters2{
			Amount0:  params.Amount,
			Amount1:  params.Threshold,
			SwapMode: uint8(params.Mode),
		}).
		SetPoolAuthorityAccount(PoolAuthority).
		SetPoolAccount(params.Pool.Address).
		SetInputTokenAccountAccount(input).
		SetOutputTokenAccountAccount(output).
		SetTokenAVaultAccount(pool.TokenAVault).
		SetTokenBVaultAccount(pool.TokenBVault).
		SetTokenAMintAccount(pool.TokenAMint).
		SetTokenBMintAccount(pool.TokenBMint).
		SetPayerAccount(owner).
		SetTokenAProgramAccount(tokenProgram(pool.TokenAFlag)).
		SetTokenBProgramAccount(tokenProgram(pool.TokenBFlag)).
		SetEventAuthorityAccount(eventAuthority).
		SetProgramAccount(cpamm.ProgramID)
	if !params.ReferralTokenAccount.IsZero() {
		builder.SetReferralTokenAccountAccount(params.ReferralTokenAccount)
	}
	swap, err := builder.ValidateAndBuild()
	if err != nil {
		return nil, err
	}
	return slices.Concat(accounts.open, []solana.Instruction{swap}, accounts.close), nil
}

// signers checks the signer of an operation and defaults its payer to it.
func signers(owner, payer solana.PublicKey) (solana.PublicKey, solana.PublicKey, error) {
	if owner.IsZero() {
		return owner, payer, fmt.Errorf("%w: owner is not set", ErrInvalidParameter)
	}
	if payer.IsZero() {
		payer = owner
	}
	return owner, payer, nil
}

func isTokenA(pool cpamm.Pool, mint solana.PublicKey) (bool, error) {
	switch mint {
	case pool.TokenAMint:
		return true, nil
	case pool.TokenBMint:
		return false, nil
	}
	return false, fmt.Errorf("%w: the pool does not trade mint %s", ErrInvalidParameter, mint)
}
