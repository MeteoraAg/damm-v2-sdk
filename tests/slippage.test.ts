import { describe, expect, it } from "vitest";
import {
  bpsToFeeNumerator,
  getAmountWithSlippage,
  getMaxAmountWithSlippage,
  SwapMode,
} from "../src";

describe("Slippage and basis points", () => {
  it("getMaxAmountWithSlippage is exact for every rate with 2 decimal places", () => {
    expect(getMaxAmountWithSlippage(1_000_000_000n, 0.5)).toBe(1_005_000_000n);
    for (let bps = 0; bps <= 10_000; bps++) {
      expect(getMaxAmountWithSlippage(10_000n, bps / 100)).toBe(
        BigInt(10_000 + bps),
      );
    }
  });

  it("getAmountWithSlippage applies a fraction of a basis point", () => {
    const amount = 1_000_000_000n;
    expect(getAmountWithSlippage(amount, 12.5, SwapMode.ExactIn)).toBe(
      998_750_000n,
    );
    expect(getAmountWithSlippage(amount, 12.5, SwapMode.PartialFill)).toBe(
      998_750_000n,
    );
    expect(getAmountWithSlippage(amount, 12.5, SwapMode.ExactOut)).toBe(
      1_001_250_000n,
    );
    expect(getAmountWithSlippage(amount, 0.1, SwapMode.ExactOut)).toBe(
      1_000_010_000n,
    );
  });

  it("bpsToFeeNumerator is exact for a fraction of a basis point", () => {
    expect(bpsToFeeNumerator(4.1)).toBe(410_000n);
    for (let i = 1; i <= 10_000; i++) {
      expect(bpsToFeeNumerator(i / 100)).toBe(BigInt(i) * 1_000n);
    }
  });
});
