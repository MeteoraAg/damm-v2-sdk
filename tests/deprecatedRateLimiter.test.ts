import BN from "bn.js";
import { describe, expect, it } from "vitest";
import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  DeprecatedBaseFeeModeError,
  bpsToFeeNumerator,
  encodeFeeRateLimiterParams,
  getBaseFeeHandlerFromBorshData,
  getBaseFeeParams,
  validatePoolFees,
} from "../src";

const rateLimiterBaseFee = () => ({
  data: Array.from(
    encodeFeeRateLimiterParams(
      bpsToFeeNumerator(100),
      10,
      10,
      5000,
      new BN(1_000_000_000),
    ),
  ),
});

describe("Deprecated BaseFeeMode.RateLimiter", () => {
  it("getBaseFeeParams rejects RateLimiter for new pools", () => {
    expect(() =>
      getBaseFeeParams({
        baseFeeMode: BaseFeeMode.RateLimiter,
        rateLimiterParam: {
          baseFeeBps: 100,
          feeIncrementBps: 10,
          referenceAmount: 1,
          maxLimiterDuration: 10,
          maxFeeBps: 5000,
        },
      }),
    ).toThrow(DeprecatedBaseFeeModeError);
  });

  it("validatePoolFees rejects RateLimiter params used for pool creation", () => {
    const baseFee = rateLimiterBaseFee();

    expect(() =>
      validatePoolFees(
        {
          baseFee,
          compoundingFeeBps: 0,
          padding: 0,
          dynamicFee: null,
        },
        CollectFeeMode.OnlyB,
        ActivationType.Timestamp,
      ),
    ).toThrow(DeprecatedBaseFeeModeError);
  });

  it("does not affect other base fee modes", () => {
    const baseFee = getBaseFeeParams({
      baseFeeMode: BaseFeeMode.FeeTimeSchedulerLinear,
      feeTimeSchedulerParam: {
        startingFeeBps: 2500,
        endingFeeBps: 2500,
        numberOfPeriod: 0,
        totalDuration: 0,
      },
    });

    expect(() =>
      validatePoolFees(
        {
          baseFee,
          compoundingFeeBps: 0,
          padding: 0,
          dynamicFee: null,
        },
        CollectFeeMode.BothToken,
        ActivationType.Timestamp,
      ),
    ).not.toThrow();
  });

  it("existing RateLimiter pools charge the cliff fee numerator", () => {
    const baseFee = rateLimiterBaseFee();
    const handler = getBaseFeeHandlerFromBorshData(baseFee.data);
    const cliffFeeNumerator = bpsToFeeNumerator(100);
    const currentPoint = new BN(1);
    const activationPoint = new BN(0);

    expect(
      handler
        .getCurrentBaseFeeNumerator(
          currentPoint,
          activationPoint,
          new BN(0),
          new BN(0),
        )
        .eq(cliffFeeNumerator),
    ).toBe(true);
    expect(handler.getMaxFeeNumerator().eq(cliffFeeNumerator)).toBe(true);
    expect(handler.validateBaseFeeIsStatic(new BN(1), new BN(0))).toBe(true);
  });
});
