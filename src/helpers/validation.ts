import { address, type Address } from "@solana/kit";
import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  DynamicFee,
  PoolFeesParams,
} from "../types";
import {
  getMaxBaseFeeNumerator,
  getFeeTimeMinBaseFeeNumerator,
  getFeeMarketCapMinBaseFeeNumerator,
  getBaseFeeHandlerFromBorshData,
} from "../math/poolFees";
import {
  BASIS_POINT_MAX,
  BIN_STEP_BPS_DEFAULT,
  BIN_STEP_BPS_U128_DEFAULT,
  DEAD_LIQUIDITY,
  CURRENT_POOL_VERSION,
  FEE_DENOMINATOR,
  MAX_REWARD_DURATION,
  MAX_SQRT_PRICE,
  MIN_FEE_NUMERATOR,
  MIN_REWARD_DURATION,
  MIN_SQRT_PRICE,
  NUM_REWARDS,
  SPLIT_POSITION_DENOMINATOR,
  U24_MAX,
} from "../constants";
import { getMaxFeeNumerator } from "../math";
import {
  AmountIsZeroError,
  ExceedMaxFeeBpsError,
  InvalidActivationTypeError,
  InvalidCollectFeeModeError,
  InvalidCompoundingFeeBpsError,
  InvalidDynamicFeeParametersError,
  InvalidFeeError,
  InvalidFeeMarketCapSchedulerError,
  DeprecatedBaseFeeModeError,
  InvalidFeeRateLimiterError,
  InvalidFeeTimeSchedulerError,
  InvalidMinimumLiquidityError,
  InvalidParametersError,
  InvalidPriceRangeError,
  InvalidRewardDurationError,
  InvalidRewardIndexError,
  InvalidSplitPositionParametersError,
  InvalidVestingInfoError,
  SameTokenMintsError,
  UnsupportedNativeMintToken2022Error,
} from "../errors";
import { getBaseFeeModeFromBorshData } from "./feeCodec";

const NATIVE_MINT_2022 = address(
  "9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP",
);

/**
 * Validate fee scheduler parameters
 * @param numberOfPeriod Number of periods
 * @param periodFrequency Period frequency
 * @param reductionFactor Reduction factor
 * @param cliffFeeNumerator Cliff fee numerator
 * @param baseFeeMode Base fee mode
 * @param poolVersion Pool version
 * @throws Error if the fee time scheduler is invalid.
 * @returns True if the fee time scheduler is valid, otherwise false.
 */
export function validateFeeTimeScheduler(
  numberOfPeriod: number,
  periodFrequency: bigint,
  reductionFactor: bigint,
  cliffFeeNumerator: bigint,
  baseFeeMode: BaseFeeMode,
  feeVersion: number,
): boolean {
  if (
    periodFrequency !== 0n ||
    numberOfPeriod !== 0 ||
    reductionFactor !== 0n
  ) {
    if (
      numberOfPeriod === 0 ||
      periodFrequency === 0n ||
      reductionFactor === 0n
    ) {
      throw new InvalidFeeTimeSchedulerError();
    }
  }

  const minFeeNumerator = getFeeTimeMinBaseFeeNumerator(
    cliffFeeNumerator,
    numberOfPeriod,
    reductionFactor,
    baseFeeMode,
  );
  const maxFeeNumerator = getMaxBaseFeeNumerator(cliffFeeNumerator);
  validateFeeFraction(minFeeNumerator, BigInt(FEE_DENOMINATOR));
  validateFeeFraction(maxFeeNumerator, BigInt(FEE_DENOMINATOR));

  if (
    minFeeNumerator < BigInt(MIN_FEE_NUMERATOR) ||
    maxFeeNumerator > getMaxFeeNumerator(feeVersion)
  ) {
    throw new ExceedMaxFeeBpsError();
  }

  return true;
}

/**
 * Validates whether the base fee is static based on the scheduler's expiration.
 * @param currentPoint - The current point as bigint.
 * @param activationPoint - The activation point as bigint.
 * @param numberOfPeriod - The total number of periods as bigint.
 * @param periodFrequency - The period frequency as bigint.
 * @returns True if the base fee is static, otherwise false.
 */
