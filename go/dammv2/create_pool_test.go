package dammv2_test

import (
	"context"
	"errors"
	"math/big"
	"testing"

	"github.com/gagliardetto/solana-go"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"

	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func TestCreateCustomPoolRefused(t *testing.T) {
	fake := &fakeRPC{}
	mint := mintData(t, token2022.MintWithExtensions{})
	fake.set(key(1), solana.TokenProgramID, mint)
	fake.set(key(2), solana.TokenProgramID, mint)
	client := dammv2.NewClient(fake)
	valid := func() dammv2.CreateCustomPoolParams {
		return dammv2.CreateCustomPoolParams{
			NewPoolParams: dammv2.NewPoolParams{
				Creator:         key(3),
				PositionNFTMint: key(4),
				TokenAMint:      key(1),
				TokenBMint:      key(2),
				InitSqrtPrice:   oneQ64,
				LiquidityDelta:  new(big.Int).Lsh(big.NewInt(1), 90),
			},
			PoolSettings: dammv2.PoolSettings{PoolFees: dammv2.PoolFees{BaseFee: dammv2.BaseFee{CliffFeeNumerator: 10_000_000}}},
		}
	}
	if _, err := client.CreateCustomPool(context.Background(), valid()); err != nil {
		t.Fatal(err)
	}
	compounding := valid()
	compounding.CollectFeeMode = dammv2.CollectFeeModeCompounding
	compounding.SqrtMinPrice, compounding.SqrtMaxPrice = new(big.Int), oneQ64
	if _, err := client.CreateCustomPool(context.Background(), compounding); err != nil {
		t.Errorf("compounding pool with the range of an existing one: %v", err)
	}
	tests := []struct {
		name   string
		change func(*dammv2.CreateCustomPoolParams)
		want   error
	}{
		{"no creator", func(p *dammv2.CreateCustomPoolParams) { p.Creator = solana.PublicKey{} }, dammv2.ErrInvalidParameter},
		{"no position NFT", func(p *dammv2.CreateCustomPoolParams) { p.PositionNFTMint = solana.PublicKey{} }, dammv2.ErrInvalidParameter},
		{"one token", func(p *dammv2.CreateCustomPoolParams) { p.TokenBMint = p.TokenAMint }, dammv2.ErrInvalidParameter},
		{"mint without an account", func(p *dammv2.CreateCustomPoolParams) { p.TokenBMint = key(9) }, dammv2.ErrAccountNotFound},
		{"no liquidity", func(p *dammv2.CreateCustomPoolParams) { p.LiquidityDelta = new(big.Int) }, dammv2.ErrInvalidParameter},
		{"liquidity not set", func(p *dammv2.CreateCustomPoolParams) { p.LiquidityDelta = nil }, dammv2.ErrInvalidParameter},
		{"only dead liquidity", func(p *dammv2.CreateCustomPoolParams) {
			p.CollectFeeMode, p.LiquidityDelta = dammv2.CollectFeeModeCompounding, dammv2.DeadLiquidity()
		}, dammv2.ErrInvalidParameter},
		{"price under the range", func(p *dammv2.CreateCustomPoolParams) { p.SqrtMinPrice = new(big.Int).Lsh(oneQ64, 1) }, dammv2.ErrPriceRangeViolation},
		{"empty range", func(p *dammv2.CreateCustomPoolParams) { p.SqrtMinPrice, p.SqrtMaxPrice = oneQ64, oneQ64 }, dammv2.ErrInvalidParameter},
		{"range too wide", func(p *dammv2.CreateCustomPoolParams) { p.SqrtMinPrice = big.NewInt(1) }, dammv2.ErrInvalidParameter},
		{"unknown collect fee mode", func(p *dammv2.CreateCustomPoolParams) { p.CollectFeeMode = 3 }, dammv2.ErrInvalidParameter},
		{"unknown activation type", func(p *dammv2.CreateCustomPoolParams) { p.ActivationType = 2 }, dammv2.ErrInvalidParameter},
		{"compounding fee without compounding", func(p *dammv2.CreateCustomPoolParams) { p.PoolFees.CompoundingFeeBps = 1 }, dammv2.ErrInvalidParameter},
		{"rate limiter", func(p *dammv2.CreateCustomPoolParams) { p.PoolFees.BaseFee.Mode = dammv2.BaseFeeModeRateLimiter }, dammv2.ErrInvalidParameter},
		{"no base fee", func(p *dammv2.CreateCustomPoolParams) { p.PoolFees.BaseFee = dammv2.BaseFee{} }, dammv2.ErrInvalidParameter},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			params := valid()
			test.change(&params)
			if _, err := client.CreateCustomPool(context.Background(), params); !errors.Is(err, test.want) {
				t.Errorf("error = %v, want %v", err, test.want)
			}
		})
	}
}
