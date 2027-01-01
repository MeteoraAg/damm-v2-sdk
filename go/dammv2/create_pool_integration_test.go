//go:build integration

package dammv2_test

import (
	"math/big"
	"testing"

	"github.com/gagliardetto/solana-go"
	associatedtokenaccount "github.com/gagliardetto/solana-go/programs/associated-token-account"
	"github.com/gagliardetto/solana-go/programs/system"
	"github.com/gagliardetto/solana-go/programs/token"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"
	"github.com/gagliardetto/solana-go/rpc"

	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

// newPoolParams quotes a pool that starts with amountA and amountB.
func newPoolParams(t *testing.T, creator, mintA, mintB solana.PublicKey, nft solana.PublicKey, quote dammv2.QuoteNewPoolParams) (dammv2.NewPoolParams, dammv2.NewPoolQuote) {
	t.Helper()
	start, err := dammv2.QuoteNewPool(quote)
	if err != nil {
		t.Fatal(err)
	}
	return dammv2.NewPoolParams{
		Creator:         creator,
		PositionNFTMint: nft,
		TokenAMint:      mintA,
		TokenBMint:      mintB,
		InitSqrtPrice:   start.InitSqrtPrice,
		LiquidityDelta:  start.LiquidityDelta,
	}, start
}

// checkNewPool compares a pool and its first position with the quote.
func checkNewPool(t *testing.T, creator solana.PublicKey, created dammv2.NewPool, quote dammv2.NewPoolQuote) dammv2.Pool {
	t.Helper()
	pool, position := fetchPool(t, created.Pool), fetchPosition(t, created.Position)
	if pool.Data.Creator != creator {
		t.Errorf("creator is %s, want %s", pool.Data.Creator, creator)
	}
	if got := pool.Data.SqrtPrice.BigInt(); got.Cmp(quote.InitSqrtPrice) != 0 {
		t.Errorf("sqrt price is %s, want %s", got, quote.InitSqrtPrice)
	}
	if got := pool.Data.Liquidity.BigInt(); got.Cmp(quote.LiquidityDelta) != 0 {
		t.Errorf("liquidity is %s, want %s", got, quote.LiquidityDelta)
	}
	if position.Data.Pool != created.Pool {
		t.Errorf("position is in pool %s, want %s", position.Data.Pool, created.Pool)
	}
	positions, err := client.FetchPositionsByOwner(t.Context(), creator)
	if err != nil {
		t.Fatal(err)
	}
	if len(positions) != 1 || positions[0].Address != created.Position {
		t.Errorf("creator owns positions %v, want only %s", positions, created.Position)
	}
	return pool
}

func TestCreatePool(t *testing.T) {
	t.Parallel()
	creator, nft := newWallet(t), solana.NewWallet().PrivateKey
	mintA, mintB := createMint(t, creator, nil), createMint(t, creator, nil)
	config, err := client.FetchConfig(t.Context(), staticConfig)
	if err != nil {
		t.Fatal(err)
	}
	minSqrtPrice, maxSqrtPrice := sqrtPriceRange()
	params, quote := newPoolParams(t, creator.PublicKey(), mintA, mintB, nft.PublicKey(), dammv2.QuoteNewPoolParams{
		AmountA: 3_000_000, AmountB: 5_000_000, SqrtMinPrice: minSqrtPrice, SqrtMaxPrice: maxSqrtPrice,
	})
	created, err := client.CreatePool(t.Context(), dammv2.CreatePoolParams{NewPoolParams: params, Config: config})
	if err != nil {
		t.Fatal(err)
	}
	send(t, creator, created.Instructions, nft)
	pool := checkNewPool(t, creator.PublicKey(), created, quote)
	if got := tokenBalance(t, creator.PublicKey(), mintA, solana.TokenProgramID); got != startingTokens-quote.AmountA {
		t.Errorf("token A balance is %d, want %d", got, startingTokens-quote.AmountA)
	}
	if got := tokenBalance(t, creator.PublicKey(), mintB, solana.TokenProgramID); got != startingTokens-quote.AmountB {
		t.Errorf("token B balance is %d, want %d", got, startingTokens-quote.AmountB)
	}
	fee, err := dammv2.PoolBaseFee(pool.Data)
	if err != nil {
		t.Fatal(err)
	}
	if want := (dammv2.BaseFee{CliffFeeNumerator: 10_000_000}); fee != want {
		t.Errorf("base fee is %+v, want %+v", fee, want)
	}
}

func TestCreateCustomPoolWithDynamicConfig(t *testing.T) {
	t.Parallel()
	creator, nft := newWallet(t), solana.NewWallet().PrivateKey
	mintA, mintB := createMint(t, creator, nil), createMint(t, creator, nil)
	config, err := client.FetchConfig(t.Context(), dynamicConfig)
	if err != nil {
		t.Fatal(err)
	}
	baseFee := dammv2.BaseFee{
		Mode:              dammv2.BaseFeeModeTimeSchedulerLinear,
		CliffFeeNumerator: 200_000_000,
		NumberOfPeriod:    10,
		PeriodFrequency:   60,
		ReductionFactor:   15_000_000,
	}
	params, quote := newPoolParams(t, creator.PublicKey(), mintA, mintB, nft.PublicKey(), dammv2.QuoteNewPoolParams{AmountA: 3_000_000, AmountB: 5_000_000})
	created, err := client.CreateCustomPoolWithDynamicConfig(t.Context(), dammv2.CreateCustomPoolWithDynamicConfigParams{
		NewPoolParams: params,
		PoolSettings:  dammv2.PoolSettings{PoolFees: dammv2.PoolFees{BaseFee: baseFee}, ActivationType: dammv2.ActivationTypeTimestamp},
		Config:        config,
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, creator, created.Instructions, nft, poolCreatorAuthority)
	pool := checkNewPool(t, creator.PublicKey(), created, quote)
	fee, err := dammv2.PoolBaseFee(pool.Data)
	if err != nil {
		t.Fatal(err)
	}
	if fee != baseFee {
		t.Errorf("base fee is %+v, want %+v", fee, baseFee)
	}
}

func TestCreateCustomPoolWithSOL(t *testing.T) {
	t.Parallel()
	creator, nft := newWallet(t), solana.NewWallet().PrivateKey
	mint := createMint(t, creator, nil)
	minSqrtPrice, maxSqrtPrice := sqrtPriceRange()
	params, quote := newPoolParams(t, creator.PublicKey(), mint, solana.WrappedSol, nft.PublicKey(), dammv2.QuoteNewPoolParams{
		// All of the first deposit is token A, and the program still moves one
		// lamport.
		AmountA: 1_000_000_000, InitSqrtPrice: minSqrtPrice, SqrtMinPrice: minSqrtPrice, SqrtMaxPrice: maxSqrtPrice,
	})
	if quote.AmountB != 0 {
		t.Fatalf("quote takes %d lamports, want 0", quote.AmountB)
	}
	params.LockLiquidity = true
	created, err := client.CreateCustomPool(t.Context(), dammv2.CreateCustomPoolParams{
		NewPoolParams: params,
		PoolSettings: dammv2.PoolSettings{
			SqrtMinPrice: minSqrtPrice,
			SqrtMaxPrice: maxSqrtPrice,
			PoolFees:     dammv2.PoolFees{BaseFee: dammv2.BaseFee{CliffFeeNumerator: 10_000_000}},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, creator, created.Instructions, nft)
	checkNewPool(t, creator.PublicKey(), created, quote)
	if got := fetchPosition(t, created.Position).Data.PermanentLockedLiquidity.BigInt(); got.Cmp(quote.LiquidityDelta) != 0 {
		t.Errorf("locked liquidity is %s, want %s", got, quote.LiquidityDelta)
	}
	wantNoWrappedSOL(t, creator.PublicKey())
}

func TestCreateLockedCompoundingPool(t *testing.T) {
	t.Parallel()
	creator, nft := newWallet(t), solana.NewWallet().PrivateKey
	mintA, mintB := createMint(t, creator, nil), createMint(t, creator, nil)
	params, quote := newPoolParams(t, creator.PublicKey(), mintA, mintB, nft.PublicKey(), dammv2.QuoteNewPoolParams{
		CollectFeeMode: dammv2.CollectFeeModeCompounding, AmountA: 3_000_000, AmountB: 5_000_000,
	})
	params.LockLiquidity = true
	created, err := client.CreateCustomPool(t.Context(), dammv2.CreateCustomPoolParams{
		NewPoolParams: params,
		PoolSettings: dammv2.PoolSettings{
			CollectFeeMode: dammv2.CollectFeeModeCompounding,
			PoolFees:       dammv2.PoolFees{BaseFee: dammv2.BaseFee{CliffFeeNumerator: 10_000_000}, CompoundingFeeBps: 5_000},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, creator, created.Instructions, nft)
	checkNewPool(t, creator.PublicKey(), created, quote)
	want := new(big.Int).Sub(quote.LiquidityDelta, dammv2.DeadLiquidity())
	if got := fetchPosition(t, created.Position).Data.PermanentLockedLiquidity.BigInt(); got.Cmp(want) != 0 {
		t.Errorf("locked liquidity is %s, want %s", got, want)
	}
}

// A mint with a permanent delegate is one that pools only take with a badge.
func TestCreatePoolWithTokenBadge(t *testing.T) {
	t.Parallel()
	creator, nft := newWallet(t), solana.NewWallet().PrivateKey
	createMintWithPermanentDelegate(t, creator, badgedMint)
	mintB := createMint(t, creator, nil)
	params, quote := newPoolParams(t, creator.PublicKey(), badgedMint.PublicKey(), mintB, nft.PublicKey(), dammv2.QuoteNewPoolParams{AmountA: 3_000_000, AmountB: 5_000_000})
	settings := dammv2.PoolSettings{PoolFees: dammv2.PoolFees{BaseFee: dammv2.BaseFee{CliffFeeNumerator: 10_000_000}}}
	created, err := client.CreateCustomPool(t.Context(), dammv2.CreateCustomPoolParams{NewPoolParams: params, PoolSettings: settings})
	if err != nil {
		t.Fatal(err)
	}
	send(t, creator, created.Instructions, nft)
	checkNewPool(t, creator.PublicKey(), created, quote)
}

func createMintWithPermanentDelegate(t *testing.T, owner, mint solana.PrivateKey) {
	t.Helper()
	const size = 166 + 4 + 32
	rent, err := validatorRPC.GetMinimumBalanceForRentExemption(t.Context(), size, rpc.CommitmentConfirmed)
	if err != nil {
		t.Fatal(err)
	}
	authority, address, program := owner.PublicKey(), mint.PublicKey(), solana.Token2022ProgramID
	account, _, err := solana.FindAssociatedTokenAddressWithProgram(authority, address, program)
	if err != nil {
		t.Fatal(err)
	}
	send(t, owner, []solana.Instruction{
		system.NewCreateAccountInstruction(rent, size, program, authority, address).Build(),
		token2022.NewInitializePermanentDelegateInstruction(authority, address).Build(),
		withTokenProgram(t, token.NewInitializeMint2Instruction(mintDecimals, authority, solana.PublicKey{}, address).Build(), program),
		associatedtokenaccount.NewCreateIdempotentInstructionWithTokenProgram(authority, authority, address, program).Build(),
		withTokenProgram(t, token.NewMintToInstruction(startingTokens, address, account, authority, nil).Build(), program),
	}, mint)
}
