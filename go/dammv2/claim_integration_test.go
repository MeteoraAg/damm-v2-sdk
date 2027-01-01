//go:build integration

package dammv2_test

import (
	"strings"
	"testing"
	"time"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/programs/system"
	"github.com/gagliardetto/solana-go/programs/token"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"
	"github.com/gagliardetto/solana-go/rpc"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

var claimTransferFee = token2022.TransferFee{TransferFeeBasisPoints: 137, MaximumFee: 1_000_000_000_000}

// earnFees swaps in both directions, so that a pool's positions have fees in
// both tokens.
func earnFees(t *testing.T, trader solana.PrivateKey, pool dammv2.Pool) {
	t.Helper()
	for _, mint := range []solana.PublicKey{pool.Data.TokenBMint, pool.Data.TokenAMint} {
		instructions, err := client.Swap(dammv2.SwapParams{
			Pool: pool, Owner: trader.PublicKey(), InputMint: mint, Amount: 50_000_000,
		})
		if err != nil {
			t.Fatal(err)
		}
		send(t, trader, instructions)
	}
}

func chainTime(t *testing.T) uint64 {
	t.Helper()
	clock, err := client.FetchClock(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	return uint64(clock.UnixTimestamp)
}

// waitForRewards waits until the clock has moved far enough for a reward to pay
// something.
func waitForRewards(t *testing.T) {
	t.Helper()
	waitUntil(t, chainTime(t)+2)
}

func waitUntil(t *testing.T, unixTimestamp uint64) {
	t.Helper()
	for chainTime(t) < unixTimestamp {
		time.Sleep(200 * time.Millisecond)
	}
}

// fundedReward gives a pool a reward that pays amount over a day, and returns
// the pool with it.
func fundedReward(t *testing.T, creator solana.PrivateKey, pool dammv2.Pool, mint solana.PublicKey, amount uint64) dammv2.Pool {
	t.Helper()
	instructions, err := client.InitializeAndFundReward(t.Context(), dammv2.InitializeAndFundRewardParams{
		InitializeRewardParams: dammv2.InitializeRewardParams{
			Pool: pool, RewardMint: mint, RewardDuration: dammv2.MinRewardDuration,
		},
		Amount: amount,
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, creator, instructions)
	return fetchPool(t, pool.Address)
}

func TestClaimPositionFee(t *testing.T) {
	t.Parallel()
	for name, fee := range map[string]*token2022.TransferFee{"SPL tokens": nil, "transfer fee tokens": &claimTransferFee} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			creator := newWallet(t)
			mintA, mintB := createMint(t, creator, fee), createMint(t, creator, fee)
			pool, position := createPool(t, creator, mintA, mintB, nil)
			earnFees(t, creator, pool)
			pool, position = fetchPool(t, pool.Address), fetchPosition(t, position.Address)

			want := dammv2.UnclaimedFees(pool.Data, position.Data)
			if want.AmountA == 0 || want.AmountB == 0 {
				t.Fatalf("no fees to claim: %+v", want)
			}
			instructions, err := client.ClaimPositionFee(t.Context(), dammv2.ClaimPositionFeeParams{
				PositionParams: positionParams(pool, position, creator),
			})
			if err != nil {
				t.Fatal(err)
			}
			programA, programB := programOf(pool.Data.TokenAFlag), programOf(pool.Data.TokenBFlag)
			beforeA := tokenBalance(t, creator.PublicKey(), mintA, programA)
			beforeB := tokenBalance(t, creator.PublicKey(), mintB, programB)
			signature := send(t, creator, instructions)

			event := readEvent[cpamm.EvtClaimPositionFee](t, signature, cpamm.EvtClaimPositionFeeDiscriminator)
			if event.FeeAClaimed != want.AmountA || event.FeeBClaimed != want.AmountB {
				t.Errorf("claimed %d and %d, want %+v", event.FeeAClaimed, event.FeeBClaimed, want)
			}
			wantA, wantB := want.AmountA, want.AmountB
			if fee != nil {
				if wantA, err = fee.CalculatePostFeeAmount(wantA); err != nil {
					t.Fatal(err)
				}
				if wantB, err = fee.CalculatePostFeeAmount(wantB); err != nil {
					t.Fatal(err)
				}
			}
			if got := tokenBalance(t, creator.PublicKey(), mintA, programA) - beforeA; got != wantA {
				t.Errorf("received %d of token A, want %d", got, wantA)
			}
			if got := tokenBalance(t, creator.PublicKey(), mintB, programB) - beforeB; got != wantB {
				t.Errorf("received %d of token B, want %d", got, wantB)
			}
			after := dammv2.UnclaimedFees(fetchPool(t, pool.Address).Data, fetchPosition(t, position.Address).Data)
			if after != (dammv2.PositionFees{}) {
				t.Errorf("still unclaimed: %+v", after)
			}
		})
	}
}

