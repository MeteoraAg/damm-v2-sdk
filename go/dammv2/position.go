package dammv2

import (
	"context"
	"fmt"
	"math/big"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// PositionParams name a position and who acts on it. They are part of the
// parameters of every builder that changes a position.
type PositionParams struct {
	Pool     Pool
	Position Position
	// NFTAccount is the token account that holds the position's NFT. It defaults
	// to the account that the NFT was minted to, so it only has to be set for an
	// NFT that has moved.
	NFTAccount solana.PublicKey
	// Owner signs. It holds the position's NFT or is its delegate.
	Owner solana.PublicKey
	// Payer pays for the token accounts that have to be created. It defaults to
	// Owner.
	Payer solana.PublicKey
}

// positionCall is a checked PositionParams with everything that instructions on
// a position need.
type positionCall struct {
	PositionParams
	eventAuthority solana.PublicKey
}

func (p PositionParams) resolve() (positionCall, error) {
	var err error
	if p.Owner, p.Payer, err = signers(p.Owner, p.Payer); err != nil {
		return positionCall{}, err
	}
	if p.Position.Data.Pool != p.Pool.Address {
		return positionCall{}, fmt.Errorf("%w: position %s is in pool %s, not in %s",
			ErrInvalidParameter, p.Position.Address, p.Position.Data.Pool, p.Pool.Address)
	}
	if p.NFTAccount.IsZero() {
		if p.NFTAccount, err = FindPositionNFTAccount(p.Position.Data.NftMint); err != nil {
			return positionCall{}, err
		}
	}
	eventAuthority, err := findEventAuthority()
	return positionCall{PositionParams: p, eventAuthority: eventAuthority}, err
}

func (p positionCall) addLiquidity(accounts pairAccounts, liquidityDelta *big.Int, maxAmountA, maxAmountB uint64) (solana.Instruction, error) {
	delta, err := positiveU128("liquidity", liquidityDelta)
	if err != nil {
		return nil, err
	}
	pool := p.Pool.Data
	return cpamm.NewAddLiquidityInstructionBuilder().
		SetParams(cpamm.AddLiquidityParameters{
			LiquidityDelta:        delta,
			TokenAAmountThreshold: maxAmountA,
			TokenBAmountThreshold: maxAmountB,
		}).
		SetPoolAccount(p.Pool.Address).
		SetPositionAccount(p.Position.Address).
		SetTokenAAccountAccount(accounts.tokenA).
		SetTokenBAccountAccount(accounts.tokenB).
		SetTokenAVaultAccount(pool.TokenAVault).
		SetTokenBVaultAccount(pool.TokenBVault).
		SetTokenAMintAccount(pool.TokenAMint).
		SetTokenBMintAccount(pool.TokenBMint).
		SetPositionNftAccountAccount(p.NFTAccount).
		SetSignerAccount(p.Owner).
		SetTokenAProgramAccount(tokenProgram(pool.TokenAFlag)).
		SetTokenBProgramAccount(tokenProgram(pool.TokenBFlag)).
		SetEventAuthorityAccount(p.eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
}

func (p positionCall) removeAllLiquidity(accounts pairAccounts, minAmountA, minAmountB uint64) (solana.Instruction, error) {
	pool := p.Pool.Data
	return cpamm.NewRemoveAllLiquidityInstructionBuilder().
		SetTokenAAmountThreshold(minAmountA).
		SetTokenBAmountThreshold(minAmountB).
		SetPoolAuthorityAccount(PoolAuthority).
		SetPoolAccount(p.Pool.Address).
		SetPositionAccount(p.Position.Address).
		SetTokenAAccountAccount(accounts.tokenA).
		SetTokenBAccountAccount(accounts.tokenB).
		SetTokenAVaultAccount(pool.TokenAVault).
		SetTokenBVaultAccount(pool.TokenBVault).
		SetTokenAMintAccount(pool.TokenAMint).
		SetTokenBMintAccount(pool.TokenBMint).
		SetPositionNftAccountAccount(p.NFTAccount).
		SetSignerAccount(p.Owner).
		SetTokenAProgramAccount(tokenProgram(pool.TokenAFlag)).
		SetTokenBProgramAccount(tokenProgram(pool.TokenBFlag)).
		SetEventAuthorityAccount(p.eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
}

func (p positionCall) claimPositionFee(accounts pairAccounts) (solana.Instruction, error) {
	pool := p.Pool.Data
	return cpamm.NewClaimPositionFeeInstructionBuilder().
		SetPoolAuthorityAccount(PoolAuthority).
		SetPoolAccount(p.Pool.Address).
		SetPositionAccount(p.Position.Address).
		SetTokenAAccountAccount(accounts.tokenA).
		SetTokenBAccountAccount(accounts.tokenB).
		SetTokenAVaultAccount(pool.TokenAVault).
		SetTokenBVaultAccount(pool.TokenBVault).
		SetTokenAMintAccount(pool.TokenAMint).
		SetTokenBMintAccount(pool.TokenBMint).
		SetPositionNftAccountAccount(p.NFTAccount).
		SetSignerAccount(p.Owner).
		SetTokenAProgramAccount(tokenProgram(pool.TokenAFlag)).
		SetTokenBProgramAccount(tokenProgram(pool.TokenBFlag)).
		SetEventAuthorityAccount(p.eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
}

// claimReward claims into account. With skip, a claim from a frozen reward vault
// goes through without a transfer.
func (p positionCall) claimReward(account solana.PublicKey, rewardIndex uint8, skip bool) (solana.Instruction, error) {
	reward := p.Pool.Data.RewardInfos[rewardIndex]
	var skipReward uint8
	if skip {
		skipReward = 1
	}
	return cpamm.NewClaimRewardInstructionBuilder().
		SetRewardIndex(rewardIndex).
		SetSkipReward(skipReward).
		SetPoolAuthorityAccount(PoolAuthority).
		SetPoolAccount(p.Pool.Address).
		SetPositionAccount(p.Position.Address).
		SetRewardVaultAccount(reward.Vault).
		SetRewardMintAccount(reward.Mint).
		SetUserTokenAccountAccount(account).
		SetPositionNftAccountAccount(p.NFTAccount).
		SetSignerAccount(p.Owner).
		SetTokenProgramAccount(tokenProgram(reward.RewardTokenFlag)).
		SetEventAuthorityAccount(p.eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
}

func (p positionCall) closePosition() (solana.Instruction, error) {
	return cpamm.NewClosePositionInstructionBuilder().
		SetPositionNftMintAccount(p.Position.Data.NftMint).
		SetPositionNftAccountAccount(p.NFTAccount).
		SetPoolAccount(p.Pool.Address).
		SetPositionAccount(p.Position.Address).
		SetPoolAuthorityAccount(PoolAuthority).
		SetRentReceiverAccount(p.Owner).
		SetOwnerAccount(p.Owner).
		SetTokenProgramAccount(solana.Token2022ProgramID).
		SetEventAuthorityAccount(p.eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
}

// refreshVesting unlocks what vestings have released. The program wants the
// holder of the NFT, which is looked up because a delegate may be the one acting.
func (c *Client) refreshVesting(ctx context.Context, p positionCall, vestings []solana.PublicKey) (solana.Instruction, error) {
	accounts, err := c.fetchRaw(ctx, []solana.PublicKey{p.NFTAccount})
	if err != nil {
		return nil, err
	}
	nftAccount, err := decodeTokenAccount(p.NFTAccount, accounts[0])
	if err != nil {
		return nil, err
	}
	builder := cpamm.NewRefreshVestingInstructionBuilder().
		SetPoolAccount(p.Pool.Address).
		SetPositionAccount(p.Position.Address).
		SetPositionNftAccountAccount(p.NFTAccount).
		SetOwnerAccount(nftAccount.Owner)
	for _, vesting := range vestings {
		builder.AccountMetaSlice.Append(solana.Meta(vesting).WRITE())
	}
	return builder.ValidateAndBuild()
}

// TotalLiquidity returns a position's liquidity: unlocked, vesting and
// permanently locked.
func TotalLiquidity(position cpamm.Position) *big.Int {
	total := position.UnlockedLiquidity.BigInt()
	total.Add(total, position.VestedLiquidity.BigInt())
	return total.Add(total, position.PermanentLockedLiquidity.BigInt())
}