export function validateFeeTimeSchedulerBaseFeeIsStatic(
  currentPoint: bigint,
  activationPoint: bigint,
  numberOfPeriod: bigint,
  periodFrequency: bigint,
): boolean {
  // schedulerExpirationPoint = activationPoint + (numberOfPeriod * periodFrequency)
  const schedulerExpirationPoint =
    activationPoint + numberOfPeriod * periodFrequency;

  return currentPoint > schedulerExpirationPoint;
}

/**
 * Validates the Market Cap Fee Scheduler parameters.
 * This checks for non-zero scheduler fields and validates fee fractions and limits, following the Rust logic.
 * @param cliffFeeNumerator - The cliff fee numerator as bigint.
 * @param numberOfPeriod - Number of periods (number).
 * @param sqrtPriceStepBps - The sqrt price step in basis points (bigint).
 * @param reductionFactor - The reduction factor as bigint.
 * @param schedulerExpirationDuration - The scheduler expiration duration as bigint.
 * @param feeMarketCapSchedulerMode - The fee scheduler mode (BaseFeeMode).
 * @param poolVersion - The pool version.
 * @throws Error if validation fails.
 * @returns True if the fee market cap scheduler is valid, otherwise false.
 */
export function validateFeeMarketCapScheduler(
  cliffFeeNumerator: bigint,
  numberOfPeriod: number,
  sqrtPriceStepBps: bigint,
  reductionFactor: bigint,
  schedulerExpirationDuration: bigint,
  feeMarketCapSchedulerMode: BaseFeeMode,
  feeVersion: number,
): boolean {
  // doesn't allow zero fee marketcap scheduler
  if (reductionFactor <= 0n) {
    throw new InvalidFeeMarketCapSchedulerError();
  }

  if (sqrtPriceStepBps <= 0n) {
    throw new InvalidFeeMarketCapSchedulerError();
  }

  if (schedulerExpirationDuration <= 0n) {
    throw new InvalidFeeMarketCapSchedulerError();
  }

  if (numberOfPeriod <= 0) {
    throw new InvalidFeeMarketCapSchedulerError();
  }

  const minFeeNumerator = getFeeMarketCapMinBaseFeeNumerator(
    cliffFeeNumerator,
    numberOfPeriod,
    reductionFactor,
    feeMarketCapSchedulerMode,
  );
  const maxFeeNumerator = cliffFeeNumerator;

  validateFeeFraction(minFeeNumerator, BigInt(FEE_DENOMINATOR));
  validateFeeFraction(maxFeeNumerator, BigInt(FEE_DENOMINATOR));

  const maxAllowedFeeNumerator = getMaxFeeNumerator(feeVersion);

  if (
    minFeeNumerator < BigInt(MIN_FEE_NUMERATOR) ||
    maxFeeNumerator > maxAllowedFeeNumerator
  ) {
    throw new ExceedMaxFeeBpsError();
  }

  return true;
}

/**
 * Validates whether the base fee is static for market cap fee scheduler, based on scheduler's expiration
 * @param currentPoint - The current point as bigint.
 * @param activationPoint - The activation point as bigint.
 * @param schedulerExpirationDuration - The scheduler expiration duration as bigint.
 * @returns True if the base fee is static, otherwise false.
 */
export function validateFeeMarketCapBaseFeeIsStatic(
  currentPoint: bigint,
  activationPoint: bigint,
  schedulerExpirationDuration: bigint,
): boolean {
  // schedulerExpirationPoint = activationPoint + schedulerExpirationDuration
  const schedulerExpirationPoint =
    activationPoint + schedulerExpirationDuration;

  return currentPoint > schedulerExpirationPoint;
}

/**
 * Validate rate limiter parameters
 * @param cliffFeeNumerator - Cliff fee numerator
 * @param feeVersion - Fee version
 * @returns Validation result
 */
