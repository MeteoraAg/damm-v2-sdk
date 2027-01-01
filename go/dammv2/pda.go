package dammv2

import (
	"bytes"
	"encoding/binary"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// FindConfigAddress returns the address of the config with the given index.
func FindConfigAddress(index uint64) (solana.PublicKey, error) {
	return findAddress(cpamm.ProgramID, []byte("config"), binary.LittleEndian.AppendUint64(nil, index))
}

// FindPoolAddress returns the address of the pool that config creates for two
// mints, in either order.
func FindPoolAddress(config, mintA, mintB solana.PublicKey) (solana.PublicKey, error) {
	high, low := orderMints(mintA, mintB)
	return findAddress(cpamm.ProgramID, []byte("pool"), config[:], high[:], low[:])
}

// FindCustomPoolAddress returns the address of the pool without a config for two
// mints, in either order.
func FindCustomPoolAddress(mintA, mintB solana.PublicKey) (solana.PublicKey, error) {
	high, low := orderMints(mintA, mintB)
	return findAddress(cpamm.ProgramID, []byte("cpool"), high[:], low[:])
}

// FindPositionAddress returns the address of the position of an NFT mint.
func FindPositionAddress(nftMint solana.PublicKey) (solana.PublicKey, error) {
	address, _, err := cpamm.FindPositionPDA(nftMint)
	return address, err
}

// FindPositionNFTAccount returns the token account that a position's NFT is
// minted to.
func FindPositionNFTAccount(nftMint solana.PublicKey) (solana.PublicKey, error) {
	address, _, err := cpamm.FindPositionNftAccountPDA(nftMint)
	return address, err
}

// FindTokenVaultAddress returns the address of a pool's vault for one of its
// mints.
func FindTokenVaultAddress(mint, pool solana.PublicKey) (solana.PublicKey, error) {
	address, _, err := cpamm.FindTokenAVaultPDA(mint, pool)
	return address, err
}

// FindRewardVaultAddress returns the address of a pool's vault for a reward.
func FindRewardVaultAddress(pool solana.PublicKey, rewardIndex uint8) (solana.PublicKey, error) {
	address, _, err := cpamm.FindRewardVaultPDA(pool, rewardIndex)
	return address, err
}

// FindTokenBadgeAddress returns the address of a mint's badge in the access
// registry.
func FindTokenBadgeAddress(mint solana.PublicKey) (solana.PublicKey, error) {
	return findAddress(AccessRegistryProgramID, []byte("token_badge"), mint[:])
}

// FindLegacyTokenBadgeAddress returns the address of a mint's badge in the DAMM
// v2 program, which badges had before the access registry.
func FindLegacyTokenBadgeAddress(mint solana.PublicKey) (solana.PublicKey, error) {
	return findAddress(cpamm.ProgramID, []byte("token_badge"), mint[:])
}

func findEventAuthority() (solana.PublicKey, error) {
	return findAddress(cpamm.ProgramID, []byte("__event_authority"))
}

func findAddress(program solana.PublicKey, seeds ...[]byte) (solana.PublicKey, error) {
	address, _, err := solana.FindProgramAddress(seeds, program)
	return address, err
}

func orderMints(a, b solana.PublicKey) (high, low solana.PublicKey) {
	if bytes.Compare(a[:], b[:]) > 0 {
		return a, b
	}
	return b, a
}
