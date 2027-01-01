package dammv2_test

import (
	"errors"
	"math"
	"testing"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

const (
	timeLinear      = dammv2.BaseFeeModeTimeSchedulerLinear
	timeExponential = dammv2.BaseFeeModeTimeSchedulerExponential
	capLinear       = dammv2.BaseFeeModeMarketCapSchedulerLinear
	capExponential  = dammv2.BaseFeeModeMarketCapSchedulerExponential
)

func TestFeeConversions(t *testing.T) {
	for _, test := range []struct {
		bps  float64
		want uint64
	}{{0, 0}, {0.5, 50_000}, {1, 100_000}, {12.345678, 1_234_567}, {25, 2_500_000}, {9900, 990_000_000}} {
		if got := dammv2.FeeBpsToNumerator(test.bps); got != test.want {
			t.Errorf("FeeBpsToNumerator(%g) = %d, want %d", test.bps, got, test.want)
		}
	}
	for _, test := range []struct {
		numerator uint64
		want      uint16
	}{{0, 0}, {99_999, 0}, {100_000, 1}, {2_500_000, 25}, {990_000_000, 9900}} {
		if got := dammv2.FeeNumeratorToBps(test.numerator); got != test.want {
			t.Errorf("FeeNumeratorToBps(%d) = %d, want %d", test.numerator, got, test.want)
		}
	}
}

func TestFixedBaseFee(t *testing.T) {
	got, err := dammv2.FixedBaseFee(100)
	if err != nil {
		t.Fatal(err)
	}
	if want := (dammv2.BaseFee{CliffFeeNumerator: 10_000_000}); got != want {
		t.Errorf("fee = %+v, want %+v", got, want)
	}
	for _, bps := range []float64{-1, 0, 0.5, 9901, 1e30, math.NaN(), math.Inf(1)} {
		if _, err := dammv2.FixedBaseFee(bps); !errors.Is(err, dammv2.ErrInvalidParameter) {
			t.Errorf("FixedBaseFee(%g): error = %v", bps, err)
		}
	}
}

func TestTimeSchedulerBaseFee(t *testing.T) {
	tests := []struct {
		name             string
		mode             dammv2.BaseFeeMode
		starting, ending float64
		periods          uint16
		duration         uint64
		want             dammv2.BaseFee
	}{
		{"same fees", timeExponential, 100, 100, 0, 0, dammv2.BaseFee{CliffFeeNumerator: 10_000_000}},
		{"linear", timeLinear, 5000, 100, 120, 7200,
			dammv2.BaseFee{Mode: timeLinear, CliffFeeNumerator: 500_000_000, NumberOfPeriod: 120, PeriodFrequency: 60, ReductionFactor: 4_083_333}},
		{"exponential", timeExponential, 5000, 100, 120, 7200,
			dammv2.BaseFee{Mode: timeExponential, CliffFeeNumerator: 500_000_000, NumberOfPeriod: 120, PeriodFrequency: 60, ReductionFactor: 320}},
		// The cube root of 1/8 is a round number, where the last place counts.
		{"exponential, round root", timeExponential, 800, 100, 3, 1000,
			dammv2.BaseFee{Mode: timeExponential, CliffFeeNumerator: 80_000_000, NumberOfPeriod: 3, PeriodFrequency: 333, ReductionFactor: 5000}},
		{"fractions of a bps", timeLinear, 33.33, 12.5, 7, 700,
			dammv2.BaseFee{Mode: timeLinear, CliffFeeNumerator: 3_333_000, NumberOfPeriod: 7, PeriodFrequency: 100, ReductionFactor: 297_571}},
		{"widest range", timeExponential, 9900, 1, 100, 100,
			dammv2.BaseFee{Mode: timeExponential, CliffFeeNumerator: 990_000_000, NumberOfPeriod: 100, PeriodFrequency: 1, ReductionFactor: 878}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, err := dammv2.TimeSchedulerBaseFee(dammv2.TimeSchedulerParams{
				Mode:           test.mode,
				StartingFeeBps: test.starting,
				EndingFeeBps:   test.ending,
				NumberOfPeriod: test.periods,
				TotalDuration:  test.duration,
			})
			if err != nil {
				t.Fatal(err)
			}
			if got != test.want {
				t.Errorf("fee = %+v, want %+v", got, test.want)
			}
		})
	}
}

