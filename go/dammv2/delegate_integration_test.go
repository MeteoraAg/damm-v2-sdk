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

func TestDelegatePermissions(t *testing.T) {
	t.Parallel()
	owner, delegate := newWallet(t), newWallet(t)
	pool, position := createSPLPool(t, owner)
	fund(t, owner, delegate.PublicKey(), pool, 1_000_000_000)
	asOwner := positionParams(pool, position, owner)
	asDelegate := positionParams(pool, position, delegate)
	liquidity := new(big.Int).Rsh(position.Data.UnlockedLiquidity.BigInt(), 4)

	grant := func(permission dammv2.DelegatePermission) {
		t.Helper()
		update, err := client.UpdateDelegatePermission(dammv2.UpdateDelegatePermissionParams{
			PositionParams: asOwner,
			Delegate:       delegate.PublicKey(),
			Permission:     permission,
		})
		if err != nil {
			t.Fatal(err)
		}
		signature := send(t, owner, update)
		event := readEvent[cpamm.EvtUpdateDelegatePermission](t, signature, cpamm.EvtUpdateDelegatePermissionDiscriminator)
		if event.Permission != uint32(permission) || event.Delegate == nil || *event.Delegate != delegate.PublicKey() {
			t.Errorf("granted %+v", event)
		}
	}
	add, err := client.AddLiquidity(dammv2.AddLiquidityParams{
		PositionParams: asDelegate,
		LiquidityDelta: liquidity,
		MaxAmountA:     1_000_000_000,
		MaxAmountB:     1_000_000_000,
	})
	if err != nil {
		t.Fatal(err)
	}
	remove := func(receiver solana.PublicKey) []solana.Instruction {
		t.Helper()
		instructions, err := client.RemoveLiquidity(t.Context(), dammv2.RemoveLiquidityParams{
			RemoveAllLiquidityParams: dammv2.RemoveAllLiquidityParams{PositionParams: asDelegate, Receiver: receiver},
			LiquidityDelta:           liquidity,
		})
		if err != nil {
			t.Fatal(err)
		}
		return instructions
	}
	rejected := func(what string, instructions []solana.Instruction) {
		t.Helper()
		if _, err := trySend(t, delegate, instructions); err == nil {
			t.Errorf("the delegate could %s", what)
		}
	}

	grant(dammv2.DelegatePermissionRemoveLiquidityToOwner)
	delegated, err := client.FetchPositionsByDelegate(t.Context(), delegate.PublicKey())
	if err != nil {
		t.Fatal(err)
	}
	if len(delegated) != 1 || delegated[0].Address != position.Address {
		t.Errorf("delegate has %+v", delegated)
	}
	rejected("add liquidity without the permission", add)
	rejected("remove liquidity to itself", remove(solana.PublicKey{}))

	before := poolBalances(t, owner.PublicKey(), pool)
	quote, err := dammv2.QuoteWithdraw(fetchPool(t, pool.Address).Data, liquidity, dammv2.TransferFees{})
	if err != nil {
		t.Fatal(err)
	}
	send(t, delegate, remove(owner.PublicKey()))
	wantMoved(t, "withdrawal to the owner", before, poolBalances(t, owner.PublicKey(), pool), quote, 1)

	grant(dammv2.DelegatePermissionAddLiquidity | dammv2.DelegatePermissionRemoveLiquidity |
		dammv2.DelegatePermissionLockPosition)
	send(t, delegate, add)
	send(t, delegate, remove(solana.PublicKey{}))

	vesting := solana.NewWallet().PrivateKey
	lock, err := client.LockPosition(dammv2.LockPositionParams{
		PositionParams:     asDelegate,
		Vesting:            vesting.PublicKey(),
		PeriodFrequency:    1,
		LiquidityPerPeriod: liquidity,
		NumberOfPeriod:     1,
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, delegate, lock, vesting)
	time.Sleep(3 * time.Second)
	// The refresh has to name the owner, not the delegate that signs.
	withVesting, err := client.RemoveLiquidity(t.Context(), dammv2.RemoveLiquidityParams{
		RemoveAllLiquidityParams: dammv2.RemoveAllLiquidityParams{
			PositionParams: asDelegate,
			Vestings:       []solana.PublicKey{vesting.PublicKey()},
		},
		LiquidityDelta: liquidity,
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, delegate, withVesting)
	wantClosed(t, vesting.PublicKey())

	grant(0)
	rejected("add liquidity after it was revoked", add)
}
