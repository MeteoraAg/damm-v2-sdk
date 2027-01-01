package dammv2

import (
	"context"
	"fmt"
	"slices"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// creatorRewardIndex is the only reward that a pool's creator can set up.
const creatorRewardIndex = 0

// InitializeRewardParams are the parameters of [Client.InitializeReward].
type InitializeRewardParams struct {
	// Pool's creator signs.
	Pool Pool
	// Payer pays for the reward vault. It defaults to the pool's creator.
	Payer      solana.PublicKey
	RewardMint solana.PublicKey
	// RewardDuration is the seconds that each funding is paid out over, from
	// [MinRewardDuration] to [MaxRewardDuration].
	RewardDuration uint64
	// Funder is the wallet that can fund the reward. It defaults to the pool's
	// creator.
	Funder solana.PublicKey
}

// InitializeReward builds the setup of a pool's first reward, at index 0.
func (c *Client) InitializeReward(ctx context.Context, params InitializeRewardParams) ([]solana.Instruction, error) {
	reward, err := c.newReward(ctx, params)
	if err != nil {
		return nil, err
	}
	return []solana.Instruction{reward.initialize}, nil
}

// InitializeAndFundRewardParams are the parameters of
// [Client.InitializeAndFundReward].
type InitializeAndFundRewardParams struct {
	// Funder also signs, and Payer pays for its token account when missing.
	InitializeRewardParams
	Amount uint64
}

// InitializeAndFundReward builds the setup of a pool's first reward and its
// first funding.
func (c *Client) InitializeAndFundReward(ctx context.Context, params InitializeAndFundRewardParams) ([]solana.Instruction, error) {
	if params.Amount == 0 {
		return nil, fmt.Errorf("%w: reward amount is 0", ErrInvalidParameter)
	}
	reward, err := c.newReward(ctx, params.InitializeRewardParams)
	if err != nil {
		return nil, err
	}
	fund, err := fundReward(params.Pool.Address, creatorRewardIndex, reward.info, reward.payer, params.Amount, false)
	if err != nil {
		return nil, err
	}
	return append([]solana.Instruction{reward.initialize}, fund...), nil
}

// newReward is a reward to be set up.
type newReward struct {
	initialize solana.Instruction
	// info is the reward as the pool will hold it.
	info  cpamm.RewardInfo
	payer solana.PublicKey
}

func (c *Client) newReward(ctx context.Context, params InitializeRewardParams) (newReward, error) {
	creator, payer, err := signers(params.Pool.Data.Creator, params.Payer)
	if err != nil {
		return newReward{}, err
	}
	if params.RewardMint == wrappedSolToken2022 {
		return newReward{}, fmt.Errorf("%w: a reward cannot be Token-2022 wrapped SOL", ErrInvalidParameter)
	}
	if err := checkRewardDuration(params.RewardDuration); err != nil {
		return newReward{}, err
	}
	funder := params.Funder
	if funder.IsZero() {
		funder = creator
	}
	vault, err := FindRewardVaultAddress(params.Pool.Address, creatorRewardIndex)
	if err != nil {
		return newReward{}, err
	}
	eventAuthority, err := findEventAuthority()
	if err != nil {
		return newReward{}, err
	}
	mints, err := c.fetchMints(ctx, params.RewardMint)
	if err != nil {
		return newReward{}, err
	}
	info := cpamm.RewardInfo{Initialized: 1, Mint: params.RewardMint, Vault: vault, Funder: funder}
	if mints[0].program == solana.Token2022ProgramID {
		info.RewardTokenFlag = 1
	}
	builder := cpamm.NewInitializeRewardInstructionBuilder().
		SetRewardIndex(creatorRewardIndex).
		SetRewardDuration(params.RewardDuration).
		SetFunder(funder).
		SetPoolAuthorityAccount(PoolAuthority).
		SetPoolAccount(params.Pool.Address).
		SetRewardVaultAccount(vault).
		SetRewardMintAccount(params.RewardMint).
		SetSignerAccount(creator).
		SetPayerAccount(payer).
		SetTokenProgramAccount(mints[0].program).
		SetSystemProgramAccount(solana.SystemProgramID).
		SetEventAuthorityAccount(eventAuthority).
		SetProgramAccount(cpamm.ProgramID)
	builder.AccountMetaSlice = append(builder.AccountMetaSlice, badgeAccounts(mints...)...)
	initialize, err := builder.ValidateAndBuild()
	if err != nil {
		return newReward{}, err
	}
	return newReward{initialize: initialize, info: info, payer: payer}, nil
}

// UpdateRewardDurationParams are the parameters of
// [Client.UpdateRewardDuration].
type UpdateRewardDurationParams struct {
	// Pool's creator signs.
	Pool Pool
	// RewardDuration is in seconds, from [MinRewardDuration] to
	// [MaxRewardDuration].
	RewardDuration uint64
}

// UpdateRewardDuration builds the change of the duration of a pool's reward at
// index 0.
func (c *Client) UpdateRewardDuration(params UpdateRewardDurationParams) ([]solana.Instruction, error) {
	if err := checkRewardDuration(params.RewardDuration); err != nil {
		return nil, err
	}
	eventAuthority, err := findEventAuthority()
	if err != nil {
		return nil, err
	}
	update, err := cpamm.NewUpdateRewardDurationInstructionBuilder().
		SetRewardIndex(creatorRewardIndex).
		SetNewDuration(params.RewardDuration).
		SetPoolAccount(params.Pool.Address).
		SetSignerAccount(params.Pool.Data.Creator).
		SetEventAuthorityAccount(eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
	if err != nil {
		return nil, err
	}
	return []solana.Instruction{update}, nil
}

// UpdateRewardFunderParams are the parameters of [Client.UpdateRewardFunder].
type UpdateRewardFunderParams struct {
	// Pool's creator signs.
	Pool   Pool
	Funder solana.PublicKey
}

// UpdateRewardFunder builds the change of who can fund a pool's reward at
// index 0.
func (c *Client) UpdateRewardFunder(params UpdateRewardFunderParams) ([]solana.Instruction, error) {
	if params.Funder.IsZero() {
		return nil, fmt.Errorf("%w: funder is not set", ErrInvalidParameter)
	}
	eventAuthority, err := findEventAuthority()
	if err != nil {
		return nil, err
	}
	update, err := cpamm.NewUpdateRewardFunderInstructionBuilder().
		SetRewardIndex(creatorRewardIndex).
		SetNewFunder(params.Funder).
		SetPoolAccount(params.Pool.Address).
		SetSignerAccount(params.Pool.Data.Creator).
		SetEventAuthorityAccount(eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
	if err != nil {
		return nil, err
	}
	return []solana.Instruction{update}, nil
}

// FundRewardParams are the parameters of [Client.FundReward].
type FundRewardParams struct {
	// Pool's funder of the reward signs.
	Pool        Pool
	RewardIndex uint8
	// Amount leaves the funder's token account, transfer fee included.
	Amount uint64
	// CarryForward adds what went undistributed while the pool had no liquidity.
	// Without it, the program rejects the funding of a reward that has such an
	// amount, until it is withdrawn.
	CarryForward bool
}

// FundReward builds a funding of a reward, which is paid out over the reward's
// duration from now on, together with what is left of earlier fundings. For a
// SOL reward, the funder's wrapped SOL account is closed at the end, and any
// balance it held arrives as SOL.
func (c *Client) FundReward(params FundRewardParams) ([]solana.Instruction, error) {
	if params.Amount == 0 {
		return nil, fmt.Errorf("%w: reward amount is 0", ErrInvalidParameter)
	}
	reward, err := poolReward(params.Pool.Data, params.RewardIndex)
	if err != nil {
		return nil, err
	}
	return fundReward(params.Pool.Address, params.RewardIndex, reward, reward.Funder, params.Amount, params.CarryForward)
}

func fundReward(pool solana.PublicKey, index uint8, reward cpamm.RewardInfo, payer solana.PublicKey, amount uint64, carryForward bool) ([]solana.Instruction, error) {
	account, create, err := openRewardAccount(payer, reward.Funder, reward)
	if err != nil {
		return nil, err
	}
	eventAuthority, err := findEventAuthority()
	if err != nil {
		return nil, err
	}
	fund, err := cpamm.NewFundRewardInstructionBuilder().
		SetRewardIndex(index).
		SetAmount(amount).
		SetCarryForward(carryForward).
		SetPoolAccount(pool).
		SetRewardVaultAccount(reward.Vault).
		SetRewardMintAccount(reward.Mint).
		SetFunderTokenAccountAccount(account).
		SetFunderAccount(reward.Funder).
		SetTokenProgramAccount(tokenProgram(reward.RewardTokenFlag)).
		SetEventAuthorityAccount(eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
	if err != nil {
		return nil, err
	}
	if reward.Mint != solana.WrappedSol {
		return []solana.Instruction{create, fund}, nil
	}
	return slices.Concat(
		[]solana.Instruction{create},
		wrapSOL(reward.Funder, account, amount),
		[]solana.Instruction{fund, closeTokenAccount(account, reward.Funder, reward.Funder)},
	), nil
}

// WithdrawRewardParams are the parameters of
// [Client.WithdrawIneligibleReward] and [Client.WithdrawDeadLiquidityReward].
type WithdrawRewardParams struct {
	// Pool's funder of the reward signs.
	Pool        Pool
	RewardIndex uint8
}

// WithdrawIneligibleReward builds the withdrawal of what a reward did not
// distribute because the pool had no liquidity.
func (c *Client) WithdrawIneligibleReward(params WithdrawRewardParams) ([]solana.Instruction, error) {
	return withdrawReward(params, func(account solana.PublicKey, reward cpamm.RewardInfo, eventAuthority solana.PublicKey) (solana.Instruction, error) {
		return cpamm.NewWithdrawIneligibleRewardInstructionBuilder().
			SetRewardIndex(params.RewardIndex).
			SetPoolAuthorityAccount(PoolAuthority).
			SetPoolAccount(params.Pool.Address).
			SetRewardVaultAccount(reward.Vault).
			SetRewardMintAccount(reward.Mint).
			SetFunderTokenAccountAccount(account).
			SetFunderAccount(reward.Funder).
			SetTokenProgramAccount(tokenProgram(reward.RewardTokenFlag)).
			SetEventAuthorityAccount(eventAuthority).
			SetProgramAccount(cpamm.ProgramID).
			ValidateAndBuild()
	})
}

// WithdrawDeadLiquidityReward builds the withdrawal of what a reward paid to
// the dead liquidity of a compounding pool. See [DeadLiquidityReward].
func (c *Client) WithdrawDeadLiquidityReward(params WithdrawRewardParams) ([]solana.Instruction, error) {
	return withdrawReward(params, func(account solana.PublicKey, reward cpamm.RewardInfo, eventAuthority solana.PublicKey) (solana.Instruction, error) {
		return cpamm.NewWithdrawDeadLiquidityRewardInstructionBuilder().
			SetRewardIndex(params.RewardIndex).
			SetPoolAuthorityAccount(PoolAuthority).
			SetPoolAccount(params.Pool.Address).
			SetRewardVaultAccount(reward.Vault).
			SetRewardMintAccount(reward.Mint).
			SetFunderTokenAccountAccount(account).
			SetFunderAccount(reward.Funder).
			SetTokenProgramAccount(tokenProgram(reward.RewardTokenFlag)).
			SetEventAuthorityAccount(eventAuthority).
			SetProgramAccount(cpamm.ProgramID).
			ValidateAndBuild()
	})
}

// withdrawReward puts the funder's token account around a withdrawal into it.
func withdrawReward(params WithdrawRewardParams, build func(account solana.PublicKey, reward cpamm.RewardInfo, eventAuthority solana.PublicKey) (solana.Instruction, error)) ([]solana.Instruction, error) {
	reward, err := poolReward(params.Pool.Data, params.RewardIndex)
	if err != nil {
		return nil, err
	}
	account, create, err := openRewardAccount(reward.Funder, reward.Funder, reward)
	if err != nil {
		return nil, err
	}
	eventAuthority, err := findEventAuthority()
	if err != nil {
		return nil, err
	}
	withdraw, err := build(account, reward, eventAuthority)
	if err != nil {
		return nil, err
	}
	instructions := []solana.Instruction{create, withdraw}
	if reward.Mint == solana.WrappedSol {
		instructions = append(instructions, closeTokenAccount(account, reward.Funder, reward.Funder))
	}
	return instructions, nil
}

func checkRewardDuration(duration uint64) error {
	if duration < MinRewardDuration || duration > MaxRewardDuration {
		return fmt.Errorf("%w: reward duration of %d seconds is not between %d and %d",
			ErrInvalidParameter, duration, MinRewardDuration, MaxRewardDuration)
	}
	return nil
}
