import { getU64Codec, type ReadonlyUint8Array } from "@solana/kit";
import {
  ActivationType,
  BaseFee,
  BaseFeeMode,
  CpAmmRpc,
  DynamicFee,
  PoolStatus,
} from "../types";
import {
  DeprecatedBaseFeeModeError,
  InvalidDynamicFeeParametersError,
} from "../errors";
import {
  BASIS_POINT_MAX,
  BIN_STEP_BPS_DEFAULT,
  BIN_STEP_BPS_U128_DEFAULT,
  CURRENT_POOL_VERSION,
  DYNAMIC_FEE_DECAY_PERIOD_DEFAULT,
  DYNAMIC_FEE_FILTER_PERIOD_DEFAULT,
  DYNAMIC_FEE_REDUCTION_FACTOR_DEFAULT,
  FEE_DENOMINATOR,
  MAX_PRICE_CHANGE_BPS_DEFAULT,
  ONE_Q64,
  U24_MAX,
} from "../constants";
import { getMaxFeeBps } from "../math";
import Decimal from "decimal.js";
import {
  encodeFeeMarketCapSchedulerParams,
  encodeFeeTimeSchedulerParams,
} from "./feeCodec";

const feeSchedulerSecondFactorCodec = getU64Codec();

function toNumber(value: bigint): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    throw new Error("Number can only safely store up to 53 bits");
  }
  return number;
}

/**
 * Gets the current point
 * @param rpc - The RPC
 * @param activationType - The activation type
 * @returns The current point
 */
export async function getCurrentPoint(
  rpc: CpAmmRpc,
  activationType: ActivationType,
): Promise<bigint> {
  const currentSlot = await rpc.getSlot().send();

  if (activationType === ActivationType.Slot) {
    return currentSlot;
  } else {
    // The RPC answers null when it has no block time for the slot, which the Kit return type leaves out.
    const currentTime = await rpc.getBlockTime(currentSlot).send();
    if (currentTime === null) {
      throw new Error(`Block time is unavailable for slot ${currentSlot}`);
    }
    return currentTime;
  }
}

/**
 * Checks if the swap is enabled
 * @param pool - The pool
 * @param currentPoint - The current point
 * @returns True if the swap is enabled, false otherwise
 */
export function isSwapEnabled(
  pool: { poolStatus: PoolStatus; activationPoint: bigint },
  currentPoint: bigint,
): boolean {
  return (
    pool.poolStatus === PoolStatus.Enable &&
    currentPoint >= pool.activationPoint
  );
}

/**
 * Converts the value to a fee scheduler second factor
 * @param value - The value to convert
 * @returns The fee scheduler second factor
 */
export function convertToFeeSchedulerSecondFactor(
  value: bigint,
): ReadonlyUint8Array {
  return feeSchedulerSecondFactorCodec.encode(value);
}

/**
 * Parses the fee scheduler second factor
 * @param secondFactor - The fee scheduler second factor
 * @returns The fee scheduler second factor
 */
export function parseFeeSchedulerSecondFactor(
  secondFactor: ReadonlyUint8Array,
): bigint {
  return feeSchedulerSecondFactorCodec.decode(secondFactor);
}

/**
 * Converts basis points (bps) to a fee numerator
 * 1 bps = 0.01% = 0.0001 in decimal
 *
 * @param bps - The value in basis points [1-10_000]
 * @returns The equivalent fee numerator
 */
export function bpsToFeeNumerator(bps: number): bigint {
  return BigInt(Math.round(bps * FEE_DENOMINATOR)) / BigInt(BASIS_POINT_MAX);
}

/**
 * Converts a fee numerator back to basis points (bps)
 *
 * @param feeNumerator - The fee numerator to convert
 * @returns The equivalent value in basis points [1-10_000]
 */
export function feeNumeratorToBps(feeNumerator: bigint): number {
  return toNumber(
    (feeNumerator * BigInt(BASIS_POINT_MAX)) / BigInt(FEE_DENOMINATOR),
  );
}

/**
 * Converts the amount to lamports
 * @param amount - The amount to convert
 * @param tokenDecimal - The token decimal
 * @returns The amount in lamports
 */
export function convertToLamports(
  amount: number | string,
  tokenDecimal: number,
): bigint {
  const valueInLamports = new Decimal(amount).mul(
    Decimal.pow(10, tokenDecimal),
  );
  return fromDecimalToBN(valueInLamports);
}

