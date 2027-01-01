package dammv2

import (
	"fmt"
	"math/big"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// LiquidityQuote is an amount of liquidity and the tokens that it moves.
type LiquidityQuote struct {
	LiquidityDelta *big.Int
	// AmountA and AmountB are what leaves the owner's token accounts in a
	// deposit, and what arrives in them in a withdrawal.
	AmountA, AmountB uint64
}

// QuoteDeposit computes the liquidity that amount of one of a pool's tokens is
// enough for, and how much of the other token has to go with it.
func QuoteDeposit(pool cpamm.Pool, mint solana.PublicKey, amount uint64, fees TransferFees) (LiquidityQuote, error) {
	inputIsA, err := isTokenA(pool, mint)
	if err != nil {
		return LiquidityQuote{}, err
	}
	curve, err := poolCurve(pool)
	if err != nil {
		return LiquidityQuote{}, err
	}
	fee, liquidityFrom := fees.TokenB, curve.liquidityFromB
	if inputIsA {
		fee, liquidityFrom = fees.TokenA, curve.liquidityFromA
	}
	deposited, err := fee.CalculatePostFeeAmount(amount)
	if err != nil {
		return LiquidityQuote{}, err
	}
	liquidity := liquidityFrom(deposited)
	if liquidity == nil {
		return LiquidityQuote{}, fmt.Errorf("%w: at its price the pool does not take %s", ErrInvalidParameter, mint)
	}
	return depositQuote(curve, liquidity, fees)
}

// QuoteDepositMax computes the most liquidity that two amounts are enough for.
func QuoteDepositMax(pool cpamm.Pool, maxAmountA, maxAmountB uint64, fees TransferFees) (LiquidityQuote, error) {
	curve, err := poolCurve(pool)
	if err != nil {
		return LiquidityQuote{}, err
	}
	liquidity, err := maxLiquidity(curve, maxAmountA, maxAmountB, fees)
	if err != nil {
		return LiquidityQuote{}, err
	}
	return depositQuote(curve, liquidity, fees)
}

// QuoteWithdraw computes the tokens that removing liquidity returns.
func QuoteWithdraw(pool cpamm.Pool, liquidityDelta *big.Int, fees TransferFees) (LiquidityQuote, error) {
	if liquidityDelta == nil || liquidityDelta.Sign() <= 0 {
		return LiquidityQuote{}, fmt.Errorf("%w: liquidity is not positive", ErrInvalidParameter)
	}
	curve, err := poolCurve(pool)
	if err != nil {
		return LiquidityQuote{}, err
	}
	amountA, err := toU64(curve.amountA(liquidityDelta, roundDown))
	if err != nil {
		return LiquidityQuote{}, err
	}
	amountB, err := toU64(curve.amountB(liquidityDelta, roundDown))
	if err != nil {
		return LiquidityQuote{}, err
	}
	if amountA == 0 && amountB == 0 {
		return LiquidityQuote{}, fmt.Errorf("%w: the liquidity is too small to return any tokens", ErrInvalidParameter)
	}
	quote := LiquidityQuote{LiquidityDelta: new(big.Int).Set(liquidityDelta)}
	if quote.AmountA, err = fees.TokenA.CalculatePostFeeAmount(amountA); err != nil {
		return LiquidityQuote{}, err
	}
	quote.AmountB, err = fees.TokenB.CalculatePostFeeAmount(amountB)
	return quote, err
}

// QuoteNewPoolParams are the parameters of [QuoteNewPool].
type QuoteNewPoolParams struct {
	CollectFeeMode CollectFeeMode
	// AmountA and AmountB are the tokens to start the pool with. AmountB may be
	// 0 when InitSqrtPrice is SqrtMinPrice.
	AmountA, AmountB uint64
	// SqrtMinPrice and SqrtMaxPrice default to the widest range. A compounding
	// pool does not use them.
	SqrtMinPrice, SqrtMaxPrice *big.Int
	// InitSqrtPrice defaults to the price at which both amounts are used in
	// full, if neither token has a transfer fee.
	InitSqrtPrice *big.Int
	TransferFees  TransferFees
}

// NewPoolQuote is the start of a pool.
type NewPoolQuote struct {
	LiquidityQuote
	InitSqrtPrice *big.Int
}

// QuoteNewPool computes the price and liquidity that a pool starts with.
func QuoteNewPool(params QuoteNewPoolParams) (NewPoolQuote, error) {
	sqrtMinPrice, sqrtMaxPrice := params.SqrtMinPrice, params.SqrtMaxPrice
	if sqrtMinPrice == nil {
		sqrtMinPrice = MinSqrtPrice()
	}
	if sqrtMaxPrice == nil {
		sqrtMaxPrice = MaxSqrtPrice()
	}
	isCompounding := params.CollectFeeMode == CollectFeeModeCompounding
	if !isCompounding && (sqrtMinPrice.Sign() <= 0 || sqrtMinPrice.Cmp(sqrtMaxPrice) >= 0) {
		return NewPoolQuote{}, fmt.Errorf("%w: the price range is empty", ErrInvalidParameter)
	}
	sqrtPrice := params.InitSqrtPrice
	if sqrtPrice == nil {
		if params.AmountA == 0 || params.AmountB == 0 {
			return NewPoolQuote{}, fmt.Errorf("%w: one amount does not set a price", ErrInvalidParameter)
		}
		if isCompounding {
			var err error
			if sqrtPrice, err = sqrtPriceOf(params.AmountA, params.AmountB); err != nil {
				return NewPoolQuote{}, err
			}
		} else {
			sqrtPrice = initSqrtPrice(params.AmountA, params.AmountB, sqrtMinPrice, sqrtMaxPrice)
		}
	}
	curve, err := newPoolCurve(params.CollectFeeMode, sqrtPrice, sqrtMinPrice, sqrtMaxPrice)
	if err != nil {
		return NewPoolQuote{}, err
	}
	liquidity, err := maxLiquidity(curve, params.AmountA, params.AmountB, params.TransferFees)
	if err != nil {
		return NewPoolQuote{}, err
	}
	if isCompounding && liquidity.Cmp(DeadLiquidity()) <= 0 {
		return NewPoolQuote{}, fmt.Errorf("%w: liquidity of %s is too small", ErrInvalidParameter, liquidity)
	}
	deposit, err := depositQuote(curve, liquidity, params.TransferFees)
	return NewPoolQuote{LiquidityQuote: deposit, InitSqrtPrice: sqrtPrice}, err
}

func maxLiquidity(curve depositCurve, maxAmountA, maxAmountB uint64, fees TransferFees) (*big.Int, error) {
	depositedA, err := fees.TokenA.CalculatePostFeeAmount(maxAmountA)
	if err != nil {
		return nil, err
	}
	depositedB, err := fees.TokenB.CalculatePostFeeAmount(maxAmountB)
	if err != nil {
		return nil, err
	}
	fromA, fromB := curve.liquidityFromA(depositedA), curve.liquidityFromB(depositedB)
	if fromB == nil || (fromA != nil && fromA.Cmp(fromB) < 0) {
		return fromA, nil
	}
	return fromB, nil
}

func depositQuote(curve depositCurve, liquidity *big.Int, fees TransferFees) (LiquidityQuote, error) {
	if liquidity.Sign() == 0 {
		return LiquidityQuote{}, fmt.Errorf("%w: the deposit is too small", ErrInvalidParameter)
	}
	amountA, err := toU64(curve.amountA(liquidity, roundUp))
	if err != nil {
		return LiquidityQuote{}, err
	}
	amountB, err := toU64(curve.amountB(liquidity, roundUp))
	if err != nil {
		return LiquidityQuote{}, err
	}
	quote := LiquidityQuote{LiquidityDelta: liquidity}
	if quote.AmountA, err = includeTransferFee(fees.TokenA, amountA); err != nil {
		return LiquidityQuote{}, err
	}
	quote.AmountB, err = includeTransferFee(fees.TokenB, amountB)
	return quote, err
}

// initSqrtPrice returns the price p at which a range from pa to pb takes both
// amounts in full. With y = B / A it is the positive root of
// p^2 + (y/pb - pa)p - y = 0.
func initSqrtPrice(amountA, amountB uint64, sqrtMinPrice, sqrtMaxPrice *big.Int) *big.Int {
	// Close numbers are subtracted, so the precision is far above the 128 bits
	// of the result.
	const precision = 512
	number := func(x *big.Int) *big.Float { return new(big.Float).SetPrec(precision).SetInt(x) }
	float := func() *big.Float { return new(big.Float).SetPrec(precision) }

	// In Q64.64, y is scaled by 2^128 and so is the constant term.
	y := float().Quo(number(new(big.Int).Lsh(bigU64(amountB), 128)), number(bigU64(amountA)))
	half := float().Sub(number(sqrtMinPrice), float().Quo(y, number(sqrtMaxPrice)))
	discriminant := float().Mul(half, half)
	discriminant.Add(discriminant, float().Mul(big.NewFloat(4), y))
	root := float().Add(half, float().Sqrt(discriminant))
	price, _ := root.Quo(root, big.NewFloat(2)).Int(nil)
	return price
}
