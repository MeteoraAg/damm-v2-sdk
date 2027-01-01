//go:build integration

package dammv2_test

import (
	"errors"
	"math/big"
	"slices"
	"testing"
	"time"

	"github.com/gagliardetto/solana-go"
	associatedtokenaccount "github.com/gagliardetto/solana-go/programs/associated-token-account"
	"github.com/gagliardetto/solana-go/programs/token"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"
	"github.com/gagliardetto/solana-go/rpc"

	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func TestLiquidityMatchesQuotes(t *testing.T) {
	t.Parallel()
	collectFeeModes := map[string]dammv2.CollectFeeMode{
		"both tokens": dammv2.CollectFeeModeBothToken,
		"token B":     dammv2.CollectFeeModeOnlyB,
		"compounding": dammv2.CollectFeeModeCompounding,
	}
	transferFees := map[string]*token2022.TransferFee{
		"SPL tokens":          nil,
		"transfer fee tokens": {TransferFeeBasisPoints: 137, MaximumFee: 1_000_000_000},
	}
	for modeName, mode := range collectFeeModes {
		for feeName, fee := range transferFees {
			t.Run(modeName+", "+feeName, func(t *testing.T) {
				t.Parallel()
				creator, owner := newWallet(t), newWallet(t)
				mintA, mintB := createMint(t, creator, fee), createMint(t, creator, fee)
				pool, _ := createPool(t, creator, mintA, mintB, func(params *dammv2.CreateCustomPoolParams) {
					params.CollectFeeMode = mode
					if mode == dammv2.CollectFeeModeCompounding {
						params.PoolFees.CompoundingFeeBps = 5_000
					} else {
						params.SqrtMinPrice, params.SqrtMaxPrice = sqrtPriceRange()
					}
				})
				fund(t, creator, owner.PublicKey(), pool, 100_000_000_000)
				fees, err := client.FetchTransferFees(t.Context(), pool.Data)
				if err != nil {
					t.Fatal(err)
				}

				deposit, err := dammv2.QuoteDeposit(pool.Data, mintA, 10_000_000, fees)
				if err != nil {
					t.Fatal(err)
				}
				nft := solana.NewWallet().PrivateKey
				before := poolBalances(t, owner.PublicKey(), pool)
				created, err := client.CreatePositionAndAddLiquidity(dammv2.CreatePositionAndAddLiquidityParams{
					CreatePositionParams: dammv2.CreatePositionParams{
						Pool:            pool,
						Owner:           owner.PublicKey(),
						PositionNFTMint: nft.PublicKey(),
					},
					LiquidityDelta: deposit.LiquidityDelta,
					MaxAmountA:     deposit.AmountA,
					MaxAmountB:     deposit.AmountB,
				})
				if err != nil {
					t.Fatal(err)
				}
				send(t, owner, created.Instructions, nft)
				wantMoved(t, "first deposit", before, poolBalances(t, owner.PublicKey(), pool), deposit, -1)
				position := fetchPosition(t, created.Position)
				wantLiquidity(t, "unlocked", position.Data.UnlockedLiquidity.BigInt(), deposit.LiquidityDelta)
				params := positionParams(fetchPool(t, pool.Address), position, owner)

				deposit, err = dammv2.QuoteDepositMax(params.Pool.Data, 3_000_000, 7_000_000, fees)
				if err != nil {
					t.Fatal(err)
				}
				before = poolBalances(t, owner.PublicKey(), pool)
				add, err := client.AddLiquidity(dammv2.AddLiquidityParams{
					PositionParams: params,
					LiquidityDelta: deposit.LiquidityDelta,
					MaxAmountA:     deposit.AmountA,
					MaxAmountB:     deposit.AmountB,
				})
				if err != nil {
					t.Fatal(err)
				}
				send(t, owner, add)
				wantMoved(t, "second deposit", before, poolBalances(t, owner.PublicKey(), pool), deposit, -1)

				params = refreshed(t, params)
				half := new(big.Int).Rsh(params.Position.Data.UnlockedLiquidity.BigInt(), 1)
				withdrawal, err := dammv2.QuoteWithdraw(params.Pool.Data, half, fees)
				if err != nil {
					t.Fatal(err)
				}
				before = poolBalances(t, owner.PublicKey(), pool)
				remove, err := client.RemoveLiquidity(t.Context(), dammv2.RemoveLiquidityParams{
					RemoveAllLiquidityParams: dammv2.RemoveAllLiquidityParams{
						PositionParams: params,
						MinAmountA:     withdrawal.AmountA,
						MinAmountB:     withdrawal.AmountB,
					},
					LiquidityDelta: half,
				})
				if err != nil {
					t.Fatal(err)
				}
				send(t, owner, remove)
				wantMoved(t, "partial withdrawal", before, poolBalances(t, owner.PublicKey(), pool), withdrawal, 1)

				params = refreshed(t, params)
				withdrawal, err = dammv2.QuoteWithdraw(params.Pool.Data, params.Position.Data.UnlockedLiquidity.BigInt(), fees)
				if err != nil {
					t.Fatal(err)
				}
				before = poolBalances(t, owner.PublicKey(), pool)
				remove, err = client.RemoveAllLiquidity(t.Context(), dammv2.RemoveAllLiquidityParams{
					PositionParams: params,
					MinAmountA:     withdrawal.AmountA,
					MinAmountB:     withdrawal.AmountB,
				})
				if err != nil {
					t.Fatal(err)
				}
				send(t, owner, remove)
				wantMoved(t, "full withdrawal", before, poolBalances(t, owner.PublicKey(), pool), withdrawal, 1)

				params = refreshed(t, params)
				wantLiquidity(t, "left", dammv2.TotalLiquidity(params.Position.Data), new(big.Int))
				closing, err := client.ClosePosition(params)
				if err != nil {
					t.Fatal(err)
				}
				send(t, owner, closing)
				wantClosed(t, created.Position)
				wantClosed(t, created.NFTAccount)
				wantClosed(t, nft.PublicKey())
			})
		}
	}
}

func TestCreatePosition(t *testing.T) {
	t.Parallel()
	payer := newWallet(t)
	mintA, mintB := createMint(t, payer, nil), createMint(t, payer, nil)
	pool, _ := createPool(t, payer, mintA, mintB, nil)
	owner, nft := solana.NewWallet().PublicKey(), solana.NewWallet().PrivateKey
	created, err := client.CreatePosition(dammv2.CreatePositionParams{
		Pool:            pool,
		Owner:           owner,
		Payer:           payer.PublicKey(),
		PositionNFTMint: nft.PublicKey(),
	})
	if err != nil {
		t.Fatal(err)
	}
	send(t, payer, created.Instructions, nft)

	position := fetchPosition(t, created.Position)
	if position.Data.Pool != pool.Address || position.Data.NftMint != nft.PublicKey() {
		t.Errorf("position is in pool %s with mint %s", position.Data.Pool, position.Data.NftMint)
	}
	held, err := client.FetchPositionsByOwner(t.Context(), owner)
	if err != nil {
		t.Fatal(err)
	}
	if len(held) != 1 || held[0].Address != created.Position || held[0].NFTAccount != created.NFTAccount {
		t.Errorf("owner holds %+v", held)
	}
}

func TestLiquidityWithSOL(t *testing.T) {
	t.Parallel()
	for name, solIsA := range map[string]bool{"SOL is token A": true, "SOL is token B": false} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			owner := newWallet(t)
			mintA, mintB := solana.WrappedSol, createMint(t, owner, nil)
			if !solIsA {
				mintA, mintB = mintB, mintA
			}
			pool, position := createPool(t, owner, mintA, mintB, nil)
			params := positionParams(pool, position, owner)
			solAmount := func(quote dammv2.LiquidityQuote) uint64 {
				if solIsA {
					return quote.AmountA
				}
				return quote.AmountB
			}

			deposit, err := dammv2.QuoteDeposit(pool.Data, solana.WrappedSol, 250_000_000, dammv2.TransferFees{})
			if err != nil {
				t.Fatal(err)
			}
			before := solBalance(t, owner.PublicKey())
			add, err := client.AddLiquidity(dammv2.AddLiquidityParams{
				PositionParams: params,
				LiquidityDelta: deposit.LiquidityDelta,
				// More than needed, so that some is left to be unwrapped.
				MaxAmountA: deposit.AmountA * 2,
				MaxAmountB: deposit.AmountB * 2,
			})
			if err != nil {
				t.Fatal(err)
			}
			fee := transactionFee(t, send(t, owner, add))
			if paid := before - solBalance(t, owner.PublicKey()); paid != solAmount(deposit)+fee {
				t.Errorf("deposit took %d lamports, quoted %d and a fee of %d", paid, solAmount(deposit), fee)
			}
			wantNoWrappedSOL(t, owner.PublicKey())

			params = refreshed(t, params)
			withdrawal, err := dammv2.QuoteWithdraw(params.Pool.Data, deposit.LiquidityDelta, dammv2.TransferFees{})
			if err != nil {
				t.Fatal(err)
			}
			before = solBalance(t, owner.PublicKey())
			remove, err := client.RemoveLiquidity(t.Context(), dammv2.RemoveLiquidityParams{
				RemoveAllLiquidityParams: dammv2.RemoveAllLiquidityParams{PositionParams: params},
				LiquidityDelta:           deposit.LiquidityDelta,
			})
			if err != nil {
				t.Fatal(err)
			}
			fee = transactionFee(t, send(t, owner, remove))
			if got := solBalance(t, owner.PublicKey()) + fee - before; got != solAmount(withdrawal) {
				t.Errorf("withdrawal returned %d lamports, quoted %d", got, solAmount(withdrawal))
			}
			wantNoWrappedSOL(t, owner.PublicKey())

			params = refreshed(t, params)
			withdrawal, err = dammv2.QuoteWithdraw(params.Pool.Data, params.Position.Data.UnlockedLiquidity.BigInt(), dammv2.TransferFees{})
			if err != nil {
				t.Fatal(err)
			}
			receiver := solana.NewWallet().PublicKey()
			ownerBefore := poolBalances(t, owner.PublicKey(), pool, solana.WrappedSol)
			remove, err = client.RemoveAllLiquidity(t.Context(), dammv2.RemoveAllLiquidityParams{
				PositionParams: params,
				Receiver:       receiver,
			})
			if err != nil {
				t.Fatal(err)
			}
			send(t, owner, remove)
			wantMoved(t, "withdrawal to a receiver", [2]uint64{}, poolBalances(t, receiver, pool), withdrawal, 1)
			if after := poolBalances(t, owner.PublicKey(), pool, solana.WrappedSol); after != ownerBefore {
				t.Errorf("the owner's tokens went from %v to %v", ownerBefore, after)
			}
			wantNoWrappedSOL(t, owner.PublicKey())
		})
	}
}

