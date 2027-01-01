import { describe, expect, it } from "vitest";
import {
  CollectFeeMode,
  CpAmm,
  getAmountAFromLiquidityDelta,
  getAmountBFromLiquidityDelta,
  getLiquidityDeltaFromAmountA,
  getLiquidityDeltaFromAmountB,
  MathOverflowError,
  Rounding,
  U128_MAX,
} from "../src";
import { createSvmRpc, initializeSVM } from "./helpers";

const Q64 = 1n << 64n;
const AMOUNT = 1_000_000_000n;
const collectFeeMode = CollectFeeMode.BothToken;

describe("Liquidity delta", () => {
  const ammInstance = new CpAmm(createSvmRpc(initializeSVM()));
  const sqrtMinPrice = Q64 / 2n;
  const sqrtMaxPrice = Q64 * 2n;

  it("getLiquidityDelta uses only token A at the minimum price", () => {
    expect(
      ammInstance.getLiquidityDelta({
        maxAmountTokenA: AMOUNT,
        maxAmountTokenB: 0n,
        sqrtPrice: sqrtMinPrice,
        sqrtMinPrice,
        sqrtMaxPrice,
        collectFeeMode,
      }),
    ).toBe(
      getLiquidityDeltaFromAmountA(
        AMOUNT,
        sqrtMinPrice,
        sqrtMaxPrice,
        collectFeeMode,
      ),
    );
  });

  it("getLiquidityDelta uses only token B at the maximum price", () => {
    expect(
      ammInstance.getLiquidityDelta({
        maxAmountTokenA: 0n,
        maxAmountTokenB: AMOUNT,
        sqrtPrice: sqrtMaxPrice,
        sqrtMinPrice,
        sqrtMaxPrice,
        collectFeeMode,
      }),
    ).toBe(
      getLiquidityDeltaFromAmountB(
        AMOUNT,
        sqrtMinPrice,
        sqrtMaxPrice,
        collectFeeMode,
      ),
    );
  });

  it("preparePoolCreationParams keeps the price of uneven amounts inside a narrow range", () => {
    const minSqrtPrice = (Q64 * 9995n) / 10_000n;
    const maxSqrtPrice = (Q64 * 10_005n) / 10_000n;
    const { initSqrtPrice } = ammInstance.preparePoolCreationParams({
      tokenAAmount: 10n ** 6n,
      tokenBAmount: 10n ** 15n,
      minSqrtPrice,
      maxSqrtPrice,
      collectFeeMode,
    });
    expect(initSqrtPrice).toBeGreaterThan(minSqrtPrice);
    expect(initSqrtPrice).toBeLessThan(maxSqrtPrice);
  });

  it("preparePoolCreationParams uses only token A when the price rounds to the minimum", () => {
    const tokenAAmount = 10n ** 18n;
    const minSqrtPrice = Q64 * 10n;
    const maxSqrtPrice = Q64 * 20n;
    expect(
      ammInstance.preparePoolCreationParams({
        tokenAAmount,
        tokenBAmount: 1n,
        minSqrtPrice,
        maxSqrtPrice,
        collectFeeMode,
      }),
    ).toEqual({
      initSqrtPrice: minSqrtPrice,
      liquidityDelta: getLiquidityDeltaFromAmountA(
        tokenAAmount,
        minSqrtPrice,
        maxSqrtPrice,
        collectFeeMode,
      ),
    });
  });

  it("amounts from liquidity refuse a result over u64", () => {
    expect(() =>
      getAmountAFromLiquidityDelta(
        sqrtMinPrice,
        sqrtMaxPrice,
        U128_MAX,
        Rounding.Up,
        collectFeeMode,
      ),
    ).toThrow(MathOverflowError);
    expect(() =>
      getAmountBFromLiquidityDelta(
        sqrtMinPrice,
        sqrtMaxPrice,
        U128_MAX,
        Rounding.Up,
        collectFeeMode,
      ),
    ).toThrow(MathOverflowError);
  });
});
