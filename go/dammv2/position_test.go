package dammv2_test

import (
	"errors"
	"math/big"
	"testing"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func testPositionParams() dammv2.PositionParams {
	return dammv2.PositionParams{
		Pool:     dammv2.Pool{Address: key(1)},
		Position: dammv2.Position{Address: key(2), Data: cpamm.Position{Pool: key(1), NftMint: key(3)}},
		Owner:    key(4),
	}
}

func TestLockPositionSchedule(t *testing.T) {
	later, liquidity := uint64(100), big.NewInt(1_000)
	for _, test := range []struct {
		name   string
		params dammv2.LockPositionParams
		want   error
	}{
		{"cliff", dammv2.LockPositionParams{CliffPoint: &later, CliffUnlockLiquidity: liquidity}, nil},
		{"periods from now", dammv2.LockPositionParams{PeriodFrequency: 10, LiquidityPerPeriod: liquidity, NumberOfPeriod: 1}, nil},
		{"cliff that is now", dammv2.LockPositionParams{CliffUnlockLiquidity: liquidity}, dammv2.ErrInvalidParameter},
		{"no liquidity", dammv2.LockPositionParams{CliffPoint: &later}, dammv2.ErrInvalidParameter},
		{"periods of no length", dammv2.LockPositionParams{LiquidityPerPeriod: liquidity, NumberOfPeriod: 1}, dammv2.ErrInvalidParameter},
	} {
		test.params.PositionParams = testPositionParams()
		if _, err := dammv2.NewClient(nil).LockPosition(test.params); !errors.Is(err, test.want) {
			t.Errorf("%s: error %v, want %v", test.name, err, test.want)
		}
	}
}

func TestUpdateDelegatePermissionRefused(t *testing.T) {
	for _, test := range []struct {
		name       string
		delegate   solana.PublicKey
		permission dammv2.DelegatePermission
		want       error
	}{
		{"every permission", key(5), 255, nil},
		{"unknown permission", key(5), 256, dammv2.ErrInvalidParameter},
		{"no delegate", solana.PublicKey{}, 1, dammv2.ErrInvalidParameter},
	} {
		_, err := dammv2.NewClient(nil).UpdateDelegatePermission(dammv2.UpdateDelegatePermissionParams{
			PositionParams: testPositionParams(), Delegate: test.delegate, Permission: test.permission,
		})
		if !errors.Is(err, test.want) {
			t.Errorf("%s: error %v, want %v", test.name, err, test.want)
		}
	}
}