func TestRemoveRefreshesVestings(t *testing.T) {
	t.Parallel()
	for name, inner := range map[string]bool{"vesting account": false, "in the position": true} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			owner := newWallet(t)
			mintA, mintB := createMint(t, owner, nil), createMint(t, owner, nil)
			pool, position := createPool(t, owner, mintA, mintB, nil)
			params := positionParams(pool, position, owner)
			liquidity := position.Data.UnlockedLiquidity.BigInt()

			var signers []solana.PrivateKey
			lockParams := dammv2.LockPositionParams{
				PositionParams:     params,
				PeriodFrequency:    1,
				LiquidityPerPeriod: liquidity,
				NumberOfPeriod:     1,
			}
			var vestings []solana.PublicKey
			if !inner {
				vesting := solana.NewWallet().PrivateKey
				signers = append(signers, vesting)
				lockParams.Vesting = vesting.PublicKey()
				vestings = []solana.PublicKey{vesting.PublicKey()}
			}
			lock, err := client.LockPosition(lockParams)
			if err != nil {
				t.Fatal(err)
			}
			send(t, owner, lock, signers...)
			time.Sleep(3 * time.Second)

			params = refreshed(t, params)
			withdrawal, err := dammv2.QuoteWithdraw(params.Pool.Data, liquidity, dammv2.TransferFees{})
			if err != nil {
				t.Fatal(err)
			}
			removal := dammv2.RemoveLiquidityParams{
				RemoveAllLiquidityParams: dammv2.RemoveAllLiquidityParams{PositionParams: params},
				LiquidityDelta:           liquidity,
			}
			remove, err := client.RemoveLiquidity(t.Context(), removal)
			if err != nil {
				t.Fatal(err)
			}
			// A removal releases the schedule in the position by itself, but
			// has to be given the vesting accounts.
			if !inner {
				if _, err := trySend(t, owner, remove); err == nil {
					t.Fatal("the locked liquidity was removed without a refresh")
				}
				removal.Vestings = vestings
				if remove, err = client.RemoveLiquidity(t.Context(), removal); err != nil {
					t.Fatal(err)
				}
			}
			before := poolBalances(t, owner.PublicKey(), pool)
			send(t, owner, remove)
			wantMoved(t, "withdrawal", before, poolBalances(t, owner.PublicKey(), pool), withdrawal, 1)
			wantLiquidity(t, "left", dammv2.TotalLiquidity(fetchPosition(t, position.Address).Data), new(big.Int))
		})
	}
}

