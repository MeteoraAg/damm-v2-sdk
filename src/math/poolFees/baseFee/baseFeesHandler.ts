import type { ReadonlyUint8Array } from "@solana/kit";
import {
  BaseFeeMode,
  CollectFeeMode,
  ActivationType,
  BaseFeeHandler,
} from "../../../types";
import {
  getFeeTimeBaseFeeNumerator,
  getFeeTimeMinBaseFeeNumerator,
} from "./feeTimeScheduler";
import {
  getFeeMarketCapBaseFeeNumerator,
  getFeeMarketCapMinBaseFeeNumerator,
} from "./feeMarketCapScheduler";
import {
  validateFeeRateLimiter,
  validateFeeTimeScheduler,
  validateFeeMarketCapScheduler,
  validateFeeTimeSchedulerBaseFeeIsStatic,
  validateFeeMarketCapBaseFeeIsStatic,
  decodePodAlignedFeeRateLimiter,
  decodePodAlignedFeeTimeScheduler,
  decodePodAlignedFeeMarketCapScheduler,
  decodeFeeTimeSchedulerParams,
  decodeFeeRateLimiterParams,
  decodeFeeMarketCapSchedulerParams,
} from "../../../helpers";
import { InvalidBaseFeeModeError } from "../../../errors";

/**
 * Fee Rate Limiter class. Existing pools charge cliffFeeNumerator as a flat base fee.
 */
export class FeeRateLimiter implements BaseFeeHandler {
  constructor(
    public cliffFeeNumerator: bigint,
    public feeIncrementBps: number,
    public maxFeeBps: number,
    public maxLimiterDuration: number,
    public referenceAmount: bigint,
  ) {}

  validate(
    _collectFeeMode: CollectFeeMode,
    _activationType: ActivationType,
    feeVersion: number,
  ): boolean {
    return validateFeeRateLimiter(this.cliffFeeNumerator, feeVersion);
  }

  getCurrentBaseFeeNumerator(
    _currentPoint: bigint,
    _activationPoint: bigint,
    _initSqrtPrice: bigint,
    _currentSqrtPrice: bigint,
  ): bigint {
    return this.cliffFeeNumerator;
  }

  validateBaseFeeIsStatic(
    _currentPoint: bigint,
    _activationPoint: bigint,
  ): boolean {
    return true;
  }

  getMinFeeNumerator(): bigint {
    return this.cliffFeeNumerator;
  }

  getMaxFeeNumerator(): bigint {
    return this.cliffFeeNumerator;
  }
}

/**
 * Fee Time Scheduler implementation
 */
export class FeeTimeScheduler implements BaseFeeHandler {
  constructor(
    public cliffFeeNumerator: bigint,
    public numberOfPeriod: number,
    public periodFrequency: bigint,
    public reductionFactor: bigint,
    public feeTimeSchedulerMode: BaseFeeMode,
  ) {}

  validate(
    collectFeeMode: CollectFeeMode,
    activationType: ActivationType,
    feeVersion: number,
  ): boolean {
    return validateFeeTimeScheduler(
      this.numberOfPeriod,
      this.periodFrequency,
      this.reductionFactor,
      this.cliffFeeNumerator,
      this.feeTimeSchedulerMode,
      feeVersion,
    );
  }

  getCurrentBaseFeeNumerator(
    currentPoint: bigint,
    activationPoint: bigint,
    _initSqrtPrice: bigint,
    _currentSqrtPrice: bigint,
  ): bigint {
    return getFeeTimeBaseFeeNumerator(
      this.cliffFeeNumerator,
      this.numberOfPeriod,
      this.periodFrequency,
      this.reductionFactor,
      this.feeTimeSchedulerMode,
      currentPoint,
      activationPoint,
    );
  }

  validateBaseFeeIsStatic(
    currentPoint: bigint,
    activationPoint: bigint,
  ): boolean {
    return validateFeeTimeSchedulerBaseFeeIsStatic(
      currentPoint,
      activationPoint,
      BigInt(this.numberOfPeriod),
      this.periodFrequency,
    );
  }

  getMinFeeNumerator(): bigint {
    return getFeeTimeMinBaseFeeNumerator(
      this.cliffFeeNumerator,
      this.numberOfPeriod,
      this.reductionFactor,
      this.feeTimeSchedulerMode,
    );
  }

  getMaxFeeNumerator(): bigint {
    return this.cliffFeeNumerator;
  }
}

/**
 * Fee Market Cap Scheduler implementation
 */
export class FeeMarketCapScheduler implements BaseFeeHandler {
  constructor(
    public cliffFeeNumerator: bigint,
    public numberOfPeriod: number,
    public sqrtPriceStepBps: number,
    public schedulerExpirationDuration: number,
    public reductionFactor: bigint,
    public feeMarketCapSchedulerMode: BaseFeeMode,
  ) {}

  validate(
    _collectFeeMode: CollectFeeMode,
    _activationType: ActivationType,
    feeVersion: number,
  ): boolean {
    return validateFeeMarketCapScheduler(
      this.cliffFeeNumerator,
      this.numberOfPeriod,
      BigInt(this.sqrtPriceStepBps),
      this.reductionFactor,
      BigInt(this.schedulerExpirationDuration),
      this.feeMarketCapSchedulerMode,
      feeVersion,
    );
  }

