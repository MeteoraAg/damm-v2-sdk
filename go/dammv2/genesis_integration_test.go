//go:build integration

package dammv2_test

import (
	"math/big"

	bin "github.com/gagliardetto/binary"
	"github.com/gagliardetto/solana-go"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

// Accounts that the tests cannot create themselves, because only Meteora can or
// because it would take a day.
var (
	staticConfig         = solana.NewWallet().PublicKey()
	dynamicConfig        = solana.NewWallet().PublicKey()
	poolCreatorAuthority = solana.NewWallet().PrivateKey
	badgedMint           = solana.NewWallet().PrivateKey

	// endedRewardPool has a reward that ended with endedRewardLeft tokens
	// undistributed.
	endedRewardPool   = solana.NewWallet().PublicKey()
	endedRewardMint   = solana.NewWallet().PublicKey()
	endedRewardFunder = solana.NewWallet().PrivateKey
)

const endedRewardLeft = 7_000_000

func genesisAccounts() []genesisAccount {
	minSqrtPrice, maxSqrtPrice := sqrtPriceRange()
	static := cpamm.Config{SqrtMinPrice: bigU128(minSqrtPrice), SqrtMaxPrice: bigU128(maxSqrtPrice), ActivationType: 1, Index: 1}
	static.PoolFees.ProtocolFeePercent = 20
	copy(static.PoolFees.BaseFee.Data[:], encodeBorsh(cpamm.PodAlignedFeeTimeScheduler{CliffFeeNumerator: 10_000_000}))
	dynamic := cpamm.Config{PoolCreatorAuthority: poolCreatorAuthority.PublicKey(), ConfigType: 1, Index: 2}

	badge, err := dammv2.FindLegacyTokenBadgeAddress(badgedMint.PublicKey())
	if err != nil {
		panic(err)
	}
	tokenBadgeDiscriminator := []byte{116, 219, 204, 229, 249, 116, 255, 150}
	badgeData := append(tokenBadgeDiscriminator, badgedMint.PublicKey().Bytes()...)

	return append(endedReward(),
		genesisAccount{staticConfig, cpamm.ProgramID, encodeBorsh(&static)},
		genesisAccount{dynamicConfig, cpamm.ProgramID, encodeBorsh(&dynamic)},
		genesisAccount{badge, cpamm.ProgramID, append(badgeData, make([]byte, 128)...)},
	)
}

func endedReward() []genesisAccount {
	vault, err := dammv2.FindRewardVaultAddress(endedRewardPool, 0)
	if err != nil {
		panic(err)
	}
	pool := cpamm.Pool{RewardInfos: [2]cpamm.RewardInfo{{
		Initialized:       1,
		Mint:              endedRewardMint,
		Vault:             vault,
		Funder:            endedRewardFunder.PublicKey(),
		RewardDuration:    dammv2.MinRewardDuration,
		RewardDurationEnd: 2 * dammv2.MinRewardDuration,
		LastUpdateTime:    2 * dammv2.MinRewardDuration,
		RewardRate:        bin.Uint128{Hi: 1_000},
		CumulativeSecondsWithEmptyLiquidityReward: endedRewardLeft / 1_000,
	}}}
	return []genesisAccount{
		{endedRewardPool, cpamm.ProgramID, encodeBorsh(&pool)},
		{endedRewardMint, solana.TokenProgramID, encodeBin(token2022.Mint{
			Supply: startingTokens, Decimals: mintDecimals, IsInitialized: true,
		})},
		{vault, solana.TokenProgramID, encodeBin(token2022.Account{
			Mint: endedRewardMint, Owner: dammv2.PoolAuthority, Amount: startingTokens, State: token2022.AccountStateInitialized,
		})},
	}
}

func encodeBorsh(account any) []byte {
	data, err := bin.MarshalBorsh(account)
	if err != nil {
		panic(err)
	}
	return data
}

func encodeBin(account any) []byte {
	data, err := bin.MarshalBin(account)
	if err != nil {
		panic(err)
	}
	return data
}

func bigU128(x *big.Int) bin.Uint128 {
	return bin.Uint128{Lo: new(big.Int).And(x, new(big.Int).SetUint64(^uint64(0))).Uint64(), Hi: new(big.Int).Rsh(x, 64).Uint64()}
}
