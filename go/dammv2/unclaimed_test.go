package dammv2_test

import (
	"errors"
	"math"
	"math/big"
	"slices"
	"testing"

	bin "github.com/gagliardetto/binary"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

// shifted returns n << bits as a little-endian u256, and wraps below 0.
func shifted(n int64, bits uint) [32]uint8 {
	x := new(big.Int).Lsh(big.NewInt(n), bits)
	x.Mod(x, new(big.Int).Lsh(big.NewInt(1), 256))
	var b [32]uint8
	x.FillBytes(b[:])
	slices.Reverse(b[:])
	return b
}

// rewardPool is a compounding pool with one reward of 12,345 tokens a second
// that ends 100,000 seconds after its last update.
func rewardPool(change func(*cpamm.Pool)) cpamm.Pool {
	pool := cpamm.Pool{
		CollectFeeMode: uint8(dammv2.CollectFeeModeCompounding),
		Liquidity:      bin.Uint128{Hi: 1_000_000},
		RewardInfos: [2]cpamm.RewardInfo{{
			Initialized:          1,
			RewardDurationEnd:    1_000_000,
			LastUpdateTime:       900_000,
			RewardRate:           bin.Uint128{Lo: 987, Hi: 12_345},
			RewardPerTokenStored: shifted(7, 126),
		}},
	}
	if change != nil {
		change(&pool)
	}
	return pool
}

// rewardPosition also has pending rewards in the slot that is not initialized.
func rewardPosition(checkpoint [32]uint8) cpamm.Position {
	return cpamm.Position{
		UnlockedLiquidity:        bin.Uint128{Hi: 250_000},
		VestedLiquidity:          bin.Uint128{Hi: 1_000},
		PermanentLockedLiquidity: bin.Uint128{Lo: 5},
		RewardInfos: [2]cpamm.UserRewardInfo{
			{RewardPerTokenCheckpoint: checkpoint, RewardPendings: 11},
			{RewardPerTokenCheckpoint: shifted(3, 126), RewardPendings: 42},
		},
	}
}

func TestUnclaimedFees(t *testing.T) {
	t.Parallel()
	tests := map[string]struct {
		feeA, feeB               [32]uint8
		checkpointA, checkpointB [32]uint8
		pendingA, pendingB       uint64
		want                     dammv2.PositionFees
	}{
		"accrued and pending": {
			feeA: shifted(5, 100), feeB: shifted(9, 99),
			checkpointA: shifted(1, 100), checkpointB: shifted(2, 99),
			pendingA: 17,
			want:     dammv2.PositionFees{AmountA: 68_994_354_642_944_017, AmountB: 60_370_060_312_576_000},
		},
		"wrapped accumulator": {
			feeA: shifted(1, 100), feeB: shifted(9, 99),
			checkpointA: shifted(-2, 100), checkpointB: shifted(2, 99),
			pendingA: 17,
			want:     dammv2.PositionFees{AmountA: 51_745_765_982_208_017, AmountB: 60_370_060_312_576_000},
		},
		"saturated": {
			feeA: shifted(1, 200), feeB: shifted(1<<21+1, 120),
			checkpointA: shifted(1, 100), checkpointB: shifted(2, 99),
			pendingB: math.MaxUint64 - 3,
			want:     dammv2.PositionFees{AmountA: math.MaxUint64, AmountB: math.MaxUint64},
		},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			position := rewardPosition([32]uint8{})
			position.FeeAPerTokenCheckpoint, position.FeeBPerTokenCheckpoint = test.checkpointA, test.checkpointB
			position.FeeAPending, position.FeeBPending = test.pendingA, test.pendingB
			got := dammv2.UnclaimedFees(cpamm.Pool{FeeAPerLiquidity: test.feeA, FeeBPerLiquidity: test.feeB}, position)
			if got != test.want {
				t.Errorf("got %+v, want %+v", got, test.want)
			}
		})
	}
}