/**
 * Converts the value to a bigint
 * @param value - The value to convert
 * @returns The value in bigint
 */
export function fromDecimalToBN(value: Decimal): bigint {
  return BigInt(value.floor().toFixed());
}

/**
 * Gets the fee scheduler parameters
 * @param startingBaseFeeBps - The starting base fee in basis points
 * @param endingBaseFeeBps - The ending base fee in basis points
 * @param baseFeeMode - The base fee mode
 * @param numberOfPeriod - The number of periods
 * @param totalDuration - The total duration
 * @param poolVersion - The pool version
 * @returns The fee scheduler parameters
 */
export function getFeeTimeSchedulerParams(
  startingBaseFeeBps: number,
  endingBaseFeeBps: number,
  baseFeeMode: BaseFeeMode,
  numberOfPeriod: number,
  totalDuration: number,
): BaseFee {
  if (startingBaseFeeBps == endingBaseFeeBps) {
    if (numberOfPeriod != 0 || totalDuration != 0) {
      throw new Error("numberOfPeriod and totalDuration must both be zero");
    }

    const data = encodeFeeTimeSchedulerParams(
      bpsToFeeNumerator(startingBaseFeeBps),
      0,
      0n,
      0n,
      BaseFeeMode.FeeTimeSchedulerLinear,
    );

    return { data };
  }

  if (numberOfPeriod <= 0) {
    throw new Error("Total periods must be greater than zero");
  }

  const poolMaxFeeBps = getMaxFeeBps(CURRENT_POOL_VERSION);

  if (startingBaseFeeBps > poolMaxFeeBps) {
    throw new Error(
      `startingBaseFeeBps (${startingBaseFeeBps} bps) exceeds maximum allowed value of ${poolMaxFeeBps} bps`,
    );
  }

  if (endingBaseFeeBps > startingBaseFeeBps) {
    throw new Error(
      "endingBaseFeeBps bps must be less than or equal to startingBaseFeeBps bps",
    );
  }

  if (numberOfPeriod == 0 || totalDuration == 0) {
    throw new Error(
      "numberOfPeriod and totalDuration must both greater than zero",
    );
  }

  const maxBaseFeeNumerator = bpsToFeeNumerator(startingBaseFeeBps);

  const minBaseFeeNumerator = bpsToFeeNumerator(endingBaseFeeBps);

  const periodFrequency = BigInt(Math.trunc(totalDuration / numberOfPeriod));

  let reductionFactor: bigint;
  if (baseFeeMode == BaseFeeMode.FeeTimeSchedulerLinear) {
    const totalReduction = maxBaseFeeNumerator - minBaseFeeNumerator;
    reductionFactor = totalReduction / BigInt(numberOfPeriod);
  } else {
    const ratio = toNumber(minBaseFeeNumerator) / toNumber(maxBaseFeeNumerator);
    const decayBase = Math.pow(ratio, 1 / numberOfPeriod);
    reductionFactor = BigInt(Math.trunc(BASIS_POINT_MAX * (1 - decayBase)));
  }

  const data = encodeFeeTimeSchedulerParams(
    maxBaseFeeNumerator,
    numberOfPeriod,
    periodFrequency,
    reductionFactor,
    baseFeeMode,
  );

  return { data };
}

/**
 * Computes the sqrtPriceStepBps needed so that the fee schedule is fully
 * exhausted when spot price reaches a given multiple of the initial price.
 * @param priceMultiple - Target spot-price multiple (e.g. 1000 for 1000x)
 * @param numberOfPeriod - Number of fee reduction periods
 * @returns The sqrtPriceStepBps value to use on-chain
 */
export function computeSqrtPriceStepBps(
  priceMultiple: number,
  numberOfPeriod: number,
): number {
  if (priceMultiple <= 1) {
    throw new Error("priceMultiple must be greater than 1");
  }
  if (numberOfPeriod <= 0) {
    throw new Error("numberOfPeriod must be greater than 0");
  }
  const sqrtPriceStepBps = Math.floor(
    ((Math.sqrt(priceMultiple) - 1) * BASIS_POINT_MAX) / numberOfPeriod,
  );
  if (sqrtPriceStepBps <= 0) {
    throw new Error(
      "Computed sqrtPriceStepBps is 0 — increase priceMultiple or decrease numberOfPeriod",
    );
  }
  return sqrtPriceStepBps;
}