export function validateFeeRateLimiter(
  cliffFeeNumerator: bigint,
  feeVersion: number,
): boolean {
  if (
    cliffFeeNumerator < BigInt(MIN_FEE_NUMERATOR) ||
    cliffFeeNumerator > getMaxFeeNumerator(feeVersion)
  ) {
    throw new InvalidFeeRateLimiterError(
      "cliffFeeNumerator out of valid range",
    );
  }
  return true;
}

/**
 * Validates that the fee fraction is valid (numerator < denominator, denominator != 0)
 * @param numerator - The numerator of the fee fraction
 * @param denominator - The denominator of the fee fraction
 * @throws Error if the fee fraction is invalid
 */
export function validateFeeFraction(
  numerator: bigint,
  denominator: bigint,
): void {
  if (denominator === 0n || numerator >= denominator) {
    throw new InvalidFeeError();
  }
}

/**
 * Validates that collectFeeMode is a valid enum value.
 * @param collectFeeMode - The collect fee mode value.
 * @throws Error if the collect fee mode is invalid.
 */
export function validateCollectFeeMode(collectFeeMode: number): void {
  const allowed = [
    CollectFeeMode.BothToken,
    CollectFeeMode.OnlyB,
    CollectFeeMode.Compounding,
  ];
  if (!allowed.includes(collectFeeMode)) {
    throw new InvalidCollectFeeModeError();
  }
}

/**
 * Validates that activationType is a valid enum value.
 * @param activationType - The activation type value.
 * @throws Error if the activation type is invalid.
 */
export function validateActivationType(activationType: number): void {
  const allowed = [ActivationType.Timestamp, ActivationType.Slot];
  if (!allowed.includes(activationType)) {
    throw new InvalidActivationTypeError();
  }
}

/**
 * Validates the price range for non-compounding pools.
 * Compounding pools skip this check (they use the full range).
 * @param collectFeeMode - The collect fee mode.
 * @param sqrtMinPrice - The minimum sqrt price.
 * @param sqrtMaxPrice - The maximum sqrt price.
 * @throws Error if the price range is invalid.
 */
export function validatePriceRange(
  collectFeeMode: CollectFeeMode,
  sqrtMinPrice: bigint,
  sqrtMaxPrice: bigint,
): void {
  if (collectFeeMode === CollectFeeMode.Compounding) {
    return;
  }

  if (sqrtMinPrice < MIN_SQRT_PRICE || sqrtMaxPrice > MAX_SQRT_PRICE) {
    throw new InvalidPriceRangeError();
  }

  if (sqrtMinPrice >= sqrtMaxPrice) {
    throw new InvalidPriceRangeError();
  }
}

/**
 * Validates the initial sqrt price based on collect fee mode.
 * - Compounding: initSqrtPrice must be within [MIN_SQRT_PRICE, MAX_SQRT_PRICE].
 * - Non-compounding: initSqrtPrice must be within [sqrtMinPrice, sqrtMaxPrice].
 * @param collectFeeMode - The collect fee mode.
 * @param initSqrtPrice - The initial sqrt price.
 * @param sqrtMinPrice - The minimum sqrt price.
 * @param sqrtMaxPrice - The maximum sqrt price.
 * @throws Error if the initial sqrt price is invalid.
 */
export function validateInitialSqrtPrice(
  collectFeeMode: CollectFeeMode,
  initSqrtPrice: bigint,
  sqrtMinPrice: bigint,
  sqrtMaxPrice: bigint,
): void {
  if (collectFeeMode === CollectFeeMode.Compounding) {
    if (initSqrtPrice < MIN_SQRT_PRICE || initSqrtPrice > MAX_SQRT_PRICE) {
      throw new InvalidPriceRangeError();
    }
  } else {
    if (initSqrtPrice < sqrtMinPrice || initSqrtPrice > sqrtMaxPrice) {
      throw new InvalidPriceRangeError();
    }
  }
}

/**
 * Validates the compounding fee BPS based on collect fee mode.
 * - Compounding pools must have 0 <= compoundingFeeBps <= BASIS_POINT_MAX.
 * - Non-compounding pools must have compoundingFeeBps == 0.
 * @param collectFeeMode - The collect fee mode.
 * @param compoundingFeeBps - The compounding fee in basis points.
 * @throws Error if the compounding fee is invalid.
 */
