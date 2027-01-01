package dammv2_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/big"
	"os"
	"testing"

	bin "github.com/gagliardetto/binary"
	"github.com/gagliardetto/solana-go"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

// quoteVectors are the quotes of the TypeScript SDK. testdata/quotes.ts writes
// them.
type quoteVectors struct {
	Pools []struct {
		Name         string
		Account      []byte
		TransferFees struct {
			BpsA, BpsB uint16
			MaxA       uint64 `json:",string"`
			MaxB       uint64 `json:",string"`
		}
		Swaps []struct {
			AToB         bool
			SwapMode     dammv2.SwapMode
			Amount       uint64 `json:",string"`
			CurrentPoint uint64 `json:",string"`
			HasReferral  bool
			Slippage     uint16
			Want         struct {
				Error                  bool
				AmountLeft             uint64 `json:",string"`
				IncludedFeeInputAmount uint64 `json:",string"`
				ExcludedFeeInputAmount uint64 `json:",string"`
				OutputAmount           uint64 `json:",string"`
				NextSqrtPrice          bigInt
				ClaimingFee            uint64 `json:",string"`
				CompoundingFee         uint64 `json:",string"`
				ProtocolFee            uint64 `json:",string"`
				ReferralFee            uint64 `json:",string"`
				Threshold              uint64 `json:",string"`
				PriceImpact            float64
			}
		}
		Deposits []struct {
			IsTokenA bool
			Amount   uint64 `json:",string"`
			Want     struct {
				Error          bool
				LiquidityDelta bigInt
				OutputAmount   uint64 `json:",string"`
			}
		}
		DepositMax struct {
			MaxAmountA     uint64 `json:",string"`
			MaxAmountB     uint64 `json:",string"`
			LiquidityDelta bigInt
		}
		Withdrawal struct {
			LiquidityDelta bigInt
			OutAmountA     uint64 `json:",string"`
			OutAmountB     uint64 `json:",string"`
		}
	}
	NewPools []struct {
		MinSqrtPrice   bigInt
		MaxSqrtPrice   bigInt
		TokenAAmount   uint64 `json:",string"`
		TokenBAmount   uint64 `json:",string"`
		InitSqrtPrice  bigInt
		LiquidityDelta bigInt
	}
}

// bigInt is a big.Int that JSON holds as a string.
type bigInt struct{ big.Int }

func (i *bigInt) UnmarshalJSON(data []byte) error {
	var text string
	if err := json.Unmarshal(data, &text); err != nil {
		return err
	}
	return i.UnmarshalText([]byte(text))
}

func readQuoteVectors(t *testing.T) quoteVectors {
	t.Helper()
	data, err := os.ReadFile("testdata/quotes.json")
	if err != nil {
		t.Fatal(err)
	}
	var vectors quoteVectors
	if err := json.Unmarshal(data, &vectors); err != nil {
		t.Fatal(err)
	}
	return vectors
}

