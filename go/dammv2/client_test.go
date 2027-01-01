package dammv2_test

import (
	"context"
	"encoding/binary"
	"errors"
	"slices"
	"strings"
	"testing"

	bin "github.com/gagliardetto/binary"
	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/rpc"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

// fakeRPC serves accounts from memory and records what it was asked.
type fakeRPC struct {
	accounts      map[solana.PublicKey]*rpc.Account
	tokenAccounts []*rpc.TokenAccount
	batches       []int
	commitments   []rpc.CommitmentType
}

func (f *fakeRPC) GetMultipleAccountsWithOpts(_ context.Context, addresses []solana.PublicKey, opts *rpc.GetMultipleAccountsOpts) (*rpc.GetMultipleAccountsResult, error) {
	f.batches = append(f.batches, len(addresses))
	f.commitments = append(f.commitments, opts.Commitment)
	result := &rpc.GetMultipleAccountsResult{}
	for _, address := range addresses {
		result.Value = append(result.Value, f.accounts[address])
	}
	return result, nil
}

func (f *fakeRPC) GetProgramAccountsWithOpts(_ context.Context, _ solana.PublicKey, opts *rpc.GetProgramAccountsOpts) (rpc.GetProgramAccountsResult, error) {
	f.commitments = append(f.commitments, opts.Commitment)
	return nil, nil
}

func (f *fakeRPC) GetTokenAccountsByOwner(_ context.Context, _ solana.PublicKey, _ *rpc.GetTokenAccountsConfig, opts *rpc.GetTokenAccountsOpts) (*rpc.GetTokenAccountsResult, error) {
	f.commitments = append(f.commitments, opts.Commitment)
	return &rpc.GetTokenAccountsResult{Value: f.tokenAccounts}, nil
}

func (f *fakeRPC) GetTokenAccountsByDelegate(ctx context.Context, delegate solana.PublicKey, conf *rpc.GetTokenAccountsConfig, opts *rpc.GetTokenAccountsOpts) (*rpc.GetTokenAccountsResult, error) {
	return f.GetTokenAccountsByOwner(ctx, delegate, conf, opts)
}

func (f *fakeRPC) GetMinimumBalanceForRentExemption(context.Context, uint64, rpc.CommitmentType) (uint64, error) {
	return 0, nil
}

func (f *fakeRPC) set(address, owner solana.PublicKey, data []byte) {
	if f.accounts == nil {
		f.accounts = make(map[solana.PublicKey]*rpc.Account)
	}
	f.accounts[address] = &rpc.Account{Owner: owner, Data: rpc.DataBytesOrJSONFromBytes(data)}
}

// key returns a public key of 32 times b.
func key(b byte) solana.PublicKey {
	var k solana.PublicKey
	for i := range k {
		k[i] = b
	}
	return k
}

func encode(t *testing.T, value any) []byte {
	t.Helper()
	data, err := bin.MarshalBorsh(value)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestFetchPoolsInBatches(t *testing.T) {
	fake := &fakeRPC{}
	addresses := make([]solana.PublicKey, 250)
	for i := range addresses {
		addresses[i] = key(byte(i))
		fake.set(addresses[i], cpamm.ProgramID, encode(t, &cpamm.Pool{ActivationPoint: uint64(i)}))
	}
	pools, err := dammv2.NewClient(fake).FetchPools(context.Background(), addresses...)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(fake.batches, []int{100, 100, 50}) {
		t.Errorf("batches = %v", fake.batches)
	}
	for i, pool := range pools {
		if pool.Address != addresses[i] || pool.Data.ActivationPoint != uint64(i) {
			t.Fatalf("pool %d is %s with activation point %d", i, pool.Address, pool.Data.ActivationPoint)
		}
	}
}

func TestFetchPoolRefused(t *testing.T) {
	fake := &fakeRPC{}
	fake.set(key(2), solana.SystemProgramID, encode(t, &cpamm.Pool{}))
	fake.set(key(3), cpamm.ProgramID, nil)
	tests := []struct {
		name     string
		address  solana.PublicKey
		notFound bool
		message  string
	}{
		{"no account", key(1), true, key(1).String()},
		{"account of another program", key(2), false, "not by the DAMM v2 program"},
		{"account without data", key(3), true, key(3).String()},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, err := dammv2.NewClient(fake).FetchPool(context.Background(), test.address)
			if err == nil || !strings.Contains(err.Error(), test.message) {
				t.Fatalf("error = %v, want one with %q", err, test.message)
			}
			if errors.Is(err, dammv2.ErrAccountNotFound) != test.notFound {
				t.Errorf("error = %v, not found should be %t", err, test.notFound)
			}
		})
	}
}