func TestTimeSchedulerBaseFeeRefused(t *testing.T) {
	valid := dammv2.TimeSchedulerParams{StartingFeeBps: 5000, EndingFeeBps: 100, NumberOfPeriod: 10, TotalDuration: 600}
	tests := []struct {
		name   string
		change func(*dammv2.TimeSchedulerParams)
	}{
		{"market cap mode", func(p *dammv2.TimeSchedulerParams) { p.Mode = capLinear }},
		{"no periods", func(p *dammv2.TimeSchedulerParams) { p.NumberOfPeriod = 0 }},
		{"no duration", func(p *dammv2.TimeSchedulerParams) { p.TotalDuration = 0 }},
		{"duration below a point per period", func(p *dammv2.TimeSchedulerParams) { p.TotalDuration = 9 }},
		{"periods with one fee", func(p *dammv2.TimeSchedulerParams) { p.EndingFeeBps = 5000 }},
		{"ending over starting", func(p *dammv2.TimeSchedulerParams) { p.EndingFeeBps = 5001 }},
		{"starting over the highest", func(p *dammv2.TimeSchedulerParams) { p.StartingFeeBps = 9901 }},
		{"ending below the lowest", func(p *dammv2.TimeSchedulerParams) { p.EndingFeeBps = 0.5 }},
		{"ending 0, exponential, one period", func(p *dammv2.TimeSchedulerParams) {
			p.Mode, p.EndingFeeBps, p.NumberOfPeriod = timeExponential, 0, 1
		}},
		{"not a number", func(p *dammv2.TimeSchedulerParams) { p.StartingFeeBps = math.NaN() }},
		{"difference too small to step", func(p *dammv2.TimeSchedulerParams) { p.EndingFeeBps = 4999.99999 }},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			params := valid
			test.change(&params)
			if _, err := dammv2.TimeSchedulerBaseFee(params); !errors.Is(err, dammv2.ErrInvalidParameter) {
				t.Errorf("error = %v", err)
			}
		})
	}
}

func TestMarketCapSchedulerBaseFee(t *testing.T) {
	tests := []struct {
		name             string
		mode             dammv2.BaseFeeMode
		starting, ending float64
		periods          uint16
		multiple         float64
		expiration       uint32
		want             dammv2.BaseFee
	}{
		{"linear", capLinear, 5000, 100, 100, 1000, 86_400,
			dammv2.BaseFee{Mode: capLinear, CliffFeeNumerator: 500_000_000, NumberOfPeriod: 100, SqrtPriceStepBps: 3062, SchedulerExpirationDuration: 86_400, ReductionFactor: 4_900_000}},
		{"exponential", capExponential, 5000, 100, 100, 4, 86_400,
			dammv2.BaseFee{Mode: capExponential, CliffFeeNumerator: 500_000_000, NumberOfPeriod: 100, SqrtPriceStepBps: 100, SchedulerExpirationDuration: 86_400, ReductionFactor: 383}},
		{"exponential, round root", capExponential, 800, 100, 3, 10, 3600,
			dammv2.BaseFee{Mode: capExponential, CliffFeeNumerator: 80_000_000, NumberOfPeriod: 3, SqrtPriceStepBps: 7207, SchedulerExpirationDuration: 3600, ReductionFactor: 5000}},
		{"small multiple", capLinear, 100, 25, 5, 1.5, 60,
			dammv2.BaseFee{Mode: capLinear, CliffFeeNumerator: 10_000_000, NumberOfPeriod: 5, SqrtPriceStepBps: 449, SchedulerExpirationDuration: 60, ReductionFactor: 1_500_000}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, err := dammv2.MarketCapSchedulerBaseFee(dammv2.MarketCapSchedulerParams{
				Mode:                        test.mode,
				StartingFeeBps:              test.starting,
				EndingFeeBps:                test.ending,
				NumberOfPeriod:              test.periods,
				PriceMultiple:               test.multiple,
				SchedulerExpirationDuration: test.expiration,
			})
			if err != nil {
				t.Fatal(err)
			}
			if got != test.want {
				t.Errorf("fee = %+v, want %+v", got, test.want)
			}
		})
	}
}