/**
 * Gets the fee market cap scheduler parameters. Derives sqrtPriceStepBps
 * automatically from `priceMultiple` so the fee schedule is fully exhausted
 * when the spot price grows by that multiple from the initial price.
 *
 * @param startingBaseFeeBps - Starting (max) fee in basis points
 * @param endingBaseFeeBps - Ending (min) fee in basis points
 * @param baseFeeMode - Linear or exponential decay
 * @param numberOfPeriod - Number of fee reduction periods
 * @param priceMultiple - Target spot-price multiple from the initial price (e.g. 1000 for 1000x). Must be > 1.
 * @param schedulerExpirationDuration - Seconds, or slots for a pool with slot activation, after which the schedule expires to the ending fee regardless of price
 * @returns BaseFee with the computed sqrtPriceStepBps encoded
 */
export function getFeeMarketCapSchedulerParams(
  startingBaseFeeBps: number,
  endingBaseFeeBps: number,
  baseFeeMode: BaseFeeMode,
  numberOfPeriod: number,
  priceMultiple: number,
  schedulerExpirationDuration: number,
): BaseFee {
  if (numberOfPeriod <= 0) {
    throw new Error("Total periods must be greater than zero");
  }

  if (priceMultiple <= 1) {
    throw new Error("priceMultiple must be greater than 1");
  }

  const poolMaxFeeBps = getMaxFeeBps(CURRENT_POOL_VERSION);

  if (startingBaseFeeBps <= endingBaseFeeBps) {
    throw new Error(
      `startingBaseFeeBps (${startingBaseFeeBps} bps) must be greater than endingBaseFeeBps (${endingBaseFeeBps} bps)`,
    );
  }

  if (startingBaseFeeBps > poolMaxFeeBps) {
    throw new Error(
      `startingBaseFeeBps (${startingBaseFeeBps} bps) exceeds maximum allowed value of ${poolMaxFeeBps} bps`,
    );
  }

  if (schedulerExpirationDuration == 0) {
    throw new Error("schedulerExpirationDuration must be greater than zero");
  }

  const sqrtPriceStepBps = computeSqrtPriceStepBps(
    priceMultiple,
    numberOfPeriod,
  );

  const maxBaseFeeNumerator = bpsToFeeNumerator(startingBaseFeeBps);
  const minBaseFeeNumerator = bpsToFeeNumerator(endingBaseFeeBps);

  let reductionFactor: bigint;

  if (baseFeeMode == BaseFeeMode.FeeMarketCapSchedulerLinear) {
    const totalReduction = maxBaseFeeNumerator - minBaseFeeNumerator;
    reductionFactor = totalReduction / BigInt(numberOfPeriod);
  } else {
    const ratio = toNumber(minBaseFeeNumerator) / toNumber(maxBaseFeeNumerator);
    const decayBase = Math.pow(ratio, 1 / numberOfPeriod);
    reductionFactor = BigInt(Math.trunc(BASIS_POINT_MAX * (1 - decayBase)));
  }

  const data = encodeFeeMarketCapSchedulerParams(
    maxBaseFeeNumerator,
    numberOfPeriod,
    sqrtPriceStepBps,
    schedulerExpirationDuration,
    reductionFactor,
    baseFeeMode,
  );

  return { data };
}

/**
 * Gets the base fee parameters
 * @param baseFeeParams - The base fee parameters
 * @returns The base fee parameters
 */
