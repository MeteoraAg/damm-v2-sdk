import type { ReadonlyUint8Array } from "@solana/kit";
import {
  getBorshFeeMarketCapSchedulerDecoder,
  getBorshFeeMarketCapSchedulerEncoder,
  getBorshFeeRateLimiterDecoder,
  getBorshFeeRateLimiterEncoder,
  getBorshFeeTimeSchedulerDecoder,
  getBorshFeeTimeSchedulerEncoder,
  getPodAlignedFeeMarketCapSchedulerDecoder,
  getPodAlignedFeeRateLimiterDecoder,
  getPodAlignedFeeTimeSchedulerDecoder,
  type BorshFeeMarketCapScheduler,
  type BorshFeeRateLimiter,
  type BorshFeeTimeScheduler,
  type PodAlignedFeeMarketCapScheduler,
  type PodAlignedFeeRateLimiter,
  type PodAlignedFeeTimeScheduler,
} from "../generated";
import { BaseFeeMode } from "../types";

export function encodeFeeTimeSchedulerParams(
  cliffFeeNumerator: bigint,
  numberOfPeriod: number,
  periodFrequency: bigint,
  reductionFactor: bigint,
  baseFeeMode: BaseFeeMode,
): ReadonlyUint8Array {
  return getBorshFeeTimeSchedulerEncoder().encode({
    cliffFeeNumerator,
    numberOfPeriod,
    periodFrequency,
    reductionFactor,
    baseFeeMode,
  });
}

export function decodeFeeTimeSchedulerParams(
  data: ReadonlyUint8Array,
): BorshFeeTimeScheduler {
  return getBorshFeeTimeSchedulerDecoder().decode(data);
}

export function decodePodAlignedFeeTimeScheduler(
  data: ReadonlyUint8Array,
): PodAlignedFeeTimeScheduler {
  return getPodAlignedFeeTimeSchedulerDecoder().decode(data);
}

export function encodeFeeMarketCapSchedulerParams(
  cliffFeeNumerator: bigint,
  numberOfPeriod: number,
  sqrtPriceStepBps: number,
  schedulerExpirationDuration: number,
  reductionFactor: bigint,
  baseFeeMode: BaseFeeMode,
): ReadonlyUint8Array {
  return getBorshFeeMarketCapSchedulerEncoder().encode({
    cliffFeeNumerator,
    numberOfPeriod,
    sqrtPriceStepBps,
    schedulerExpirationDuration,
    reductionFactor,
    baseFeeMode,
  });
}

export function decodeFeeMarketCapSchedulerParams(
  data: ReadonlyUint8Array,
): BorshFeeMarketCapScheduler {
  return getBorshFeeMarketCapSchedulerDecoder().decode(data);
}

export function decodePodAlignedFeeMarketCapScheduler(
  data: ReadonlyUint8Array,
): PodAlignedFeeMarketCapScheduler {
  return getPodAlignedFeeMarketCapSchedulerDecoder().decode(data);
}

export function encodeFeeRateLimiterParams(
  cliffFeeNumerator: bigint,
  feeIncrementBps: number,
  maxLimiterDuration: number,
  maxFeeBps: number,
  referenceAmount: bigint,
): ReadonlyUint8Array {
  return getBorshFeeRateLimiterEncoder().encode({
    cliffFeeNumerator,
    feeIncrementBps,
    maxLimiterDuration,
    maxFeeBps,
    referenceAmount,
    baseFeeMode: BaseFeeMode.RateLimiter,
  });
}

export function decodeFeeRateLimiterParams(
  data: ReadonlyUint8Array,
): BorshFeeRateLimiter {
  return getBorshFeeRateLimiterDecoder().decode(data);
}

/**
 * Reads `base_fee_mode` from pod-aligned pool/config fee bytes.
 * In pod layout, `cliff_fee_numerator` is a u64, so the mode byte is at offset 8.
 */
export function getBaseFeeModeFromPodAlignedData(
  data: ReadonlyUint8Array,
): BaseFeeMode {
  return data[8] as BaseFeeMode;
}

/**
 * Reads `base_fee_mode` from Borsh-encoded base fee parameters.
 * Borsh layouts store the mode as the last byte.
 */
export function getBaseFeeModeFromBorshData(
  data: ReadonlyUint8Array,
): BaseFeeMode {
  return data[data.length - 1] as BaseFeeMode;
}

export function decodePodAlignedFeeRateLimiter(
  data: ReadonlyUint8Array,
): PodAlignedFeeRateLimiter {
  return getPodAlignedFeeRateLimiterDecoder().decode(data);
}
