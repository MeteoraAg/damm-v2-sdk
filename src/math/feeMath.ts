import {
  BASIS_POINT_MAX,
  FEE_DENOMINATOR,
  MAX_FEE_BPS_V0,
  MAX_FEE_BPS_V1,
  MAX_FEE_NUMERATOR_V0,
  MAX_FEE_NUMERATOR_V1,
  ONE_Q64,
  SCALE_OFFSET,
  U128_MAX,
} from "../constants";
import type { PoolFeesStruct } from "../generated";
import { mulDiv, pow } from "./utilsMath";
import {
  CollectFeeMode,
  FeeMode,
  FeeOnAmountResult,
  Rounding,
  SplitFees,
  TradeDirection,
} from "../types";
import {
  getBaseFeeHandlerFromPodAlignedData,
  getDynamicFeeNumerator,
} from "./poolFees";
import {
  InvalidCollectFeeModeError,
  InvalidFeeError,
  InvalidPoolVersionError,
  MathOverflowError,
} from "../errors";

/**
 * Converts basis points to a numerator
 * @param bps - The basis points
 * @param feeDenominator - The fee denominator
 * @returns The numerator
 */
export function toNumerator(bps: bigint, feeDenominator: bigint): bigint {
  const numerator = mulDiv(
    bps,
    feeDenominator,
    BigInt(BASIS_POINT_MAX),
    Rounding.Down,
  );
  return numerator;
}

/**
 * Gets the fee in a period
 * @param cliffFeeNumerator - The cliff fee numerator
 * @param reductionFactor - The reduction factor
 * @param passedPeriod - The passed period
 * @returns The fee in a period
 */
export function getFeeInPeriod(
  cliffFeeNumerator: bigint,
  reductionFactor: bigint,
  passedPeriod: number,
): bigint {
  if (reductionFactor === 0n) {
    return cliffFeeNumerator;
  }

  // Make bin_step into Q64x64, and divided by BASIS_POINT_MAX. If bin_step = 1, we get 0.0001 in Q64x64
  const bps =
    (reductionFactor << BigInt(SCALE_OFFSET)) / BigInt(BASIS_POINT_MAX);
  const base = ONE_Q64 - bps;
  const result = pow(base, BigInt(passedPeriod));

  if (result > U128_MAX) {
    throw new MathOverflowError();
  }

  const fee = (result * cliffFeeNumerator) >> BigInt(SCALE_OFFSET);

  return fee;
}

/**
 * Gets the fee mode
 * @param collectFeeMode - The collect fee mode
 * @param tradeDirection - The trade direction
 * @param hasReferral - The has referral
 * @returns The fee mode
 */
export function getFeeMode(
  collectFeeMode: CollectFeeMode,
  tradeDirection: TradeDirection,
  hasReferral: boolean,
): FeeMode {
  let feesOnInput: boolean;
  let feesOnTokenA: boolean;

  switch (collectFeeMode) {
    case CollectFeeMode.BothToken:
      switch (tradeDirection) {
        case TradeDirection.AtoB:
          feesOnInput = false;
          feesOnTokenA = false;
          break;
        case TradeDirection.BtoA:
          feesOnInput = false;
          feesOnTokenA = true;
          break;
      }
      break;
    case CollectFeeMode.OnlyB:
      switch (tradeDirection) {
        case TradeDirection.AtoB:
          feesOnInput = false;
          feesOnTokenA = false;
          break;
        case TradeDirection.BtoA:
          feesOnInput = true;
          feesOnTokenA = false;
          break;
      }
      break;
    case CollectFeeMode.Compounding:
      switch (tradeDirection) {
        case TradeDirection.AtoB:
          feesOnInput = false;
          feesOnTokenA = false;
          break;
        case TradeDirection.BtoA:
          feesOnInput = true;
          feesOnTokenA = false;
          break;
      }
      break;
    default:
      throw new InvalidCollectFeeModeError();
  }

  return {
    feesOnInput,
    feesOnTokenA,
    hasReferral,
  };
}