export function validateCompoundingFee(
  collectFeeMode: CollectFeeMode,
  compoundingFeeBps: number,
): void {
  if (collectFeeMode === CollectFeeMode.Compounding) {
    if (compoundingFeeBps < 0 || compoundingFeeBps > BASIS_POINT_MAX) {
      throw new InvalidCompoundingFeeBpsError();
    }
  } else {
    if (compoundingFeeBps !== 0) {
      throw new InvalidCompoundingFeeBpsError();
    }
  }
}

/**
 * Validates dynamic fee parameters, mirroring the on-chain DynamicFeeParameters::validate().
 * @param dynamicFee - The dynamic fee parameters.
 * @throws Error if any dynamic fee parameter is invalid.
 */
export function validateDynamicFee(dynamicFee: DynamicFee): void {
  if (dynamicFee.binStep !== BIN_STEP_BPS_DEFAULT) {
    throw new InvalidDynamicFeeParametersError();
  }

  if (dynamicFee.binStepU128 !== BIN_STEP_BPS_U128_DEFAULT) {
    throw new InvalidDynamicFeeParametersError();
  }

  if (dynamicFee.filterPeriod >= dynamicFee.decayPeriod) {
    throw new InvalidDynamicFeeParametersError();
  }

  if (dynamicFee.reductionFactor > BASIS_POINT_MAX) {
    throw new InvalidDynamicFeeParametersError();
  }

  if (dynamicFee.variableFeeControl > U24_MAX) {
    throw new InvalidDynamicFeeParametersError();
  }

  if (dynamicFee.maxVolatilityAccumulator > U24_MAX) {
    throw new InvalidDynamicFeeParametersError();
  }
}

/**
 * Rejects deprecated base fee modes for new configs and new pools.
 * Existing RateLimiter pools remain valid for swaps, quotes, and fee updates.
 */
export function assertBaseFeeModeAllowedForNewPool(
  baseFeeMode: BaseFeeMode,
): void {
  if (baseFeeMode === BaseFeeMode.RateLimiter) {
    throw new DeprecatedBaseFeeModeError();
  }
}

/**
 * Validates all pool fee parameters (compounding fee, base fee, and dynamic fee).
 * Mirrors the on-chain PoolFeeParameters::validate().
 * @param poolFees - The pool fees parameters.
 * @param collectFeeMode - The collect fee mode.
 * @param activationType - The activation type.
 * @param feeVersion - The fee version (defaults to CURRENT_POOL_VERSION).
 * @throws Error if any pool fee parameter is invalid.
 */
export function validatePoolFees(
  poolFees: PoolFeesParams,
  collectFeeMode: CollectFeeMode,
  activationType: ActivationType,
  feeVersion: number = CURRENT_POOL_VERSION,
): void {
  validateCompoundingFee(collectFeeMode, poolFees.compoundingFeeBps);

  assertBaseFeeModeAllowedForNewPool(
    getBaseFeeModeFromBorshData(poolFees.baseFee.data),
  );

  const baseFeeHandler = getBaseFeeHandlerFromBorshData(poolFees.baseFee.data);
  baseFeeHandler.validate(collectFeeMode, activationType, feeVersion);

  if (poolFees.dynamicFee) {
    validateDynamicFee(poolFees.dynamicFee);
  }
}

/**
 * Validates all parameters for customizable pool creation, mirroring
 * the on-chain InitializeCustomizablePoolParameters::validate().
 * Call this before sending pool creation transactions to surface invalid
 * configurations early with descriptive errors.
 * @throws Error if any parameter is invalid.
 */