  getCurrentBaseFeeNumerator(
    currentPoint: bigint,
    activationPoint: bigint,
    initSqrtPrice: bigint,
    currentSqrtPrice: bigint,
  ): bigint {
    return getFeeMarketCapBaseFeeNumerator(
      this.cliffFeeNumerator,
      this.numberOfPeriod,
      this.sqrtPriceStepBps,
      this.schedulerExpirationDuration,
      this.reductionFactor,
      this.feeMarketCapSchedulerMode,
      currentPoint,
      activationPoint,
      initSqrtPrice,
      currentSqrtPrice,
    );
  }

  validateBaseFeeIsStatic(
    currentPoint: bigint,
    activationPoint: bigint,
  ): boolean {
    return validateFeeMarketCapBaseFeeIsStatic(
      currentPoint,
      activationPoint,
      BigInt(this.schedulerExpirationDuration),
    );
  }

  getMinFeeNumerator(): bigint {
    return getFeeMarketCapMinBaseFeeNumerator(
      this.cliffFeeNumerator,
      this.numberOfPeriod,
      this.reductionFactor,
      this.feeMarketCapSchedulerMode,
    );
  }

  getMaxFeeNumerator(): bigint {
    return this.cliffFeeNumerator;
  }
}

/**
 * Get base fee handler from pod-aligned data.
 * @param rawData Raw data in pod-aligned format
 * @returns Base fee handler instance
 */
export function getBaseFeeHandlerFromPodAlignedData(
  data: ReadonlyUint8Array,
): BaseFeeHandler {
  const modeIndex = data[8]; // offset 8 for poolFees pod format
  const baseFeeMode = modeIndex as BaseFeeMode;

  switch (baseFeeMode) {
    case BaseFeeMode.FeeTimeSchedulerLinear:
    case BaseFeeMode.FeeTimeSchedulerExponential: {
      const poolFees = decodePodAlignedFeeTimeScheduler(data);
      return new FeeTimeScheduler(
        poolFees.cliffFeeNumerator,
        poolFees.numberOfPeriod,
        poolFees.periodFrequency,
        poolFees.reductionFactor,
        poolFees.baseFeeMode,
      );
    }
    case BaseFeeMode.RateLimiter: {
      const poolFees = decodePodAlignedFeeRateLimiter(data);
      return new FeeRateLimiter(
        poolFees.cliffFeeNumerator,
        poolFees.feeIncrementBps,
        poolFees.maxFeeBps,
        poolFees.maxLimiterDuration,
        poolFees.referenceAmount,
      );
    }
    case BaseFeeMode.FeeMarketCapSchedulerLinear:
    case BaseFeeMode.FeeMarketCapSchedulerExponential: {
      const poolFees = decodePodAlignedFeeMarketCapScheduler(data);
      return new FeeMarketCapScheduler(
        poolFees.cliffFeeNumerator,
        poolFees.numberOfPeriod,
        poolFees.sqrtPriceStepBps,
        poolFees.schedulerExpirationDuration,
        poolFees.reductionFactor,
        poolFees.baseFeeMode,
      );
    }
    default:
      throw new InvalidBaseFeeModeError();
  }
}

/**
 * Get base fee handler from Borsh-encoded data.
 * In Borsh encoding, base_fee_mode is the last byte (offset 26).
 * @param rawData Raw data in Borsh format
 * @returns Base fee handler instance
 */
export function getBaseFeeHandlerFromBorshData(
  data: ReadonlyUint8Array,
): BaseFeeHandler {
  const modeIndex = data[data.length - 1];
  const baseFeeMode = modeIndex as BaseFeeMode;

  switch (baseFeeMode) {
    case BaseFeeMode.FeeTimeSchedulerLinear:
    case BaseFeeMode.FeeTimeSchedulerExponential: {
      const poolFees = decodeFeeTimeSchedulerParams(data);
      return new FeeTimeScheduler(
        poolFees.cliffFeeNumerator,
        poolFees.numberOfPeriod,
        poolFees.periodFrequency,
        poolFees.reductionFactor,
        poolFees.baseFeeMode,
      );
    }
    case BaseFeeMode.RateLimiter: {
      const poolFees = decodeFeeRateLimiterParams(data);
      return new FeeRateLimiter(
        poolFees.cliffFeeNumerator,
        poolFees.feeIncrementBps,
        poolFees.maxFeeBps,
        poolFees.maxLimiterDuration,
        poolFees.referenceAmount,
      );
    }
    case BaseFeeMode.FeeMarketCapSchedulerLinear:
    case BaseFeeMode.FeeMarketCapSchedulerExponential: {
      const poolFees = decodeFeeMarketCapSchedulerParams(data);
      return new FeeMarketCapScheduler(
        poolFees.cliffFeeNumerator,
        poolFees.numberOfPeriod,
        poolFees.sqrtPriceStepBps,
        poolFees.schedulerExpirationDuration,
        poolFees.reductionFactor,
        poolFees.baseFeeMode,
      );
    }
    default:
      throw new InvalidBaseFeeModeError();
  }
}