func TestQuotesMatchTypeScript(t *testing.T) {
	for _, vector := range readQuoteVectors(t).Pools {
		t.Run(vector.Name, func(t *testing.T) {
			var pool cpamm.Pool
			if err := bin.NewBorshDecoder(vector.Account).Decode(&pool); err != nil {
				t.Fatal(err)
			}
			fees := dammv2.TransferFees{
				TokenA: token2022.TransferFee{TransferFeeBasisPoints: vector.TransferFees.BpsA, MaximumFee: vector.TransferFees.MaxA},
				TokenB: token2022.TransferFee{TransferFeeBasisPoints: vector.TransferFees.BpsB, MaximumFee: vector.TransferFees.MaxB},
			}
			mint := func(isTokenA bool) solana.PublicKey {
				if isTokenA {
					return pool.TokenAMint
				}
				return pool.TokenBMint
			}

			for _, swap := range vector.Swaps {
				label := fmt.Sprintf("swap mode %d of %d, aToB %t", swap.SwapMode, swap.Amount, swap.AToB)
				got, err := dammv2.QuoteSwap(dammv2.QuoteSwapParams{
					Pool:         pool,
					InputMint:    mint(swap.AToB),
					Mode:         swap.SwapMode,
					Amount:       swap.Amount,
					SlippageBps:  swap.Slippage,
					CurrentPoint: swap.CurrentPoint,
					TransferFees: fees,
					HasReferral:  swap.HasReferral,
				})
				if (err != nil) != swap.Want.Error {
					t.Errorf("%s: error %v, want error %t", label, err, swap.Want.Error)
				}
				if err != nil {
					continue
				}
				want := swap.Want
				result := got.Result
				if result.NextSqrtPrice.BigInt().Cmp(&want.NextSqrtPrice.Int) != 0 {
					t.Errorf("%s: next sqrt price %s, want %s", label, result.NextSqrtPrice, &want.NextSqrtPrice)
				}
				result.NextSqrtPrice = bin.Uint128{}
				if wantResult := (cpamm.SwapResult2{
					IncludedFeeInputAmount: want.IncludedFeeInputAmount,
					ExcludedFeeInputAmount: want.ExcludedFeeInputAmount,
					AmountLeft:             want.AmountLeft,
					OutputAmount:           want.OutputAmount,
					ClaimingFee:            want.ClaimingFee,
					ProtocolFee:            want.ProtocolFee,
					CompoundingFee:         want.CompoundingFee,
					ReferralFee:            want.ReferralFee,
				}); result != wantResult {
					t.Errorf("%s: result\n%+v, want\n%+v", label, result, wantResult)
				}
				if got.Threshold != want.Threshold {
					t.Errorf("%s: threshold %d, want %d", label, got.Threshold, want.Threshold)
				}
				if difference := math.Abs(got.PriceImpact - want.PriceImpact); difference > 1e-9*max(1, want.PriceImpact) {
					t.Errorf("%s: price impact %v, want %v", label, got.PriceImpact, want.PriceImpact)
				}
			}

			for _, deposit := range vector.Deposits {
				got, err := dammv2.QuoteDeposit(pool, mint(deposit.IsTokenA), deposit.Amount, fees)
				if (err != nil) != deposit.Want.Error {
					t.Errorf("deposit of %d: error %v, want error %t", deposit.Amount, err, deposit.Want.Error)
				}
				if err != nil {
					continue
				}
				input, output := got.AmountB, got.AmountA
				if deposit.IsTokenA {
					input, output = output, input
				}
				if got.LiquidityDelta.Cmp(&deposit.Want.LiquidityDelta.Int) != 0 || output != deposit.Want.OutputAmount {
					t.Errorf("deposit of %d: liquidity %s and %d of the other token, want %s and %d",
						deposit.Amount, got.LiquidityDelta, output, &deposit.Want.LiquidityDelta, deposit.Want.OutputAmount)
				}
				if input > deposit.Amount {
					t.Errorf("deposit of %d takes %d", deposit.Amount, input)
				}
			}

			both, err := dammv2.QuoteDepositMax(pool, vector.DepositMax.MaxAmountA, vector.DepositMax.MaxAmountB, fees)
			if err != nil {
				t.Fatal(err)
			}
			if both.LiquidityDelta.Cmp(&vector.DepositMax.LiquidityDelta.Int) != 0 {
				t.Errorf("deposit of both: liquidity %s, want %s", both.LiquidityDelta, &vector.DepositMax.LiquidityDelta)
			}
			if both.AmountA > vector.DepositMax.MaxAmountA || both.AmountB > vector.DepositMax.MaxAmountB {
				t.Errorf("deposit takes %d and %d, more than %d and %d", both.AmountA, both.AmountB, vector.DepositMax.MaxAmountA, vector.DepositMax.MaxAmountB)
			}

			withdrawal, err := dammv2.QuoteWithdraw(pool, &vector.Withdrawal.LiquidityDelta.Int, fees)
			if err != nil {
				t.Fatal(err)
			}
			if withdrawal.AmountA != vector.Withdrawal.OutAmountA || withdrawal.AmountB != vector.Withdrawal.OutAmountB {
				t.Errorf("withdrawal returns %d and %d, want %d and %d",
					withdrawal.AmountA, withdrawal.AmountB, vector.Withdrawal.OutAmountA, vector.Withdrawal.OutAmountB)
			}
		})
	}
}

func TestQuoteNewPoolMatchesTypeScript(t *testing.T) {
	for i, vector := range readQuoteVectors(t).NewPools {
		got, err := dammv2.QuoteNewPool(dammv2.QuoteNewPoolParams{
			AmountA:      vector.TokenAAmount,
			AmountB:      vector.TokenBAmount,
			SqrtMinPrice: &vector.MinSqrtPrice.Int,
			SqrtMaxPrice: &vector.MaxSqrtPrice.Int,
		})
		if err != nil {
			t.Fatalf("pool %d: %v", i, err)
		}
		if got.InitSqrtPrice.Cmp(&vector.InitSqrtPrice.Int) != 0 || got.LiquidityDelta.Cmp(&vector.LiquidityDelta.Int) != 0 {
			t.Errorf("pool %d: price %s and liquidity %s, want %s and %s",
				i, got.InitSqrtPrice, got.LiquidityDelta, &vector.InitSqrtPrice, &vector.LiquidityDelta)
		}
		if got.AmountA > vector.TokenAAmount || got.AmountB > vector.TokenBAmount {
			t.Errorf("pool %d takes %d and %d, more than %d and %d", i, got.AmountA, got.AmountB, vector.TokenAAmount, vector.TokenBAmount)
		}
	}
}

