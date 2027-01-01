package dammv2

import (
	"math/big"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// IsVestingComplete tells if a schedule has unlocked all of its liquidity. The
// schedule is the InnerVesting of a [cpamm.Vesting] account, or of a position
// that was locked without one.
func IsVestingComplete(vesting cpamm.InnerVesting, currentPoint uint64) bool {
	if currentPoint < vesting.CliffPoint {
		return false
	}
	return vesting.PeriodFrequency == 0 ||
		(currentPoint-vesting.CliffPoint)/vesting.PeriodFrequency >= uint64(vesting.NumberOfPeriod)
}

// TotalVestingLiquidity returns the liquidity that a schedule unlocks over its
// whole length, released or not.
func TotalVestingLiquidity(vesting cpamm.InnerVesting) *big.Int {
	total := vesting.LiquidityPerPeriod.BigInt()
	total.Mul(total, big.NewInt(int64(vesting.NumberOfPeriod)))
	return total.Add(total, vesting.CliffUnlockLiquidity.BigInt())
}

// AvailableVestingLiquidity returns the liquidity that a schedule has unlocked
// at currentPoint and not released yet.
func AvailableVestingLiquidity(vesting cpamm.InnerVesting, currentPoint uint64) *big.Int {
	if currentPoint < vesting.CliffPoint {
		return new(big.Int)
	}
	var periods uint64
	if vesting.PeriodFrequency != 0 {
		periods = min((currentPoint-vesting.CliffPoint)/vesting.PeriodFrequency, uint64(vesting.NumberOfPeriod))
	}
	unlocked := vesting.LiquidityPerPeriod.BigInt()
	unlocked.Mul(unlocked, bigU64(periods))
	unlocked.Add(unlocked, vesting.CliffUnlockLiquidity.BigInt())
	return unlocked.Sub(unlocked, vesting.TotalReleasedLiquidity.BigInt())
}

// IsLockedPosition tells if any of a position's liquidity is vesting or
// permanently locked.
func IsLockedPosition(position cpamm.Position) bool {
	return position.VestedLiquidity.BigInt().Sign() > 0 || IsPermanentLockedPosition(position)
}

// IsPermanentLockedPosition tells if any of a position's liquidity is
// permanently locked.
func IsPermanentLockedPosition(position cpamm.Position) bool {
	return position.PermanentLockedLiquidity.BigInt().Sign() > 0
}

// CanUnlockPosition tells if all of a position's liquidity can be removed at
// currentPoint: none is permanently locked, and what is vesting has been
// unlocked. vestings are from [Client.FetchVestingsByPosition].
func CanUnlockPosition(position cpamm.Position, vestings []Vesting, currentPoint uint64) bool {
	if IsPermanentLockedPosition(position) {
		return false
	}
	releasable := AvailableVestingLiquidity(position.InnerVesting, currentPoint)
	for _, vesting := range vestings {
		releasable.Add(releasable, AvailableVestingLiquidity(vesting.Data.InnerVesting, currentPoint))
	}
	// A vesting account that was left out leaves this short.
	return releasable.Cmp(position.VestedLiquidity.BigInt()) >= 0
}
