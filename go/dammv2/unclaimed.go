package dammv2

import (
	"fmt"
	"math"
	"math/big"
	"slices"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// The fraction bits of the accumulators per unit of liquidity. A reward's rate
// is Q64.64, so its accumulator has 64 more.
const (
	feeScale    = 128
	rewardScale = 192
)

var twoPow256 = new(big.Int).Lsh(bigOne, 256)

// PositionFees are the trading fees that a position can claim.
type PositionFees struct {
	AmountA, AmountB uint64
}

// UnclaimedFees returns the trading fees that claiming a position would pay
// now, before transfer fees.
func UnclaimedFees(pool cpamm.Pool, position cpamm.Position) PositionFees {
	liquidity := TotalLiquidity(position)
	return PositionFees{
		AmountA: accrued(position.FeeAPending, liquidity, u256(pool.FeeAPerLiquidity), position.FeeAPerTokenCheckpoint, feeScale),
		AmountB: accrued(position.FeeBPending, liquidity, u256(pool.FeeBPerLiquidity), position.FeeBPerTokenCheckpoint, feeScale),
	}
}

// UnclaimedRewards returns the rewards that claiming a position would pay at
// currentTime, in Unix seconds, by reward index.
func UnclaimedRewards(pool cpamm.Pool, position cpamm.Position, currentTime uint64) ([2]uint64, error) {
	var amounts [2]uint64
	liquidity := TotalLiquidity(position)
	for i, reward := range pool.RewardInfos {
		own := position.RewardInfos[i]
		if reward.Initialized == 0 {
			amounts[i] = own.RewardPendings
			continue
		}
		stored, err := rewardPerLiquidity(reward, pool.Liquidity.BigInt(), currentTime)
		if err != nil {
			return amounts, err
		}
		amounts[i] = accrued(own.RewardPendings, liquidity, stored, own.RewardPerTokenCheckpoint, rewardScale)
	}
	return amounts, nil
}

// RewardStats is the state of a pool's reward at a point in time.
type RewardStats struct {
	// PerPeriod is what the pool distributes over the period from then on.
	PerPeriod uint64
	// Balance is what is still to be distributed.
	Balance uint64
	// TotalDistributed is what has gone to liquidity so far.
	TotalDistributed uint64
}

// PoolRewardStats returns the state of a pool's reward at currentTime, in Unix
// seconds, and what it distributes over the next periodSeconds.
func PoolRewardStats(pool cpamm.Pool, rewardIndex uint8, periodSeconds, currentTime uint64) (RewardStats, error) {
	if int(rewardIndex) >= numRewards {
		return RewardStats{}, fmt.Errorf("%w: reward index %d is out of range", ErrInvalidParameter, rewardIndex)
	}
	reward := pool.RewardInfos[rewardIndex]
	liquidity := pool.Liquidity.BigInt()
	stored, err := rewardPerLiquidity(reward, liquidity, currentTime)
	if err != nil {
		return RewardStats{}, err
	}
	var stats RewardStats
	if stats.TotalDistributed, err = toU64(stored.Rsh(stored.Mul(stored, liquidity), rewardScale)); err != nil {
		return RewardStats{}, err
	}
	if reward.RewardDurationEnd <= currentTime {
		return stats, nil
	}
	remaining := reward.RewardDurationEnd - currentTime
	balance, err := emitted(reward, remaining)
	if err != nil {
		return RewardStats{}, err
	}
	perPeriod, err := emitted(reward, min(periodSeconds, remaining))
	if err != nil {
		return RewardStats{}, err
	}
	stats.Balance = balance.Rsh(balance, 64).Uint64()
	stats.PerPeriod = perPeriod.Rsh(perPeriod, 64).Uint64()
	return stats, nil
}

// PositionRewardPerPeriod returns what a position earns of a reward over the
// periodSeconds from currentTime, in Unix seconds, if the pool's liquidity
// stays as it is.
func PositionRewardPerPeriod(pool cpamm.Pool, position cpamm.Position, rewardIndex uint8, periodSeconds, currentTime uint64) (uint64, error) {
	if int(rewardIndex) >= numRewards {
		return 0, fmt.Errorf("%w: reward index %d is out of range", ErrInvalidParameter, rewardIndex)
	}
	reward := pool.RewardInfos[rewardIndex]
	liquidity := pool.Liquidity.BigInt()
	if reward.Initialized == 0 || liquidity.Sign() == 0 || reward.RewardDurationEnd <= currentTime {
		return 0, nil
	}
	total, err := emitted(reward, min(periodSeconds, reward.RewardDurationEnd-currentTime))
	if err != nil {
		return 0, err
	}
	perLiquidity := total.Quo(total.Lsh(total, feeScale), liquidity)
	share := perLiquidity.Rsh(perLiquidity.Mul(perLiquidity, TotalLiquidity(position)), rewardScale)
	return saturateU64(share), nil
}

// DeadLiquidityReward returns what the funder of a compounding pool's reward
// can withdraw of it at currentTime, in Unix seconds, for the pool's dead
// liquidity.
func DeadLiquidityReward(pool cpamm.Pool, rewardIndex uint8, currentTime uint64) (uint64, error) {
	if int(rewardIndex) >= numRewards {
		return 0, fmt.Errorf("%w: reward index %d is out of range", ErrInvalidParameter, rewardIndex)
	}
	reward := pool.RewardInfos[rewardIndex]
	if CollectFeeMode(pool.CollectFeeMode) != CollectFeeModeCompounding || reward.Initialized == 0 {
		return 0, nil
	}
	stored, err := rewardPerLiquidity(reward, pool.Liquidity.BigInt(), currentTime)
	if err != nil {
		return 0, err
	}
	total := stored.Rsh(stored.Mul(stored, DeadLiquidity()), rewardScale)
	// The program keeps the low 64 bits of the total and of what was withdrawn,
	// and subtracts them with wrapping.
	return total.And(total, bigU64(math.MaxUint64)).Uint64() - reward.DeadLiquidityRewardCheckpoint, nil
}

// rewardPerLiquidity brings a reward's accumulator up to currentTime.
func rewardPerLiquidity(reward cpamm.RewardInfo, poolLiquidity *big.Int, currentTime uint64) (*big.Int, error) {
	stored := u256(reward.RewardPerTokenStored)
	if reward.Initialized == 0 {
		return stored, nil
	}
	seconds, err := subU64(min(currentTime, reward.RewardDurationEnd), reward.LastUpdateTime)
	if err != nil {
		return nil, err
	}
	if poolLiquidity.Sign() == 0 {
		return stored, nil
	}
	total, err := emitted(reward, seconds)
	if err != nil {
		return nil, err
	}
	stored.Add(stored, total.Quo(total.Lsh(total, feeScale), poolLiquidity))
	// The accumulator wraps in the program.
	return stored.Mod(stored, twoPow256), nil
}

// emitted returns what a reward distributes over seconds, as Q64.64. The
// program holds it in a u128.
func emitted(reward cpamm.RewardInfo, seconds uint64) (*big.Int, error) {
	total := new(big.Int).Mul(bigU64(seconds), reward.RewardRate.BigInt())
	if total.Cmp(maxU128) > 0 {
		return nil, ErrMathOverflow
	}
	return total, nil
}

// accrued adds to pending what liquidity has earned since its checkpoint. As in
// the program, the difference of the accumulators wraps and the amounts
// saturate.
func accrued(pending uint64, liquidity, perLiquidity *big.Int, checkpoint [32]uint8, scale uint) uint64 {
	delta := new(big.Int).Sub(perLiquidity, u256(checkpoint))
	delta.Mod(delta, twoPow256)
	earned := saturateU64(delta.Rsh(delta.Mul(delta, liquidity), scale))
	if earned > math.MaxUint64-pending {
		return math.MaxUint64
	}
	return pending + earned
}

func saturateU64(x *big.Int) uint64 {
	if !x.IsUint64() {
		return math.MaxUint64
	}
	return x.Uint64()
}

// u256 reads a little-endian number.
func u256(b [32]uint8) *big.Int {
	slices.Reverse(b[:])
	return new(big.Int).SetBytes(b[:])
}
