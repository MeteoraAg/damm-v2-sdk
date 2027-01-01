package dammv2

import (
	"context"
	"fmt"
	"math/big"
	"slices"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// CreatePositionParams are the parameters of [Client.CreatePosition].
type CreatePositionParams struct {
	Pool Pool
	// Owner receives the position's NFT.
	Owner solana.PublicKey
	// Payer signs, and pays for the accounts. It defaults to Owner.
	Payer solana.PublicKey
	// PositionNFTMint is the address of a new keypair, which signs.
	PositionNFTMint solana.PublicKey
}

// NewPosition is a position to be created by Instructions.
type NewPosition struct {
	Position, NFTAccount solana.PublicKey
	Instructions         []solana.Instruction
}

// CreatePosition builds the creation of an empty position.
func (c *Client) CreatePosition(params CreatePositionParams) (NewPosition, error) {
	call, create, err := newPosition(params)
	if err != nil {
		return NewPosition{}, err
	}
	return NewPosition{
		Position:     call.Position.Address,
		NFTAccount:   call.NFTAccount,
		Instructions: []solana.Instruction{create},
	}, nil
}

// CreatePositionAndAddLiquidityParams are the parameters of
// [Client.CreatePositionAndAddLiquidity].
type CreatePositionAndAddLiquidityParams struct {
	// CreatePositionParams.Owner also signs, and the tokens come from its
	// token accounts.
	CreatePositionParams
	LiquidityDelta *big.Int
	// MaxAmountA and MaxAmountB are the most to pay, as in
	// [AddLiquidityParams].
	MaxAmountA, MaxAmountB uint64
}

// CreatePositionAndAddLiquidity builds the creation of a position and its first
// deposit.
func (c *Client) CreatePositionAndAddLiquidity(params CreatePositionAndAddLiquidityParams) (NewPosition, error) {
	call, create, err := newPosition(params.CreatePositionParams)
	if err != nil {
		return NewPosition{}, err
	}
	deposit, err := call.deposit(params.LiquidityDelta, params.MaxAmountA, params.MaxAmountB)
	if err != nil {
		return NewPosition{}, err
	}
	return NewPosition{
		Position:     call.Position.Address,
		NFTAccount:   call.NFTAccount,
		Instructions: append([]solana.Instruction{create}, deposit...),
	}, nil
}

// AddLiquidityParams are the parameters of [Client.AddLiquidity].
type AddLiquidityParams struct {
	PositionParams
	// LiquidityDelta is the liquidity to add, from [QuoteDeposit] or
	// [QuoteDepositMax].
	LiquidityDelta *big.Int
	// MaxAmountA and MaxAmountB are the most to pay, transfer fees included.
	// For SOL this much is wrapped, and what is not used comes back.
	MaxAmountA, MaxAmountB uint64
}

// AddLiquidity builds a deposit into a position, from the owner's token
// accounts.
func (c *Client) AddLiquidity(params AddLiquidityParams) ([]solana.Instruction, error) {
	call, err := params.resolve()
	if err != nil {
		return nil, err
	}
	return call.deposit(params.LiquidityDelta, params.MaxAmountA, params.MaxAmountB)
}

// RemoveAllLiquidityParams are the parameters of [Client.RemoveAllLiquidity].
type RemoveAllLiquidityParams struct {
	PositionParams
	// MinAmountA and MinAmountB are the least to accept, after transfer fees.
	MinAmountA, MinAmountB uint64
	// Receiver gets the tokens in its token accounts. It defaults to Owner.
	// SOL arrives wrapped at a receiver other than Owner.
	Receiver solana.PublicKey
	// Vestings are the position's vesting accounts to refresh first, so that
	// what they have released can be removed. A schedule that is kept in the
	// position needs none.
	Vestings []solana.PublicKey
}

// RemoveLiquidityParams are the parameters of [Client.RemoveLiquidity].
type RemoveLiquidityParams struct {
	RemoveAllLiquidityParams
	// LiquidityDelta is the unlocked liquidity to remove.
	LiquidityDelta *big.Int
}

// RemoveLiquidity builds a withdrawal of part of a position's unlocked
// liquidity.
func (c *Client) RemoveLiquidity(ctx context.Context, params RemoveLiquidityParams) ([]solana.Instruction, error) {
	delta, err := positiveU128("liquidity", params.LiquidityDelta)
	if err != nil {
		return nil, err
	}
	return c.withdraw(ctx, params.RemoveAllLiquidityParams, func(call positionCall, accounts pairAccounts) (solana.Instruction, error) {
		return call.removeLiquidity(accounts, cpamm.RemoveLiquidityParameters{
			LiquidityDelta:        delta,
			TokenAAmountThreshold: params.MinAmountA,
			TokenBAmountThreshold: params.MinAmountB,
		})
	})
}

// RemoveAllLiquidity builds a withdrawal of all of a position's unlocked
// liquidity.
func (c *Client) RemoveAllLiquidity(ctx context.Context, params RemoveAllLiquidityParams) ([]solana.Instruction, error) {
	return c.withdraw(ctx, params, func(call positionCall, accounts pairAccounts) (solana.Instruction, error) {
		return call.removeAllLiquidity(accounts, params.MinAmountA, params.MinAmountB)
	})
}

// ClosePosition builds the closing of an empty position, which burns its NFT.
// Owner has to hold the NFT and gets the rent.
func (c *Client) ClosePosition(params PositionParams) ([]solana.Instruction, error) {
	call, err := params.resolve()
	if err != nil {
		return nil, err
	}
	closing, err := call.closePosition()
	if err != nil {
		return nil, err
	}
	return []solana.Instruction{closing}, nil
}

// newPosition builds the creation of a position, and the call that further
// instructions on it are built with.
func newPosition(params CreatePositionParams) (positionCall, solana.Instruction, error) {
	if params.PositionNFTMint.IsZero() {
		return positionCall{}, nil, fmt.Errorf("%w: position NFT mint is not set", ErrInvalidParameter)
	}
	address, err := FindPositionAddress(params.PositionNFTMint)
	if err != nil {
		return positionCall{}, nil, err
	}
	call, err := PositionParams{
		Pool: params.Pool,
		Position: Position{
			Address: address,
			Data:    cpamm.Position{Pool: params.Pool.Address, NftMint: params.PositionNFTMint},
		},
		Owner: params.Owner,
		Payer: params.Payer,
	}.resolve()
	if err != nil {
		return positionCall{}, nil, err
	}
	create, err := cpamm.NewCreatePositionInstructionBuilder().
		SetOwnerAccount(call.Owner).
		SetPositionNftMintAccount(params.PositionNFTMint).
		SetPositionNftAccountAccount(call.NFTAccount).
		SetPoolAccount(params.Pool.Address).
		SetPositionAccount(address).
		SetPoolAuthorityAccount(PoolAuthority).
		SetPayerAccount(call.Payer).
		SetTokenProgramAccount(solana.Token2022ProgramID).
		SetSystemProgramAccount(solana.SystemProgramID).
		SetEventAuthorityAccount(call.eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
	return call, create, err
}

// deposit adds liquidity from the owner's token accounts.
func (p positionCall) deposit(liquidityDelta *big.Int, maxAmountA, maxAmountB uint64) ([]solana.Instruction, error) {
	accounts, err := openPairAccounts(poolTokens(p.Pool.Data), p.Payer, p.Owner, maxAmountA, maxAmountB)
	if err != nil {
		return nil, err
	}
	add, err := p.addLiquidity(accounts, liquidityDelta, maxAmountA, maxAmountB)
	if err != nil {
		return nil, err
	}
	return slices.Concat(accounts.open, []solana.Instruction{add}, accounts.close), nil
}

// withdraw builds what a withdrawal needs around the instruction that takes the
// liquidity out.
func (c *Client) withdraw(
	ctx context.Context,
	params RemoveAllLiquidityParams,
	remove func(positionCall, pairAccounts) (solana.Instruction, error),
) ([]solana.Instruction, error) {
	call, err := params.resolve()
	if err != nil {
		return nil, err
	}
	receiver := params.Receiver
	if receiver.IsZero() {
		receiver = call.Owner
	}
	accounts, err := openReceiverAccounts(poolTokens(call.Pool.Data), call.Payer, call.Owner, receiver)
	if err != nil {
		return nil, err
	}
	instructions := accounts.open
	if len(params.Vestings) > 0 {
		refresh, err := c.refreshVesting(ctx, call, params.Vestings)
		if err != nil {
			return nil, err
		}
		instructions = append(instructions, refresh)
	}
	removal, err := remove(call, accounts)
	if err != nil {
		return nil, err
	}
	return append(append(instructions, removal), accounts.close...), nil
}

func (p positionCall) removeLiquidity(accounts pairAccounts, params cpamm.RemoveLiquidityParameters) (solana.Instruction, error) {
	pool := p.Pool.Data
	return cpamm.NewRemoveLiquidityInstructionBuilder().
		SetParams(params).
		SetPoolAuthorityAccount(PoolAuthority).
		SetPoolAccount(p.Pool.Address).
		SetPositionAccount(p.Position.Address).
		SetTokenAAccountAccount(accounts.tokenA).
		SetTokenBAccountAccount(accounts.tokenB).
		SetTokenAVaultAccount(pool.TokenAVault).
		SetTokenBVaultAccount(pool.TokenBVault).
		SetTokenAMintAccount(pool.TokenAMint).
		SetTokenBMintAccount(pool.TokenBMint).
		SetPositionNftAccountAccount(p.NFTAccount).
		SetSignerAccount(p.Owner).
		SetTokenAProgramAccount(tokenProgram(pool.TokenAFlag)).
		SetTokenBProgramAccount(tokenProgram(pool.TokenBFlag)).
		SetEventAuthorityAccount(p.eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
}
