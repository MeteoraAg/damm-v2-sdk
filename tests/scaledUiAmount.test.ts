import { describe, expect, it } from "vitest";
import { lamports, none, some, type Account } from "@solana/kit";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import {
  TOKEN_2022_PROGRAM_ADDRESS,
  type Extension,
  type Mint,
} from "@solana-program/token-2022";
import Decimal from "decimal.js";
import { NATIVE_MINT } from "../src/constants";
import { InvalidScaledUiAmountMultiplierError } from "../src/errors";
import { getScaledUiAmountMultiplier, TokenScale } from "../src/helpers";

function mintAccount(
  decimals: number,
  extensions: Extension[] | null,
): Account<Mint> {
  return {
    address: NATIVE_MINT,
    data: {
      mintAuthority: none(),
      supply: 0n,
      decimals,
      isInitialized: true,
      freezeAuthority: none(),
      extensions: extensions ? some(extensions) : none(),
    },
    executable: false,
    lamports: lamports(0n),
    programAddress: TOKEN_2022_PROGRAM_ADDRESS,
    space: 0n,
  };
}

function mintWithScaledUi(params: {
  multiplier: number;
  newMultiplier: number;
  newMultiplierEffectiveTimestamp: bigint;
}): Account<Mint> {
  return mintAccount(6, [
    {
      __kind: "ScaledUiAmountConfig",
      authority: SYSTEM_PROGRAM_ADDRESS,
      multiplier: params.multiplier,
      newMultiplierEffectiveTimestamp: params.newMultiplierEffectiveTimestamp,
      newMultiplier: params.newMultiplier,
    },
  ]);
}

function plainMint(): Account<Mint> {
  return mintAccount(9, null);
}

describe("getScaledUiAmountMultiplier", () => {
  it("returns 1 when the mint has no ScaledUiAmount extension", () => {
    expect(getScaledUiAmountMultiplier(plainMint(), 0n).toNumber()).toBe(1);
  });

  it("uses the current multiplier before the scheduled switch", () => {
    const mint = mintWithScaledUi({
      multiplier: 1,
      newMultiplier: 5,
      newMultiplierEffectiveTimestamp: 1000n,
    });
    expect(getScaledUiAmountMultiplier(mint, 999n).toNumber()).toBe(1);
  });

  it("uses the new multiplier once the switch is effective", () => {
    const mint = mintWithScaledUi({
      multiplier: 1,
      newMultiplier: 5,
      newMultiplierEffectiveTimestamp: 1000n,
    });
    expect(getScaledUiAmountMultiplier(mint, 1_000n).toNumber()).toBe(5);
  });

  it("throws when the effective multiplier is not finite or not positive", () => {
    const mint = mintWithScaledUi({
      multiplier: 0,
      newMultiplier: 0,
      newMultiplierEffectiveTimestamp: 0n,
    });
    expect(() => getScaledUiAmountMultiplier(mint, 0n)).toThrow(
      InvalidScaledUiAmountMultiplierError,
    );
  });
});

describe("TokenScale", () => {
  it("leaves values unchanged when both multipliers are 1", () => {
    const scale = TokenScale.default();
    expect(scale.scalePrice(new Decimal(10)).toNumber()).toBe(10);
    expect(scale.unscalePrice(new Decimal(10)).toNumber()).toBe(10);
    expect(scale.scalePriceString("1.5")).toBe("1.5");
    expect(scale.unscalePriceString("1.5")).toBe("1.5");
    expect(scale.scaleAmount(100n, true).toString()).toBe("100");
    expect(scale.unscaleAmount(new Decimal(100), false).toString()).toBe("100");
  });

  it("scales price by quote / base and amount by the matching mint", () => {
    const scale = TokenScale.fromMultipliers(5, 1);
    expect(scale.scalePrice(new Decimal(10)).toString()).toBe("2");
    expect(scale.unscalePrice(new Decimal(2)).toString()).toBe("10");
    expect(scale.scalePriceString("10")).toBe("2");
    expect(scale.unscalePriceString("2")).toBe("10");
    expect(scale.scaleAmount(new Decimal(100), true).toString()).toBe("500");
    expect(scale.unscaleAmount(new Decimal(500), true).toString()).toBe("100");
    expect(scale.scaleAmount(new Decimal(100), false).toString()).toBe("100");
  });

  it("reads multipliers from a pair of mints", () => {
    const base = mintWithScaledUi({
      multiplier: 5,
      newMultiplier: 5,
      newMultiplierEffectiveTimestamp: 0n,
    });
    const quote = plainMint();
    const scale = TokenScale.fromMints(base, quote, 0n);
    expect(scale.baseMultiplier.toNumber()).toBe(5);
    expect(scale.quoteMultiplier.toNumber()).toBe(1);
    expect(scale.priceFactor.toString()).toBe("0.2");
  });

  it("rejects invalid fromMultipliers values", () => {
    expect(() => TokenScale.fromMultipliers(0, 1)).toThrow(
      InvalidScaledUiAmountMultiplierError,
    );
    expect(() => TokenScale.fromMultipliers(1, Number.NaN)).toThrow(
      InvalidScaledUiAmountMultiplierError,
    );
  });
});
