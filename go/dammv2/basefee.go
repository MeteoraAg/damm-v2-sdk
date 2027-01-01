package dammv2

import (
	"fmt"
	"math/big"

	bin "github.com/gagliardetto/binary"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// BaseFeeMode is how a pool's base fee moves.
type BaseFeeMode uint8

const (
	// BaseFeeModeTimeSchedulerLinear lowers the fee by a fixed step per period
	// after activation. A schedule without periods is a fixed fee.
	BaseFeeModeTimeSchedulerLinear BaseFeeMode = iota
	// BaseFeeModeTimeSchedulerExponential lowers the fee by a fixed share per
	// period after activation.
	BaseFeeModeTimeSchedulerExponential
	// BaseFeeModeRateLimiter is only found in existing pools, where it is a
	// fixed fee.
	BaseFeeModeRateLimiter
	// BaseFeeModeMarketCapSchedulerLinear lowers the fee by a fixed step each
	// time the sqrt price rises by a fixed share of the initial one.
	BaseFeeModeMarketCapSchedulerLinear
	// BaseFeeModeMarketCapSchedulerExponential lowers the fee by a fixed share
	// each time the sqrt price rises by a fixed share of the initial one.
	BaseFeeModeMarketCapSchedulerExponential
)

// BaseFee is a pool's base fee schedule. Fees are numerators over
// [FeeDenominator].
type BaseFee struct {
	Mode BaseFeeMode
	// CliffFeeNumerator is the fee at the start.
	CliffFeeNumerator uint64
	NumberOfPeriod    uint16
	// ReductionFactor is the step per period: a fee numerator in the linear
	// modes, and basis points in the exponential ones.
	ReductionFactor uint64
	// PeriodFrequency is the length of a period of a time scheduler.
	PeriodFrequency uint64
	// SqrtPriceStepBps is the rise in sqrt price that ends a period of a market
	// cap scheduler.
	SqrtPriceStepBps uint32
	// SchedulerExpirationDuration is how long after activation a market cap
	// scheduler runs, before the fee drops to its lowest.
	SchedulerExpirationDuration uint32
}

// PoolBaseFee decodes the base fee schedule of a pool.
func PoolBaseFee(pool cpamm.Pool) (BaseFee, error) {
	return decodePodBaseFee(pool.PoolFees.BaseFee.BaseFeeInfo.Data[:])
}

// ConfigBaseFee decodes the base fee schedule of a config.
func ConfigBaseFee(config cpamm.Config) (BaseFee, error) {
	return decodePodBaseFee(config.PoolFees.BaseFee.Data[:])
}

func decodePodBaseFee(data []byte) (BaseFee, error) {
	var header struct {
		CliffFeeNumerator uint64
		Mode              uint8
	}
	if err := bin.NewBorshDecoder(data).Decode(&header); err != nil {
		return BaseFee{}, fmt.Errorf("decode base fee: %w", err)
	}
	fee := BaseFee{Mode: BaseFeeMode(header.Mode), CliffFeeNumerator: header.CliffFeeNumerator}
	switch fee.Mode {
	case BaseFeeModeTimeSchedulerLinear, BaseFeeModeTimeSchedulerExponential:
		var layout cpamm.PodAlignedFeeTimeScheduler
		if err := bin.NewBorshDecoder(data).Decode(&layout); err != nil {
			return BaseFee{}, fmt.Errorf("decode time scheduler: %w", err)
		}
		fee.NumberOfPeriod = layout.NumberOfPeriod
		fee.PeriodFrequency = layout.PeriodFrequency
		fee.ReductionFactor = layout.ReductionFactor
	case BaseFeeModeMarketCapSchedulerLinear, BaseFeeModeMarketCapSchedulerExponential:
		var layout cpamm.PodAlignedFeeMarketCapScheduler
		if err := bin.NewBorshDecoder(data).Decode(&layout); err != nil {
			return BaseFee{}, fmt.Errorf("decode market cap scheduler: %w", err)
		}
		fee.NumberOfPeriod = layout.NumberOfPeriod
		fee.SqrtPriceStepBps = layout.SqrtPriceStepBps
		fee.SchedulerExpirationDuration = layout.SchedulerExpirationDuration
		fee.ReductionFactor = layout.ReductionFactor
	case BaseFeeModeRateLimiter:
	default:
		return BaseFee{}, fmt.Errorf("unknown base fee mode %d", header.Mode)
	}
	return fee, nil
}

func (f BaseFee) encode() (cpamm.BaseFeeParameters, error) {
	var layout any
	switch f.Mode {
	case BaseFeeModeTimeSchedulerLinear, BaseFeeModeTimeSchedulerExponential:
		layout = cpamm.BorshFeeTimeScheduler{
			CliffFeeNumerator: f.CliffFeeNumerator,
			NumberOfPeriod:    f.NumberOfPeriod,
			PeriodFrequency:   f.PeriodFrequency,
			ReductionFactor:   f.ReductionFactor,
			BaseFeeMode:       uint8(f.Mode),
		}
	case BaseFeeModeMarketCapSchedulerLinear, BaseFeeModeMarketCapSchedulerExponential:
		layout = cpamm.BorshFeeMarketCapScheduler{
			CliffFeeNumerator:           f.CliffFeeNumerator,
			NumberOfPeriod:              f.NumberOfPeriod,
			SqrtPriceStepBps:            f.SqrtPriceStepBps,
			SchedulerExpirationDuration: f.SchedulerExpirationDuration,
			ReductionFactor:             f.ReductionFactor,
			BaseFeeMode:                 uint8(f.Mode),
		}
	default:
		return cpamm.BaseFeeParameters{}, fmt.Errorf("%w: new pools cannot have base fee mode %d", ErrInvalidParameter, f.Mode)
	}
	data, err := bin.MarshalBorsh(layout)
	if err != nil {
		return cpamm.BaseFeeParameters{}, fmt.Errorf("encode base fee: %w", err)
	}
	var params cpamm.BaseFeeParameters
	copy(params.Data[:], data)
	return params, nil
}

// validate checks the schedule by the rules for new pools.
func (f BaseFee) validate() error {
	switch f.Mode {
	case BaseFeeModeTimeSchedulerLinear, BaseFeeModeTimeSchedulerExponential:
		isFixed := f.NumberOfPeriod == 0 && f.PeriodFrequency == 0 && f.ReductionFactor == 0
		isSchedule := f.NumberOfPeriod != 0 && f.PeriodFrequency != 0 && f.ReductionFactor != 0
		if !isFixed && !isSchedule {
			return fmt.Errorf("%w: a time scheduler needs periods, their length and a reduction", ErrInvalidParameter)
		}
	case BaseFeeModeMarketCapSchedulerLinear, BaseFeeModeMarketCapSchedulerExponential:
		if f.NumberOfPeriod == 0 || f.SqrtPriceStepBps == 0 || f.SchedulerExpirationDuration == 0 || f.ReductionFactor == 0 {
			return fmt.Errorf("%w: a market cap scheduler needs periods, a price step, an expiration and a reduction", ErrInvalidParameter)
		}
	default:
		return fmt.Errorf("%w: new pools cannot have base fee mode %d", ErrInvalidParameter, f.Mode)
	}
	lowest, err := f.MinNumerator()
	if err != nil {
		return fmt.Errorf("%w: the base fee drops below 0", ErrInvalidParameter)
	}
	if lowest < MinFeeNumerator || f.CliffFeeNumerator > MaxFeeNumerator {
		return fmt.Errorf("%w: the base fee goes from %d to %d, outside %d to %d",
			ErrInvalidParameter, f.CliffFeeNumerator, lowest, MinFeeNumerator, MaxFeeNumerator)
	}
	return nil
}

// Numerator returns the fee at a point and price. Before activation, when only a
// pool's alpha vault can buy, it is the lowest fee of the schedule.
func (f BaseFee) Numerator(currentPoint, activationPoint uint64, sqrtPrice, initSqrtPrice *big.Int) (uint64, error) {
	return f.numeratorAt(f.period(currentPoint, activationPoint, sqrtPrice, initSqrtPrice))
}

// MinNumerator returns the fee at the end of the schedule.
func (f BaseFee) MinNumerator() (uint64, error) { return f.numeratorAt(f.NumberOfPeriod) }

func (f BaseFee) period(currentPoint, activationPoint uint64, sqrtPrice, initSqrtPrice *big.Int) uint16 {
	if currentPoint < activationPoint {
		return f.NumberOfPeriod
	}
	elapsed := currentPoint - activationPoint
	switch f.Mode {
	case BaseFeeModeTimeSchedulerLinear, BaseFeeModeTimeSchedulerExponential:
		if f.PeriodFrequency == 0 {
			return 0
		}
		return uint16(min(elapsed/f.PeriodFrequency, uint64(f.NumberOfPeriod)))
	case BaseFeeModeMarketCapSchedulerLinear, BaseFeeModeMarketCapSchedulerExponential:
		if elapsed > uint64(f.SchedulerExpirationDuration) || f.SqrtPriceStepBps == 0 || initSqrtPrice.Sign() == 0 {
			return f.NumberOfPeriod
		}
		rise := new(big.Int).Sub(sqrtPrice, initSqrtPrice)
		if rise.Sign() <= 0 {
			return 0
		}
		riseBps := mulDiv(rise, big.NewInt(BasisPointMax), initSqrtPrice, roundDown)
		passed := riseBps.Quo(riseBps, big.NewInt(int64(f.SqrtPriceStepBps)))
		if passed.Cmp(big.NewInt(int64(f.NumberOfPeriod))) >= 0 {
			return f.NumberOfPeriod
		}
		return uint16(passed.Uint64())
	}
	return 0
}

func (f BaseFee) numeratorAt(period uint16) (uint64, error) {
	if period == 0 {
		return f.CliffFeeNumerator, nil
	}
	switch f.Mode {
	case BaseFeeModeTimeSchedulerLinear, BaseFeeModeMarketCapSchedulerLinear:
		reduction, err := mulDivU64(uint64(period), f.ReductionFactor, 1, roundDown)
		if err != nil {
			return 0, err
		}
		return subU64(f.CliffFeeNumerator, reduction)
	case BaseFeeModeTimeSchedulerExponential, BaseFeeModeMarketCapSchedulerExponential:
		if f.ReductionFactor > BasisPointMax {
			return 0, ErrMathOverflow
		}
		reduction := div(new(big.Int).Lsh(bigU64(f.ReductionFactor), 64), big.NewInt(BasisPointMax), roundDown)
		remaining := powQ64(reduction.Sub(oneQ64, reduction), uint64(period))
		return toU64(mulDiv(bigU64(f.CliffFeeNumerator), remaining, oneQ64, roundDown))
	}
	return f.CliffFeeNumerator, nil
}
