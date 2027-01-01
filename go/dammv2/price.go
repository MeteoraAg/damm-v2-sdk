package dammv2

import (
	"fmt"
	"math/big"
)

var twoPow128 = new(big.Int).Lsh(bigOne, 128)

// PriceFromSqrtPrice returns the price of a whole token A in whole tokens B.
func PriceFromSqrtPrice(sqrtPrice *big.Int, decimalsA, decimalsB uint8) *big.Rat {
	price := rawPrice(sqrtPrice)
	return price.Mul(price, decimalScale(decimalsA, decimalsB))
}

// SqrtPriceFromPrice returns the Q64.64 square root of a price of a whole token
// A in whole tokens B, rounded down.
func SqrtPriceFromPrice(price *big.Rat, decimalsA, decimalsB uint8) (*big.Int, error) {
	if price == nil || price.Sign() <= 0 {
		return nil, fmt.Errorf("%w: price is not positive", ErrInvalidParameter)
	}
	raw := new(big.Rat).Quo(price, decimalScale(decimalsA, decimalsB))
	scaled := mulDiv(raw.Num(), twoPow128, raw.Denom(), roundDown)
	return scaled.Sqrt(scaled), nil
}

// PriceChange returns how far a swap moves a pool's price, in percent.
func PriceChange(nextSqrtPrice, sqrtPrice *big.Int) (float64, error) {
	if sqrtPrice.Sign() == 0 {
		return 0, fmt.Errorf("%w: sqrt price is 0", ErrInvalidParameter)
	}
	return deviationPercent(rawPrice(nextSqrtPrice), rawPrice(sqrtPrice)), nil
}

// priceImpact returns how far the price of a swap is from the pool's, in percent.
// Neither amount can be 0.
func priceImpact(amountIn, amountOut uint64, sqrtPrice *big.Int, aToB bool) float64 {
	tokenA, tokenB := amountIn, amountOut
	if !aToB {
		tokenA, tokenB = tokenB, tokenA
	}
	return deviationPercent(new(big.Rat).SetFrac(bigU64(tokenB), bigU64(tokenA)), rawPrice(sqrtPrice))
}

func deviationPercent(price, reference *big.Rat) float64 {
	deviation := new(big.Rat).Sub(price, reference)
	deviation.Quo(deviation.Abs(deviation), reference)
	percent, _ := deviation.Mul(deviation, big.NewRat(100, 1)).Float64()
	return percent
}

// rawPrice returns the price between the smallest units of the tokens.
func rawPrice(sqrtPrice *big.Int) *big.Rat {
	return new(big.Rat).SetFrac(new(big.Int).Mul(sqrtPrice, sqrtPrice), twoPow128)
}

// decimalScale returns 10^(decimalsA - decimalsB).
func decimalScale(decimalsA, decimalsB uint8) *big.Rat {
	powerOf10 := func(decimals uint8) *big.Int {
		return new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(decimals)), nil)
	}
	return new(big.Rat).SetFrac(powerOf10(decimalsA), powerOf10(decimalsB))
}