// positionParams are the parameters of an owner who acts on its own position.
func positionParams(pool dammv2.Pool, position dammv2.Position, owner solana.PrivateKey) dammv2.PositionParams {
	return dammv2.PositionParams{Pool: pool, Position: position, Owner: owner.PublicKey()}
}

// refreshed reads the pool and position of params again.
func refreshed(t *testing.T, params dammv2.PositionParams) dammv2.PositionParams {
	t.Helper()
	params.Pool = fetchPool(t, params.Pool.Address)
	params.Position = fetchPosition(t, params.Position.Address)
	return params
}

// createPosition gives owner another position in a pool. It is empty when
// liquidity is nil.
func createPosition(t *testing.T, owner solana.PrivateKey, pool dammv2.Pool, liquidity *big.Int) dammv2.Position {
	t.Helper()
	nft := solana.NewWallet().PrivateKey
	params := dammv2.CreatePositionParams{Pool: pool, Owner: owner.PublicKey(), PositionNFTMint: nft.PublicKey()}
	created, err := client.CreatePosition(params)
	if liquidity != nil {
		created, err = client.CreatePositionAndAddLiquidity(dammv2.CreatePositionAndAddLiquidityParams{
			CreatePositionParams: params,
			LiquidityDelta:       liquidity,
			MaxAmountA:           10 * solana.LAMPORTS_PER_SOL,
			MaxAmountB:           10 * solana.LAMPORTS_PER_SOL,
		})
	}
	if err != nil {
		t.Fatal(err)
	}
	send(t, owner, created.Instructions, nft)
	return fetchPosition(t, created.Position)
}