func TestUnclaimedRewards(t *testing.T) {
	t.Parallel()
	tests := map[string]struct {
		pool       cpamm.Pool
		checkpoint [32]uint8
		time       uint64
		want       [2]uint64
		err        error
	}{
		"running": {pool: rewardPool(nil), checkpoint: shifted(3, 126), time: 950_000, want: [2]uint64{155_180_761, 42}},
		"ended":   {pool: rewardPool(nil), checkpoint: shifted(3, 126), time: 2_000_000, want: [2]uint64{310_110_511, 42}},
		"pool without liquidity": {
			pool:       rewardPool(func(p *cpamm.Pool) { p.Liquidity = bin.Uint128{} }),
			checkpoint: shifted(3, 126), time: 950_000,
			want: [2]uint64{251_011, 42},
		},
		"wrapped accumulator": {
			pool:       rewardPool(func(p *cpamm.Pool) { p.RewardInfos[0].RewardPerTokenStored = shifted(-1, 0) }),
			checkpoint: shifted(-1, 126), time: 950_000,
			want: [2]uint64{154_992_511, 42},
		},
		"before the last update": {pool: rewardPool(nil), time: 899_999, err: dammv2.ErrMathOverflow},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			got, err := dammv2.UnclaimedRewards(test.pool, rewardPosition(test.checkpoint), test.time)
			if !errors.Is(err, test.err) {
				t.Fatalf("got error %v, want %v", err, test.err)
			}
			if err == nil && got != test.want {
				t.Errorf("got %v, want %v", got, test.want)
			}
		})
	}
}

func TestPoolRewardStats(t *testing.T) {
	t.Parallel()
	tests := map[string]struct {
		index        uint8
		period, time uint64
		want         dammv2.RewardStats
		err          error
	}{
		"running": {period: 3_600, time: 950_000,
			want: dammv2.RewardStats{PerPeriod: 44_442_000, Balance: 617_250_000, TotalDistributed: 619_000_000}},
		"period past the end": {period: 100_000, time: 999_000,
			want: dammv2.RewardStats{PerPeriod: 12_345_000, Balance: 12_345_000, TotalDistributed: 1_223_905_000}},
		"ended":           {period: 3_600, time: 1_000_000, want: dammv2.RewardStats{TotalDistributed: 1_236_250_000}},
		"not initialized": {index: 1, period: 3_600, time: 950_000},
		"out of range":    {index: 2, time: 950_000, err: dammv2.ErrInvalidParameter},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			got, err := dammv2.PoolRewardStats(rewardPool(nil), test.index, test.period, test.time)
			if !errors.Is(err, test.err) {
				t.Fatalf("got error %v, want %v", err, test.err)
			}
			if got != test.want {
				t.Errorf("got %+v, want %+v", got, test.want)
			}
		})
	}
}

func TestPositionRewardPerPeriod(t *testing.T) {
	t.Parallel()
	tests := map[string]struct {
		index        uint8
		period, time uint64
		want         uint64
	}{
		"running":             {period: 3_600, time: 950_000, want: 11_154_942},
		"period past the end": {period: 100_000, time: 999_000, want: 3_098_595},
		"ended":               {period: 3_600, time: 1_000_000},
		"not initialized":     {index: 1, period: 3_600, time: 950_000},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			got, err := dammv2.PositionRewardPerPeriod(rewardPool(nil), rewardPosition(shifted(3, 126)), test.index, test.period, test.time)
			if err != nil {
				t.Fatal(err)
			}
			if got != test.want {
				t.Errorf("got %d, want %d", got, test.want)
			}
		})
	}
}

func TestDeadLiquidityReward(t *testing.T) {
	t.Parallel()
	tests := map[string]struct {
		pool cpamm.Pool
		time uint64
		want uint64
	}{
		"running": {pool: rewardPool(nil), time: 950_000, want: 61_900},
		"partly withdrawn": {
			pool: rewardPool(func(p *cpamm.Pool) { p.RewardInfos[0].DeadLiquidityRewardCheckpoint = 100 }),
			time: 950_000, want: 61_800,
		},
		"wrapped total": {
			pool: rewardPool(func(p *cpamm.Pool) { p.RewardInfos[0].DeadLiquidityRewardCheckpoint = math.MaxUint64 - 1_000 }),
			time: 900_000, want: 1_176,
		},
		"pool that does not compound": {
			pool: rewardPool(func(p *cpamm.Pool) { p.CollectFeeMode = uint8(dammv2.CollectFeeModeBothToken) }),
			time: 950_000,
		},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			got, err := dammv2.DeadLiquidityReward(test.pool, 0, test.time)
			if err != nil {
				t.Fatal(err)
			}
			if got != test.want {
				t.Errorf("got %d, want %d", got, test.want)
			}
		})
	}
}
