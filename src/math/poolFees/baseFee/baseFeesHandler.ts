import BN from "bn.js";
import {
  TradeDirection,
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
    public cliffFeeNumerator: BN,
    public feeIncrementBps: number,
    public maxFeeBps: number,
    public maxLimiterDuration: number,
    public referenceAmount: BN,
  ) {}

  validate(
    _collectFeeMode: CollectFeeMode,
    _activationType: ActivationType,
    feeVersion: number,
  ): boolean {
    return validateFeeRateLimiter(this.cliffFeeNumerator, feeVersion);
  }

  getBaseFeeNumeratorFromIncludedFeeAmount(
    _currentPoint: BN,
    _activationPoint: BN,
    _tradeDirection: TradeDirection,
    _includedFeeAmount: BN,
    _initSqrtPrice: BN,
    _currentSqrtPrice: BN,
  ): BN {
    return this.cliffFeeNumerator;
  }

  getBaseFeeNumeratorFromExcludedFeeAmount(
    _currentPoint: BN,
    _activationPoint: BN,
    _tradeDirection: TradeDirection,
    _excludedFeeAmount: BN,
    _initSqrtPrice: BN,
    _currentSqrtPrice: BN,
  ): BN {
    return this.cliffFeeNumerator;
  }

  validateBaseFeeIsStatic(_currentPoint: BN, _activationPoint: BN): boolean {
    return true;
  }

  getMinFeeNumerator(): BN {
    return this.cliffFeeNumerator;
  }

  getMaxFeeNumerator(): BN {
    return this.cliffFeeNumerator;
  }
}

/**
 * Fee Time Scheduler implementation
 */
export class FeeTimeScheduler implements BaseFeeHandler {
  constructor(
    public cliffFeeNumerator: BN,
    public numberOfPeriod: number,
    public periodFrequency: BN,
    public reductionFactor: BN,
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

  getBaseFeeNumeratorFromIncludedFeeAmount(
    currentPoint: BN,
    activationPoint: BN,
    _tradeDirection: TradeDirection,
    _includedFeeAmount: BN,
    _initSqrtPrice: BN,
    _currentSqrtPrice: BN,
  ): BN {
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

  getBaseFeeNumeratorFromExcludedFeeAmount(
    currentPoint: BN,
    activationPoint: BN,
    _tradeDirection: TradeDirection,
    _excludedFeeAmount: BN,
    _initSqrtPrice: BN,
    _currentSqrtPrice: BN,
  ): BN {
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

  validateBaseFeeIsStatic(currentPoint: BN, activationPoint: BN): boolean {
    return validateFeeTimeSchedulerBaseFeeIsStatic(
      currentPoint,
      activationPoint,
      new BN(this.numberOfPeriod),
      this.periodFrequency,
    );
  }

  getMinFeeNumerator(): BN {
    return getFeeTimeMinBaseFeeNumerator(
      this.cliffFeeNumerator,
      this.numberOfPeriod,
      this.reductionFactor,
      this.feeTimeSchedulerMode,
    );
  }

  getMaxFeeNumerator(): BN {
    return this.cliffFeeNumerator;
  }
}

/**
 * Fee Market Cap Scheduler implementation
 */
export class FeeMarketCapScheduler implements BaseFeeHandler {
  constructor(
    public cliffFeeNumerator: BN,
    public numberOfPeriod: number,
    public sqrtPriceStepBps: number,
    public schedulerExpirationDuration: number,
    public reductionFactor: BN,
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
      new BN(this.sqrtPriceStepBps),
      this.reductionFactor,
      new BN(this.schedulerExpirationDuration),
      this.feeMarketCapSchedulerMode,
      feeVersion,
    );
  }

  getBaseFeeNumeratorFromIncludedFeeAmount(
    currentPoint: BN,
    activationPoint: BN,
    _tradeDirection: TradeDirection,
    _includedFeeAmount: BN,
    initSqrtPrice: BN,
    currentSqrtPrice: BN,
  ): BN {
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

  getBaseFeeNumeratorFromExcludedFeeAmount(
    currentPoint: BN,
    activationPoint: BN,
    _tradeDirection: TradeDirection,
    _excludedFeeAmount: BN,
    initSqrtPrice: BN,
    currentSqrtPrice: BN,
  ): BN {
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

  validateBaseFeeIsStatic(currentPoint: BN, activationPoint: BN): boolean {
    return validateFeeMarketCapBaseFeeIsStatic(
      currentPoint,
      activationPoint,
      new BN(this.schedulerExpirationDuration),
    );
  }

  getMinFeeNumerator(): BN {
    return getFeeMarketCapMinBaseFeeNumerator(
      this.cliffFeeNumerator,
      this.numberOfPeriod,
      this.reductionFactor,
      this.feeMarketCapSchedulerMode,
    );
  }

  getMaxFeeNumerator(): BN {
    return this.cliffFeeNumerator;
  }
}

/**
 * Get base fee handler from pod-aligned data.
 * @param rawData Raw data in pod-aligned format
 * @returns Base fee handler instance
 */
export function getBaseFeeHandlerFromPodAlignedData(
  rawData: number[],
): BaseFeeHandler {
  const data = Buffer.from(rawData);
  const modeIndex = data.readUInt8(8); // offset 8 for poolFees pod format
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
  rawData: number[],
): BaseFeeHandler {
  const data = Buffer.from(rawData);
  const modeIndex = data.readUInt8(data.length - 1);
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