// fund gives owner amount of both of a pool's SPL or Token-2022 tokens.
func fund(t *testing.T, from solana.PrivateKey, owner solana.PublicKey, pool dammv2.Pool, amount uint64) {
	t.Helper()
	var instructions []solana.Instruction
	for _, token := range []struct {
		mint    solana.PublicKey
		program solana.PublicKey
	}{
		{pool.Data.TokenAMint, programOf(pool.Data.TokenAFlag)},
		{pool.Data.TokenBMint, programOf(pool.Data.TokenBFlag)},
	} {
		instructions = append(instructions, transferTokens(t, from.PublicKey(), owner, token.mint, token.program, amount)...)
	}
	send(t, from, instructions)
}

func transferTokens(t *testing.T, from, to, mint, program solana.PublicKey, amount uint64) []solana.Instruction {
	t.Helper()
	source, _, err := solana.FindAssociatedTokenAddressWithProgram(from, mint, program)
	if err != nil {
		t.Fatal(err)
	}
	destination, _, err := solana.FindAssociatedTokenAddressWithProgram(to, mint, program)
	if err != nil {
		t.Fatal(err)
	}
	create := associatedtokenaccount.NewCreateIdempotentInstructionWithTokenProgram(from, to, mint, program).Build()
	transfer := token.NewTransferCheckedInstruction(amount, mintDecimals, source, mint, destination, from, nil).Build()
	return []solana.Instruction{create, withTokenProgram(t, transfer, program)}
}

// poolBalances returns what owner holds of a pool's tokens, leaving out those
// in skip.
func poolBalances(t *testing.T, owner solana.PublicKey, pool dammv2.Pool, skip ...solana.PublicKey) [2]uint64 {
	t.Helper()
	var balances [2]uint64
	for i, token := range []struct {
		mint    solana.PublicKey
		program solana.PublicKey
	}{
		{pool.Data.TokenAMint, programOf(pool.Data.TokenAFlag)},
		{pool.Data.TokenBMint, programOf(pool.Data.TokenBFlag)},
	} {
		if !slices.Contains(skip, token.mint) {
			balances[i] = tokenBalance(t, owner, token.mint, token.program)
		}
	}
	return balances
}

// wantMoved checks that balances changed by exactly the quoted amounts, in the
// direction of sign.
func wantMoved(t *testing.T, what string, before, after [2]uint64, quote dammv2.LiquidityQuote, sign int64) {
	t.Helper()
	got := [2]int64{int64(after[0]) - int64(before[0]), int64(after[1]) - int64(before[1])}
	want := [2]int64{sign * int64(quote.AmountA), sign * int64(quote.AmountB)}
	if got != want {
		t.Errorf("%s moved %v, quoted %v", what, got, want)
	}
}

func wantLiquidity(t *testing.T, what string, got, want *big.Int) {
	t.Helper()
	if got.Cmp(want) != 0 {
		t.Errorf("%s liquidity is %s, want %s", what, got, want)
	}
}

func wantClosed(t *testing.T, address solana.PublicKey) {
	t.Helper()
	_, err := validatorRPC.GetAccountInfoWithOpts(t.Context(), address, &rpc.GetAccountInfoOpts{Commitment: rpc.CommitmentConfirmed})
	if !errors.Is(err, rpc.ErrNotFound) {
		t.Errorf("account %s is not closed: %v", address, err)
	}
}

func wantNoWrappedSOL(t *testing.T, owner solana.PublicKey) {
	t.Helper()
	account, _, err := solana.FindAssociatedTokenAddress(owner, solana.WrappedSol)
	if err != nil {
		t.Fatal(err)
	}
	wantClosed(t, account)
}

func transactionFee(t *testing.T, signature solana.Signature) uint64 {
	t.Helper()
	transaction, err := validatorRPC.GetTransaction(t.Context(), signature, &rpc.GetTransactionOpts{
		Commitment: rpc.CommitmentConfirmed,
		Encoding:   solana.EncodingBase64,
	})
	if err != nil {
		t.Fatal(err)
	}
	return transaction.Meta.Fee
}
