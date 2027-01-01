//go:build integration

package dammv2_test

import (
	"math/big"
	"testing"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func TestSplitPosition(t *testing.T) {
	t.Parallel()
	owner, other := newWallet(t), newWallet(t)
	from, to := newSplit(t, owner, other)

	split, err := client.SplitPosition(dammv2.SplitPositionParams{
		SplitAccounts: dammv2.SplitAccounts{
			PositionParams: from,
			To:             to,
			ToOwner:        other.PublicKey(),
		},
		Numerator: dammv2.SplitPositionDenominator / 4,
	})
	if err != nil {
		t.Fatal(err)
	}
	signature := send(t, owner, split, other)

	event := readEvent[cpamm.EvtSplitPosition3](t, signature, cpamm.EvtSplitPosition3Discriminator)
	if event.SecondPosition != to.Address || event.SecondOwner != other.PublicKey() {
		t.Errorf("split into %s of %s", event.SecondPosition, event.SecondOwner)
	}
	quarter := func(x *big.Int) *big.Int { return new(big.Int).Rsh(x, 2) }
	first, second := fetchPosition(t, from.Position.Address).Data, fetchPosition(t, to.Address).Data
	before := from.Position.Data
	wantLiquidity(t, "moved unlocked", second.UnlockedLiquidity.BigInt(), quarter(before.UnlockedLiquidity.BigInt()))
	wantLiquidity(t, "moved permanently locked", second.PermanentLockedLiquidity.BigInt(), quarter(before.PermanentLockedLiquidity.BigInt()))
	wantLiquidity(t, "moved vested", second.VestedLiquidity.BigInt(), quarter(before.VestedLiquidity.BigInt()))
	wantLiquidity(t, "total", new(big.Int).Add(dammv2.TotalLiquidity(first), dammv2.TotalLiquidity(second)),
		dammv2.TotalLiquidity(before))
	if second.FeeBPending == 0 || second.FeeBPending != event.AmountSplits.FeeB {
		t.Errorf("moved %d of the pending fee, event says %d", second.FeeBPending, event.AmountSplits.FeeB)
	}
}

func TestSplitPositionByShares(t *testing.T) {
	t.Parallel()
	owner := newWallet(t)
	from, to := newSplit(t, owner, owner)

	split, err := client.SplitPositionByShares(dammv2.SplitPositionBySharesParams{
		SplitAccounts: dammv2.SplitAccounts{PositionParams: from, To: to},
		Percentages: cpamm.SplitPositionParameters{
			UnlockedLiquidityPercentage:        50,
			PermanentLockedLiquidityPercentage: 100,
			FeeBPercentage:                     100,
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, owner, split)

	first, second := fetchPosition(t, from.Position.Address).Data, fetchPosition(t, to.Address).Data
	before := from.Position.Data
	wantLiquidity(t, "moved unlocked", second.UnlockedLiquidity.BigInt(),
		new(big.Int).Rsh(before.UnlockedLiquidity.BigInt(), 1))
	wantLiquidity(t, "moved permanently locked", second.PermanentLockedLiquidity.BigInt(),
		before.PermanentLockedLiquidity.BigInt())
	wantLiquidity(t, "moved vested", second.VestedLiquidity.BigInt(), new(big.Int))
	wantLiquidity(t, "kept vested", first.VestedLiquidity.BigInt(), before.VestedLiquidity.BigInt())
	if second.FeeBPending == 0 || first.FeeBPending != 0 {
		t.Errorf("pending fees are %d and %d, want all of it moved", first.FeeBPending, second.FeeBPending)
	}
}

// newSplit returns a position of owner with unlocked, permanently locked and
// vesting liquidity and fees to claim, and an empty position of other.
func newSplit(t *testing.T, owner, other solana.PrivateKey) (dammv2.PositionParams, dammv2.Position) {
	t.Helper()
	pool, position := createSPLPool(t, owner)
	params := positionParams(pool, position, owner)
	part := new(big.Int).Div(position.Data.UnlockedLiquidity.BigInt(), big.NewInt(3))

	permanent, err := client.PermanentLockPosition(dammv2.PermanentLockPositionParams{PositionParams: params, Liquidity: part})
	if err != nil {
		t.Fatal(err)
	}
	vesting, err := client.LockPosition(dammv2.LockPositionParams{
		PositionParams:     params,
		PeriodFrequency:    3_600,
		LiquidityPerPeriod: part,
		NumberOfPeriod:     1,
	})
	if err != nil {
		t.Fatal(err)
	}
	swap, err := client.Swap(dammv2.SwapParams{
		Pool:      pool,
		Owner:     owner.PublicKey(),
		InputMint: pool.Data.TokenAMint,
		Amount:    100_000_000,
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, owner, append(append(permanent, vesting...), swap...))

	return refreshed(t, params), createPosition(t, other, pool, nil)
}
