import { BaseFeeMode } from "../../../types";
import { BASIS_POINT_MAX } from "../../../constants";
import {
  getFeeNumeratorOnExponentialFeeScheduler,
  getFeeNumeratorOnLinearFeeScheduler,
} from "./feeScheduler";
import { InvalidBaseFeeModeError } from "../../../errors";

/**
 * Gets the base fee numerator by period for the market cap fee scheduler.
 * @param cliffFeeNumerator - The cliff fee numerator.
 * @param numberOfPeriod - The number of periods.
 * @param period - The period.
 * @param reductionFactor - The reduction factor.
 * @param feeMarketCapSchedulerMode - The fee scheduler mode.
 * @returns The base fee numerator by period.
 */
export function getFeeMarketCapBaseFeeNumeratorByPeriod(
  cliffFeeNumerator: bigint,
  numberOfPeriod: number,
  period: bigint,
  reductionFactor: bigint,
  feeMarketCapSchedulerMode: BaseFeeMode,
): bigint {
  const periodNumber = Math.min(Number(period), numberOfPeriod);

  switch (feeMarketCapSchedulerMode) {
    case BaseFeeMode.FeeMarketCapSchedulerLinear: {
      const feeNumerator = getFeeNumeratorOnLinearFeeScheduler(
        cliffFeeNumerator,
        reductionFactor,
        periodNumber,
      );
      return feeNumerator;
    }
    case BaseFeeMode.FeeMarketCapSchedulerExponential: {
      const feeNumerator = getFeeNumeratorOnExponentialFeeScheduler(
        cliffFeeNumerator,
        reductionFactor,
        periodNumber,
      );
      return feeNumerator;
    }
    default:
      throw new InvalidBaseFeeModeError(
        "Invalid fee market cap scheduler mode",
      );
  }
}

/**
 * Gets the base fee numerator for market cap scheduler.
 * @param cliffFeeNumerator - The cliff fee numerator.
 * @param numberOfPeriod - The number of periods.
 * @param sqrtPriceStepBps - The sqrt price step bps.
 * @param schedulerExpirationDuration - The scheduler expiration duration.
 * @param reductionFactor - The reduction factor.
 * @param feeMarketCapSchedulerMode - The fee scheduler mode.
 * @param currentPoint - The current point.
 * @param activationPoint - The activation point.
 * @param initSqrtPrice - The initial sqrt price.
 * @param currentSqrtPrice - The current sqrt price.
 * @returns The base fee numerator.
 */
export function getFeeMarketCapBaseFeeNumerator(
  cliffFeeNumerator: bigint,
  numberOfPeriod: number,
  sqrtPriceStepBps: number,
  schedulerExpirationDuration: number,
  reductionFactor: bigint,
  feeMarketCapSchedulerMode: BaseFeeMode,
  currentPoint: bigint,
  activationPoint: bigint,
  initSqrtPrice: bigint,
  currentSqrtPrice: bigint,
): bigint {
  const schedulerExpirationPoint =
    activationPoint + BigInt(schedulerExpirationDuration);

  let period: bigint;

  if (
    currentPoint > schedulerExpirationPoint ||
    currentPoint < activationPoint
  ) {
    // expired or alpha vault is buying
    period = BigInt(numberOfPeriod);
  } else {
    if (currentSqrtPrice <= initSqrtPrice) {
      period = 0n;
    } else {
      const maxBps = BigInt(BASIS_POINT_MAX);
      const stepBps = BigInt(sqrtPriceStepBps);
      const passedPeriod =
        ((currentSqrtPrice - initSqrtPrice) * maxBps) / initSqrtPrice / stepBps;

      if (passedPeriod > BigInt(numberOfPeriod)) {
        period = BigInt(numberOfPeriod);
      } else {
        period = passedPeriod;
      }
    }
    period = period < BigInt(numberOfPeriod) ? period : BigInt(numberOfPeriod);
  }

  return getFeeMarketCapBaseFeeNumeratorByPeriod(
    cliffFeeNumerator,
    numberOfPeriod,
    period,
    reductionFactor,
    feeMarketCapSchedulerMode,
  );
}

/**
 * Gets the min base fee numerator for market cap scheduler.
 * @param cliffFeeNumerator - The cliff fee numerator.
 * @param numberOfPeriod - The number of periods.
 * @param reductionFactor - The reduction factor.
 * @param feeMarketCapSchedulerMode - The fee scheduler mode.
 * @returns The min base fee numerator.
 */
export function getFeeMarketCapMinBaseFeeNumerator(
  cliffFeeNumerator: bigint,
  numberOfPeriod: number,
  reductionFactor: bigint,
  feeMarketCapSchedulerMode: BaseFeeMode,
): bigint {
  return getFeeMarketCapBaseFeeNumeratorByPeriod(
    cliffFeeNumerator,
    numberOfPeriod,
    BigInt(numberOfPeriod),
    reductionFactor,
    feeMarketCapSchedulerMode,
  );
}
