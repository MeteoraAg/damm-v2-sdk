package dammv2_test

import (
	"context"
	"math/big"
	"testing"

	bin "github.com/gagliardetto/binary"
	"github.com/gagliardetto/solana-go"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

var oneQ64 = new(big.Int).Lsh(big.NewInt(1), 64)

func timeFee(t *testing.T, mode dammv2.BaseFeeMode) dammv2.BaseFee {
	t.Helper()
	fee, err := dammv2.TimeSchedulerBaseFee(dammv2.TimeSchedulerParams{
		Mode: mode, StartingFeeBps: 5000, EndingFeeBps: 100, NumberOfPeriod: 10, TotalDuration: 600,
	})
	if err != nil {
		t.Fatal(err)
	}
	return fee
}

func marketCapFee(t *testing.T, mode dammv2.BaseFeeMode) dammv2.BaseFee {
	t.Helper()
	fee, err := dammv2.MarketCapSchedulerBaseFee(dammv2.MarketCapSchedulerParams{
		Mode: mode, StartingFeeBps: 5000, EndingFeeBps: 100,
		NumberOfPeriod: 10, PriceMultiple: 4, SchedulerExpirationDuration: 600,
	})
	if err != nil {
		t.Fatal(err)
	}
	return fee
}

// instructionBaseFee returns the base fee in the instruction that creates a pool
// with fee.
func instructionBaseFee(t *testing.T, fee dammv2.BaseFee) []byte {
	t.Helper()
	fake := &fakeRPC{}
	mint := mintData(t, token2022.MintWithExtensions{})
	fake.set(key(1), solana.TokenProgramID, mint)
	fake.set(key(2), solana.TokenProgramID, mint)
	pool, err := dammv2.NewClient(fake).CreateCustomPool(context.Background(), dammv2.CreateCustomPoolParams{
		NewPoolParams: dammv2.NewPoolParams{
			Creator:         key(3),
			PositionNFTMint: key(4),
			TokenAMint:      key(1),
			TokenBMint:      key(2),
			InitSqrtPrice:   oneQ64,
			LiquidityDelta:  new(big.Int).Lsh(big.NewInt(1), 90),
		},
		PoolSettings: dammv2.PoolSettings{PoolFees: dammv2.PoolFees{BaseFee: fee}},
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, instruction := range pool.Instructions {
		if instruction.ProgramID() != cpamm.ProgramID {
			continue
		}
		data, err := instruction.Data()
		if err != nil {
			t.Fatal(err)
		}
		var params cpamm.InitializeCustomizablePoolParameters
		if err := bin.NewBorshDecoder(data[8:]).Decode(&params); err != nil {
			t.Fatal(err)
		}
		return params.PoolFees.BaseFee.Data[:]
	}
	t.Fatal("no instruction of the program")
	return nil
}

// storedBaseFee lays the parameters of a base fee out the way a pool stores
// them.
func storedBaseFee(t *testing.T, params []byte, mode dammv2.BaseFeeMode) cpamm.Pool {
	t.Helper()
	decode := func(value any) {
		if err := bin.NewBorshDecoder(params).Decode(value); err != nil {
			t.Fatal(err)
		}
	}
	var stored any
	if mode == capLinear || mode == capExponential {
		var p cpamm.BorshFeeMarketCapScheduler
		decode(&p)
		stored = cpamm.PodAlignedFeeMarketCapScheduler{
			CliffFeeNumerator:           p.CliffFeeNumerator,
			BaseFeeMode:                 p.BaseFeeMode,
			NumberOfPeriod:              p.NumberOfPeriod,
			SqrtPriceStepBps:            p.SqrtPriceStepBps,
			SchedulerExpirationDuration: p.SchedulerExpirationDuration,
			ReductionFactor:             p.ReductionFactor,
		}
	} else {
		var p cpamm.BorshFeeTimeScheduler
		decode(&p)
		stored = cpamm.PodAlignedFeeTimeScheduler{
			CliffFeeNumerator: p.CliffFeeNumerator,
			BaseFeeMode:       p.BaseFeeMode,
			NumberOfPeriod:    p.NumberOfPeriod,
			PeriodFrequency:   p.PeriodFrequency,
			ReductionFactor:   p.ReductionFactor,
		}
	}
	var pool cpamm.Pool
	copy(pool.PoolFees.BaseFee.BaseFeeInfo.Data[:], encode(t, stored))
	return pool
}

func TestBaseFeeThroughPool(t *testing.T) {
	fixed, err := dammv2.FixedBaseFee(25)
	if err != nil {
		t.Fatal(err)
	}
	for name, fee := range map[string]dammv2.BaseFee{
		"fixed":                  fixed,
		"time linear":            timeFee(t, timeLinear),
		"time exponential":       timeFee(t, timeExponential),
		"market cap linear":      marketCapFee(t, capLinear),
		"market cap exponential": marketCapFee(t, capExponential),
	} {
		t.Run(name, func(t *testing.T) {
			got, err := dammv2.PoolBaseFee(storedBaseFee(t, instructionBaseFee(t, fee), fee.Mode))
			if err != nil {
				t.Fatal(err)
			}
			if got != fee {
				t.Errorf("fee = %+v, want %+v", got, fee)
			}
		})
	}
}

func TestBaseFeeNumerator(t *testing.T) {
	const activation = 1_000
	type at struct {
		point     uint64
		sqrtPrice *big.Int
		want      uint64
	}
	// price returns 1 + percent/100 as a sqrt price.
	price := func(percent int64) *big.Int {
		p := new(big.Int).Mul(oneQ64, big.NewInt(100+percent))
		return p.Quo(p, big.NewInt(100))
	}
	below := new(big.Int).Sub(oneQ64, big.NewInt(1))
	fixed, err := dammv2.FixedBaseFee(500)
	if err != nil {
		t.Fatal(err)
	}
	// overTime is the fee of a time scheduler before activation, through it and
	// after it.
	overTime := func(lowest, second, last uint64) []at {
		return []at{
			{500, oneQ64, lowest},
			{1000, oneQ64, 500_000_000},
			{1059, oneQ64, 500_000_000},
			{1060, oneQ64, second},
			{1600, oneQ64, last},
			{100_000, oneQ64, last},
		}
	}
	// overPrice is the same for a market cap scheduler, which also moves with
	// the price.
	overPrice := func(lowest, atTenPercent uint64) []at {
		return []at{
			{500, oneQ64, lowest},
			{1000, oneQ64, 500_000_000},
			{1000, below, 500_000_000},
			{1000, price(10), 500_000_000},
			{1000, price(50), atTenPercent},
			{1000, price(200), lowest},
			{1600, oneQ64, 500_000_000},
			{1601, oneQ64, lowest},
		}
	}
	for name, test := range map[string]struct {
		fee    dammv2.BaseFee
		points []at
	}{
		"fixed":                  {fixed, []at{{500, oneQ64, 50_000_000}, {1000, oneQ64, 50_000_000}, {100_000, oneQ64, 50_000_000}}},
		"time linear":            {timeFee(t, timeLinear), overTime(10_000_000, 451_000_000, 10_000_000)},
		"time exponential":       {timeFee(t, timeExponential), overTime(10_008_382, 338_150_000, 10_008_382)},
		"market cap linear":      {marketCapFee(t, capLinear), overPrice(10_000_000, 255_000_000)},
		"market cap exponential": {marketCapFee(t, capExponential), overPrice(10_008_382, 70_740_307)},
	} {
		t.Run(name, func(t *testing.T) {
			for _, point := range test.points {
				got, err := test.fee.Numerator(point.point, activation, point.sqrtPrice, oneQ64)
				if err != nil {
					t.Fatal(err)
				}
				if got != point.want {
					t.Errorf("Numerator at point %d and sqrt price %s = %d, want %d", point.point, point.sqrtPrice, got, point.want)
				}
			}
		})
	}
}