func TestMarketCapSchedulerBaseFeeRefused(t *testing.T) {
	valid := dammv2.MarketCapSchedulerParams{
		Mode: capLinear, StartingFeeBps: 5000, EndingFeeBps: 100,
		NumberOfPeriod: 10, PriceMultiple: 4, SchedulerExpirationDuration: 600,
	}
	tests := []struct {
		name   string
		change func(*dammv2.MarketCapSchedulerParams)
	}{
		{"time mode", func(p *dammv2.MarketCapSchedulerParams) { p.Mode = timeLinear }},
		{"no periods", func(p *dammv2.MarketCapSchedulerParams) { p.NumberOfPeriod = 0 }},
		{"one fee", func(p *dammv2.MarketCapSchedulerParams) { p.EndingFeeBps = 5000 }},
		{"starting over the highest", func(p *dammv2.MarketCapSchedulerParams) { p.StartingFeeBps = 9901 }},
		{"multiple of 1", func(p *dammv2.MarketCapSchedulerParams) { p.PriceMultiple = 1 }},
		{"negative multiple", func(p *dammv2.MarketCapSchedulerParams) { p.PriceMultiple = -4 }},
		{"multiple too large", func(p *dammv2.MarketCapSchedulerParams) { p.PriceMultiple = 1e30 }},
		{"step below a bps", func(p *dammv2.MarketCapSchedulerParams) { p.PriceMultiple = 1.0001 }},
		{"no expiration", func(p *dammv2.MarketCapSchedulerParams) { p.SchedulerExpirationDuration = 0 }},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			params := valid
			test.change(&params)
			if _, err := dammv2.MarketCapSchedulerBaseFee(params); !errors.Is(err, dammv2.ErrInvalidParameter) {
				t.Errorf("error = %v", err)
			}
		})
	}
}

func TestNewDynamicFee(t *testing.T) {
	want := func(maxVolatility, control uint32) cpamm.DynamicFeeParameters {
		return cpamm.DynamicFeeParameters{
			BinStep:                  1,
			BinStepU128:              u128(1_844_674_407_370_955),
			FilterPeriod:             10,
			DecayPeriod:              120,
			ReductionFactor:          5000,
			MaxVolatilityAccumulator: maxVolatility,
			VariableFeeControl:       control,
		}
	}
	tests := []struct {
		baseFeeBps     float64
		maxPriceChange uint16
		want           cpamm.DynamicFeeParameters
	}{
		{1, 1500, want(14_460_000, 9)},
		{100, 0, want(14_460_000, 956)},
		{100, 1500, want(14_460_000, 956)},
		{400, 500, want(4_920_000, 33_049)},
		{25, 201, want(2_000_000, 12_499)},
		{9900, 1500, want(14_460_000, 94_695)},
		{33.33, 1000, want(9_760_000, 699)},
	}
	for _, test := range tests {
		got, err := dammv2.NewDynamicFee(test.baseFeeBps, test.maxPriceChange)
		if err != nil {
			t.Fatal(err)
		}
		if *got != test.want {
			t.Errorf("NewDynamicFee(%g, %d) = %+v, want %+v", test.baseFeeBps, test.maxPriceChange, *got, test.want)
		}
	}
	for _, test := range []struct {
		baseFeeBps     float64
		maxPriceChange uint16
	}{{100, 1501}, {0, 1500}, {0.5, 1500}, {10_001, 1500}, {100, 1}, {9900, 2}} {
		if got, err := dammv2.NewDynamicFee(test.baseFeeBps, test.maxPriceChange); !errors.Is(err, dammv2.ErrInvalidParameter) || got != nil {
			t.Errorf("NewDynamicFee(%g, %d) = %v, %v", test.baseFeeBps, test.maxPriceChange, got, err)
		}
	}
}
