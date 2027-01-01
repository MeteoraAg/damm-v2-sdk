package dammv2

import (
	"context"
	"fmt"
	"math/big"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// LockPositionParams are the parameters of [Client.LockPosition]. The liquidity
// that is locked is CliffUnlockLiquidity plus NumberOfPeriod times
// LiquidityPerPeriod.
type LockPositionParams struct {
	PositionParams
	// Vesting is the address of a new keypair, which signs and holds the
	// schedule in an account that Payer pays for. Without it the schedule is
	// kept in the position, which has room for one.
	Vesting solana.PublicKey
	// CliffPoint is the slot or time, by the pool's activation type, at which
	// CliffUnlockLiquidity is released and the periods start. It defaults to
	// now, which only a schedule with periods allows.
	CliffPoint *uint64
	// PeriodFrequency is the length of a period, in slots or seconds.
	PeriodFrequency uint64
	// CliffUnlockLiquidity and LiquidityPerPeriod default to 0.
	CliffUnlockLiquidity, LiquidityPerPeriod *big.Int
	NumberOfPeriod                           uint16
}

// LockPosition builds the locking of unlocked liquidity, which is released on a
// schedule.
func (c *Client) LockPosition(params LockPositionParams) ([]solana.Instruction, error) {
	call, err := params.resolve()
	if err != nil {
		return nil, err
	}
	schedule, err := params.schedule()
	if err != nil {
		return nil, err
	}
	var lock solana.Instruction
	if params.Vesting.IsZero() {
		lock, err = cpamm.NewLockInnerPositionInstructionBuilder().
			SetParams(schedule).
			SetPoolAccount(call.Pool.Address).
			SetPositionAccount(call.Position.Address).
			SetPositionNftAccountAccount(call.NFTAccount).
			SetSignerAccount(call.Owner).
			SetEventAuthorityAccount(call.eventAuthority).
			SetProgramAccount(cpamm.ProgramID).
			ValidateAndBuild()
	} else {
		lock, err = cpamm.NewLockPositionInstructionBuilder().
			SetParams(schedule).
			SetPoolAccount(call.Pool.Address).
			SetPositionAccount(call.Position.Address).
			SetVestingAccount(params.Vesting).
			SetPositionNftAccountAccount(call.NFTAccount).
			SetSignerAccount(call.Owner).
			SetPayerAccount(call.Payer).
			SetSystemProgramAccount(solana.SystemProgramID).
			SetEventAuthorityAccount(call.eventAuthority).
			SetProgramAccount(cpamm.ProgramID).
			ValidateAndBuild()
	}
	if err != nil {
		return nil, err
	}
	return []solana.Instruction{lock}, nil
}

func (p LockPositionParams) schedule() (cpamm.VestingParameters, error) {
	cliff, perPeriod := p.CliffUnlockLiquidity, p.LiquidityPerPeriod
	if cliff == nil {
		cliff = new(big.Int)
	}
	if perPeriod == nil {
		perPeriod = new(big.Int)
	}
	cliffUnlockLiquidity, err := toU128("cliff unlock liquidity", cliff)
	if err != nil {
		return cpamm.VestingParameters{}, err
	}
	liquidityPerPeriod, err := toU128("liquidity per period", perPeriod)
	if err != nil {
		return cpamm.VestingParameters{}, err
	}
	if p.NumberOfPeriod > 0 && (p.PeriodFrequency == 0 || perPeriod.Sign() == 0) {
		return cpamm.VestingParameters{}, fmt.Errorf("%w: a schedule with periods needs their frequency and liquidity", ErrInvalidParameter)
	}
	if cliff.Sign() == 0 && p.NumberOfPeriod == 0 {
		return cpamm.VestingParameters{}, fmt.Errorf("%w: the schedule locks no liquidity", ErrInvalidParameter)
	}
	if p.CliffPoint == nil && p.NumberOfPeriod == 0 {
		return cpamm.VestingParameters{}, fmt.Errorf("%w: a schedule without periods needs a cliff point", ErrInvalidParameter)
	}
	return cpamm.VestingParameters{
		CliffPoint:           p.CliffPoint,
		PeriodFrequency:      p.PeriodFrequency,
		CliffUnlockLiquidity: cliffUnlockLiquidity,
		LiquidityPerPeriod:   liquidityPerPeriod,
		NumberOfPeriod:       p.NumberOfPeriod,
	}, nil
}

// PermanentLockPositionParams are the parameters of
// [Client.PermanentLockPosition].
type PermanentLockPositionParams struct {
	PositionParams
	// Liquidity is the unlocked liquidity to lock.
	Liquidity *big.Int
}

// PermanentLockPosition builds the locking of liquidity forever. The position
// keeps earning fees and rewards on it.
func (c *Client) PermanentLockPosition(params PermanentLockPositionParams) ([]solana.Instruction, error) {
	call, err := params.resolve()
	if err != nil {
		return nil, err
	}
	lock, err := permanentLockInstruction(call.Pool.Address, call.Position.Address, call.NFTAccount, call.Owner, params.Liquidity)
	if err != nil {
		return nil, err
	}
	return []solana.Instruction{lock}, nil
}

// RefreshVestingParams are the parameters of [Client.RefreshVesting].
type RefreshVestingParams struct {
	PositionParams
	// Vestings are the position's vesting accounts. A schedule that is kept in
	// the position needs none.
	Vestings []solana.PublicKey
}

// RefreshVesting builds the unlocking of the liquidity that a position's
// schedules have released. A vesting account that is done is closed. Owner does
// not have to sign.
func (c *Client) RefreshVesting(ctx context.Context, params RefreshVestingParams) ([]solana.Instruction, error) {
	call, err := params.resolve()
	if err != nil {
		return nil, err
	}
	refresh, err := c.refreshVesting(ctx, call, params.Vestings)
	if err != nil {
		return nil, err
	}
	return []solana.Instruction{refresh}, nil
}

func permanentLockInstruction(pool, position, nftAccount, owner solana.PublicKey, liquidity *big.Int) (solana.Instruction, error) {
	amount, err := positiveU128("liquidity", liquidity)
	if err != nil {
		return nil, err
	}
	eventAuthority, err := findEventAuthority()
	if err != nil {
		return nil, err
	}
	return cpamm.NewPermanentLockPositionInstructionBuilder().
		SetPermanentLockLiquidity(amount).
		SetPoolAccount(pool).
		SetPositionAccount(position).
		SetPositionNftAccountAccount(nftAccount).
		SetSignerAccount(owner).
		SetEventAuthorityAccount(eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
}