func TestQuoteNewCompoundingPoolUsesBothAmounts(t *testing.T) {
	for _, amounts := range [][2]uint64{{1_000_000_000, 1_000_000_000}, {5_000_000, 7_654_321_000}, {1 << 50, 12_345_678}} {
		got, err := dammv2.QuoteNewPool(dammv2.QuoteNewPoolParams{
			CollectFeeMode: dammv2.CollectFeeModeCompounding,
			AmountA:        amounts[0],
			AmountB:        amounts[1],
		})
		if err != nil {
			t.Fatal(err)
		}
		if got.AmountA != amounts[0] || got.AmountB != amounts[1] {
			t.Errorf("takes %d and %d, want %d and %d", got.AmountA, got.AmountB, amounts[0], amounts[1])
		}
	}
}

func TestQuoteNewCompoundingPoolTooSmall(t *testing.T) {
	_, err := dammv2.QuoteNewPool(dammv2.QuoteNewPoolParams{CollectFeeMode: dammv2.CollectFeeModeCompounding, AmountA: 1, AmountB: 77})
	if !errors.Is(err, dammv2.ErrInvalidParameter) {
		t.Errorf("error %v", err)
	}
}

func TestQuoteWithdrawTooSmall(t *testing.T) {
	var pool cpamm.Pool
	if err := bin.NewBorshDecoder(readQuoteVectors(t).Pools[0].Account).Decode(&pool); err != nil {
		t.Fatal(err)
	}
	if _, err := dammv2.QuoteWithdraw(pool, big.NewInt(1), dammv2.TransferFees{}); !errors.Is(err, dammv2.ErrInvalidParameter) {
		t.Errorf("error %v", err)
	}
}

// Of 7,327, a transfer fee of half leaves the pool 3,663. Sending 7,326 is enough
// for that.
func TestQuotePartialFillInput(t *testing.T) {
	var pool cpamm.Pool
	if err := bin.NewBorshDecoder(readQuoteVectors(t).Pools[0].Account).Decode(&pool); err != nil {
		t.Fatal(err)
	}
	fee := token2022.TransferFee{TransferFeeBasisPoints: 5_000, MaximumFee: math.MaxUint64}
	for mode, want := range map[dammv2.SwapMode]uint64{dammv2.SwapModeExactIn: 7_327, dammv2.SwapModePartialFill: 7_326} {
		quote, err := dammv2.QuoteSwap(dammv2.QuoteSwapParams{
			Pool: pool, InputMint: pool.TokenAMint, Mode: mode, Amount: 7_327, CurrentPoint: pool.ActivationPoint,
			TransferFees: dammv2.TransferFees{TokenA: fee},
		})
		if err != nil {
			t.Fatal(err)
		}
		if quote.AmountIn != want {
			t.Errorf("mode %d takes %d, want %d", mode, quote.AmountIn, want)
		}
	}
}

func TestQuoteSwapRejects(t *testing.T) {
	var pool cpamm.Pool
	if err := bin.NewBorshDecoder(readQuoteVectors(t).Pools[0].Account).Decode(&pool); err != nil {
		t.Fatal(err)
	}
	valid := dammv2.QuoteSwapParams{Pool: pool, InputMint: pool.TokenAMint, Amount: 1_000_000, CurrentPoint: pool.ActivationPoint}
	tests := []struct {
		name   string
		change func(*dammv2.QuoteSwapParams)
		want   error
	}{
		{"an amount of 0", func(p *dammv2.QuoteSwapParams) { p.Amount = 0 }, dammv2.ErrInvalidParameter},
		{"a mint of another pool", func(p *dammv2.QuoteSwapParams) { p.InputMint = solana.TokenProgramID }, dammv2.ErrInvalidParameter},
		{"an unknown mode", func(p *dammv2.QuoteSwapParams) { p.Mode = 3 }, dammv2.ErrInvalidParameter},
		{"slippage over 100%", func(p *dammv2.QuoteSwapParams) { p.SlippageBps = 10_001 }, dammv2.ErrInvalidParameter},
		{"a pool before activation", func(p *dammv2.QuoteSwapParams) { p.CurrentPoint-- }, dammv2.ErrSwapDisabled},
		{"a disabled pool", func(p *dammv2.QuoteSwapParams) { p.Pool.PoolStatus = 1 }, dammv2.ErrSwapDisabled},
		{"a pool without liquidity", func(p *dammv2.QuoteSwapParams) { p.Pool.Liquidity = bin.Uint128{} }, dammv2.ErrInsufficientLiquidity},
		{"a pool that was not read", func(p *dammv2.QuoteSwapParams) { p.Pool = cpamm.Pool{} }, dammv2.ErrInvalidParameter},
	}
	if _, err := dammv2.QuoteSwap(valid); err != nil {
		t.Fatal(err)
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			params := valid
			test.change(&params)
			if _, err := dammv2.QuoteSwap(params); !errors.Is(err, test.want) {
				t.Errorf("got %v, want %v", err, test.want)
			}
		})
	}
}