export function validateCustomizablePoolParams(params: {
  collectFeeMode: number;
  activationType: number;
  sqrtMinPrice: bigint;
  sqrtMaxPrice: bigint;
  initSqrtPrice: bigint;
  liquidityDelta: bigint;
  tokenAAmount: bigint;
  tokenBAmount: bigint;
  tokenAMint: Address;
  tokenBMint: Address;
  poolFees: PoolFeesParams;
}): void {
  const {
    collectFeeMode,
    activationType,
    sqrtMinPrice,
    sqrtMaxPrice,
    initSqrtPrice,
    liquidityDelta,
    tokenAAmount,
    tokenBAmount,
    tokenAMint,
    tokenBMint,
    poolFees,
  } = params;

  validateTokenMints(tokenAMint, tokenBMint);
  validateActivationType(activationType);
  validateCollectFeeMode(collectFeeMode);

  const cfm = collectFeeMode as CollectFeeMode;
  const at = activationType as ActivationType;

  validatePriceRange(cfm, sqrtMinPrice, sqrtMaxPrice);
  validateInitialSqrtPrice(cfm, initSqrtPrice, sqrtMinPrice, sqrtMaxPrice);

  if (liquidityDelta <= 0n) {
    throw new InvalidMinimumLiquidityError();
  }

  if (cfm === CollectFeeMode.Compounding) {
    if (liquidityDelta <= DEAD_LIQUIDITY) {
      throw new InvalidMinimumLiquidityError(
        "Compounding pool liquidity must be greater than DEAD_LIQUIDITY",
      );
    }
  }

  if (tokenAAmount <= 0n && tokenBAmount <= 0n) {
    throw new AmountIsZeroError();
  }

  validatePoolFees(poolFees, cfm, at);
}

/**
 * Validates that tokenAMint and tokenBMint are different.
 * @param tokenAMint - Token A mint address.
 * @param tokenBMint - Token B mint address.
 * @throws SameTokenMintsError if the mints are identical.
 * @throws UnsupportedNativeMintToken2022Error if either mint is Token-2022 wrapped SOL.
 */
export function validateTokenMints(
  tokenAMint: Address,
  tokenBMint: Address,
): void {
  if (tokenAMint === tokenBMint) {
    throw new SameTokenMintsError();
  }

  validateNotNativeMintToken2022(tokenAMint);
  validateNotNativeMintToken2022(tokenBMint);
}

/**
 * Rejects Token-2022 wrapped SOL. On-chain this check cannot be skipped.
 */
export function validateNotNativeMintToken2022(mint: Address): void {
  if (mint === NATIVE_MINT_2022) {
    throw new UnsupportedNativeMintToken2022Error();
  }
}

/**
 * Validates basic pool creation parameters for static-config pools.
 * @throws Error if any parameter is invalid.
 */
export function validateCreatePoolParams(params: {
  tokenAMint: Address;
  tokenBMint: Address;
  liquidityDelta: bigint;
  tokenAAmount: bigint;
  tokenBAmount: bigint;
}): void {
  const { tokenAMint, tokenBMint, liquidityDelta, tokenAAmount, tokenBAmount } =
    params;

  validateTokenMints(tokenAMint, tokenBMint);

  if (liquidityDelta <= 0n) {
    throw new InvalidMinimumLiquidityError();
  }

  if (tokenAAmount <= 0n && tokenBAmount <= 0n) {
    throw new AmountIsZeroError();
  }
}

/**
 * Validates addLiquidity parameters.
 * @throws InvalidParametersError if liquidityDelta is not positive.
 */
export function validateAddLiquidityParams(liquidityDelta: bigint): void {
  if (liquidityDelta <= 0n) {
    throw new InvalidParametersError("liquidityDelta must be greater than 0");
  }
}

/**
 * Validates removeLiquidity parameters.
 * @throws InvalidParametersError if liquidityDelta is not positive.
 */
export function validateRemoveLiquidityParams(liquidityDelta: bigint): void {
  if (liquidityDelta <= 0n) {
    throw new InvalidParametersError("liquidityDelta must be greater than 0");
  }
}

/**
 * Validates split position parameters (v1 percentage-based).
 * Each percentage must be <= 100, and at least one must be > 0.
 * @throws InvalidSplitPositionParametersError if any percentage is invalid.
 */
