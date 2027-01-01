package dammv2_test

import (
	"context"
	"errors"
	"math"
	"math/big"
	"testing"

	"github.com/gagliardetto/solana-go"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"

	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

// mintData returns the account data of mint, with its extensions.
func mintData(t *testing.T, mint token2022.MintWithExtensions) []byte {
	t.Helper()
	mint.Mint.IsInitialized = true
	data, err := mint.MarshalBinary()
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestFetchMint(t *testing.T) {
	hook := key(7)
	fake := &fakeRPC{}
	fake.set(key(1), solana.TokenProgramID, mintData(t, token2022.MintWithExtensions{Mint: token2022.Mint{Decimals: 9}}))
	fake.set(key(2), solana.Token2022ProgramID, mintData(t, token2022.MintWithExtensions{
		Mint:           token2022.Mint{Decimals: 6},
		TransferHook:   &token2022.TransferHookState{ProgramID: token2022.OptionalPubkey{Key: hook}},
		ScaledUiAmount: &token2022.ScaledUiAmountState{Multiplier: 2, NewMultiplier: 2},
	}))
	fake.set(key(3), solana.SystemProgramID, []byte{1})
	fake.set(key(4), solana.TokenProgramID, make([]byte, 165))
	client := dammv2.NewClient(fake)
	ctx := context.Background()

	legacy, err := client.FetchMint(ctx, key(1))
	if err != nil {
		t.Fatal(err)
	}
	if legacy.Mint.Decimals != 9 || legacy.TransferHook != nil || legacy.ScaledUiAmount != nil {
		t.Errorf("token program mint = %+v", legacy)
	}
	extended, err := client.FetchMint(ctx, key(2))
	if err != nil {
		t.Fatal(err)
	}
	if extended.Mint.Decimals != 6 || extended.TransferHook == nil || extended.TransferHook.ProgramID.Key != hook ||
		extended.ScaledUiAmount == nil || extended.ScaledUiAmount.Multiplier != 2 {
		t.Errorf("Token-2022 mint = %+v", extended)
	}

	for _, test := range []struct {
		name    string
		address solana.PublicKey
		want    error
	}{
		{"no account", key(9), dammv2.ErrAccountNotFound},
		{"account of another program", key(3), dammv2.ErrInvalidParameter},
		{"token account", key(4), token2022.ErrInvalidAccountData},
	} {
		t.Run(test.name, func(t *testing.T) {
			if _, err := client.FetchMint(ctx, test.address); !errors.Is(err, test.want) {
				t.Errorf("error = %v, want %v", err, test.want)
			}
		})
	}
}

func TestPriceMultiplier(t *testing.T) {
	scaled := func(multiplier float64) *token2022.ScaledUiAmountState {
		return &token2022.ScaledUiAmountState{Multiplier: multiplier, NewMultiplier: multiplier}
	}
	scheduled := &token2022.ScaledUiAmountState{Multiplier: 2, NewMultiplier: 5, NewMultiplierEffectiveTimestamp: 1_000}
	tests := []struct {
		name           string
		tokenA, tokenB *token2022.ScaledUiAmountState
		time           int64
		want           *big.Rat
	}{
		{"neither scaled", nil, nil, 0, big.NewRat(1, 1)},
		{"token A scaled", scaled(4), nil, 0, big.NewRat(1, 4)},
		{"token B scaled", nil, scaled(1.5), 0, big.NewRat(3, 2)},
		{"both scaled", scaled(2), scaled(5), 0, big.NewRat(5, 2)},
		{"before a scheduled multiplier", nil, scheduled, 999, big.NewRat(2, 1)},
		{"at a scheduled multiplier", nil, scheduled, 1_000, big.NewRat(5, 1)},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, err := dammv2.PriceMultiplier(test.tokenA, test.tokenB, test.time)
			if err != nil {
				t.Fatal(err)
			}
			if got.Cmp(test.want) != 0 {
				t.Errorf("multiplier = %s, want %s", got, test.want)
			}
		})
	}
	for _, multiplier := range []float64{0, -1, math.NaN(), math.Inf(1)} {
		for _, pair := range [][2]*token2022.ScaledUiAmountState{{scaled(multiplier), nil}, {nil, scaled(multiplier)}} {
			if _, err := dammv2.PriceMultiplier(pair[0], pair[1], 0); !errors.Is(err, dammv2.ErrInvalidParameter) {
				t.Errorf("multiplier %g: error = %v", multiplier, err)
			}
		}
	}
}
