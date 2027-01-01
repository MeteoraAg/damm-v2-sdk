package dammv2

import (
	"fmt"
	"math/big"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

const (
	// dynamicFeeScale divides the product of a dynamic fee's volatility terms.
	dynamicFeeScale = 100_000_000_000
	// The bin step that every dynamic fee has, in basis points and as Q64.64.
	dynamicFeeBinStep    = 1
	dynamicFeeBinStepQ64 = 1_844_674_407_370_955
)

// TradingFeeNumerator returns the fee a pool charges on a swap at currentPoint,
// over [FeeDenominator]: its base fee and dynamic fee, up to the highest fee the
// pool allows.
func TradingFeeNumerator(pool cpamm.Pool, currentPoint uint64) (uint64, error) {
	baseFee, err := PoolBaseFee(pool)
	if err != nil {
		return 0, err
	}
	numerator, err := baseFee.Numerator(currentPoint, pool.ActivationPoint, pool.SqrtPrice.BigInt(), pool.PoolFees.InitSqrtPrice.BigInt())
	if err != nil {
		return 0, err
	}
	maxNumerator, err := maxFeeNumerator(pool.FeeVersion)
	if err != nil {
		return 0, err
	}
	total := dynamicFeeNumerator(pool.PoolFees.DynamicFee)
	total.Add(total, bigU64(numerator))
	if total.Cmp(bigU64(maxNumerator)) > 0 {
		return maxNumerator, nil
	}
	return total.Uint64(), nil
}

// dynamicFeeNumerator returns control * (volatility * binStep)^2, scaled.
func dynamicFeeNumerator(fee cpamm.DynamicFeeStruct) *big.Int {
	if fee.Initialized == 0 {
		return new(big.Int)
	}
	volatility := fee.VolatilityAccumulator.BigInt()
	volatility.Mul(volatility, big.NewInt(int64(fee.BinStep)))
	square := volatility.Mul(volatility, volatility)
	return mulDiv(square, big.NewInt(int64(fee.VariableFeeControl)), big.NewInt(dynamicFeeScale), roundUp)
}

func maxFeeNumerator(feeVersion uint8) (uint64, error) {
	switch feeVersion {
	case 0:
		return FeeDenominator / 2, nil
	case 1:
		return MaxFeeNumerator, nil
	}
	return 0, fmt.Errorf("unknown fee version %d", feeVersion)
}

// feeSplit is where a trading fee goes.
type feeSplit struct {
	claiming, compounding, protocol, referral uint64
}

func splitFee(fees cpamm.PoolFeesStruct, fee uint64, hasReferral bool) (feeSplit, error) {
	protocol, err := mulDivU64(fee, uint64(fees.ProtocolFeePercent), 100, roundDown)
	if err != nil {
		return feeSplit{}, err
	}
	trading, err := subU64(fee, protocol)
	if err != nil {
		return feeSplit{}, err
	}
	compounded, err := mulDivU64(trading, uint64(fees.CompoundingFeeBps), BasisPointMax, roundDown)
	if err != nil {
		return feeSplit{}, err
	}
	claiming, err := subU64(trading, compounded)
	if err != nil {
		return feeSplit{}, err
	}
	split := feeSplit{claiming: claiming, compounding: compounded, protocol: protocol}
	if !hasReferral {
		return split, nil
	}
	if split.referral, err = mulDivU64(protocol, uint64(fees.ReferralFeePercent), 100, roundDown); err != nil {
		return feeSplit{}, err
	}
	split.protocol, err = subU64(protocol, split.referral)
	return split, err
}

// excludeFee takes the fee out of an amount that includes it.
func excludeFee(amount, feeNumerator uint64) (rest, fee uint64, err error) {
	if fee, err = mulDivU64(amount, feeNumerator, FeeDenominator, roundUp); err != nil {
		return 0, 0, err
	}
	rest, err = subU64(amount, fee)
	return rest, fee, err
}

// includeFee returns the amount that leaves rest after the fee.
func includeFee(rest, feeNumerator uint64) (amount, fee uint64, err error) {
	if amount, err = mulDivU64(rest, FeeDenominator, FeeDenominator-feeNumerator, roundUp); err != nil {
		return 0, 0, err
	}
	return amount, amount - rest, nil
}
