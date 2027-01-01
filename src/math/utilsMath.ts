import Decimal from "decimal.js";
import { Rounding } from "../types";
import {
  MAX,
  MAX_EXPONENTIAL,
  ONE_Q64,
  SCALE_OFFSET,
  U64_MAX,
} from "../constants";
import { MathOverflowError } from "../errors";

/**
 * Checks that a token amount fits in a u64
 * @param amount - The token amount
 * @returns The amount
 * @throws {MathOverflowError} If the amount is over U64_MAX
 */
export function assertU64Amount(amount: bigint): bigint {
  if (amount > U64_MAX) {
    throw new MathOverflowError("Token amount does not fit in a u64");
  }
  return amount;
}

/**
 * Multiplies two numbers and divides by a denominator, rounding up or down
 * @param x - The first number
 * @param y - The second number
 * @param denominator - The denominator
 * @param rounding - The rounding mode
 * @returns The result of the multiplication and division
 */
export function mulDiv(
  x: bigint,
  y: bigint,
  denominator: bigint,
  rounding: Rounding,
): bigint {
  const product = x * y;
  const div = product / denominator;

  if (rounding == Rounding.Up && product % denominator !== 0n) {
    return div + 1n;
  }
  return div;
}

/**
 * Converts a Q64 number to a Decimal
 * @param num - The Q64 number
 * @param decimalPlaces - The number of decimal places
 * @returns The Decimal number
 */
export function q64ToDecimal(num: bigint, decimalPlaces?: number): Decimal {
  return new Decimal(num.toString())
    .div(Decimal.pow(2, 64))
    .toDecimalPlaces(decimalPlaces);
}

/**
 * Converts a Decimal number to a Q64 number
 * @param num - The Decimal number
 * @returns The Q64 number
 */
export function decimalToQ64(num: Decimal): bigint {
  return BigInt(num.mul(Decimal.pow(2, 64)).floor().toFixed());
}

/**
 * Calculates the square root of a number
 * @param value - The number
 * @returns The square root of the number
 */
export function sqrt(value: bigint): bigint {
  if (value === 0n) {
    return 0n;
  }

  if (value === 1n) {
    return 1n;
  }

  let x = value;
  let y = (value + 1n) / 2n;

  while (y < x) {
    x = y;
    y = (x + value / x) / 2n;
  }

  return x;
}

/**
 * Calculates the power of a number
 * @param base - The base
 * @param exp - The exponent
 * @returns The power of the number
 */
export function pow(base: bigint, exp: bigint): bigint {
  let invert = exp < 0n;

  if (exp === 0n) {
    return ONE_Q64;
  }

  exp = invert ? -exp : exp;

  if (exp > MAX_EXPONENTIAL) {
    return 0n;
  }

  let squaredBase = base;
  let result = ONE_Q64;

  if (squaredBase >= result) {
    squaredBase = MAX / squaredBase;
    invert = !invert;
  }

  if ((exp & 0x1n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x2n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x4n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x8n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x10n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x20n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x40n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x80n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x100n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x200n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x400n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x800n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x1000n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x2000n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x4000n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x8000n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x10000n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x20000n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  squaredBase = (squaredBase * squaredBase) >> BigInt(SCALE_OFFSET);

  if ((exp & 0x40000n) !== 0n) {
    result = (result * squaredBase) >> BigInt(SCALE_OFFSET);
  }

  if (result === 0n) {
    return 0n;
  }

  if (invert) {
    result = MAX / result;
  }

  return result;
}
