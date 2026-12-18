import { BaseFeeMode } from "../../../types";
import { U16_MAX } from "../../../constants";

import { InvalidBaseFeeModeError, MathOverflowError } from "../../../errors";
import {
  getFeeNumeratorOnExponentialFeeScheduler,
  getFeeNumeratorOnLinearFeeScheduler,
} from "./feeScheduler";

/**
 * Gets the base fee numerator by period for the time fee scheduler.
 * @param cliffFeeNumerator - The cliff fee numerator.
 * @param numberOfPeriod - The number of periods.
 * @param period - The period.
 * @param reductionFactor - The reduction factor.
 * @param feeTimeSchedulerMode - The fee scheduler mode.
 * @returns The base fee numerator by period.
 */
export function getFeeTimeBaseFeeNumeratorByPeriod(
  cliffFeeNumerator: bigint,
  numberOfPeriod: number,
  period: bigint,
  reductionFactor: bigint,
  feeTimeSchedulerMode: BaseFeeMode,
): bigint {
  const periodNumber = Math.min(Number(period), numberOfPeriod);
  if (periodNumber > U16_MAX) {
    throw new MathOverflowError();
  }

  switch (feeTimeSchedulerMode) {
    case BaseFeeMode.FeeTimeSchedulerLinear: {
      const feeNumerator = getFeeNumeratorOnLinearFeeScheduler(
        cliffFeeNumerator,
        reductionFactor,
        periodNumber,
      );
      return feeNumerator;
    }
    case BaseFeeMode.FeeTimeSchedulerExponential: {
      const feeNumerator = getFeeNumeratorOnExponentialFeeScheduler(
        cliffFeeNumerator,
        reductionFactor,
        periodNumber,
      );
      return feeNumerator;
    }
    default:
      throw new InvalidBaseFeeModeError("Invalid fee time scheduler mode");
  }
}

/**
 * Gets the base fee numerator.
 * @param cliffFeeNumerator - The cliff fee numerator.
 * @param numberOfPeriod - The number of periods.
 * @param periodFrequency - The period frequency.
 * @param reductionFactor - The reduction factor.
 * @param feeTimeSchedulerMode - The fee scheduler mode.
 * @param currentPoint - The current point.
 * @param activationPoint - The activation point.
 * @returns The base fee numerator.
 */
export function getFeeTimeBaseFeeNumerator(
  cliffFeeNumerator: bigint,
  numberOfPeriod: number,
  periodFrequency: bigint,
  reductionFactor: bigint,
  feeTimeSchedulerMode: BaseFeeMode,
  currentPoint: bigint,
  activationPoint: bigint,
): bigint {
  if (periodFrequency === 0n) {
    return cliffFeeNumerator;
  }

  let period: bigint;

  if (currentPoint < activationPoint) {
    period = BigInt(numberOfPeriod);
  } else {
    period = (currentPoint - activationPoint) / periodFrequency;

    // clamp to maximum period
    if (period > BigInt(numberOfPeriod)) {
      period = BigInt(numberOfPeriod);
    }
  }

  return getFeeTimeBaseFeeNumeratorByPeriod(
    cliffFeeNumerator,
    numberOfPeriod,
    period,
    reductionFactor,
    feeTimeSchedulerMode,
  );
}

/**
 * Gets the min base fee numerator.
 * @param cliffFeeNumerator - The cliff fee numerator.
 * @param numberOfPeriod - The number of periods.
 * @param periodFrequency - The period frequency.
 * @param reductionFactor - The reduction factor.
 * @param feeTimeSchedulerMode - The fee scheduler mode.
 * @returns The min base fee numerator.
 */
export function getFeeTimeMinBaseFeeNumerator(
  cliffFeeNumerator: bigint,
  numberOfPeriod: number,
  reductionFactor: bigint,
  feeTimeSchedulerMode: BaseFeeMode,
): bigint {
  return getFeeTimeBaseFeeNumeratorByPeriod(
    cliffFeeNumerator,
    numberOfPeriod,
    BigInt(numberOfPeriod),
    reductionFactor,
    feeTimeSchedulerMode,
  );
}
