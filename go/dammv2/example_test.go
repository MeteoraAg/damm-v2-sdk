package dammv2_test

import (
	"context"
	"fmt"
	"log"
	"math/big"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/rpc"

	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func ExampleClient_Swap() {
	ctx := context.Background()
	client := dammv2.NewClient(rpc.New(rpc.MainNetBeta_RPC))
	user := solana.MustPublicKeyFromBase58("YOUR_WALLET_ADDRESS")

	pool, err := client.FetchPool(ctx, solana.MustPublicKeyFromBase58("POOL_ADDRESS"))
	if err != nil {
		log.Fatal(err)
	}
	clock, err := client.FetchClock(ctx)
	if err != nil {
		log.Fatal(err)
	}
	fees, err := client.FetchTransferFees(ctx, pool.Data)
	if err != nil {
		log.Fatal(err)
	}
	quote, err := dammv2.QuoteSwap(dammv2.QuoteSwapParams{
		Pool:         pool.Data,
		InputMint:    pool.Data.TokenAMint,
		Mode:         dammv2.SwapModeExactIn,
		Amount:       1_000_000,
		SlippageBps:  50,
		CurrentPoint: dammv2.CurrentPoint(clock, dammv2.ActivationType(pool.Data.ActivationType)),
		TransferFees: fees,
	})
	if err != nil {
		log.Fatal(err)
	}
	instructions, err := client.Swap(dammv2.SwapParams{
		Pool:      pool,
		Owner:     user,
		InputMint: pool.Data.TokenAMint,
		Mode:      dammv2.SwapModeExactIn,
		Amount:    1_000_000,
		Threshold: quote.Threshold,
	})
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(quote.AmountOut, len(instructions))
}

func ExampleClient_CreatePositionAndAddLiquidity() {
	ctx := context.Background()
	client := dammv2.NewClient(rpc.New(rpc.MainNetBeta_RPC))
	user := solana.MustPublicKeyFromBase58("YOUR_WALLET_ADDRESS")

	pool, err := client.FetchPool(ctx, solana.MustPublicKeyFromBase58("POOL_ADDRESS"))
	if err != nil {
		log.Fatal(err)
	}
	fees, err := client.FetchTransferFees(ctx, pool.Data)
	if err != nil {
		log.Fatal(err)
	}
	deposit, err := dammv2.QuoteDeposit(pool.Data, pool.Data.TokenAMint, 1_000_000_000, fees)
	if err != nil {
		log.Fatal(err)
	}
	maxAmountA, err := dammv2.MaxWithSlippage(deposit.AmountA, 50)
	if err != nil {
		log.Fatal(err)
	}
	maxAmountB, err := dammv2.MaxWithSlippage(deposit.AmountB, 50)
	if err != nil {
		log.Fatal(err)
	}
	positionNFT := solana.NewWallet().PrivateKey
	position, err := client.CreatePositionAndAddLiquidity(dammv2.CreatePositionAndAddLiquidityParams{
		CreatePositionParams: dammv2.CreatePositionParams{
			Pool:            pool,
			Owner:           user,
			PositionNFTMint: positionNFT.PublicKey(),
		},
		LiquidityDelta: deposit.LiquidityDelta,
		MaxAmountA:     maxAmountA,
		MaxAmountB:     maxAmountB,
	})
	if err != nil {
		log.Fatal(err)
	}
	// The transaction is signed by the user and positionNFT.
	fmt.Println(position.Position, len(position.Instructions))
}

func ExampleClient_ClaimPositionFee() {
	ctx := context.Background()
	client := dammv2.NewClient(rpc.New(rpc.MainNetBeta_RPC))
	user := solana.MustPublicKeyFromBase58("YOUR_WALLET_ADDRESS")

	owned, err := client.FetchPositionsByOwner(ctx, user)
	if err != nil {
		log.Fatal(err)
	}
	positions, err := client.FetchPoolsOfPositions(ctx, owned)
	if err != nil {
		log.Fatal(err)
	}
	for _, position := range positions {
		fees := dammv2.UnclaimedFees(position.Pool.Data, position.Data)
		instructions, err := client.ClaimPositionFee(ctx, dammv2.ClaimPositionFeeParams{
			PositionParams: dammv2.PositionParams{
				Pool:       position.Pool,
				Position:   position.Position,
				NFTAccount: position.NFTAccount,
				Owner:      user,
			},
		})
		if err != nil {
			log.Fatal(err)
		}
		fmt.Println(fees.AmountA, fees.AmountB, len(instructions))
	}
}

func ExampleClient_CreateCustomPool() {
	ctx := context.Background()
	client := dammv2.NewClient(rpc.New(rpc.MainNetBeta_RPC))
	user := solana.MustPublicKeyFromBase58("YOUR_WALLET_ADDRESS")

	start, err := dammv2.QuoteNewPool(dammv2.QuoteNewPoolParams{
		AmountA: 1_000_000_000_000,
		AmountB: 5_000_000_000,
	})
	if err != nil {
		log.Fatal(err)
	}
	// From 50% to 1% over the first hour.
	baseFee, err := dammv2.TimeSchedulerBaseFee(dammv2.TimeSchedulerParams{
		Mode:           dammv2.BaseFeeModeTimeSchedulerExponential,
		StartingFeeBps: 5_000,
		EndingFeeBps:   100,
		NumberOfPeriod: 60,
		TotalDuration:  3_600,
	})
	if err != nil {
		log.Fatal(err)
	}
	positionNFT := solana.NewWallet().PrivateKey
	pool, err := client.CreateCustomPool(ctx, dammv2.CreateCustomPoolParams{
		NewPoolParams: dammv2.NewPoolParams{
			Creator:         user,
			PositionNFTMint: positionNFT.PublicKey(),
			TokenAMint:      solana.MustPublicKeyFromBase58("YOUR_TOKEN_MINT"),
			TokenBMint:      solana.WrappedSol,
			InitSqrtPrice:   start.InitSqrtPrice,
			LiquidityDelta:  start.LiquidityDelta,
		},
		PoolSettings: dammv2.PoolSettings{
			PoolFees:       dammv2.PoolFees{BaseFee: baseFee},
			CollectFeeMode: dammv2.CollectFeeModeOnlyB,
			ActivationType: dammv2.ActivationTypeTimestamp,
		},
	})
	if err != nil {
		log.Fatal(err)
	}
	// The transaction is signed by the user and positionNFT.
	fmt.Println(pool.Pool, pool.Position, len(pool.Instructions))
}

func ExamplePriceFromSqrtPrice() {
	sqrtPrice := new(big.Int).Lsh(big.NewInt(3), 63) // 1.5 as Q64.64
	fmt.Println(dammv2.PriceFromSqrtPrice(sqrtPrice, 9, 6).FloatString(2))
	// Output: 2250.00
}

func ExampleTimeSchedulerBaseFee() {
	fee, err := dammv2.TimeSchedulerBaseFee(dammv2.TimeSchedulerParams{
		Mode:           dammv2.BaseFeeModeTimeSchedulerLinear,
		StartingFeeBps: 5_000,
		EndingFeeBps:   100,
		NumberOfPeriod: 10,
		TotalDuration:  600,
	})
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(fee.CliffFeeNumerator, fee.PeriodFrequency, fee.ReductionFactor)
	// Output: 500000000 60 49000000
}