export function getBaseFeeParams(baseFeeParams: {
  baseFeeMode: BaseFeeMode;
  rateLimiterParam?: {
    baseFeeBps: number;
    feeIncrementBps: number;
    referenceAmount: number;
    maxLimiterDuration: number;
    maxFeeBps: number;
  };
  feeTimeSchedulerParam?: {
    startingFeeBps: number;
    endingFeeBps: number;
    numberOfPeriod: number;
    totalDuration: number;
  };
  feeMarketCapSchedulerParam?: {
    startingFeeBps: number;
    endingFeeBps: number;
    numberOfPeriod: number;
    priceMultiple: number;
    schedulerExpirationDuration: number;
  };
}): BaseFee {
  switch (baseFeeParams.baseFeeMode) {
    case BaseFeeMode.FeeTimeSchedulerLinear:
    case BaseFeeMode.FeeTimeSchedulerExponential: {
      if (!baseFeeParams.feeTimeSchedulerParam) {
        throw new Error(
          "Fee scheduler parameters are required for FeeTimeScheduler mode",
        );
      }
      const { startingFeeBps, endingFeeBps, numberOfPeriod, totalDuration } =
        baseFeeParams.feeTimeSchedulerParam;
      return getFeeTimeSchedulerParams(
        startingFeeBps,
        endingFeeBps,
        baseFeeParams.baseFeeMode,
        numberOfPeriod,
        totalDuration,
      );
    }
    case BaseFeeMode.RateLimiter: {
      throw new DeprecatedBaseFeeModeError();
    }
    case BaseFeeMode.FeeMarketCapSchedulerLinear:
    case BaseFeeMode.FeeMarketCapSchedulerExponential: {
      if (!baseFeeParams.feeMarketCapSchedulerParam) {
        throw new Error(
          "Fee scheduler parameters are required for FeeMarketCapScheduler mode",
        );
      }
      const {
        startingFeeBps,
        endingFeeBps,
        numberOfPeriod,
        priceMultiple,
        schedulerExpirationDuration,
      } = baseFeeParams.feeMarketCapSchedulerParam;
      return getFeeMarketCapSchedulerParams(
        startingFeeBps,
        endingFeeBps,
        baseFeeParams.baseFeeMode,
        numberOfPeriod,
        priceMultiple,
        schedulerExpirationDuration,
      );
    }
    default:
      throw new Error("Invalid base fee mode");
  }
}

/**
 * Gets the dynamic fee parameters
 * @param baseFeeBps - The base fee in basis points
 * @param maxPriceChangeBps - The max price change in basis points
 * @returns The dynamic fee parameters
 */
export function getDynamicFeeParams(
  baseFeeBps: number,
  maxPriceChangeBps: number = MAX_PRICE_CHANGE_BPS_DEFAULT, // default 15%
): DynamicFee {
  if (maxPriceChangeBps > MAX_PRICE_CHANGE_BPS_DEFAULT) {
    throw new Error(
      `maxPriceChangeBps (${maxPriceChangeBps} bps) must be less than or equal to ${MAX_PRICE_CHANGE_BPS_DEFAULT}`,
    );
  }

  const priceRatio = maxPriceChangeBps / BASIS_POINT_MAX + 1;
  // Q64
  const sqrtPriceRatioQ64 = BigInt(
    Decimal.sqrt(priceRatio.toString())
      .mul(Decimal.pow(2, 64))
      .floor()
      .toFixed(),
  );
  const deltaBinId =
    ((sqrtPriceRatioQ64 - ONE_Q64) / BIN_STEP_BPS_U128_DEFAULT) * 2n;

  const maxVolatilityAccumulator = deltaBinId * BigInt(BASIS_POINT_MAX);

  const tooSmall = `maxPriceChangeBps (${maxPriceChangeBps} bps) is too small for a base fee of ${baseFeeBps} bps`;
  if (maxVolatilityAccumulator <= 0n) {
    throw new InvalidDynamicFeeParametersError(tooSmall);
  }

  const squareVfaBin =
    (maxVolatilityAccumulator * BigInt(BIN_STEP_BPS_DEFAULT)) ** 2n;

  const baseFeeNumerator = bpsToFeeNumerator(baseFeeBps);
  const maxDynamicFeeNumerator = (baseFeeNumerator * 20n) / 100n; // default max dynamic fee = 20% of base fee.
  const vFee = maxDynamicFeeNumerator * 100_000_000_000n - 99_999_999_999n;

  const variableFeeControl = vFee / squareVfaBin;

  if (maxVolatilityAccumulator > U24_MAX || variableFeeControl > U24_MAX) {
    throw new InvalidDynamicFeeParametersError(tooSmall);
  }

  return {
    binStep: BIN_STEP_BPS_DEFAULT,
    binStepU128: BIN_STEP_BPS_U128_DEFAULT,
    filterPeriod: DYNAMIC_FEE_FILTER_PERIOD_DEFAULT,
    decayPeriod: DYNAMIC_FEE_DECAY_PERIOD_DEFAULT,
    reductionFactor: DYNAMIC_FEE_REDUCTION_FACTOR_DEFAULT,
    maxVolatilityAccumulator: toNumber(maxVolatilityAccumulator),
    variableFeeControl: toNumber(variableFeeControl),
  };
}