func TestFetchPositionsByOwner(t *testing.T) {
	fake := &fakeRPC{}
	// addToken gives the owner a token account of mint with amount.
	addToken := func(mint solana.PublicKey, amount uint64) solana.PublicKey {
		data := make([]byte, 165)
		copy(data, mint[:])
		binary.LittleEndian.PutUint64(data[64:], amount)
		data[108] = 1 // initialized
		address := key(100 + byte(len(fake.tokenAccounts)))
		fake.tokenAccounts = append(fake.tokenAccounts, &rpc.TokenAccount{
			Pubkey:  address,
			Account: rpc.Account{Owner: solana.Token2022ProgramID, Data: rpc.DataBytesOrJSONFromBytes(data)},
		})
		return address
	}
	addPosition := func(nftMint solana.PublicKey, unlocked, vested, locked uint64) solana.PublicKey {
		address, err := dammv2.FindPositionAddress(nftMint)
		if err != nil {
			t.Fatal(err)
		}
		fake.set(address, cpamm.ProgramID, encode(t, &cpamm.Position{
			NftMint:                  nftMint,
			UnlockedLiquidity:        bin.Uint128{Lo: unlocked},
			VestedLiquidity:          bin.Uint128{Lo: vested},
			PermanentLockedLiquidity: bin.Uint128{Lo: locked},
		}))
		return address
	}
	smallest := addPosition(key(1), 10, 0, 0)
	smallestNFT := addToken(key(1), 1)
	largest := addPosition(key(2), 1, 2, 300)
	largestNFT := addToken(key(2), 1)
	addToken(key(3), 5) // a fungible token
	addToken(key(4), 1) // an NFT without a position
	middle := addPosition(key(5), 0, 40, 0)
	middleNFT := addToken(key(5), 1)

	positions, err := dammv2.NewClient(fake).FetchPositionsByOwner(context.Background(), key(9))
	if err != nil {
		t.Fatal(err)
	}
	var got [][2]solana.PublicKey
	for _, position := range positions {
		got = append(got, [2]solana.PublicKey{position.Address, position.NFTAccount})
	}
	want := [][2]solana.PublicKey{{largest, largestNFT}, {middle, middleNFT}, {smallest, smallestNFT}}
	if !slices.Equal(got, want) {
		t.Errorf("positions = %v, want %v", got, want)
	}
}

func TestCommitment(t *testing.T) {
	tests := []struct {
		name    string
		options []dammv2.Option
		want    rpc.CommitmentType
	}{
		{"default", nil, rpc.CommitmentConfirmed},
		{"option", []dammv2.Option{dammv2.WithCommitment(rpc.CommitmentFinalized)}, rpc.CommitmentFinalized},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fake := &fakeRPC{}
			fake.set(key(1), cpamm.ProgramID, encode(t, &cpamm.Pool{}))
			client := dammv2.NewClient(fake, test.options...)
			ctx := context.Background()
			if _, err := client.FetchPool(ctx, key(1)); err != nil {
				t.Fatal(err)
			}
			if _, err := client.FetchAllPools(ctx); err != nil {
				t.Fatal(err)
			}
			if _, err := client.FetchPositionsByOwner(ctx, key(2)); err != nil {
				t.Fatal(err)
			}
			if want := []rpc.CommitmentType{test.want, test.want, test.want}; !slices.Equal(fake.commitments, want) {
				t.Errorf("commitments = %v, want %v", fake.commitments, want)
			}
		})
	}
}
