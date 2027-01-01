package dammv2

import (
	"fmt"
	"math"
	"math/big"
	"sort"

	bin "github.com/gagliardetto/binary"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

const (
	dynamicFeeFilterPeriod    = 10
	dynamicFeeDecayPeriod     = 120
	dynamicFeeReductionFactor = 5_000
	// maxPriceChangeBps is both the default and the highest price change that a
	// dynamic fee is sized for.
	maxPriceChangeBps = 1_500
)

// FeeBpsToNumerator returns a fee in basis points as a numerator over
// [FeeDenominator]. It can be a fraction of a basis point, but not negative.
func FeeBpsToNumerator(feeBps float64) uint64 {
	return uint64(math.Round(feeBps*FeeDenominator)) / BasisPointMax
}

// FeeNumeratorToBps returns a fee numerator in whole basis points, rounded
// down.
func FeeNumeratorToBps(numerator uint64) uint16 {
	return uint16(numerator / (FeeDenominator / BasisPointMax))
}

// FixedBaseFee returns a base fee that stays the same.
func FixedBaseFee(feeBps float64) (BaseFee, error) {
	numerator, err := newFeeNumerator(feeBps)
	if err != nil {
		return BaseFee{}, err
	}
	fee := BaseFee{Mode: BaseFeeModeTimeSchedulerLinear, CliffFeeNumerator: numerator}
	return fee, fee.validate()
}

// TimeSchedulerParams describe a base fee that drops over time.
type TimeSchedulerParams struct {
	// Mode is the linear or the exponential time scheduler.
	Mode                         BaseFeeMode
	StartingFeeBps, EndingFeeBps float64
	NumberOfPeriod               uint16
	// TotalDuration is in slots or seconds, by the pool's activation type.
	TotalDuration uint64
}

// TimeSchedulerBaseFee returns a base fee that drops from the starting to the
// ending fee after activation. With equal fees, and no periods or duration, it
// is a fixed fee.
func TimeSchedulerBaseFee(params TimeSchedulerParams) (BaseFee, error) {
	if params.Mode != BaseFeeModeTimeSchedulerLinear && params.Mode != BaseFeeModeTimeSchedulerExponential {
		return BaseFee{}, fmt.Errorf("%w: base fee mode %d is not a time scheduler", ErrInvalidParameter, params.Mode)
	}
	if params.StartingFeeBps == params.EndingFeeBps {
		if params.NumberOfPeriod != 0 || params.TotalDuration != 0 {
			return BaseFee{}, fmt.Errorf("%w: a fee that does not move has no periods or duration", ErrInvalidParameter)
		}
		return FixedBaseFee(params.StartingFeeBps)
	}
	if params.NumberOfPeriod == 0 {
		return BaseFee{}, fmt.Errorf("%w: number of periods is 0", ErrInvalidParameter)
	}
	starting, ending, err := feeRange(params.StartingFeeBps, params.EndingFeeBps)
	if err != nil {
		return BaseFee{}, err
	}
	fee := BaseFee{
		Mode:              params.Mode,
		CliffFeeNumerator: starting,
		NumberOfPeriod:    params.NumberOfPeriod,
		PeriodFrequency:   params.TotalDuration / uint64(params.NumberOfPeriod),
	}
	fee.ReductionFactor = fee.reductionTo(ending)
	return fee, fee.validate()
}

// MarketCapSchedulerParams describe a base fee that drops as the price rises.
type MarketCapSchedulerParams struct {
	// Mode is the linear or the exponential market cap scheduler.
	Mode                         BaseFeeMode
	StartingFeeBps, EndingFeeBps float64
	NumberOfPeriod               uint16
	// PriceMultiple is the price, as a multiple of the initial price, at which
	// the fee reaches the ending fee.
	PriceMultiple float64
	// SchedulerExpirationDuration is how long after activation, in slots or
	// seconds, the fee drops to the ending fee whatever the price is.
	SchedulerExpirationDuration uint32
}

// MarketCapSchedulerBaseFee returns a base fee that drops from the starting to
// the ending fee as the price rises.
func MarketCapSchedulerBaseFee(params MarketCapSchedulerParams) (BaseFee, error) {
	if params.Mode != BaseFeeModeMarketCapSchedulerLinear && params.Mode != BaseFeeModeMarketCapSchedulerExponential {
		return BaseFee{}, fmt.Errorf("%w: base fee mode %d is not a market cap scheduler", ErrInvalidParameter, params.Mode)
	}
	if params.NumberOfPeriod == 0 {
		return BaseFee{}, fmt.Errorf("%w: number of periods is 0", ErrInvalidParameter)
	}
	if params.StartingFeeBps == params.EndingFeeBps {
		return BaseFee{}, fmt.Errorf("%w: the starting fee of a market cap scheduler is above its ending fee", ErrInvalidParameter)
	}
	starting, ending, err := feeRange(params.StartingFeeBps, params.EndingFeeBps)
	if err != nil {
		return BaseFee{}, err
	}
	// A period is a step in sqrt price.
	step := math.Floor((math.Sqrt(params.PriceMultiple) - 1) * BasisPointMax / float64(params.NumberOfPeriod))
	if !(step >= 1 && step <= math.MaxUint32) {
		return BaseFee{}, fmt.Errorf("%w: price multiple %g does not make %d price steps",
			ErrInvalidParameter, params.PriceMultiple, params.NumberOfPeriod)
	}
	fee := BaseFee{
		Mode:                        params.Mode,
		CliffFeeNumerator:           starting,
		NumberOfPeriod:              params.NumberOfPeriod,
		SqrtPriceStepBps:            uint32(step),
		SchedulerExpirationDuration: params.SchedulerExpirationDuration,
	}
	fee.ReductionFactor = fee.reductionTo(ending)
	return fee, fee.validate()
}

func newFeeNumerator(feeBps float64) (uint64, error) {
	if !(feeBps >= 0 && feeBps <= BasisPointMax) {
		return 0, fmt.Errorf("%w: fee of %g bps", ErrInvalidParameter, feeBps)
	}
	return FeeBpsToNumerator(feeBps), nil
}

func feeRange(startingBps, endingBps float64) (starting, ending uint64, err error) {
	if starting, err = newFeeNumerator(startingBps); err != nil {
		return 0, 0, err
	}
	if ending, err = newFeeNumerator(endingBps); err != nil {
		return 0, 0, err
	}
	if ending < MinFeeNumerator {
		return 0, 0, fmt.Errorf("%w: ending fee of %g bps is too low", ErrInvalidParameter, endingBps)
	}
	if ending > starting {
		return 0, 0, fmt.Errorf("%w: ending fee of %g bps is over the starting fee of %g bps",
			ErrInvalidParameter, endingBps, startingBps)
	}
	return starting, ending, nil
}

// reductionTo returns the largest step per period with which the schedule does
// not end below ending.
func (f BaseFee) reductionTo(ending uint64) uint64 {
	if f.Mode == BaseFeeModeTimeSchedulerLinear || f.Mode == BaseFeeModeMarketCapSchedulerLinear {
		return (f.CliffFeeNumerator - ending) / uint64(f.NumberOfPeriod)
	}
	tooLarge := sort.Search(BasisPointMax, func(reduction int) bool {
		f.ReductionFactor = uint64(reduction)
		lowest, err := f.MinNumerator()
		return err != nil || lowest < ending
	})
	return uint64(tooLarge - 1)
}

// NewDynamicFee returns a dynamic fee that adds at most 20% of the base fee
// when the price moves by maxPriceChange basis points. A maxPriceChange of 0
// means 1500, which is also the highest.
func NewDynamicFee(baseFeeBps float64, maxPriceChange uint16) (*cpamm.DynamicFeeParameters, error) {
	if maxPriceChange == 0 {
		maxPriceChange = maxPriceChangeBps
	}
	if maxPriceChange > maxPriceChangeBps {
		return nil, fmt.Errorf("%w: price change of %d bps is over %d", ErrInvalidParameter, maxPriceChange, maxPriceChangeBps)
	}
	baseFee, err := newFeeNumerator(baseFeeBps)
	if err != nil {
		return nil, err
	}
	if baseFee < MinFeeNumerator {
		return nil, fmt.Errorf("%w: base fee of %g bps is too low for a dynamic fee", ErrInvalidParameter, baseFeeBps)
	}
	sqrtRatio, err := SqrtPriceFromPrice(big.NewRat(BasisPointMax+int64(maxPriceChange), BasisPointMax), 0, 0)
	if err != nil {
		return nil, err
	}
	// The price moves both ways, so the volatility covers twice the bins.
	bins := 2 * new(big.Int).Quo(sqrtRatio.Sub(sqrtRatio, oneQ64), big.NewInt(dynamicFeeBinStepQ64)).Uint64()
	if bins == 0 {
		return nil, fmt.Errorf("%w: price change of %d bps is less than a bin", ErrInvalidParameter, maxPriceChange)
	}
	volatility := bins * BasisPointMax
	square := bigU64(volatility * dynamicFeeBinStep)
	square.Mul(square, square)
	// The inverse of the fee that the volatility adds, which rounds up.
	control := new(big.Int).Mul(bigU64(baseFee*20/100), big.NewInt(dynamicFeeScale))
	control.Sub(control, big.NewInt(dynamicFeeScale-1)).Quo(control, square)
	if !control.IsUint64() || control.Uint64() > math.MaxUint32 {
		return nil, fmt.Errorf("%w: price change of %d bps is too small for the base fee", ErrInvalidParameter, maxPriceChange)
	}
	fee := &cpamm.DynamicFeeParameters{
		BinStep:                  dynamicFeeBinStep,
		BinStepU128:              bin.Uint128{Lo: dynamicFeeBinStepQ64},
		FilterPeriod:             dynamicFeeFilterPeriod,
		DecayPeriod:              dynamicFeeDecayPeriod,
		ReductionFactor:          dynamicFeeReductionFactor,
		MaxVolatilityAccumulator: uint32(volatility),
		VariableFeeControl:       uint32(control.Uint64()),
	}
	if err := validateDynamicFee(fee); err != nil {
		return nil, err
	}
	return fee, nil
}
