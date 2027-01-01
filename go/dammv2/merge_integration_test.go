//go:build integration

package dammv2_test

import (
	"math/big"
	"testing"

	"github.com/gagliardetto/solana-go"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func TestMergePosition(t *testing.T) {
	t.Parallel()
	for name, test := range map[string]struct {
		fee         *token2022.TransferFee
		solPool     bool
		solReward   bool
		compounding bool
	}{
		"SPL tokens":          {},
		"transfer fee tokens": {fee: &claimTransferFee},
		"SOL pool and reward": {solPool: true, solReward: true},
		"SOL reward":          {solReward: true},
		"compounding":         {compounding: true},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			creator := newWallet(t)
			mintA, mintB := createMint(t, creator, test.fee), solana.WrappedSol
			if !test.solPool {
				mintB = createMint(t, creator, test.fee)
			}
			pool, first := createPool(t, creator, mintA, mintB, func(params *dammv2.CreateCustomPoolParams) {
				if test.compounding {
					params.CollectFeeMode = dammv2.CollectFeeModeCompounding
					params.PoolFees.CompoundingFeeBps = 5_000
				}
			})
			liquidity := new(big.Int).Rsh(dammv2.TotalLiquidity(first.Data), 2)
			second := createPosition(t, creator, pool, liquidity)
			rewardMint, amount := solana.WrappedSol, 10*solana.LAMPORTS_PER_SOL
			if !test.solReward {
				rewardMint, amount = createMint(t, creator, nil), 500_000_000_000_000
			}
			pool = fundedReward(t, creator, pool, rewardMint, amount)
			earnFees(t, creator, pool)
			waitForRewards(t)
			pool = fetchPool(t, pool.Address)
			first, second = fetchPosition(t, first.Address), fetchPosition(t, second.Address)
			fees := dammv2.UnclaimedFees(pool.Data, second.Data)

			instructions, err := client.MergePosition(t.Context(), dammv2.MergePositionParams{
				RemoveAllLiquidityAndClosePositionParams: dammv2.RemoveAllLiquidityAndClosePositionParams{
					PositionParams: positionParams(pool, second, creator),
				},
				Target:     first,
				MaxAmountA: startingTokens,
				MaxAmountB: startingTokens,
			})
			if err != nil {
				t.Fatal(err)
			}
			signature := send(t, creator, instructions)

			wantClosed(t, second.Address)
			claim := readEvent[cpamm.EvtClaimPositionFee](t, signature, cpamm.EvtClaimPositionFeeDiscriminator)
			if claim.FeeAClaimed != fees.AmountA || claim.FeeBClaimed != fees.AmountB {
				t.Errorf("claimed %d and %d, want %+v", claim.FeeAClaimed, claim.FeeBClaimed, fees)
			}
			if readEvent[cpamm.EvtClaimReward](t, signature, cpamm.EvtClaimRewardDiscriminator).TotalReward == 0 {
				t.Error("no reward was claimed")
			}
			added := new(big.Int).Sub(dammv2.TotalLiquidity(fetchPosition(t, first.Address).Data), dammv2.TotalLiquidity(first.Data))
			// Rounding and transfer fees cost a little of the merged liquidity.
			least := new(big.Int).Quo(new(big.Int).Mul(liquidity, big.NewInt(95)), big.NewInt(100))
			if added.Cmp(least) < 0 || added.Cmp(liquidity) > 0 {
				t.Errorf("added %s of %s liquidity", added, liquidity)
			}
			wantNoWrappedSOL(t, creator.PublicKey())
		})
	}
}

func TestRemoveAllLiquidityAndClosePosition(t *testing.T) {
	t.Parallel()
	closePosition := func(t *testing.T, owner solana.PrivateKey, pool dammv2.Pool, position dammv2.Position, vestings ...solana.PublicKey) solana.Signature {
		t.Helper()
		instructions, err := client.RemoveAllLiquidityAndClosePosition(t.Context(), dammv2.RemoveAllLiquidityAndClosePositionParams{
			PositionParams: positionParams(pool, position, owner),
			Vestings:       vestings,
		})
		if err != nil {
			t.Fatal(err)
		}
		signature := send(t, owner, instructions)
		wantClosed(t, position.Address)
		return signature
	}

	t.Run("with a reward in one slot", func(t *testing.T) {
		t.Parallel()
		creator := newWallet(t)
		mintA, mintB := createMint(t, creator, nil), createMint(t, creator, nil)
		pool, position := createPool(t, creator, mintA, mintB, nil)
		rewardMint := createMint(t, creator, nil)
		pool = fundedReward(t, creator, pool, rewardMint, 500_000_000_000_000)
		waitForRewards(t)
		pool, position = fetchPool(t, pool.Address), fetchPosition(t, position.Address)
		reward := tokenBalance(t, creator.PublicKey(), rewardMint, solana.TokenProgramID)
		tokensA := tokenBalance(t, creator.PublicKey(), mintA, solana.TokenProgramID)

		signature := closePosition(t, creator, pool, position)

		claimed := readEvent[cpamm.EvtClaimReward](t, signature, cpamm.EvtClaimRewardDiscriminator).TotalReward
		if got := tokenBalance(t, creator.PublicKey(), rewardMint, solana.TokenProgramID) - reward; claimed == 0 || got != claimed {
			t.Errorf("received %d of the reward, claimed %d", got, claimed)
		}
		if got := tokenBalance(t, creator.PublicKey(), mintA, solana.TokenProgramID); got <= tokensA {
			t.Error("the liquidity was not returned")
		}
		if left := fetchPool(t, pool.Address).Data.Liquidity.BigInt(); left.Sign() != 0 {
			t.Errorf("the pool has %s liquidity left", left)
		}
	})

	t.Run("without liquidity", func(t *testing.T) {
		t.Parallel()
		creator := newWallet(t)
		pool, _ := createSPLPool(t, creator)
		closePosition(t, creator, pool, createPosition(t, creator, pool, nil))
	})

	t.Run("with released vesting", func(t *testing.T) {
		t.Parallel()
		creator := newWallet(t)
		pool, position := createSPLPool(t, creator)
		vesting := solana.NewWallet().PrivateKey
		cliff := chainTime(t) + 2
		lock, err := client.LockPosition(dammv2.LockPositionParams{
			PositionParams:       positionParams(pool, position, creator),
			Vesting:              vesting.PublicKey(),
			CliffPoint:           &cliff,
			CliffUnlockLiquidity: position.Data.UnlockedLiquidity.BigInt(),
		})
		if err != nil {
			t.Fatal(err)
		}
		send(t, creator, lock, vesting)
		waitUntil(t, cliff)
		closePosition(t, creator, fetchPool(t, pool.Address), fetchPosition(t, position.Address), vesting.PublicKey())
	})
}
