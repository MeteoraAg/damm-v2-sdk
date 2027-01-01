package dammv2

import (
	"math/big"

	"github.com/gagliardetto/solana-go"
)

var (
	// PoolAuthority is the PDA that owns the vaults of every pool.
	PoolAuthority = solana.MustPublicKeyFromBase58("HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC")
	// AccessRegistryProgramID is the program that holds the token badges
	// Meteora's programs share.
	AccessRegistryProgramID = solana.MustPublicKeyFromBase58("regUFehW9oycnaV2auYyfqyYjKG1W1uLNT7rtUeemQr")
)

const (
	BasisPointMax  = 10_000
	FeeDenominator = 1_000_000_000
	// MinFeeNumerator and MaxFeeNumerator bound the base fee of a new pool.
	MinFeeNumerator = 100_000
	MaxFeeNumerator = 990_000_000
	// SplitPositionDenominator is the whole of a share in a position split.
	SplitPositionDenominator = 1_000_000_000
	// MinRewardDuration and MaxRewardDuration bound a reward campaign, in
	// seconds.
	MinRewardDuration = 86_400
	MaxRewardDuration = 31_536_000
)

const (
	numRewards          = 2
	maxMultipleAccounts = 100

	// Byte offsets of the fields that accounts are searched by.
	poolTokenAMintOffset  = 168
	poolTokenBMintOffset  = 200
	positionPoolOffset    = 8
	vestingPositionOffset = 8
)

var maxSqrtPrice, _ = new(big.Int).SetString("79226673521066979257578248091", 10)

// MinSqrtPrice returns the lowest price a pool can have, as a Q64.64 square
// root.
func MinSqrtPrice() *big.Int { return big.NewInt(4_295_048_016) }

// MaxSqrtPrice returns the highest price a pool can have, as a Q64.64 square
// root.
func MaxSqrtPrice() *big.Int { return new(big.Int).Set(maxSqrtPrice) }

// DeadLiquidity returns the liquidity that stays locked in a compounding pool.
func DeadLiquidity() *big.Int { return new(big.Int).Lsh(big.NewInt(100), 64) }
