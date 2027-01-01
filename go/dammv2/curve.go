package dammv2

import (
	"fmt"
	"math/big"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// depositCurve converts between liquidity and the tokens behind it.
type depositCurve interface {
	amountA(liquidity *big.Int, r rounding) *big.Int
	amountB(liquidity *big.Int, r rounding) *big.Int
	// liquidityFromA returns the liquidity that an amount of token A is enough
	// for, or nil when the curve takes only token B at its price.
	liquidityFromA(amount uint64) *big.Int
	// liquidityFromB is liquidityFromA with the tokens swapped.
	liquidityFromB(amount uint64) *big.Int
}

// swapCurve is the depositCurve of a pool, which can also be traded against.
// Amounts are without trading fees.
type swapCurve interface {
	depositCurve
	swapIn(amountIn uint64, aToB bool) (amountOut, nextSqrtPrice *big.Int, err error)
	// swapInPartial is swapIn that stops at the end of the price range and
	// returns what it did not use.
	swapInPartial(amountIn uint64, aToB bool) (amountOut, nextSqrtPrice *big.Int, left uint64, err error)
	swapOut(amountOut uint64, aToB bool) (amountIn, nextSqrtPrice *big.Int, err error)
}

func poolCurve(pool cpamm.Pool) (swapCurve, error) {
	if CollectFeeMode(pool.CollectFeeMode) == CollectFeeModeCompounding {
		curve := compounding{
			tokenA:    bigU64(pool.TokenAAmount),
			tokenB:    bigU64(pool.TokenBAmount),
			liquidity: pool.Liquidity.BigInt(),
		}
		if curve.tokenA.Sign() == 0 || curve.tokenB.Sign() == 0 || curve.liquidity.Sign() == 0 {
			return nil, fmt.Errorf("%w: the pool is empty", ErrInsufficientLiquidity)
		}
		return curve, nil
	}
	curve := concentrated{
		sqrtPrice:    pool.SqrtPrice.BigInt(),
		sqrtMinPrice: pool.SqrtMinPrice.BigInt(),
		sqrtMaxPrice: pool.SqrtMaxPrice.BigInt(),
		liquidity:    pool.Liquidity.BigInt(),
	}
	return curve, curve.validate()
}

// newPoolCurve returns the curve that the first deposit into a pool goes by.
func newPoolCurve(mode CollectFeeMode, sqrtPrice, sqrtMinPrice, sqrtMaxPrice *big.Int) (depositCurve, error) {
	if mode == CollectFeeModeCompounding {
		if sqrtPrice.Cmp(MinSqrtPrice()) < 0 || sqrtPrice.Cmp(maxSqrtPrice) > 0 {
			return nil, ErrPriceRangeViolation
		}
		return newCompounding{sqrtPrice: sqrtPrice}, nil
	}
	curve := concentrated{sqrtPrice: sqrtPrice, sqrtMinPrice: sqrtMinPrice, sqrtMaxPrice: sqrtMaxPrice, liquidity: new(big.Int)}
	return curve, curve.validate()
}

// concentrated is the curve of a pool with a price range, in which the liquidity
// stays the same over the whole range.
type concentrated struct {
	sqrtPrice, sqrtMinPrice, sqrtMaxPrice *big.Int
	liquidity                             *big.Int
}

func (c concentrated) validate() error {
	if c.sqrtMinPrice.Sign() <= 0 || c.sqrtPrice.Cmp(c.sqrtMinPrice) < 0 || c.sqrtPrice.Cmp(c.sqrtMaxPrice) > 0 {
		return ErrPriceRangeViolation
	}
	return nil
}

// amountABetween returns L * (upper - lower) / (lower * upper).
func amountABetween(lower, upper, liquidity *big.Int, r rounding) *big.Int {
	return mulDiv(liquidity, new(big.Int).Sub(upper, lower), new(big.Int).Mul(lower, upper), r)
}

// amountBBetween returns L * (upper - lower) / 2^128.
func amountBBetween(lower, upper, liquidity *big.Int, r rounding) *big.Int {
	return mulDiv(liquidity, new(big.Int).Sub(upper, lower), twoPow128, r)
}

func (c concentrated) amountA(liquidity *big.Int, r rounding) *big.Int {
	return amountABetween(c.sqrtPrice, c.sqrtMaxPrice, liquidity, r)
}

func (c concentrated) amountB(liquidity *big.Int, r rounding) *big.Int {
	return amountBBetween(c.sqrtMinPrice, c.sqrtPrice, liquidity, r)
}

func (c concentrated) liquidityFromA(amount uint64) *big.Int {
	width := new(big.Int).Sub(c.sqrtMaxPrice, c.sqrtPrice)
	if width.Sign() == 0 {
		return nil
	}
	return mulDiv(bigU64(amount), new(big.Int).Mul(c.sqrtPrice, c.sqrtMaxPrice), width, roundDown)
}

func (c concentrated) liquidityFromB(amount uint64) *big.Int {
	width := new(big.Int).Sub(c.sqrtPrice, c.sqrtMinPrice)
	if width.Sign() == 0 {
		return nil
	}
	return div(new(big.Int).Lsh(bigU64(amount), 128), width, roundDown)
}

func (c concentrated) swapIn(amountIn uint64, aToB bool) (amountOut, nextSqrtPrice *big.Int, err error) {
	if c.liquidity.Sign() == 0 {
		return nil, nil, ErrInsufficientLiquidity
	}
	if aToB {
		// L * P / (L + in * P)
		denominator := new(big.Int).Mul(bigU64(amountIn), c.sqrtPrice)
		denominator.Add(denominator, c.liquidity)
		nextSqrtPrice = mulDiv(c.liquidity, c.sqrtPrice, denominator, roundUp)
		if nextSqrtPrice.Cmp(c.sqrtMinPrice) < 0 {
			return nil, nil, ErrPriceRangeViolation
		}
	} else {
		// P + in / L
		nextSqrtPrice = div(new(big.Int).Lsh(bigU64(amountIn), 128), c.liquidity, roundDown)
		nextSqrtPrice.Add(nextSqrtPrice, c.sqrtPrice)
		if nextSqrtPrice.Cmp(c.sqrtMaxPrice) > 0 {
			return nil, nil, ErrPriceRangeViolation
		}
	}
	return c.outputTo(nextSqrtPrice, aToB), nextSqrtPrice, nil
}

func (c concentrated) swapInPartial(amountIn uint64, aToB bool) (amountOut, nextSqrtPrice *big.Int, left uint64, err error) {
	maxIn := c.maxAmountIn(aToB)
	if bigU64(amountIn).Cmp(maxIn) < 0 {
		amountOut, nextSqrtPrice, err = c.swapIn(amountIn, aToB)
		return amountOut, nextSqrtPrice, 0, err
	}
	nextSqrtPrice = c.sqrtMaxPrice
	if aToB {
		nextSqrtPrice = c.sqrtMinPrice
	}
	return c.outputTo(nextSqrtPrice, aToB), nextSqrtPrice, amountIn - maxIn.Uint64(), nil
}

func (c concentrated) swapOut(amountOut uint64, aToB bool) (amountIn, nextSqrtPrice *big.Int, err error) {
	if c.liquidity.Sign() == 0 {
		return nil, nil, ErrInsufficientLiquidity
	}
	if aToB {
		// P - out / L
		nextSqrtPrice = div(new(big.Int).Lsh(bigU64(amountOut), 128), c.liquidity, roundUp)
		nextSqrtPrice.Sub(c.sqrtPrice, nextSqrtPrice)
		if nextSqrtPrice.Cmp(c.sqrtMinPrice) < 0 {
			return nil, nil, ErrPriceRangeViolation
		}
		return amountABetween(nextSqrtPrice, c.sqrtPrice, c.liquidity, roundUp), nextSqrtPrice, nil
	}
	// L * P / (L - out * P)
	denominator := new(big.Int).Mul(bigU64(amountOut), c.sqrtPrice)
	denominator.Sub(c.liquidity, denominator)
	if denominator.Sign() <= 0 {
		return nil, nil, ErrPriceRangeViolation
	}
	nextSqrtPrice = mulDiv(c.liquidity, c.sqrtPrice, denominator, roundUp)
	if nextSqrtPrice.Cmp(c.sqrtMaxPrice) > 0 {
		return nil, nil, ErrPriceRangeViolation
	}
	return amountBBetween(c.sqrtPrice, nextSqrtPrice, c.liquidity, roundUp), nextSqrtPrice, nil
}

// maxAmountIn returns the input that moves the price to the end of the range.
func (c concentrated) maxAmountIn(aToB bool) *big.Int {
	if aToB {
		return amountABetween(c.sqrtMinPrice, c.sqrtPrice, c.liquidity, roundUp)
	}
	return amountBBetween(c.sqrtPrice, c.sqrtMaxPrice, c.liquidity, roundUp)
}

func (c concentrated) outputTo(nextSqrtPrice *big.Int, aToB bool) *big.Int {
	if aToB {
		return amountBBetween(nextSqrtPrice, c.sqrtPrice, c.liquidity, roundDown)
	}
	return amountABetween(c.sqrtPrice, nextSqrtPrice, c.liquidity, roundDown)
}

// compounding is the constant-product curve of a pool that adds fees to its
// liquidity. Its price follows from the token amounts, fees included, so swaps
// return none.
type compounding struct {
	tokenA, tokenB, liquidity *big.Int
}

func (c compounding) amountA(liquidity *big.Int, r rounding) *big.Int {
	return mulDiv(liquidity, c.tokenA, c.liquidity, r)
}

func (c compounding) amountB(liquidity *big.Int, r rounding) *big.Int {
	return mulDiv(liquidity, c.tokenB, c.liquidity, r)
}

func (c compounding) liquidityFromA(amount uint64) *big.Int {
	return mulDiv(bigU64(amount), c.liquidity, c.tokenA, roundDown)
}

func (c compounding) liquidityFromB(amount uint64) *big.Int {
	return mulDiv(bigU64(amount), c.liquidity, c.tokenB, roundDown)
}

func (c compounding) swapIn(amountIn uint64, aToB bool) (amountOut, nextSqrtPrice *big.Int, err error) {
	reserveIn, reserveOut := c.reserves(aToB)
	in := bigU64(amountIn)
	return mulDiv(reserveOut, in, new(big.Int).Add(reserveIn, in), roundDown), nil, nil
}

func (c compounding) swapInPartial(amountIn uint64, aToB bool) (amountOut, nextSqrtPrice *big.Int, left uint64, err error) {
	amountOut, _, err = c.swapIn(amountIn, aToB)
	return amountOut, nil, 0, err
}

func (c compounding) swapOut(amountOut uint64, aToB bool) (amountIn, nextSqrtPrice *big.Int, err error) {
	reserveIn, reserveOut := c.reserves(aToB)
	out := bigU64(amountOut)
	rest := new(big.Int).Sub(reserveOut, out)
	if rest.Sign() <= 0 {
		return nil, nil, ErrInsufficientLiquidity
	}
	return mulDiv(reserveIn, out, rest, roundUp), nil, nil
}

func (c compounding) reserves(aToB bool) (in, out *big.Int) {
	if aToB {
		return c.tokenA, c.tokenB
	}
	return c.tokenB, c.tokenA
}

// newCompounding is the curve of a compounding pool before it has tokens. The
// program rounds both amounts of the first deposit up.
type newCompounding struct {
	sqrtPrice *big.Int
}

func (c newCompounding) amountA(liquidity *big.Int, _ rounding) *big.Int {
	return div(liquidity, c.sqrtPrice, roundUp)
}

func (c newCompounding) amountB(liquidity *big.Int, _ rounding) *big.Int {
	return mulDiv(liquidity, c.sqrtPrice, twoPow128, roundUp)
}

func (c newCompounding) liquidityFromA(amount uint64) *big.Int {
	return new(big.Int).Mul(bigU64(amount), c.sqrtPrice)
}

func (c newCompounding) liquidityFromB(amount uint64) *big.Int {
	return div(new(big.Int).Lsh(bigU64(amount), 128), c.sqrtPrice, roundDown)
}

// sqrtPriceOf returns sqrt(tokenB / tokenA) as Q64.64.
func sqrtPriceOf(tokenA, tokenB uint64) (*big.Int, error) {
	if tokenA == 0 {
		return nil, ErrInsufficientLiquidity
	}
	price := div(new(big.Int).Lsh(bigU64(tokenB), 128), bigU64(tokenA), roundDown)
	return price.Sqrt(price), nil
}
