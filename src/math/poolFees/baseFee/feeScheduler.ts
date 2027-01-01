import { BASIS_POINT_MAX, ONE_Q64 } from "../../../constants";
import { MathOverflowError } from "../../../errors";
import { pow } from "../../utilsMath";

/**
 * Gets the fee numerator on linear fee scheduler.
 * @param cliffFeeNumerator - The cliff fee numerator.
 * @param reductionFactor - The reduction factor.
 * @param period - The period.
 * @returns The fee numerator on linear fee scheduler.
 */
export function getFeeNumeratorOnLinearFeeScheduler(
  cliffFeeNumerator: bigint,
  reductionFactor: bigint,
  period: number,
): bigint {
  const reduction = BigInt(period) * reductionFactor;

  return cliffFeeNumerator - reduction;
}

/**
 * Gets the fee numerator on exponential fee scheduler.
 * @param cliffFeeNumerator - The cliff fee numerator.
 * @param reductionFactor - The reduction factor.
 * @param period - The period.
 * @returns The fee numerator on exponential fee scheduler.
 */
export function getFeeNumeratorOnExponentialFeeScheduler(
  cliffFeeNumerator: bigint,
  reductionFactor: bigint,
  period: number,
): bigint {
  if (reductionFactor > BigInt(BASIS_POINT_MAX)) {
    throw new MathOverflowError(
      `reductionFactor must not be greater than ${BASIS_POINT_MAX}`,
    );
  }

  if (period === 0) {
    return cliffFeeNumerator;
  }

  const basisPointMax = BigInt(BASIS_POINT_MAX);
  const bps = (reductionFactor << 64n) / basisPointMax;

  // base = ONE_Q64 - bps (equivalent to 1 - reduction_factor/10_000 in Q64.64)
  const base = ONE_Q64 - bps;

  const result = pow(base, BigInt(period));

  // final fee: cliffFeeNumerator * result >> 64
  return (cliffFeeNumerator * result) / ONE_Q64;
}

/**
 * Gets the max base fee numerator.
 * @param cliffFeeNumerator - The cliff fee numerator.
 * @returns The max base fee numerator.
 */
export function getMaxBaseFeeNumerator(cliffFeeNumerator: bigint): bigint {
  return cliffFeeNumerator;
}
