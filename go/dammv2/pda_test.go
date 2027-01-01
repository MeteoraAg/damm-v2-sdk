package dammv2_test

import (
	"testing"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func TestAddresses(t *testing.T) {
	a, b, config := key(1), key(2), key(3)
	tests := []struct {
		name string
		find func() (solana.PublicKey, error)
		want string
	}{
		{"config 0", func() (solana.PublicKey, error) { return dammv2.FindConfigAddress(0) }, "8CNy9goNQNLM4wtgRw528tUQGMKD3vSuFRZY2gLGLLvF"},
		{"config 7", func() (solana.PublicKey, error) { return dammv2.FindConfigAddress(7) }, "9xKsCsiv8eeBohobb8Z1snLZzVKKATGqmY69vJHyCzvu"},
		{"config 2^40", func() (solana.PublicKey, error) { return dammv2.FindConfigAddress(1 << 40) }, "89MshFPZSaKsnTmJFezafDA29vjMLuow7nz8tqdYep3P"},
		{"pool", func() (solana.PublicKey, error) { return dammv2.FindPoolAddress(config, a, b) }, "6b3nXTaX1o2feQjbaQNjcoJLEvZcczni6oJHXVqWunzM"},
		{"pool, mints swapped", func() (solana.PublicKey, error) { return dammv2.FindPoolAddress(config, b, a) }, "6b3nXTaX1o2feQjbaQNjcoJLEvZcczni6oJHXVqWunzM"},
		{"custom pool", func() (solana.PublicKey, error) { return dammv2.FindCustomPoolAddress(a, b) }, "7Y9Ed8oANy38gKNBt9VyXhuBtqps7SdJtPc7EY7tpSs1"},
		{"custom pool, mints swapped", func() (solana.PublicKey, error) { return dammv2.FindCustomPoolAddress(b, a) }, "7Y9Ed8oANy38gKNBt9VyXhuBtqps7SdJtPc7EY7tpSs1"},
		{"position", func() (solana.PublicKey, error) { return dammv2.FindPositionAddress(a) }, "AEDtATGjd3x1gJKyWzwpwQb25tzF2fy1Hx53mHmgqmfE"},
		{"position NFT account", func() (solana.PublicKey, error) { return dammv2.FindPositionNFTAccount(a) }, "69L1v92NNjJDYXLNwrFD2Y6Xbvq1JoWkSeLbjQUjouqg"},
		{"token vault", func() (solana.PublicKey, error) { return dammv2.FindTokenVaultAddress(a, config) }, "GwCQyUXq2TibZumgw1M7EhuaPNKGB6S8htv77NmeEKP"},
		{"reward vault 0", func() (solana.PublicKey, error) { return dammv2.FindRewardVaultAddress(config, 0) }, "HkLKEA4gLoxmQNjv29EmWTYioKKBL3u94WADkRx7s1hC"},
		{"reward vault 1", func() (solana.PublicKey, error) { return dammv2.FindRewardVaultAddress(config, 1) }, "7mPCtbHD8WsDkQS6rpV9g1SYePcWDEHKzywz3Fgpodnw"},
		{"token badge", func() (solana.PublicKey, error) { return dammv2.FindTokenBadgeAddress(a) }, "G6hLnpJeAhmj6wjHgpnDP6EAa4WFK88LJTycQkcuchpr"},
		{"legacy token badge", func() (solana.PublicKey, error) { return dammv2.FindLegacyTokenBadgeAddress(a) }, "8wsYXZYxEia7FawbKfW9p7Tepy2aZ5u2fphedmuByADg"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, err := test.find()
			if err != nil {
				t.Fatal(err)
			}
			if got.String() != test.want {
				t.Errorf("address = %s, want %s", got, test.want)
			}
		})
	}
}

func TestPoolAuthority(t *testing.T) {
	want, _, err := solana.FindProgramAddress([][]byte{[]byte("pool_authority")}, cpamm.ProgramID)
	if err != nil {
		t.Fatal(err)
	}
	if dammv2.PoolAuthority != want {
		t.Errorf("PoolAuthority = %s, want %s", dammv2.PoolAuthority, want)
	}
}
