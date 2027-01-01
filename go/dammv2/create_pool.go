package dammv2

import (
	"context"
	"fmt"
	"math/big"
	"slices"

	bin "github.com/gagliardetto/binary"
	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// wrappedSolToken2022 is the Token-2022 mint of wrapped SOL, which pools cannot
// have.
var wrappedSolToken2022 = solana.MustPublicKeyFromBase58("9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP")

// NewPoolParams are the parameters that every pool creation takes.
type NewPoolParams struct {
	// Creator becomes the pool's creator and owns its first position.
	Creator solana.PublicKey
	// Payer signs, and pays for the accounts and the first deposit. It defaults
	// to Creator.
	Payer solana.PublicKey
	// PositionNFTMint is the address of a new keypair, which signs.
	PositionNFTMint        solana.PublicKey
	TokenAMint, TokenBMint solana.PublicKey
	// InitSqrtPrice and LiquidityDelta are the start of the pool, from
	// [QuoteNewPool].
	InitSqrtPrice, LiquidityDelta *big.Int
	// ActivationPoint is the slot or time from which everyone can swap. It
	// defaults to when the pool is created.
	ActivationPoint *uint64
	// LockLiquidity locks the first position forever. Creator has to sign.
	LockLiquidity bool
}

// PoolFees are the fees of a new pool.
type PoolFees struct {
	BaseFee BaseFee
	// CompoundingFeeBps is the share of the trading fee that a compounding pool
	// adds to its liquidity.
	CompoundingFeeBps uint16
	// DynamicFee adds a fee that follows the pool's volatility. Optional.
	DynamicFee *cpamm.DynamicFeeParameters
}

// PoolSettings are the parameters of a pool that does not take them from a
// static config.
type PoolSettings struct {
	// SqrtMinPrice and SqrtMaxPrice default to the widest range, which a
	// compounding pool always has.
	SqrtMinPrice, SqrtMaxPrice *big.Int
	PoolFees                   PoolFees
	CollectFeeMode             CollectFeeMode
	ActivationType             ActivationType
	// HasAlphaVault lets the pool's alpha vault buy before activation.
	HasAlphaVault bool
}

// NewPool is a pool to be created by Instructions.
type NewPool struct {
	Pool, Position solana.PublicKey
	Instructions   []solana.Instruction
}

// CreatePoolParams are the parameters of [Client.CreatePool].
type CreatePoolParams struct {
	NewPoolParams
	// Config is a static config.
	Config Config
}

// CreatePool builds the creation of a pool with the settings of a static config.
func (c *Client) CreatePool(ctx context.Context, params CreatePoolParams) (NewPool, error) {
	config := params.Config.Data
	setup, err := c.prepareNewPool(ctx, params.NewPoolParams, params.Config.Address, CollectFeeMode(config.CollectFeeMode),
		config.SqrtMinPrice.BigInt(), config.SqrtMaxPrice.BigInt())
	if err != nil {
		return NewPool{}, err
	}
	builder := cpamm.NewInitializePoolInstructionBuilder().
		SetParams(cpamm.InitializePoolParameters{
			Liquidity:       setup.liquidity,
			SqrtPrice:       setup.sqrtPrice,
			ActivationPoint: params.ActivationPoint,
		}).
		SetCreatorAccount(params.Creator).
		SetPositionNftMintAccount(params.PositionNFTMint).
		SetPositionNftAccountAccount(setup.nftAccount).
		SetPayerAccount(setup.payer).
		SetConfigAccount(params.Config.Address).
		SetPoolAuthorityAccount(PoolAuthority).
		SetPoolAccount(setup.pool).
		SetPositionAccount(setup.position).
		SetTokenAMintAccount(params.TokenAMint).
		SetTokenBMintAccount(params.TokenBMint).
		SetTokenAVaultAccount(setup.vaultA).
		SetTokenBVaultAccount(setup.vaultB).
		SetPayerTokenAAccount(setup.accounts.tokenA).
		SetPayerTokenBAccount(setup.accounts.tokenB).
		SetTokenAProgramAccount(setup.tokens.programA).
		SetTokenBProgramAccount(setup.tokens.programB).
		SetToken2022ProgramAccount(solana.Token2022ProgramID).
		SetSystemProgramAccount(solana.SystemProgramID).
		SetEventAuthorityAccount(setup.eventAuthority).
		SetProgramAccount(cpamm.ProgramID)
	builder.AccountMetaSlice = append(builder.AccountMetaSlice, setup.badges...)
	create, err := builder.ValidateAndBuild()
	if err != nil {
		return NewPool{}, err
	}
	return setup.newPool(create), nil
}

// CreateCustomPoolParams are the parameters of [Client.CreateCustomPool].
type CreateCustomPoolParams struct {
	NewPoolParams
	PoolSettings
}

// CreateCustomPool builds the creation of a pool without a config. There can be
// one such pool for two mints.
func (c *Client) CreateCustomPool(ctx context.Context, params CreateCustomPoolParams) (NewPool, error) {
	settings, err := params.PoolSettings.withDefaults()
	if err != nil {
		return NewPool{}, err
	}
	setup, err := c.prepareNewPool(ctx, params.NewPoolParams, solana.PublicKey{}, settings.CollectFeeMode, settings.SqrtMinPrice, settings.SqrtMaxPrice)
	if err != nil {
		return NewPool{}, err
	}
	instructionParams, err := settings.instructionParams(setup, params.ActivationPoint)
	if err != nil {
		return NewPool{}, err
	}
	builder := cpamm.NewInitializeCustomizablePoolInstructionBuilder().
		SetParams(instructionParams).
		SetCreatorAccount(params.Creator).
		SetPositionNftMintAccount(params.PositionNFTMint).
		SetPositionNftAccountAccount(setup.nftAccount).
		SetPayerAccount(setup.payer).
		SetPoolAuthorityAccount(PoolAuthority).
		SetPoolAccount(setup.pool).
		SetPositionAccount(setup.position).
		SetTokenAMintAccount(params.TokenAMint).
		SetTokenBMintAccount(params.TokenBMint).
		SetTokenAVaultAccount(setup.vaultA).
		SetTokenBVaultAccount(setup.vaultB).
		SetPayerTokenAAccount(setup.accounts.tokenA).
		SetPayerTokenBAccount(setup.accounts.tokenB).
		SetTokenAProgramAccount(setup.tokens.programA).
		SetTokenBProgramAccount(setup.tokens.programB).
		SetToken2022ProgramAccount(solana.Token2022ProgramID).
		SetSystemProgramAccount(solana.SystemProgramID).
		SetEventAuthorityAccount(setup.eventAuthority).
		SetProgramAccount(cpamm.ProgramID)
	builder.AccountMetaSlice = append(builder.AccountMetaSlice, setup.badges...)
	create, err := builder.ValidateAndBuild()
	if err != nil {
		return NewPool{}, err
	}
	return setup.newPool(create), nil
}

// CreateCustomPoolWithDynamicConfigParams are the parameters of
// [Client.CreateCustomPoolWithDynamicConfig].
type CreateCustomPoolWithDynamicConfigParams struct {
	NewPoolParams
	PoolSettings
	// Config is a dynamic config. Its pool creator authority has to sign.
	Config Config
}

// CreateCustomPoolWithDynamicConfig builds the creation of a pool under a dynamic
// config, which leaves the settings to its pool creator authority.
func (c *Client) CreateCustomPoolWithDynamicConfig(ctx context.Context, params CreateCustomPoolWithDynamicConfigParams) (NewPool, error) {
	settings, err := params.PoolSettings.withDefaults()
	if err != nil {
		return NewPool{}, err
	}
	setup, err := c.prepareNewPool(ctx, params.NewPoolParams, params.Config.Address, settings.CollectFeeMode, settings.SqrtMinPrice, settings.SqrtMaxPrice)
	if err != nil {
		return NewPool{}, err
	}
	instructionParams, err := settings.instructionParams(setup, params.ActivationPoint)
	if err != nil {
		return NewPool{}, err
	}
	builder := cpamm.NewInitializePoolWithDynamicConfigInstructionBuilder().
		SetParams(instructionParams).
		SetCreatorAccount(params.Creator).
		SetPositionNftMintAccount(params.PositionNFTMint).
		SetPositionNftAccountAccount(setup.nftAccount).
		SetPayerAccount(setup.payer).
		SetPoolCreatorAuthorityAccount(params.Config.Data.PoolCreatorAuthority).
		SetConfigAccount(params.Config.Address).
		SetPoolAuthorityAccount(PoolAuthority).
		SetPoolAccount(setup.pool).
		SetPositionAccount(setup.position).
		SetTokenAMintAccount(params.TokenAMint).
		SetTokenBMintAccount(params.TokenBMint).
		SetTokenAVaultAccount(setup.vaultA).
		SetTokenBVaultAccount(setup.vaultB).
		SetPayerTokenAAccount(setup.accounts.tokenA).
		SetPayerTokenBAccount(setup.accounts.tokenB).
		SetTokenAProgramAccount(setup.tokens.programA).
		SetTokenBProgramAccount(setup.tokens.programB).
		SetToken2022ProgramAccount(solana.Token2022ProgramID).
		SetSystemProgramAccount(solana.SystemProgramID).
		SetEventAuthorityAccount(setup.eventAuthority).
		SetProgramAccount(cpamm.ProgramID)
	builder.AccountMetaSlice = append(builder.AccountMetaSlice, setup.badges...)
	create, err := builder.ValidateAndBuild()
	if err != nil {
		return NewPool{}, err
	}
	return setup.newPool(create), nil
}

// withDefaults checks the settings and fills in the price range.
func (s PoolSettings) withDefaults() (PoolSettings, error) {
	if s.SqrtMinPrice == nil {
		s.SqrtMinPrice = MinSqrtPrice()
	}
	if s.SqrtMaxPrice == nil {
		s.SqrtMaxPrice = MaxSqrtPrice()
	}
	if s.CollectFeeMode > CollectFeeModeCompounding {
		return s, fmt.Errorf("%w: unknown collect fee mode %d", ErrInvalidParameter, s.CollectFeeMode)
	}
	if s.ActivationType > ActivationTypeTimestamp {
		return s, fmt.Errorf("%w: unknown activation type %d", ErrInvalidParameter, s.ActivationType)
	}
	isCompounding := s.CollectFeeMode == CollectFeeModeCompounding
	if !isCompounding && (s.SqrtMinPrice.Cmp(MinSqrtPrice()) < 0 || s.SqrtMaxPrice.Cmp(maxSqrtPrice) > 0 || s.SqrtMinPrice.Cmp(s.SqrtMaxPrice) >= 0) {
		return s, fmt.Errorf("%w: price range %s to %s", ErrInvalidParameter, s.SqrtMinPrice, s.SqrtMaxPrice)
	}
	if !isCompounding && s.PoolFees.CompoundingFeeBps != 0 {
		return s, fmt.Errorf("%w: only a compounding pool has a compounding fee", ErrInvalidParameter)
	}
	if s.PoolFees.CompoundingFeeBps > BasisPointMax {
		return s, fmt.Errorf("%w: compounding fee of %d bps is over 100%%", ErrInvalidParameter, s.PoolFees.CompoundingFeeBps)
	}
	if err := s.PoolFees.BaseFee.validate(); err != nil {
		return s, err
	}
	return s, validateDynamicFee(s.PoolFees.DynamicFee)
}

func (s PoolSettings) instructionParams(setup newPoolSetup, activationPoint *uint64) (cpamm.InitializeCustomizablePoolParameters, error) {
	baseFee, err := s.PoolFees.BaseFee.encode()
	if err != nil {
		return cpamm.InitializeCustomizablePoolParameters{}, err
	}
	sqrtMinPrice, err := toU128("sqrt min price", s.SqrtMinPrice)
	if err != nil {
		return cpamm.InitializeCustomizablePoolParameters{}, err
	}
	sqrtMaxPrice, err := toU128("sqrt max price", s.SqrtMaxPrice)
	if err != nil {
		return cpamm.InitializeCustomizablePoolParameters{}, err
	}
	return cpamm.InitializeCustomizablePoolParameters{
		PoolFees: cpamm.PoolFeeParameters{
			BaseFee:           baseFee,
			CompoundingFeeBps: s.PoolFees.CompoundingFeeBps,
			DynamicFee:        s.PoolFees.DynamicFee,
		},
		SqrtMinPrice:    sqrtMinPrice,
		SqrtMaxPrice:    sqrtMaxPrice,
		HasAlphaVault:   s.HasAlphaVault,
		Liquidity:       setup.liquidity,
		SqrtPrice:       setup.sqrtPrice,
		ActivationType:  uint8(s.ActivationType),
		CollectFeeMode:  uint8(s.CollectFeeMode),
		ActivationPoint: activationPoint,
	}, nil
}

// newPoolSetup is what the three creation instructions have in common.
type newPoolSetup struct {
	payer                solana.PublicKey
	pool, position       solana.PublicKey
	nftAccount           solana.PublicKey
	vaultA, vaultB       solana.PublicKey
	eventAuthority       solana.PublicKey
	tokens               tokenPair
	accounts             pairAccounts
	badges               solana.AccountMetaSlice
	liquidity, sqrtPrice bin.Uint128
	lock                 []solana.Instruction
}

func (s newPoolSetup) newPool(create solana.Instruction) NewPool {
	return NewPool{
		Pool:         s.pool,
		Position:     s.position,
		Instructions: slices.Concat(s.accounts.open, []solana.Instruction{create}, s.accounts.close, s.lock),
	}
}

// prepareNewPool checks the parameters and looks up the mints. The config is zero
// for a pool without one.
func (c *Client) prepareNewPool(ctx context.Context, params NewPoolParams, config solana.PublicKey, mode CollectFeeMode, sqrtMinPrice, sqrtMaxPrice *big.Int) (newPoolSetup, error) {
	creator, payer, err := signers(params.Creator, params.Payer)
	if err != nil {
		return newPoolSetup{}, err
	}
	if params.PositionNFTMint.IsZero() {
		return newPoolSetup{}, fmt.Errorf("%w: position NFT mint is not set", ErrInvalidParameter)
	}
	if params.TokenAMint == params.TokenBMint {
		return newPoolSetup{}, fmt.Errorf("%w: both tokens are %s", ErrInvalidParameter, params.TokenAMint)
	}
	if params.TokenAMint == wrappedSolToken2022 || params.TokenBMint == wrappedSolToken2022 {
		return newPoolSetup{}, fmt.Errorf("%w: pools cannot have Token-2022 wrapped SOL", ErrInvalidParameter)
	}

	setup := newPoolSetup{payer: payer}
	if setup.liquidity, err = toU128("liquidity", params.LiquidityDelta); err != nil {
		return newPoolSetup{}, err
	}
	if setup.sqrtPrice, err = toU128("init sqrt price", params.InitSqrtPrice); err != nil {
		return newPoolSetup{}, err
	}
	positionLiquidity := params.LiquidityDelta
	if mode == CollectFeeModeCompounding {
		positionLiquidity = new(big.Int).Sub(positionLiquidity, DeadLiquidity())
	}
	if positionLiquidity.Sign() <= 0 {
		return newPoolSetup{}, fmt.Errorf("%w: liquidity of %s is too small", ErrInvalidParameter, params.LiquidityDelta)
	}
	curve, err := newPoolCurve(mode, params.InitSqrtPrice, sqrtMinPrice, sqrtMaxPrice)
	if err != nil {
		return newPoolSetup{}, err
	}
	amountA, err := firstDeposit(curve.amountA(params.LiquidityDelta, roundUp))
	if err != nil {
		return newPoolSetup{}, err
	}
	amountB, err := firstDeposit(curve.amountB(params.LiquidityDelta, roundUp))
	if err != nil {
		return newPoolSetup{}, err
	}

	if config.IsZero() {
		setup.pool, err = FindCustomPoolAddress(params.TokenAMint, params.TokenBMint)
	} else {
		setup.pool, err = FindPoolAddress(config, params.TokenAMint, params.TokenBMint)
	}
	if err != nil {
		return newPoolSetup{}, err
	}
	if setup.position, err = FindPositionAddress(params.PositionNFTMint); err != nil {
		return newPoolSetup{}, err
	}
	if setup.nftAccount, err = FindPositionNFTAccount(params.PositionNFTMint); err != nil {
		return newPoolSetup{}, err
	}
	if setup.vaultA, err = FindTokenVaultAddress(params.TokenAMint, setup.pool); err != nil {
		return newPoolSetup{}, err
	}
	if setup.vaultB, err = FindTokenVaultAddress(params.TokenBMint, setup.pool); err != nil {
		return newPoolSetup{}, err
	}
	if setup.eventAuthority, err = findEventAuthority(); err != nil {
		return newPoolSetup{}, err
	}
	if params.LockLiquidity {
		lock, err := permanentLockInstruction(setup.pool, setup.position, setup.nftAccount, creator, positionLiquidity)
		if err != nil {
			return newPoolSetup{}, err
		}
		setup.lock = []solana.Instruction{lock}
	}

	mints, err := c.fetchMints(ctx, params.TokenAMint, params.TokenBMint)
	if err != nil {
		return newPoolSetup{}, err
	}
	setup.badges = badgeAccounts(mints...)
	setup.tokens = tokenPair{
		mintA:    mints[0].address,
		mintB:    mints[1].address,
		programA: mints[0].program,
		programB: mints[1].program,
	}
	setup.accounts, err = openPairAccounts(setup.tokens, payer, payer, amountA, amountB)
	return setup, err
}

// firstDeposit returns what the program transfers into a new vault, which is at
// least 1.
func firstDeposit(amount *big.Int) (uint64, error) {
	value, err := toU64(amount)
	return max(value, 1), err
}

func validateDynamicFee(fee *cpamm.DynamicFeeParameters) error {
	if fee == nil {
		return nil
	}
	const maxU24 = 1<<24 - 1
	switch {
	case fee.BinStep != dynamicFeeBinStep || fee.BinStepU128.BigInt().Cmp(big.NewInt(dynamicFeeBinStepQ64)) != 0:
		return fmt.Errorf("%w: the bin step of a dynamic fee is 1 bps", ErrInvalidParameter)
	case fee.FilterPeriod >= fee.DecayPeriod:
		return fmt.Errorf("%w: the filter period of a dynamic fee is not below its decay period", ErrInvalidParameter)
	case fee.ReductionFactor > BasisPointMax:
		return fmt.Errorf("%w: dynamic fee reduction of %d bps is over 100%%", ErrInvalidParameter, fee.ReductionFactor)
	case fee.VariableFeeControl > maxU24 || fee.MaxVolatilityAccumulator > maxU24:
		return fmt.Errorf("%w: the dynamic fee is over its limit", ErrInvalidParameter)
	}
	return nil
}