func TestClaimPositionFeeInSOLPool(t *testing.T) {
	t.Parallel()
	for name, test := range map[string]struct {
		toOther, receiveSOL bool
		// donation is sent to the temporary account before the claim.
		donation uint64
	}{
		"to the owner":                        {},
		"to another wallet, wrapped":          {toOther: true},
		"to another wallet":                   {toOther: true, receiveSOL: true},
		"to another wallet, after a donation": {toOther: true, receiveSOL: true, donation: 1_000_000},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			// Another wallet pays the transaction fee, so that balances change by
			// the claim alone.
			creator, feePayer := newWallet(t), newWallet(t)
			mint := createMint(t, creator, nil)
			pool, position := createPool(t, creator, mint, solana.WrappedSol, nil)
			earnFees(t, creator, pool)
			pool, position = fetchPool(t, pool.Address), fetchPosition(t, position.Address)
			fees := dammv2.UnclaimedFees(pool.Data, position.Data)
			if fees.AmountA == 0 || fees.AmountB == 0 {
				t.Fatalf("no fees to claim: %+v", fees)
			}
			receiver, tokensBefore := creator.PublicKey(), uint64(0)
			if test.toOther {
				receiver = newWallet(t).PublicKey()
			} else {
				tokensBefore = tokenBalance(t, receiver, mint, solana.TokenProgramID)
			}
			claim, err := client.ClaimPositionFee(t.Context(), dammv2.ClaimPositionFeeParams{
				PositionParams: positionParams(pool, position, creator),
				Receiver:       receiver,
				ReceiveSOL:     test.receiveSOL,
			})
			if err != nil {
				t.Fatal(err)
			}
			temporary, err := solana.CreateWithSeed(creator.PublicKey(), "cp-amm-claim-wsol", solana.TokenProgramID)
			if err != nil {
				t.Fatal(err)
			}
			if test.donation > 0 {
				send(t, feePayer, []solana.Instruction{
					system.NewTransferInstruction(test.donation, feePayer.PublicKey(), temporary).Build(),
				})
			}
			solBefore := solBalance(t, receiver)
			send(t, feePayer, claim, creator)

			wantSOL := fees.AmountB
			switch {
			case test.receiveSOL:
				rent, err := validatorRPC.GetMinimumBalanceForRentExemption(t.Context(), 165, rpc.CommitmentConfirmed)
				if err != nil {
					t.Fatal(err)
				}
				wantSOL += rent + test.donation
				wantClosed(t, temporary)
				wantNoWrappedSOL(t, receiver)
			case test.toOther:
				wantSOL = 0
				if got := tokenBalance(t, receiver, solana.WrappedSol, solana.TokenProgramID); got != fees.AmountB {
					t.Errorf("received %d wrapped SOL, want %d", got, fees.AmountB)
				}
			default:
				wantNoWrappedSOL(t, receiver)
			}
			if got := solBalance(t, receiver) - solBefore; got != wantSOL {
				t.Errorf("received %d lamports, want %d", got, wantSOL)
			}
			if got := tokenBalance(t, receiver, mint, solana.TokenProgramID) - tokensBefore; got != fees.AmountA {
				t.Errorf("received %d of token A, want %d", got, fees.AmountA)
			}
		})
	}
}

