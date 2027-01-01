//go:build integration

package dammv2_test

import (
	"math/big"
	"testing"
	"time"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func TestLockPosition(t *testing.T) {
	t.Parallel()
	for name, inner := range map[string]bool{"vesting account": false, "in the position": true} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			owner, payer := newWallet(t), newWallet(t)
			pool, position := createSPLPool(t, owner)
			params := positionParams(pool, position, owner)
			params.Payer = payer.PublicKey()
			tenth := new(big.Int).Div(position.Data.UnlockedLiquidity.BigInt(), big.NewInt(10))
			locked := new(big.Int).Mul(tenth, big.NewInt(3))
			cliff := uint64(time.Now().Add(time.Hour).Unix())

			lockParams := dammv2.LockPositionParams{
				PositionParams:       params,
				CliffPoint:           &cliff,
				PeriodFrequency:      60,
				CliffUnlockLiquidity: tenth,
				LiquidityPerPeriod:   tenth,
				NumberOfPeriod:       2,
			}
			signers := []solana.PrivateKey{owner}
			var vesting solana.PrivateKey
			if !inner {
				vesting = solana.NewWallet().PrivateKey
				signers = append(signers, vesting)
				lockParams.Vesting = vesting.PublicKey()
			}
			lock, err := client.LockPosition(lockParams)
			if err != nil {
				t.Fatal(err)
			}
			signature := send(t, payer, lock, signers...)

			event := readEvent[cpamm.EvtLockPosition](t, signature, cpamm.EvtLockPositionDiscriminator)
			if event.Position != position.Address || event.CliffPoint != cliff || event.NumberOfPeriod != 2 {
				t.Errorf("locked %+v", event)
			}
			after := fetchPosition(t, position.Address)
			wantLiquidity(t, "vested", after.Data.VestedLiquidity.BigInt(), locked)
			vestings, err := client.FetchVestingsByPosition(t.Context(), position.Address)
			if err != nil {
				t.Fatal(err)
			}
			if inner {
				if len(vestings) != 0 {
					t.Errorf("position has %d vesting accounts", len(vestings))
				}
				wantLiquidity(t, "per period", after.Data.InnerVesting.LiquidityPerPeriod.BigInt(), tenth)
			} else {
				if len(vestings) != 1 || vestings[0].Address != vesting.PublicKey() {
					t.Fatalf("position has vestings %+v", vestings)
				}
				wantLiquidity(t, "per period", vestings[0].Data.InnerVesting.LiquidityPerPeriod.BigInt(), tenth)
			}
		})
	}
}

func TestRefreshVesting(t *testing.T) {
	t.Parallel()
	for name, inner := range map[string]bool{"vesting account": false, "in the position": true} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			owner := newWallet(t)
			pool, position := createSPLPool(t, owner)
			params := positionParams(pool, position, owner)
			liquidity := position.Data.UnlockedLiquidity.BigInt()

			lockParams := dammv2.LockPositionParams{
				PositionParams:     params,
				PeriodFrequency:    1,
				LiquidityPerPeriod: liquidity,
				NumberOfPeriod:     1,
			}
			var signers []solana.PrivateKey
			refreshParams := dammv2.RefreshVestingParams{PositionParams: params}
			if !inner {
				vesting := solana.NewWallet().PrivateKey
				signers = append(signers, vesting)
				lockParams.Vesting = vesting.PublicKey()
				refreshParams.Vestings = []solana.PublicKey{vesting.PublicKey()}
			}
			lock, err := client.LockPosition(lockParams)
			if err != nil {
				t.Fatal(err)
			}
			send(t, owner, lock, signers...)
			wantLiquidity(t, "unlocked", fetchPosition(t, position.Address).Data.UnlockedLiquidity.BigInt(), new(big.Int))

			time.Sleep(3 * time.Second)

			refresh, err := client.RefreshVesting(t.Context(), refreshParams)
			if err != nil {
				t.Fatal(err)
			}
			send(t, owner, refresh)
			after := fetchPosition(t, position.Address)
			wantLiquidity(t, "unlocked", after.Data.UnlockedLiquidity.BigInt(), liquidity)
			wantLiquidity(t, "vested", after.Data.VestedLiquidity.BigInt(), new(big.Int))
			for _, vesting := range refreshParams.Vestings {
				wantClosed(t, vesting)
			}
		})
	}
}

func TestPermanentLockPosition(t *testing.T) {
	t.Parallel()
	owner := newWallet(t)
	pool, position := createSPLPool(t, owner)
	liquidity := position.Data.UnlockedLiquidity.BigInt()
	half := new(big.Int).Rsh(liquidity, 1)
	lock, err := client.PermanentLockPosition(dammv2.PermanentLockPositionParams{
		PositionParams: positionParams(pool, position, owner),
		Liquidity:      half,
	})
	if err != nil {
		t.Fatal(err)
	}
	signature := send(t, owner, lock)

	event := readEvent[cpamm.EvtPermanentLockPosition](t, signature, cpamm.EvtPermanentLockPositionDiscriminator)
	wantLiquidity(t, "locked by the event", event.LockLiquidityAmount.BigInt(), half)
	after := fetchPosition(t, position.Address)
	wantLiquidity(t, "permanently locked", after.Data.PermanentLockedLiquidity.BigInt(), half)
	wantLiquidity(t, "unlocked", after.Data.UnlockedLiquidity.BigInt(), new(big.Int).Sub(liquidity, half))
	wantLiquidity(t, "permanently locked in the pool", fetchPool(t, pool.Address).Data.PermanentLockLiquidity.BigInt(), half)
}

// createSPLPool creates a pool of two new SPL tokens that owner holds.
func createSPLPool(t *testing.T, owner solana.PrivateKey) (dammv2.Pool, dammv2.Position) {
	t.Helper()
	return createPool(t, owner, createMint(t, owner, nil), createMint(t, owner, nil), nil)
}
