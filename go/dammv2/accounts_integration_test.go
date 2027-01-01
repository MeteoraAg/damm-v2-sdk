//go:build integration

package dammv2_test

import (
	"slices"
	"testing"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func TestFindPools(t *testing.T) {
	t.Parallel()
	creator := newWallet(t)
	shared, other, another := createMint(t, creator, nil), createMint(t, creator, nil), createMint(t, creator, nil)
	asTokenA, _ := createPool(t, creator, shared, other, nil)
	asTokenB, _ := createPool(t, creator, another, shared, nil)

	for name, test := range map[string]struct {
		pools func() ([]dammv2.Pool, error)
		want  []solana.PublicKey
	}{
		"by token A": {
			func() ([]dammv2.Pool, error) { return client.FetchPoolsByTokenA(t.Context(), shared) },
			[]solana.PublicKey{asTokenA.Address},
		},
		"by token B": {
			func() ([]dammv2.Pool, error) { return client.FetchPoolsByTokenB(t.Context(), shared) },
			[]solana.PublicKey{asTokenB.Address},
		},
		"by token": {
			func() ([]dammv2.Pool, error) { return client.FetchPoolsByToken(t.Context(), shared) },
			[]solana.PublicKey{asTokenA.Address, asTokenB.Address},
		},
	} {
		t.Run(name, func(t *testing.T) {
			pools, err := test.pools()
			if err != nil {
				t.Fatal(err)
			}
			if got := addressesOf(pools); !slices.Equal(got, test.want) {
				t.Errorf("found %v, want %v", got, test.want)
			}
		})
	}
	all, err := client.FetchAllPools(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if got := addressesOf(all); !slices.Contains(got, asTokenA.Address) || !slices.Contains(got, asTokenB.Address) {
		t.Errorf("all pools are %v, without %s or %s", got, asTokenA.Address, asTokenB.Address)
	}
}

func TestFindPositions(t *testing.T) {
	t.Parallel()
	creator := newWallet(t)
	pool, first := createSPLPool(t, creator)
	second := createPosition(t, creator, pool, nil)
	otherPool, third := createSPLPool(t, creator)

	inPool, err := client.FetchPositionsByPool(t.Context(), pool.Address)
	if err != nil {
		t.Fatal(err)
	}
	if got := addressesOf(inPool); len(got) != 2 || !slices.Contains(got, first.Address) || !slices.Contains(got, second.Address) {
		t.Errorf("positions of the pool are %v, want %s and %s", got, first.Address, second.Address)
	}
	all, err := client.FetchAllPositions(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(addressesOf(all), third.Address) {
		t.Errorf("all positions are %v, without %s", addressesOf(all), third.Address)
	}
	byAddress, err := client.FetchPositions(t.Context(), third.Address, second.Address)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := addressesOf(byAddress), []solana.PublicKey{third.Address, second.Address}; !slices.Equal(got, want) {
		t.Errorf("fetched %v, want %v", got, want)
	}

	owned, err := client.FetchPositionsByOwner(t.Context(), creator.PublicKey())
	if err != nil {
		t.Fatal(err)
	}
	if len(owned) != 3 || owned[2].Address != second.Address {
		t.Fatalf("owner has %d positions, want 3 with the empty one last", len(owned))
	}
	if filtered := dammv2.FilterPositionsByPool(owned, otherPool.Address); len(filtered) != 1 || filtered[0].Address != third.Address {
		t.Errorf("positions in the other pool are %+v, want only %s", filtered, third.Address)
	}
	withPools, err := client.FetchPoolsOfPositions(t.Context(), owned)
	if err != nil {
		t.Fatal(err)
	}
	for i, position := range withPools {
		if position.Address != owned[i].Address || position.Pool.Address != owned[i].Data.Pool {
			t.Errorf("position %s came with pool %s, want %s", position.Address, position.Pool.Address, owned[i].Data.Pool)
		}
	}
}

func TestFindConfigs(t *testing.T) {
	t.Parallel()
	all, err := client.FetchAllConfigs(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 2 {
		t.Errorf("found %d configs, want 2", len(all))
	}
	static, err := client.FetchStaticConfigs(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if len(static) != 1 || static[0].Address != staticConfig {
		t.Fatalf("static configs are %+v, want only %s", static, staticConfig)
	}
	fee, err := dammv2.ConfigBaseFee(static[0].Data)
	if err != nil {
		t.Fatal(err)
	}
	if fee.CliffFeeNumerator != 10_000_000 {
		t.Errorf("config has a base fee of %d", fee.CliffFeeNumerator)
	}
	configs, err := client.FetchConfigs(t.Context(), dynamicConfig, staticConfig)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := addressesOf(configs), []solana.PublicKey{dynamicConfig, staticConfig}; !slices.Equal(got, want) {
		t.Errorf("fetched %v, want %v", got, want)
	}
}

func addressesOf[T any](accounts []dammv2.Account[T]) []solana.PublicKey {
	addresses := make([]solana.PublicKey, len(accounts))
	for i, account := range accounts {
		addresses[i] = account.Address
	}
	return addresses
}
