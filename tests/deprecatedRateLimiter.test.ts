import { describe, expect, it } from "vitest";
import { DeprecatedBaseFeeModeError } from "../src/errors";
import {
  bpsToFeeNumerator,
  encodeFeeRateLimiterParams,
  getBaseFeeParams,
  validatePoolFees,
} from "../src/helpers";
import { getBaseFeeHandlerFromBorshData } from "../src/math";
import { ActivationType, BaseFeeMode, CollectFeeMode } from "../src/types";

const rateLimiterBaseFee = () => ({
  data: encodeFeeRateLimiterParams(
    bpsToFeeNumerator(100),
    10,
    10,
    5000,
    1_000_000_000n,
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
    const currentPoint = 1n;
    const activationPoint = 0n;

    expect(
      handler.getCurrentBaseFeeNumerator(currentPoint, activationPoint, 0n, 0n),
    ).toBe(cliffFeeNumerator);
    expect(handler.getMaxFeeNumerator()).toBe(cliffFeeNumerator);
    expect(handler.validateBaseFeeIsStatic(1n, 0n)).toBe(true);
  });
});