export function validateSplitPositionParams(params: {
  permanentLockedLiquidityPercentage: number;
  unlockedLiquidityPercentage: number;
  feeAPercentage: number;
  feeBPercentage: number;
  reward0Percentage: number;
  reward1Percentage: number;
  innerVestingLiquidityPercentage: number;
}): void {
  const {
    permanentLockedLiquidityPercentage,
    unlockedLiquidityPercentage,
    feeAPercentage,
    feeBPercentage,
    reward0Percentage,
    reward1Percentage,
    innerVestingLiquidityPercentage,
  } = params;

  const percentages = [
    permanentLockedLiquidityPercentage,
    unlockedLiquidityPercentage,
    feeAPercentage,
    feeBPercentage,
    reward0Percentage,
    reward1Percentage,
    innerVestingLiquidityPercentage,
  ];

  for (const pct of percentages) {
    if (pct > 100 || pct < 0) {
      throw new InvalidSplitPositionParametersError(
        "Each percentage must be <= 100",
      );
    }
  }

  if (percentages.every((pct) => pct === 0)) {
    throw new InvalidSplitPositionParametersError(
      "At least one percentage must be greater than 0",
    );
  }
}

/**
 * Validates split position 2 parameters (numerator-based).
 * The numerator must be > 0 and <= SPLIT_POSITION_DENOMINATOR.
 * @throws InvalidSplitPositionParametersError if numerator is invalid.
 */
export function validateSplitPosition2Params(numerator: number): void {
  if (numerator <= 0 || numerator > SPLIT_POSITION_DENOMINATOR) {
    throw new InvalidSplitPositionParametersError(
      `numerator must be in (0, ${SPLIT_POSITION_DENOMINATOR}]`,
    );
  }
}

/**
 * Validates lock position vesting parameters (non-time-dependent checks).
 * @throws InvalidVestingInfoError if any parameter is invalid.
 */
export function validateLockPositionParams(params: {
  numberOfPeriod: number;
  periodFrequency: bigint;
  cliffUnlockLiquidity: bigint;
  liquidityPerPeriod: bigint;
  /** `null` for a schedule that starts now. Not checked when it is omitted. */
  cliffPoint?: bigint | null;
}): void {
  const {
    numberOfPeriod,
    periodFrequency,
    cliffUnlockLiquidity,
    liquidityPerPeriod,
    cliffPoint,
  } = params;

  if (numberOfPeriod < 0) {
    throw new InvalidVestingInfoError("numberOfPeriod must be >= 0");
  }

  if (numberOfPeriod === 0 && cliffPoint === null) {
    throw new InvalidVestingInfoError(
      "numberOfPeriod must be greater than 0 without a cliffPoint",
    );
  }

  if (numberOfPeriod > 0) {
    if (periodFrequency <= 0n || liquidityPerPeriod <= 0n) {
      throw new InvalidVestingInfoError(
        "periodFrequency and liquidityPerPeriod must be greater than 0 when numberOfPeriod > 0",
      );
    }
  }

  const totalLockAmount =
    cliffUnlockLiquidity + liquidityPerPeriod * BigInt(numberOfPeriod);
  if (totalLockAmount <= 0n) {
    throw new InvalidVestingInfoError(
      "Total lock amount must be greater than 0",
    );
  }
}

/**
 * Validates a reward index is within bounds.
 * @throws InvalidRewardIndexError if index >= NUM_REWARDS.
 */
export function validateRewardIndex(rewardIndex: number): void {
  if (rewardIndex < 0 || rewardIndex >= NUM_REWARDS) {
    throw new InvalidRewardIndexError(
      `rewardIndex must be in [0, ${NUM_REWARDS})`,
    );
  }
}

/**
 * Validates a reward duration is within the allowed range.
 * @throws InvalidRewardDurationError if duration is out of range.
 */
export function validateRewardDuration(rewardDuration: bigint): void {
  if (
    rewardDuration < BigInt(MIN_REWARD_DURATION) ||
    rewardDuration > BigInt(MAX_REWARD_DURATION)
  ) {
    throw new InvalidRewardDurationError(
      `rewardDuration must be between ${MIN_REWARD_DURATION} and ${MAX_REWARD_DURATION} seconds`,
    );
  }
}