/**
 * Gets the total fee numerator
 * @param poolFees - The pool fees
 * @param baseFeeNumerator - The base fee numerator
 * @param maxFeeNumerator - The max fee numerator
 * @returns The total fee numerator
 */
export function getTotalFeeNumerator(
  poolFees: PoolFeesStruct,
  baseFeeNumerator: bigint,
  maxFeeNumerator: bigint,
): bigint {
  let dynamicFeeNumerator = 0n;

  if (poolFees.dynamicFee.initialized !== 0) {
    dynamicFeeNumerator = getDynamicFeeNumerator(
      poolFees.dynamicFee.volatilityAccumulator,
      BigInt(poolFees.dynamicFee.binStep),
      BigInt(poolFees.dynamicFee.variableFeeControl),
    );
  }

  const totalFeeNumerator = dynamicFeeNumerator + baseFeeNumerator;

  return totalFeeNumerator < maxFeeNumerator
    ? totalFeeNumerator
    : maxFeeNumerator;
}

/**
 * Gets the total trading fee numerator, capped at maxFeeNumerator
 * @param poolFees - The pool fees
 * @param currentPoint - The current point
 * @param activationPoint - The activation point
 * @param maxFeeNumerator - The max fee numerator
 * @param sqrtPrice - The current sqrt price of the pool
 * @returns The total trading fee numerator
 */
export function getTotalTradingFeeNumerator(
  poolFees: PoolFeesStruct,
  currentPoint: bigint,
  activationPoint: bigint,
  maxFeeNumerator: bigint,
  sqrtPrice: bigint,
): bigint {
  const baseFeeHandler = getBaseFeeHandlerFromPodAlignedData(
    poolFees.baseFee.baseFeeInfo.data,
  );

  const baseFeeNumerator = baseFeeHandler.getCurrentBaseFeeNumerator(
    currentPoint,
    activationPoint,
    poolFees.initSqrtPrice,
    sqrtPrice,
  );

  return getTotalFeeNumerator(poolFees, baseFeeNumerator, maxFeeNumerator);
}

/**
 * Splits the fees into protocol, claiming, compounding, and referral portions.
 *
 *
 * @param poolFees - The pool fees
 * @param feeAmount - The fee amount
 * @param hasReferral - Whether a referral account is present
 * @returns The split fees
 */
export function splitFees(
  poolFees: PoolFeesStruct,
  feeAmount: bigint,
  hasReferral: boolean,
): SplitFees {
  // protocol_fee = fee_amount * protocol_fee_percent / 100 (rounded down)
  let protocolFee = mulDiv(
    feeAmount,
    BigInt(poolFees.protocolFeePercent),
    100n,
    Rounding.Down,
  );

  // trading_fee = fee_amount - protocol_fee
  let tradingFee = feeAmount - protocolFee;

  // compounding/claiming split from claiming_fee
  const compoundingFeeBps = BigInt(poolFees.compoundingFeeBps);

  let compoundingFee: bigint;
  let claimingFee: bigint;
  if (compoundingFeeBps > 0n) {
    // compounding_fee = trading_fee * compounding_fee_bps / MAX_BASIS_POINT (rounded down)
    compoundingFee = mulDiv(
      tradingFee,
      compoundingFeeBps,
      BigInt(BASIS_POINT_MAX),
      Rounding.Down,
    );
    // claiming_fee = trading_fee - compounding_fee
    claimingFee = tradingFee - compoundingFee;
  } else {
    compoundingFee = 0n;
    claimingFee = tradingFee;
  }

  // referral_fee = protocol_fee * referral_fee_percent / 100 (rounded down)
  let referralFee: bigint;
  if (hasReferral) {
    referralFee = mulDiv(
      protocolFee,
      BigInt(poolFees.referralFeePercent),
      100n,
      Rounding.Down,
    );
  } else {
    referralFee = 0n;
  }

  // protocol_fee = protocol_fee - referral_fee
  protocolFee = protocolFee - referralFee;

  return {
    claimingFee,
    compoundingFee,
    protocolFee,
    referralFee,
  };
}

