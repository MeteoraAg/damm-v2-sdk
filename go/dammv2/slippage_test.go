package dammv2_test

import (
	"errors"
	"math"
	"testing"

	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func TestSlippage(t *testing.T) {
	tests := []struct {
		amount   uint64
		bps      uint16
		max, min uint64
	}{
		{1_000_000, 0, 1_000_000, 1_000_000},
		{1_000_000, 50, 1_005_000, 995_000},
		{999, 1, 999, 998},
		{1_000_000, 10_000, 2_000_000, 0},
	}
	for _, test := range tests {
		got, err := dammv2.MaxWithSlippage(test.amount, test.bps)
		if err != nil || got != test.max {
			t.Errorf("MaxWithSlippage(%d, %d) = %d, %v, want %d", test.amount, test.bps, got, err, test.max)
		}
		got, err = dammv2.MinWithSlippage(test.amount, test.bps)
		if err != nil || got != test.min {
			t.Errorf("MinWithSlippage(%d, %d) = %d, %v, want %d", test.amount, test.bps, got, err, test.min)
		}
	}
	if _, err := dammv2.MaxWithSlippage(math.MaxUint64, 1); !errors.Is(err, dammv2.ErrMathOverflow) {
		t.Errorf("overflow: error = %v", err)
	}
	if _, err := dammv2.MinWithSlippage(1, 10_001); !errors.Is(err, dammv2.ErrInvalidParameter) {
		t.Errorf("slippage over 100%%: error = %v", err)
	}
}