func TestClaimReward(t *testing.T) {
	t.Parallel()
	const splAmount = 500_000_000_000_000
	for name, test := range map[string]struct {
		fee           *token2022.TransferFee
		sol           bool
		otherReceiver bool
	}{
		"SPL token":                 {},
		"transfer fee token":        {fee: &claimTransferFee},
		"SOL":                       {sol: true},
		"SPL token to another":      {otherReceiver: true},
		"SOL to another as wrapped": {sol: true, otherReceiver: true},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			creator, feePayer := newWallet(t), newWallet(t)
			pool, position := createSPLPool(t, creator)
			mint, amount := solana.WrappedSol, 50*solana.LAMPORTS_PER_SOL
			if !test.sol {
				mint, amount = createMint(t, creator, test.fee), splAmount
			}
			pool = fundedReward(t, creator, pool, mint, amount)
			waitForRewards(t)
			pool, position = fetchPool(t, pool.Address), fetchPosition(t, position.Address)

			receiver := creator.PublicKey()
			if test.otherReceiver {
				receiver = newWallet(t).PublicKey()
			}
			instructions, err := client.ClaimReward(dammv2.ClaimRewardParams{
				PositionParams: positionParams(pool, position, creator),
				Receiver:       receiver,
			})
			if err != nil {
				t.Fatal(err)
			}
			unclaimed := func() uint64 {
				amounts, err := dammv2.UnclaimedRewards(pool.Data, position.Data, chainTime(t))
				if err != nil {
					t.Fatal(err)
				}
				return amounts[0]
			}
			program := programOf(pool.Data.RewardInfos[0].RewardTokenFlag)
			var before uint64
			switch {
			case test.sol && !test.otherReceiver:
				before = solBalance(t, receiver)
			case !test.sol && !test.otherReceiver:
				before = tokenBalance(t, receiver, mint, program)
			}
			lowest := unclaimed()
			signature := send(t, feePayer, instructions, creator)
			highest := unclaimed()

			claimed := readEvent[cpamm.EvtClaimReward](t, signature, cpamm.EvtClaimRewardDiscriminator).TotalReward
			if claimed == 0 || claimed < lowest || claimed > highest {
				t.Errorf("claimed %d, want %d to %d", claimed, lowest, highest)
			}
			want := claimed
			if test.fee != nil {
				if want, err = test.fee.CalculatePostFeeAmount(claimed); err != nil {
					t.Fatal(err)
				}
			}
			var got uint64
			if test.sol && !test.otherReceiver {
				got = solBalance(t, receiver) - before
				wantNoWrappedSOL(t, receiver)
			} else {
				got = tokenBalance(t, receiver, mint, program) - before
			}
			if got != want {
				t.Errorf("received %d, want %d", got, want)
			}
		})
	}
}

func TestSkipFrozenReward(t *testing.T) {
	t.Parallel()
	creator := newWallet(t)
	pool, position := createSPLPool(t, creator)
	mint := createMint(t, creator, nil)
	pool = fundedReward(t, creator, pool, mint, 500_000_000_000_000)
	waitForRewards(t)
	send(t, creator, []solana.Instruction{
		token.NewFreezeAccountInstruction(pool.Data.RewardInfos[0].Vault, mint, creator.PublicKey(), nil).Build(),
	})
	params := refreshed(t, positionParams(pool, position, creator))
	claimReward := func(skip bool) []solana.Instruction {
		t.Helper()
		claim, err := client.ClaimReward(dammv2.ClaimRewardParams{PositionParams: params, SkipReward: skip})
		if err != nil {
			t.Fatal(err)
		}
		return claim
	}
	if _, err := trySend(t, creator, claimReward(false)); err == nil || !strings.Contains(err.Error(), "RewardVaultFrozenSkipRequired") {
		t.Errorf("claim without skip: error = %v", err)
	}

	before := tokenBalance(t, creator.PublicKey(), mint, solana.TokenProgramID)
	signature := send(t, creator, claimReward(true))
	if given := readEvent[cpamm.EvtClaimReward](t, signature, cpamm.EvtClaimRewardDiscriminator).TotalReward; given == 0 {
		t.Error("no reward was given up")
	}
	if got := tokenBalance(t, creator.PublicKey(), mint, solana.TokenProgramID); got != before {
		t.Errorf("received %d of a frozen reward", got-before)
	}

	waitForRewards(t)
	params = refreshed(t, params)
	closing, err := client.RemoveAllLiquidityAndClosePosition(t.Context(), dammv2.RemoveAllLiquidityAndClosePositionParams{
		PositionParams: params,
		SkipReward:     true,
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, creator, closing)
	wantClosed(t, position.Address)
}
