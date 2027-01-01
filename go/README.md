# DAMM v2 Go SDK

Go client for the Meteora DAMM v2 program, built on
[solana-go](https://github.com/gagliardetto/solana-go).

```bash
go get github.com/MeteoraAg/damm-v2-sdk/go@latest
```

It has two packages:

- `dammv2` is the client: account readers, instruction builders, quotes, and
  price, fee and vesting helpers.
- `cpamm` is generated from the program's IDL: account, event and error types,
  and a builder for each single instruction.

The function reference is on
[pkg.go.dev](https://pkg.go.dev/github.com/MeteoraAg/damm-v2-sdk/go/dammv2).

## Client

```go
import (
	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/rpc"

	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

rpcClient := rpc.New(rpc.MainNetBeta_RPC)
client := dammv2.NewClient(rpcClient)
```

Reads use the `confirmed` commitment. Pass
`dammv2.WithCommitment(rpc.CommitmentFinalized)` to change it.

Builders take accounts that were read before, such as the pool, and return
`[]solana.Instruction`. They create missing token accounts, wrap the SOL that is
paid, and close the wrapped SOL account at the end. SOL that the wallet holds
wrapped already is not counted, and is unwrapped too.

Nothing is sent, so add the instructions to a transaction, sign it and send it:

```go
func send(ctx context.Context, rpcClient *rpc.Client, wsClient *ws.Client, instructions []solana.Instruction, payer solana.PrivateKey, signers ...solana.PrivateKey) (solana.Signature, error) {
	latest, err := rpcClient.GetLatestBlockhash(ctx, rpc.CommitmentConfirmed)
	if err != nil {
		return solana.Signature{}, err
	}
	transaction, err := solana.NewTransaction(instructions, latest.Value.Blockhash, solana.TransactionPayer(payer.PublicKey()))
	if err != nil {
		return solana.Signature{}, err
	}
	signers = append(signers, payer)
	_, err = transaction.Sign(func(key solana.PublicKey) *solana.PrivateKey {
		for i := range signers {
			if signers[i].PublicKey() == key {
				return &signers[i]
			}
		}
		return nil
	})
	if err != nil {
		return solana.Signature{}, err
	}
	return sendandconfirm.SendAndConfirmTransactionWithBlockhashLifetime(ctx, rpcClient, wsClient, transaction,
		latest.Value.LastValidBlockHeight, rpc.CommitmentConfirmed,
		rpc.TransactionOpts{PreflightCommitment: rpc.CommitmentConfirmed})
}
```

`sendandconfirm` is
`github.com/gagliardetto/solana-go/rpc/sendAndConfirmTransaction`, and
`ws.Connect` opens the `wsClient`. The examples below use this `send`, and leave
out `if err != nil { return err }` after each call.

## Swap

```go
pool, err := client.FetchPool(ctx, poolAddress)
clock, err := client.FetchClock(ctx)
fees, err := client.FetchTransferFees(ctx, pool.Data)

quote, err := dammv2.QuoteSwap(dammv2.QuoteSwapParams{
	Pool:         pool.Data,
	InputMint:    pool.Data.TokenAMint,
	Mode:         dammv2.SwapModeExactIn,
	Amount:       1_000_000,
	SlippageBps:  50, // 0.5%
	CurrentPoint: dammv2.CurrentPoint(clock, dammv2.ActivationType(pool.Data.ActivationType)),
	TransferFees: fees,
})

instructions, err := client.Swap(dammv2.SwapParams{
	Pool:      pool,
	Owner:     user.PublicKey(),
	InputMint: pool.Data.TokenAMint,
	Mode:      dammv2.SwapModeExactIn,
	Amount:    1_000_000,
	Threshold: quote.Threshold,
})
signature, err := send(ctx, rpcClient, wsClient, instructions, user)
```

`SwapModeExactOut` swaps for an exact output, and `SwapModePartialFill` stops at
the end of the pool's price range.

## Open a position and add liquidity

```go
deposit, err := dammv2.QuoteDeposit(pool.Data, pool.Data.TokenAMint, 1_000_000_000, fees)
maxAmountA, err := dammv2.MaxWithSlippage(deposit.AmountA, 50)
maxAmountB, err := dammv2.MaxWithSlippage(deposit.AmountB, 50)

positionNFT := solana.NewWallet().PrivateKey
position, err := client.CreatePositionAndAddLiquidity(dammv2.CreatePositionAndAddLiquidityParams{
	CreatePositionParams: dammv2.CreatePositionParams{
		Pool:            pool,
		Owner:           user.PublicKey(),
		PositionNFTMint: positionNFT.PublicKey(),
	},
	LiquidityDelta: deposit.LiquidityDelta,
	MaxAmountA:     maxAmountA,
	MaxAmountB:     maxAmountB,
})
signature, err := send(ctx, rpcClient, wsClient, position.Instructions, user, positionNFT)
```

## Claim fees

```go
positions, err := client.FetchPositionsByOwner(ctx, user.PublicKey())
position := dammv2.FilterPositionsByPool(positions, pool.Address)[0]

instructions, err := client.ClaimPositionFee(ctx, dammv2.ClaimPositionFeeParams{
	PositionParams: dammv2.PositionParams{
		Pool:       pool,
		Position:   position.Position,
		NFTAccount: position.NFTAccount,
		Owner:      user.PublicKey(),
	},
})
signature, err := send(ctx, rpcClient, wsClient, instructions, user)
```

`dammv2.UnclaimedFees` and `dammv2.UnclaimedRewards` return what a position can
claim.

## Create a pool

```go
start, err := dammv2.QuoteNewPool(dammv2.QuoteNewPoolParams{
	AmountA: 1_000_000_000_000,
	AmountB: 5_000_000_000,
})
baseFee, err := dammv2.FixedBaseFee(25) // 0.25%

positionNFT := solana.NewWallet().PrivateKey
pool, err := client.CreateCustomPool(ctx, dammv2.CreateCustomPoolParams{
	NewPoolParams: dammv2.NewPoolParams{
		Creator:         user.PublicKey(),
		PositionNFTMint: positionNFT.PublicKey(),
		TokenAMint:      tokenMint,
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
signature, err := send(ctx, rpcClient, wsClient, pool.Instructions, user, positionNFT)
```

`TimeSchedulerBaseFee` and `MarketCapSchedulerBaseFee` return base fees that
drop, and `NewDynamicFee` returns a fee that follows volatility. `CreatePool`
takes all settings from a static config.

## Errors

Errors wrap `dammv2.ErrInvalidParameter`, `dammv2.ErrAccountNotFound` and the
others in the package, for `errors.Is`. The program's own errors are
`cpamm.CpammError`.

## Development

Run from the root of the repository:

```bash
pnpm generate:go                          # cpamm and the test vectors
cd go
go test ./...                             # offline, against the TypeScript SDK's quotes
go test -tags integration ./...           # also on a local validator
```

The integration tests need `solana-test-validator` 4.1.2 or later. They run the
program in `tests/fixtures`.
