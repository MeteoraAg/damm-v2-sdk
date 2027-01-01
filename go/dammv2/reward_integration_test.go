//go:build integration

package dammv2_test

import (
	"math/big"
	"strings"
	"testing"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/programs/system"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func TestRewardSettings(t *testing.T) {
	t.Parallel()
	creator, funder := newWallet(t), newWallet(t)
	pool, _ := createSPLPool(t, creator)
	mint := createMint(t, funder, nil)

	instructions, err := client.InitializeReward(t.Context(), dammv2.InitializeRewardParams{
		Pool: pool, RewardMint: mint, RewardDuration: dammv2.MinRewardDuration,
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, creator, instructions)
	pool = fetchPool(t, pool.Address)
	vault, err := dammv2.FindRewardVaultAddress(pool.Address, 0)
	if err != nil {
		t.Fatal(err)
	}
	reward := pool.Data.RewardInfos[0]
	if reward.Initialized != 1 || reward.Mint != mint || reward.Vault != vault || reward.Funder != creator.PublicKey() ||
		reward.RewardDuration != dammv2.MinRewardDuration {
		t.Errorf("initialized %+v", reward)
	}

	duration, err := client.UpdateRewardDuration(dammv2.UpdateRewardDurationParams{Pool: pool, RewardDuration: 2 * dammv2.MinRewardDuration})
	if err != nil {
		t.Fatal(err)
	}
	newFunder, err := client.UpdateRewardFunder(dammv2.UpdateRewardFunderParams{Pool: pool, Funder: funder.PublicKey()})
	if err != nil {
		t.Fatal(err)
	}
	send(t, creator, append(duration, newFunder...))
	pool = fetchPool(t, pool.Address)
	reward = pool.Data.RewardInfos[0]
	if reward.RewardDuration != 2*dammv2.MinRewardDuration || reward.Funder != funder.PublicKey() {
		t.Errorf("updated to a duration of %d and funder %s", reward.RewardDuration, reward.Funder)
	}

	const amount = 1_000_000_000_000
	fund, err := client.FundReward(dammv2.FundRewardParams{Pool: pool, Amount: amount})
	if err != nil {
		t.Fatal(err)
	}
	signature := send(t, funder, fund)
	event := readEvent[cpamm.EvtFundReward](t, signature, cpamm.EvtFundRewardDiscriminator)
	if event.Funder != funder.PublicKey() || event.Amount != amount {
		t.Errorf("funded %d by %s", event.Amount, event.Funder)
	}
	if got := tokenBalance(t, funder.PublicKey(), mint, solana.TokenProgramID); got != startingTokens-amount {
		t.Errorf("the funder has %d tokens left", got)
	}
}

// emptyPool closes the only position of a pool, which leaves it without
// liquidity.
func emptyPool(t *testing.T, owner solana.PrivateKey, pool dammv2.Pool, position dammv2.Position) {
	t.Helper()
	instructions, err := client.RemoveAllLiquidityAndClosePosition(t.Context(), dammv2.RemoveAllLiquidityAndClosePositionParams{
		PositionParams: refreshed(t, positionParams(pool, position, owner)),
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, owner, instructions)
}

// A second funding adds what is left of the first to the rate, and with carry
// forward also what went undistributed while the pool had no liquidity.
func TestSecondFunding(t *testing.T) {
	t.Parallel()
	const amount = 500_000_000_000
	for name, test := range map[string]struct {
		empty, carryForward bool
		wantError           string
	}{
		"with liquidity":                      {},
		"after no liquidity, carried forward": {empty: true, carryForward: true},
		"after no liquidity, not carried":     {empty: true, wantError: "MustWithdrawnIneligibleReward"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			creator := newWallet(t)
			pool, position := createSPLPool(t, creator)
			pool = fundedReward(t, creator, pool, createMint(t, creator, nil), amount)
			if test.empty {
				emptyPool(t, creator, pool, position)
			}
			waitForRewards(t)
			pool = fetchPool(t, pool.Address)
			before := pool.Data.RewardInfos[0]

			fund, err := client.FundReward(dammv2.FundRewardParams{Pool: pool, Amount: amount, CarryForward: test.carryForward})
			if err != nil {
				t.Fatal(err)
			}
			signature, err := trySend(t, creator, fund)
			if test.wantError != "" {
				if err == nil || !strings.Contains(err.Error(), test.wantError) {
					t.Errorf("got %v, want %s", err, test.wantError)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			event := readEvent[cpamm.EvtFundReward](t, signature, cpamm.EvtFundRewardDiscriminator)
			after := fetchPool(t, pool.Address).Data.RewardInfos[0]

			// earned returns the whole tokens that the old rate pays over seconds.
			earned := func(seconds uint64) *big.Int {
				tokens := new(big.Int).Mul(event.PreRewardRate.BigInt(), new(big.Int).SetUint64(seconds))
				return tokens.Rsh(tokens, 64)
			}
			total := big.NewInt(amount)
			total.Add(total, earned(before.RewardDurationEnd-after.LastUpdateTime))
			if test.carryForward {
				total.Add(total, earned(after.LastUpdateTime-before.LastUpdateTime+before.CumulativeSecondsWithEmptyLiquidityReward))
			}
			// The rate is a Q64.64 amount per second.
			total.Lsh(total, 64)
			want := total.Quo(total, big.NewInt(dammv2.MinRewardDuration))
			if got := event.PostRewardRate.BigInt(); got.Cmp(want) != 0 {
				t.Errorf("reward rate %s, want %s", got, want)
			}
		})
	}
}

func TestWithdrawIneligibleReward(t *testing.T) {
	t.Parallel()
	withdraw, err := client.WithdrawIneligibleReward(dammv2.WithdrawRewardParams{Pool: fetchPool(t, endedRewardPool)})
	if err != nil {
		t.Fatal(err)
	}
	funder := endedRewardFunder.PublicKey()
	fundFunder := system.NewTransferInstruction(solana.LAMPORTS_PER_SOL, bank.PublicKey(), funder).Build()
	signature := send(t, bank, append([]solana.Instruction{fundFunder}, withdraw...), endedRewardFunder)

	event := readEvent[cpamm.EvtWithdrawIneligibleReward](t, signature, cpamm.EvtWithdrawIneligibleRewardDiscriminator)
	if got := tokenBalance(t, funder, endedRewardMint, solana.TokenProgramID); got != endedRewardLeft || event.Amount != endedRewardLeft {
		t.Errorf("received %d and the event says %d, want %d", got, event.Amount, endedRewardLeft)
	}
}

func TestWithdrawDeadLiquidityReward(t *testing.T) {
	t.Parallel()
	for name, test := range map[string]struct {
		sol    bool
		amount uint64
	}{
		"SPL token": {amount: 900_000_000_000_000},
		"SOL":       {sol: true, amount: 90 * solana.LAMPORTS_PER_SOL},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			creator, feePayer := newWallet(t), newWallet(t)
			pool, position := createPool(t, creator, createMint(t, creator, nil), createMint(t, creator, nil),
				func(params *dammv2.CreateCustomPoolParams) {
					params.CollectFeeMode = dammv2.CollectFeeModeCompounding
					params.PoolFees.CompoundingFeeBps = 5_000
				})
			mint := solana.WrappedSol
			if !test.sol {
				mint = createMint(t, creator, nil)
			}
			pool = fundedReward(t, creator, pool, mint, test.amount)
			// Only the dead liquidity is left to be paid.
			emptyPool(t, creator, pool, position)
			waitForRewards(t)
			pool = fetchPool(t, pool.Address)

			instructions, err := client.WithdrawDeadLiquidityReward(dammv2.WithdrawRewardParams{Pool: pool})
			if err != nil {
				t.Fatal(err)
			}
			balance := func() uint64 {
				if test.sol {
					return solBalance(t, creator.PublicKey())
				}
				return tokenBalance(t, creator.PublicKey(), mint, solana.TokenProgramID)
			}
			withdrawable := func() uint64 {
				amount, err := dammv2.DeadLiquidityReward(pool.Data, 0, chainTime(t))
				if err != nil {
					t.Fatal(err)
				}
				return amount
			}
			before, lowest := balance(), withdrawable()
			signature := send(t, feePayer, instructions, creator)
			highest := withdrawable()

			withdrawn := readEvent[cpamm.EvtWithdrawDeadLiquidityReward](t, signature, cpamm.EvtWithdrawDeadLiquidityRewardDiscriminator).Amount
			if withdrawn == 0 || withdrawn < lowest || withdrawn > highest {
				t.Errorf("withdrew %d, want %d to %d", withdrawn, lowest, highest)
			}
			if got := balance() - before; got != withdrawn {
				t.Errorf("received %d, want %d", got, withdrawn)
			}
		})
	}
}
