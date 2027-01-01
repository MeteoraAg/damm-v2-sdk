//go:build integration

package dammv2_test

import (
	"fmt"
	"testing"

	"github.com/gagliardetto/solana-go"
	associatedtokenaccount "github.com/gagliardetto/solana-go/programs/associated-token-account"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func TestSwapMatchesQuote(t *testing.T) {
	baseFees := map[string]dammv2.BaseFee{
		"fixed fee": {CliffFeeNumerator: 10_000_000},
		"exponential time scheduler": {
			Mode:              dammv2.BaseFeeModeTimeSchedulerExponential,
			CliffFeeNumerator: 100_000_000,
			NumberOfPeriod:    50,
			ReductionFactor:   250,
			PeriodFrequency:   3_600,
		},
		"linear market cap scheduler": {
			Mode:                        dammv2.BaseFeeModeMarketCapSchedulerLinear,
			CliffFeeNumerator:           100_000_000,
			NumberOfPeriod:              50,
			ReductionFactor:             1_900_000,
			SqrtPriceStepBps:            50,
			SchedulerExpirationDuration: 86_400,
		},
	}
	collectFeeModes := map[string]dammv2.CollectFeeMode{
		"both tokens": dammv2.CollectFeeModeBothToken,
		"token B":     dammv2.CollectFeeModeOnlyB,
		"compounding": dammv2.CollectFeeModeCompounding,
	}
	transferFees := map[string]*token2022.TransferFee{
		"SPL tokens":          nil,
		"transfer fee tokens": {TransferFeeBasisPoints: 137, MaximumFee: 1_000_000_000},
	}
	for baseFeeName, baseFee := range baseFees {
		for collectFeeName, collectFeeMode := range collectFeeModes {
			for feeName, fee := range transferFees {
				t.Run(fmt.Sprintf("%s, %s, %s", baseFeeName, collectFeeName, feeName), func(t *testing.T) {
					t.Parallel()
					trader := newWallet(t)
					mintA, mintB := createMint(t, trader, fee), createMint(t, trader, fee)
					pool, _ := createPool(t, trader, mintA, mintB, func(params *dammv2.CreateCustomPoolParams) {
						params.CollectFeeMode = collectFeeMode
						params.PoolFees.BaseFee = baseFee
						params.SqrtMinPrice, params.SqrtMaxPrice = sqrtPriceRange()
						if collectFeeMode == dammv2.CollectFeeModeCompounding {
							params.PoolFees.CompoundingFeeBps = 5_000
						}
					})
					transferFees, err := client.FetchTransferFees(t.Context(), pool.Data)
					if err != nil {
						t.Fatal(err)
					}
					for _, swap := range []struct {
						mint   solana.PublicKey
						mode   dammv2.SwapMode
						amount uint64
					}{
						{mintB, dammv2.SwapModeExactIn, 50_000_000},
						{mintA, dammv2.SwapModeExactIn, 20_000_000},
						{mintB, dammv2.SwapModeExactOut, 30_000_000},
						{mintA, dammv2.SwapModeExactOut, 1_234_567},
						{mintB, dammv2.SwapModePartialFill, 50_000_000_000},
						{mintA, dammv2.SwapModePartialFill, 50_000_000_000},
					} {
						checkSwap(t, trader, pool.Address, swap.mint, swap.mode, swap.amount, transferFees)
					}
				})
			}
		}
	}
}

func TestSwapWithDynamicFee(t *testing.T) {
	t.Parallel()
	trader := newWallet(t)
	mintA, mintB := createMint(t, trader, nil), createMint(t, trader, nil)
	dynamicFee, err := dammv2.NewDynamicFee(100, 0)
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := createPool(t, trader, mintA, mintB, func(params *dammv2.CreateCustomPoolParams) {
		params.PoolFees.DynamicFee = dynamicFee
	})
	for range 2 {
		checkSwap(t, trader, pool.Address, mintB, dammv2.SwapModeExactIn, 50_000_000, dammv2.TransferFees{})
		checkSwap(t, trader, pool.Address, mintA, dammv2.SwapModeExactOut, 30_000_000, dammv2.TransferFees{})
	}
	fee, err := dammv2.TradingFeeNumerator(fetchPool(t, pool.Address).Data, chainTime(t))
	if err != nil {
		t.Fatal(err)
	}
	if fee <= dammv2.FeeDenominator/100 {
		t.Errorf("fee is %d after swaps, want more than the base fee", fee)
	}
}

func TestSwapSOLWithReferral(t *testing.T) {
	t.Parallel()
	// Another wallet pays the transaction fee, so that the trader's SOL changes
	// by the swap alone.
	trader, feePayer, referrer := newWallet(t), newWallet(t), newWallet(t)
	mint := createMint(t, trader, nil)
	pool, _ := createPool(t, trader, mint, solana.WrappedSol, nil)
	referral, _, err := solana.FindAssociatedTokenAddress(referrer.PublicKey(), solana.WrappedSol)
	if err != nil {
		t.Fatal(err)
	}
	send(t, referrer, []solana.Instruction{
		associatedtokenaccount.NewCreateIdempotentInstruction(referrer.PublicKey(), referrer.PublicKey(), solana.WrappedSol).Build(),
	})
	quote, err := dammv2.QuoteSwap(dammv2.QuoteSwapParams{
		Pool:         pool.Data,
		InputMint:    mint,
		Amount:       50_000_000,
		CurrentPoint: chainTime(t),
		HasReferral:  true,
	})
	if err != nil {
		t.Fatal(err)
	}
	swap, err := client.Swap(dammv2.SwapParams{
		Pool:                 pool,
		Owner:                trader.PublicKey(),
		InputMint:            mint,
		Amount:               50_000_000,
		Threshold:            quote.Threshold,
		ReferralTokenAccount: referral,
	})
	if err != nil {
		t.Fatal(err)
	}
	before := solBalance(t, trader.PublicKey())
	send(t, feePayer, swap, trader)
	if got := solBalance(t, trader.PublicKey()) - before; got != quote.AmountOut {
		t.Errorf("received %d lamports, quoted %d", got, quote.AmountOut)
	}
	if got := tokenBalance(t, referrer.PublicKey(), solana.WrappedSol, solana.TokenProgramID); got == 0 || got != quote.Result.ReferralFee {
		t.Errorf("the referrer received %d, quoted %d", got, quote.Result.ReferralFee)
	}
	wantNoWrappedSOL(t, trader.PublicKey())

	back := uint64(20_000_000)
	swap, err = client.Swap(dammv2.SwapParams{
		Pool: pool, Owner: trader.PublicKey(), InputMint: solana.WrappedSol, Amount: back,
	})
	if err != nil {
		t.Fatal(err)
	}
	before = solBalance(t, trader.PublicKey())
	send(t, feePayer, swap, trader)
	if got := before - solBalance(t, trader.PublicKey()); got != back {
		t.Errorf("paid %d lamports, want %d", got, back)
	}
	wantNoWrappedSOL(t, trader.PublicKey())
}

// checkSwap quotes and sends a swap, and compares the quote with the program's
// event and the trader's balances.
func checkSwap(t *testing.T, trader solana.PrivateKey, address, mint solana.PublicKey, mode dammv2.SwapMode, amount uint64, fees dammv2.TransferFees) {
	t.Helper()
	pool := fetchPool(t, address)
	clock, err := client.FetchClock(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	quote, err := dammv2.QuoteSwap(dammv2.QuoteSwapParams{
		Pool:         pool.Data,
		InputMint:    mint,
		Mode:         mode,
		Amount:       amount,
		SlippageBps:  50,
		CurrentPoint: dammv2.CurrentPoint(clock, dammv2.ActivationType(pool.Data.ActivationType)),
		TransferFees: fees,
	})
	if err != nil {
		t.Fatalf("quote %d in mode %d: %v", amount, mode, err)
	}
	instructions, err := client.Swap(dammv2.SwapParams{
		Pool:      pool,
		Owner:     trader.PublicKey(),
		InputMint: mint,
		Mode:      mode,
		Amount:    amount,
		Threshold: quote.Threshold,
	})
	if err != nil {
		t.Fatal(err)
	}
	outputMint, inputProgram, outputProgram := pool.Data.TokenBMint, programOf(pool.Data.TokenAFlag), programOf(pool.Data.TokenBFlag)
	if mint == outputMint {
		outputMint, inputProgram, outputProgram = pool.Data.TokenAMint, outputProgram, inputProgram
	}
	inputBefore, outputBefore := tokenBalance(t, trader.PublicKey(), mint, inputProgram), tokenBalance(t, trader.PublicKey(), outputMint, outputProgram)
	signature := send(t, trader, instructions)

	event := readEvent[cpamm.EvtSwap2](t, signature, cpamm.EvtSwap2Discriminator)
	event.SwapResult.NextSqrtPrice.Endianness = nil
	if event.SwapResult != quote.Result {
		t.Errorf("swap of %d in mode %d:\n%+v, quoted\n%+v", amount, mode, event.SwapResult, quote.Result)
	}
	if paid := inputBefore - tokenBalance(t, trader.PublicKey(), mint, inputProgram); paid != quote.AmountIn {
		t.Errorf("swap of %d in mode %d took %d, quoted %d", amount, mode, paid, quote.AmountIn)
	}
	if received := tokenBalance(t, trader.PublicKey(), outputMint, outputProgram) - outputBefore; received != quote.AmountOut {
		t.Errorf("swap of %d in mode %d returned %d, quoted %d", amount, mode, received, quote.AmountOut)
	}
}

func programOf(flag uint8) solana.PublicKey {
	if flag == 0 {
		return solana.TokenProgramID
	}
	return solana.Token2022ProgramID
}
