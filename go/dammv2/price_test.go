package dammv2_test

import (
	"errors"
	"math"
	"math/big"
	"testing"

	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func bigNumber(t *testing.T, s string) *big.Int {
	t.Helper()
	n, ok := new(big.Int).SetString(s, 10)
	if !ok {
		t.Fatalf("%q is not a number", s)
	}
	return n
}

func TestPriceFromSqrtPrice(t *testing.T) {
	tests := []struct {
		sqrtPrice            string
		decimalsA, decimalsB uint8
		want                 float64
	}{
		{"18446744073709551616", 6, 6, 1},
		{"18446744073709551616", 9, 6, 1000},
		{"55340232221128654848", 6, 9, 0.009},
		{"4295048016", 6, 6, 5.4212146303e-20},
		{"79226673521066979257578248091", 9, 6, 1.844605071373595076e22},
		{"1234567890123456789", 6, 9, 4.4790974305113141527e-6},
	}
	for _, test := range tests {
		got, _ := dammv2.PriceFromSqrtPrice(bigNumber(t, test.sqrtPrice), test.decimalsA, test.decimalsB).Float64()
		if math.Abs(got-test.want) > test.want*1e-10 {
			t.Errorf("PriceFromSqrtPrice(%s, %d, %d) = %g, want %g",
				test.sqrtPrice, test.decimalsA, test.decimalsB, got, test.want)
		}
	}
}

func TestSqrtPriceFromPrice(t *testing.T) {
	// The results are exact. Where they have more than 20 digits, they differ in
	// the last ones from the TypeScript SDK, which rounds to that many.
	tests := []struct {
		price                string
		decimalsA, decimalsB uint8
		want                 string
	}{
		{"1", 6, 6, "18446744073709551616"},
		{"1", 9, 6, "583337266871351588"},
		{"0.5", 6, 9, "412481737123559485879"},
		{"150.25", 9, 6, "7150344441344836650"},
		{"0.000001234", 6, 6, "20491667593937738"},
		{"1000000", 6, 9, "583337266871351588485794"},
	}
	for _, test := range tests {
		price, ok := new(big.Rat).SetString(test.price)
		if !ok {
			t.Fatalf("%q is not a number", test.price)
		}
		got, err := dammv2.SqrtPriceFromPrice(price, test.decimalsA, test.decimalsB)
		if err != nil {
			t.Fatal(err)
		}
		if got.String() != test.want {
			t.Errorf("SqrtPriceFromPrice(%s, %d, %d) = %s, want %s",
				test.price, test.decimalsA, test.decimalsB, got, test.want)
		}
	}
	for _, price := range []*big.Rat{nil, new(big.Rat), big.NewRat(-1, 1)} {
		if _, err := dammv2.SqrtPriceFromPrice(price, 6, 6); !errors.Is(err, dammv2.ErrInvalidParameter) {
			t.Errorf("price %s: error = %v", price, err)
		}
	}
}

func TestPriceChange(t *testing.T) {
	tests := []struct {
		next, current string
		want          float64
	}{
		{"18446744073709551616", "18446744073709551616", 0},
		{"36893488147419103232", "18446744073709551616", 300},
		{"18446744073709551616", "36893488147419103232", 75},
		{"18631211514446647132", "18446744073709551616", 2.01},
		{"1234567890123456789", "987654321098765432", 56.24999715234377},
	}
	for _, test := range tests {
		got, err := dammv2.PriceChange(bigNumber(t, test.next), bigNumber(t, test.current))
		if err != nil {
			t.Fatal(err)
		}
		if math.Abs(got-test.want) > 1e-10 {
			t.Errorf("PriceChange(%s, %s) = %g, want %g", test.next, test.current, got, test.want)
		}
	}
	if _, err := dammv2.PriceChange(big.NewInt(1), new(big.Int)); !errors.Is(err, dammv2.ErrInvalidParameter) {
		t.Errorf("sqrt price 0: error = %v", err)
	}
}
