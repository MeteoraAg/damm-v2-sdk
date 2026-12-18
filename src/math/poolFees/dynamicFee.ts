import {
  DYNAMIC_FEE_ROUNDING_OFFSET,
  DYNAMIC_FEE_SCALING_FACTOR,
} from "../../constants";
import type { DynamicFeeStruct } from "../../generated";

/**
 * Check if dynamic fee is enabled
 * @param dynamicFee Dynamic fee parameters
 * @returns True if dynamic fee is enabled
 */
export function isDynamicFeeEnabled(dynamicFee: DynamicFeeStruct): boolean {
  return dynamicFee.initialized !== 0;
}

/**
 * Calculates the dynamic fee numerator based on market volatility metrics
 *
 * @param volatilityAccumulator - A measure of accumulated market volatility (bigint)
 * @param binStep - The size of price bins in the liquidity distribution (bigint)
 * @param variableFeeControl - Parameter controlling the impact of volatility on fees (bigint)
 * @returns The calculated dynamic fee numerator (bigint)
 */
export function getDynamicFeeNumerator(
  volatilityAccumulator: bigint,
  binStep: bigint,
  variableFeeControl: bigint,
): bigint {
  const squareVfaBin = (volatilityAccumulator * binStep) ** 2n;
  const vFee = variableFeeControl * squareVfaBin;

  return (vFee + DYNAMIC_FEE_ROUNDING_OFFSET) / DYNAMIC_FEE_SCALING_FACTOR;
}
