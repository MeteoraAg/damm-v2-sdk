package dammv2

import (
	"fmt"
	"math"
	"math/big"
	"math/bits"

	bin "github.com/gagliardetto/binary"
)

type rounding uint8

const (
	roundDown rounding = iota
	roundUp
)

var (
	bigOne  = big.NewInt(1)
	oneQ64  = new(big.Int).Lsh(bigOne, 64)
	maxU64  = new(big.Int).SetUint64(math.MaxUint64)
	maxU128 = new(big.Int).Sub(new(big.Int).Lsh(bigOne, 128), bigOne)
)

// mulDiv returns x*y/denominator. The denominator must not be 0.
func mulDiv(x, y, denominator *big.Int, r rounding) *big.Int {
	return div(new(big.Int).Mul(x, y), denominator, r)
}

func div(numerator, denominator *big.Int, r rounding) *big.Int {
	quotient, remainder := new(big.Int).QuoRem(numerator, denominator, new(big.Int))
	if r == roundUp && remainder.Sign() != 0 {
		quotient.Add(quotient, bigOne)
	}
	return quotient
}

// mulDivU64 is mulDiv for amounts, and fails when the result is not one.
func mulDivU64(x, y, denominator uint64, r rounding) (uint64, error) {
	high, low := bits.Mul64(x, y)
	if high >= denominator {
		return 0, ErrMathOverflow
	}
	quotient, remainder := bits.Div64(high, low, denominator)
	if r == roundUp && remainder != 0 {
		return addU64(quotient, 1)
	}
	return quotient, nil
}

func addU64(x, y uint64) (uint64, error) {
	sum, carry := bits.Add64(x, y, 0)
	if carry != 0 {
		return 0, ErrMathOverflow
	}
	return sum, nil
}

func subU64(x, y uint64) (uint64, error) {
	if y > x {
		return 0, ErrMathOverflow
	}
	return x - y, nil
}

func bigU64(x uint64) *big.Int { return new(big.Int).SetUint64(x) }

func toU64(x *big.Int) (uint64, error) {
	if !x.IsUint64() {
		return 0, ErrMathOverflow
	}
	return x.Uint64(), nil
}

// toU128 converts a caller's or a computed value to the type that instructions
// take.
func toU128(name string, x *big.Int) (bin.Uint128, error) {
	if x == nil || x.Sign() < 0 || x.Cmp(maxU128) > 0 {
		return bin.Uint128{}, fmt.Errorf("%w: %s is not a u128", ErrInvalidParameter, name)
	}
	return bin.Uint128{
		Lo: new(big.Int).And(x, maxU64).Uint64(),
		Hi: new(big.Int).Rsh(x, 64).Uint64(),
	}, nil
}

func positiveU128(name string, x *big.Int) (bin.Uint128, error) {
	value, err := toU128(name, x)
	if err == nil && x.Sign() == 0 {
		err = fmt.Errorf("%w: %s is 0", ErrInvalidParameter, name)
	}
	return value, err
}

// powQ64 raises a Q64.64 number below 1 to a power.
func powQ64(base *big.Int, exponent uint64) *big.Int {
	result := new(big.Int).Set(oneQ64)
	square := new(big.Int).Set(base)
	for ; exponent > 0; exponent >>= 1 {
		if exponent&1 == 1 {
			result.Rsh(result.Mul(result, square), 64)
		}
		square.Rsh(square.Mul(square, square), 64)
	}
	return result
}
