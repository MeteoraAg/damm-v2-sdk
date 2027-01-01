package dammv2_test

import (
	"testing"

	bin "github.com/gagliardetto/binary"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func u128(x uint64) bin.Uint128 { return bin.Uint128{Lo: x} }

// linearVesting unlocks 1000 at point 100 and 50 every 10 points, 4 times.
func linearVesting(released uint64) cpamm.InnerVesting {
	return cpamm.InnerVesting{
		CliffPoint:             100,
		PeriodFrequency:        10,
		CliffUnlockLiquidity:   u128(1_000),
		LiquidityPerPeriod:     u128(50),
		NumberOfPeriod:         4,
		TotalReleasedLiquidity: u128(released),
	}
}

func TestVesting(t *testing.T) {
	cliffOnly := cpamm.InnerVesting{CliffPoint: 100, CliffUnlockLiquidity: u128(1_000)}
	// 2^100 at the cliff and 2^90 in each of 65535 periods.
	big128 := cpamm.InnerVesting{
		CliffPoint:           100,
		PeriodFrequency:      1,
		CliffUnlockLiquidity: bin.Uint128{Hi: 1 << 36},
		LiquidityPerPeriod:   bin.Uint128{Hi: 1 << 26},
		NumberOfPeriod:       65535,
	}
	const bigTotal = "82396051074795625717010809225216"
	tests := []struct {
		name             string
		vesting          cpamm.InnerVesting
		point            uint64
		complete         bool
		available, total string
	}{
		{"before the cliff", linearVesting(0), 99, false, "0", "1200"},
		{"at the cliff", linearVesting(0), 100, false, "1000", "1200"},
		{"before the first period", linearVesting(0), 109, false, "1000", "1200"},
		{"after the first period", linearVesting(0), 110, false, "1050", "1200"},
		{"at the end", linearVesting(0), 140, true, "1200", "1200"},
		{"long after", linearVesting(0), 1_000_000, true, "1200", "1200"},
		{"partly released", linearVesting(1_050), 110, false, "0", "1200"},
		{"partly released, at the end", linearVesting(1_050), 140, true, "150", "1200"},
		{"cliff only, before", cliffOnly, 99, false, "0", "1000"},
		{"cliff only, at the cliff", cliffOnly, 100, true, "1000", "1000"},
		{"large, at the cliff", big128, 100, false, "1267650600228229401496703205376", bigTotal},
		{"large, after 40 periods", big128, 140, false, "1317168201799644612492668174336", bigTotal},
		{"large, at the end", big128, 1_000_000, true, bigTotal, bigTotal},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := dammv2.IsVestingComplete(test.vesting, test.point); got != test.complete {
				t.Errorf("IsVestingComplete = %t, want %t", got, test.complete)
			}
			if got := dammv2.AvailableVestingLiquidity(test.vesting, test.point); got.String() != test.available {
				t.Errorf("AvailableVestingLiquidity = %s, want %s", got, test.available)
			}
			if got := dammv2.TotalVestingLiquidity(test.vesting); got.Cmp(bigNumber(t, test.total)) != 0 {
				t.Errorf("TotalVestingLiquidity = %s, want %s", got, test.total)
			}
		})
	}
}

func TestLockedPosition(t *testing.T) {
	inner := cpamm.Position{VestedLiquidity: u128(1_200), InnerVesting: linearVesting(0)}
	account := dammv2.Vesting{Data: cpamm.Vesting{InnerVesting: linearVesting(0)}}
	tests := []struct {
		name                         string
		position                     cpamm.Position
		vestings                     []dammv2.Vesting
		point                        uint64
		locked, permanent, canUnlock bool
	}{
		{"unlocked", cpamm.Position{UnlockedLiquidity: u128(1)}, nil, 0, false, false, true},
		{"permanently locked", cpamm.Position{PermanentLockedLiquidity: u128(1)}, nil, 1_000, true, true, false},
		{"inner vesting running", inner, nil, 139, true, false, false},
		{"inner vesting over", inner, nil, 140, true, false, true},
		{"vesting account running", cpamm.Position{VestedLiquidity: u128(1_200)}, []dammv2.Vesting{account}, 139, true, false, false},
		{"vesting account over", cpamm.Position{VestedLiquidity: u128(1_200)}, []dammv2.Vesting{account}, 140, true, false, true},
		{"vesting account left out", cpamm.Position{VestedLiquidity: u128(2_400), InnerVesting: linearVesting(0)}, nil, 140, true, false, false},
		{"both vestings over", cpamm.Position{VestedLiquidity: u128(2_400), InnerVesting: linearVesting(0)}, []dammv2.Vesting{account}, 140, true, false, true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := dammv2.IsLockedPosition(test.position); got != test.locked {
				t.Errorf("IsLockedPosition = %t, want %t", got, test.locked)
			}
			if got := dammv2.IsPermanentLockedPosition(test.position); got != test.permanent {
				t.Errorf("IsPermanentLockedPosition = %t, want %t", got, test.permanent)
			}
			if got := dammv2.CanUnlockPosition(test.position, test.vestings, test.point); got != test.canUnlock {
				t.Errorf("CanUnlockPosition = %t, want %t", got, test.canUnlock)
			}
		})
	}
}