/**
 * Gets the fee on amount
 * @param poolFees - The pool fees
 * @param amount - The amount
 * @param tradeFeeNumerator - The trade fee numerator
 * @param hasReferral - Whether a referral account is present
 * @returns The fee on amount result
 */
export function getFeeOnAmount(
  poolFees: PoolFeesStruct,
  amount: bigint,
  tradeFeeNumerator: bigint,
  hasReferral: boolean,
): FeeOnAmountResult {
  const { excludedFeeAmount, tradingFee } = getExcludedFeeAmount(
    tradeFeeNumerator,
    amount,
  );

  const splitFeesResult = splitFees(poolFees, tradingFee, hasReferral);

  return {
    amount: excludedFeeAmount,
    claimingFee: splitFeesResult.claimingFee,
    compoundingFee: splitFeesResult.compoundingFee,
    protocolFee: splitFeesResult.protocolFee,
    referralFee: splitFeesResult.referralFee,
  };
}

/**
 * Calculates the excluded fee amount and trading fee from an included fee amount
 * @param tradeFeeNumerator - The fee numerator
 * @param includedFeeAmount - The amount that includes the fee
 * @returns Tuple of [excluded_fee_amount, trading_fee]
 */
export function getExcludedFeeAmount(
  tradeFeeNumerator: bigint,
  includedFeeAmount: bigint,
): { excludedFeeAmount: bigint; tradingFee: bigint } {
  const tradingFee = mulDiv(
    includedFeeAmount,
    tradeFeeNumerator,
    BigInt(FEE_DENOMINATOR),
    Rounding.Up,
  );
  const excludedFeeAmount = includedFeeAmount - tradingFee;

  return { excludedFeeAmount, tradingFee };
}

/**
 * Calculates the included fee amount and fee amount from an excluded fee amount
 * @param tradeFeeNumerator - The fee numerator
 * @param excludedFeeAmount - The amount that excludes the fee
 * @returns Tuple of [included_fee_amount, fee_amount]
 */
export function getIncludedFeeAmount(
  tradeFeeNumerator: bigint,
  excludedFeeAmount: bigint,
): { includedFeeAmount: bigint; feeAmount: bigint } {
  const denominator = BigInt(FEE_DENOMINATOR) - tradeFeeNumerator;
  if (denominator === 0n || denominator < 0n) {
    throw new InvalidFeeError("Fee denominator must be positive and non-zero");
  }

  const includedFeeAmount = mulDiv(
    excludedFeeAmount,
    BigInt(FEE_DENOMINATOR),
    denominator,
    Rounding.Up,
  );

  const feeAmount = includedFeeAmount - excludedFeeAmount;

  return { includedFeeAmount, feeAmount };
}

/**
 * Gets the max fee numerator
 * @param feeVersion - The fee version
 * @returns The max fee numerator
 */
export function getMaxFeeNumerator(feeVersion: number): bigint {
  switch (feeVersion) {
    case 0:
      return BigInt(MAX_FEE_NUMERATOR_V0);
    case 1:
      return BigInt(MAX_FEE_NUMERATOR_V1);
    default:
      throw new InvalidPoolVersionError();
  }
}

/**
 * Gets the max fee bps
 * @param poolVersion - The pool version
 * @returns The max fee bps
 */
export function getMaxFeeBps(feeVersion: number): number {
  switch (feeVersion) {
    case 0:
      return MAX_FEE_BPS_V0;
    case 1:
      return MAX_FEE_BPS_V1;
    default:
      throw new InvalidPoolVersionError();
  }
}
