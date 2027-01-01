package dammv2

import (
	"fmt"
	"math/big"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// QuoteSwapParams are the parameters of [QuoteSwap].
type QuoteSwapParams struct {
	Pool      cpamm.Pool
	InputMint solana.PublicKey
	Mode      SwapMode
	// Amount is the input of an exact-in or partial-fill swap, and the output of
	// an exact-out swap. Transfer fees are included.
	Amount uint64
	// SlippageBps is how much worse than the quote the swap may execute.
	SlippageBps uint16
	// CurrentPoint is the slot or time to quote at, from [CurrentPoint].
	CurrentPoint uint64
	// TransferFees come from [Client.FetchTransferFees].
	TransferFees TransferFees
	// HasReferral has to be set when the swap names a referral account.
	HasReferral bool
}

// SwapQuote is the expected result of a swap.
type SwapQuote struct {
	// AmountIn is what leaves the owner's token account.
	AmountIn uint64
	// AmountOut is what arrives in the owner's token account.
	AmountOut uint64
	// Threshold is the least output or, for an exact-out swap, the most input
	// within the slippage. It goes into [SwapParams].
	Threshold uint64
	// PriceImpact is how far the swap's price is from the pool's, in percent.
	PriceImpact float64
	// Result is what the pool will record: its amounts are without the transfer
	// fees.
	Result cpamm.SwapResult2
}

// QuoteSwap computes the result of a swap from the state of a pool.
func QuoteSwap(params QuoteSwapParams) (SwapQuote, error) {
	pool := params.Pool
	aToB, err := isTokenA(pool, params.InputMint)
	if err != nil {
		return SwapQuote{}, err
	}
	if params.Amount == 0 {
		return SwapQuote{}, fmt.Errorf("%w: swap amount is 0", ErrInvalidParameter)
	}
	if !IsSwapEnabled(pool, params.CurrentPoint) {
		return SwapQuote{}, ErrSwapDisabled
	}
	trade, err := newTrade(pool, aToB, params.CurrentPoint, params.HasReferral)
	if err != nil {
		return SwapQuote{}, err
	}
	inputFee, outputFee := params.TransferFees.TokenA, params.TransferFees.TokenB
	if !aToB {
		inputFee, outputFee = outputFee, inputFee
	}

	if params.Mode == SwapModeExactOut {
		poolOut, err := includeTransferFee(outputFee, params.Amount)
		if err != nil {
			return SwapQuote{}, err
		}
		result, err := trade.exactOut(poolOut)
		if err != nil {
			return SwapQuote{}, err
		}
		amountIn, err := includeTransferFee(inputFee, result.IncludedFeeInputAmount)
		if err != nil {
			return SwapQuote{}, err
		}
		threshold, err := MaxWithSlippage(amountIn, params.SlippageBps)
		if err != nil {
			return SwapQuote{}, err
		}
		return SwapQuote{
			AmountIn:    amountIn,
			AmountOut:   params.Amount,
			Threshold:   threshold,
			PriceImpact: priceImpact(amountIn, poolOut, pool.SqrtPrice.BigInt(), aToB),
			Result:      result,
		}, nil
	}

	poolIn, err := inputFee.CalculatePostFeeAmount(params.Amount)
	if err != nil {
		return SwapQuote{}, err
	}
	var result cpamm.SwapResult2
	switch params.Mode {
	case SwapModeExactIn:
		result, err = trade.exactIn(poolIn)
	case SwapModePartialFill:
		result, err = trade.partialFill(poolIn)
	default:
		err = fmt.Errorf("%w: unknown swap mode %d", ErrInvalidParameter, params.Mode)
	}
	if err != nil {
		return SwapQuote{}, err
	}
	amountIn := params.Amount
	// What a partial fill takes is rounded again, also when it uses everything.
	if params.Mode == SwapModePartialFill {
		if amountIn, err = includeTransferFee(inputFee, result.IncludedFeeInputAmount); err != nil {
			return SwapQuote{}, err
		}
	}
	amountOut, err := outputFee.CalculatePostFeeAmount(result.OutputAmount)
	if err != nil {
		return SwapQuote{}, err
	}
	if amountOut == 0 {
		return SwapQuote{}, fmt.Errorf("%w: %d is too small to get any output", ErrInvalidParameter, params.Amount)
	}
	threshold, err := MinWithSlippage(amountOut, params.SlippageBps)
	if err != nil {
		return SwapQuote{}, err
	}
	return SwapQuote{
		AmountIn:    amountIn,
		AmountOut:   amountOut,
		Threshold:   threshold,
		PriceImpact: priceImpact(result.IncludedFeeInputAmount, amountOut, pool.SqrtPrice.BigInt(), aToB),
		Result:      result,
	}, nil
}

// trade is a swap in one direction against a pool.
type trade struct {
	pool         cpamm.Pool
	curve        swapCurve
	aToB         bool
	feeNumerator uint64
	// feeOnInput is set when the fee is taken from the input. Fees are always in
	// token B, except when a pool collects them in both tokens.
	feeOnInput  bool
	hasReferral bool
}

func newTrade(pool cpamm.Pool, aToB bool, currentPoint uint64, hasReferral bool) (trade, error) {
	curve, err := poolCurve(pool)
	if err != nil {
		return trade{}, err
	}
	feeNumerator, err := TradingFeeNumerator(pool, currentPoint)
	if err != nil {
		return trade{}, err
	}
	return trade{
		pool:         pool,
		curve:        curve,
		aToB:         aToB,
		feeNumerator: feeNumerator,
		feeOnInput:   !aToB && CollectFeeMode(pool.CollectFeeMode) != CollectFeeModeBothToken,
		hasReferral:  hasReferral,
	}, nil
}

func (t trade) exactIn(amountIn uint64) (cpamm.SwapResult2, error) {
	swapped, inputFee := amountIn, uint64(0)
	if t.feeOnInput {
		var err error
		if swapped, inputFee, err = excludeFee(amountIn, t.feeNumerator); err != nil {
			return cpamm.SwapResult2{}, err
		}
	}
	output, nextSqrtPrice, err := t.curve.swapIn(swapped, t.aToB)
	if err != nil {
		return cpamm.SwapResult2{}, err
	}
	return t.settleInput(amountIn, swapped, 0, output, nextSqrtPrice, inputFee)
}

func (t trade) partialFill(amountIn uint64) (cpamm.SwapResult2, error) {
	swapped, inputFee := amountIn, uint64(0)
	var err error
	if t.feeOnInput {
		if swapped, inputFee, err = excludeFee(amountIn, t.feeNumerator); err != nil {
			return cpamm.SwapResult2{}, err
		}
	}
	output, nextSqrtPrice, left, err := t.curve.swapInPartial(swapped, t.aToB)
	if err != nil {
		return cpamm.SwapResult2{}, err
	}
	if left > 0 {
		swapped -= left
		amountIn = swapped
		if t.feeOnInput {
			if amountIn, inputFee, err = includeFee(swapped, t.feeNumerator); err != nil {
				return cpamm.SwapResult2{}, err
			}
		}
	}
	return t.settleInput(amountIn, swapped, left, output, nextSqrtPrice, inputFee)
}

// settleInput takes the fee from the output, unless it was taken from the input,
// and completes the result of a swap by input.
func (t trade) settleInput(amountIn, swapped, left uint64, output, nextSqrtPrice *big.Int, inputFee uint64) (cpamm.SwapResult2, error) {
	grossOut, err := toU64(output)
	if err != nil {
		return cpamm.SwapResult2{}, err
	}
	amountOut, fee := grossOut, inputFee
	if !t.feeOnInput {
		if amountOut, fee, err = excludeFee(grossOut, t.feeNumerator); err != nil {
			return cpamm.SwapResult2{}, err
		}
	}
	return t.result(cpamm.SwapResult2{
		IncludedFeeInputAmount: amountIn,
		ExcludedFeeInputAmount: swapped,
		AmountLeft:             left,
		OutputAmount:           amountOut,
	}, grossOut, nextSqrtPrice, fee)
}

func (t trade) exactOut(amountOut uint64) (cpamm.SwapResult2, error) {
	grossOut, fee := amountOut, uint64(0)
	var err error
	if !t.feeOnInput {
		if grossOut, fee, err = includeFee(amountOut, t.feeNumerator); err != nil {
			return cpamm.SwapResult2{}, err
		}
	}
	input, nextSqrtPrice, err := t.curve.swapOut(grossOut, t.aToB)
	if err != nil {
		return cpamm.SwapResult2{}, err
	}
	swapped, err := toU64(input)
	if err != nil {
		return cpamm.SwapResult2{}, err
	}
	amountIn := swapped
	if t.feeOnInput {
		if amountIn, fee, err = includeFee(swapped, t.feeNumerator); err != nil {
			return cpamm.SwapResult2{}, err
		}
	}
	return t.result(cpamm.SwapResult2{
		IncludedFeeInputAmount: amountIn,
		ExcludedFeeInputAmount: swapped,
		OutputAmount:           amountOut,
	}, grossOut, nextSqrtPrice, fee)
}

// result adds the split of the fee and the price after the swap.
func (t trade) result(result cpamm.SwapResult2, grossOut uint64, nextSqrtPrice *big.Int, fee uint64) (cpamm.SwapResult2, error) {
	split, err := splitFee(t.pool.PoolFees, fee, t.hasReferral)
	if err != nil {
		return cpamm.SwapResult2{}, err
	}
	result.ClaimingFee = split.claiming
	result.CompoundingFee = split.compounding
	result.ProtocolFee = split.protocol
	result.ReferralFee = split.referral

	if CollectFeeMode(t.pool.CollectFeeMode) == CollectFeeModeCompounding {
		if nextSqrtPrice, err = t.compoundedSqrtPrice(result.ExcludedFeeInputAmount, grossOut, split.compounding); err != nil {
			return cpamm.SwapResult2{}, err
		}
	}
	result.NextSqrtPrice, err = toU128("next sqrt price", nextSqrtPrice)
	return result, err
}

// compoundedSqrtPrice returns a compounding pool's price after a swap, which
// leaves the compounding fee in the pool as token B.
func (t trade) compoundedSqrtPrice(in, out, compoundingFee uint64) (*big.Int, error) {
	reserveIn, reserveOut := t.pool.TokenAAmount, t.pool.TokenBAmount
	if !t.aToB {
		reserveIn, reserveOut = reserveOut, reserveIn
	}
	reserveIn, err := addU64(reserveIn, in)
	if err != nil {
		return nil, err
	}
	if reserveOut, err = subU64(reserveOut, out); err != nil {
		return nil, err
	}
	tokenA, tokenB := reserveIn, reserveOut
	if !t.aToB {
		tokenA, tokenB = tokenB, tokenA
	}
	if tokenB, err = addU64(tokenB, compoundingFee); err != nil {
		return nil, err
	}
	return sqrtPriceOf(tokenA, tokenB)
}
