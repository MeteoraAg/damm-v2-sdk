import { InitialPoolInformation, Rounding } from "../../types";
import { SCALE_OFFSET } from "../../constants";
import { mulDiv } from "../utilsMath";
import {
  InvalidInputError,
  MathOverflowError,
  PriceRangeViolationError,
} from "../../errors";

/**
 * Compute the initial pool information for a concentrated liquidity pool.
 * @param sqrtMinPrice The minimum sqrt price (bigint)
 * @param sqrtMaxPrice The maximum sqrt price (bigint)
 * @param sqrtPrice The current sqrt price (bigint)
 * @param liquidity The initial liquidity (bigint)
 * @returns InitialPoolInformation object
 */
export function getInitialConcentratedLiquidityPoolInformation(
  sqrtMinPrice: bigint,
  sqrtMaxPrice: bigint,
  sqrtPrice: bigint,
  liquidity: bigint,
): InitialPoolInformation {
  // BASE TOKEN: delta A between sqrt_price and sqrt_max_price
  const tokenAAmount = getAmountAFromLiquidityDeltaForConcentratedLiquidity(
    sqrtPrice,
    sqrtMaxPrice,
    liquidity,
    Rounding.Up,
  );

  // QUOTE TOKEN: delta B between sqrt_min_price and sqrt_price
  const tokenBAmount = getAmountBFromLiquidityDeltaForConcentratedLiquidity(
    sqrtMinPrice,
    sqrtPrice,
    liquidity,
    Rounding.Up,
  );

  return {
    tokenAAmount,
    tokenBAmount,
    sqrtPrice,
    initialLiquidity: liquidity,
    sqrtMinPrice,
    sqrtMaxPrice,
  };
}

/**
 * Get the amounts for modifying liquidity in a concentrated liquidity pool.
 * Equivalent to the Rust function `get_amounts_for_modify_liquidity`.
 * @param sqrtPrice - The current sqrt price (bigint)
 * @param sqrtMinPrice - The minimum sqrt price (bigint)
 * @param sqrtMaxPrice - The maximum sqrt price (bigint)
 * @param liquidityDelta - The liquidity delta being added/removed (bigint)
 * @param round - Rounding type (Rounding)
 * @returns [tokenAAmount, tokenBAmount] tuple as bigints
 */
export function getAmountsForModifyForConcentratedLiquidity(
  sqrtPrice: bigint,
  sqrtMinPrice: bigint,
  sqrtMaxPrice: bigint,
  liquidityDelta: bigint,
  round: Rounding,
): [bigint, bigint] {
  // tokenAAmount: ΔA between sqrtPrice and sqrtMaxPrice
  const tokenAAmount = getAmountAFromLiquidityDeltaForConcentratedLiquidity(
    sqrtPrice,
    sqrtMaxPrice,
    liquidityDelta,
    round,
  );

  // tokenBAmount: ΔB between sqrtMinPrice and sqrtPrice
  const tokenBAmount = getAmountBFromLiquidityDeltaForConcentratedLiquidity(
    sqrtMinPrice,
    sqrtPrice,
    liquidityDelta,
    round,
  );

  return [tokenAAmount, tokenBAmount];
}

/**
 * Calculates the swap result from exact input
 * @param poolState - The pool state
 * @param amountIn - The amount in
 * @returns The swap result from exact input
 */
export function calculateAtoBFromAmountInForConcentratedLiquidity(
  sqrtMinPrice: bigint,
  sqrtPrice: bigint,
  liquidity: bigint,
  amountIn: bigint,
): {
  outputAmount: bigint;
  nextSqrtPrice: bigint;
  amountLeft: bigint;
} {
  // finding new target price
  const nextSqrtPrice = getNextSqrtPriceFromInput(
    sqrtPrice,
    liquidity,
    amountIn,
    true,
  );

  if (nextSqrtPrice < sqrtMinPrice) {
    throw new PriceRangeViolationError();
  }

  // finding output amount
  const outputAmount = getAmountBFromLiquidityDeltaForConcentratedLiquidity(
    nextSqrtPrice,
    sqrtPrice,
    liquidity,
    Rounding.Down,
  );

  return {
    outputAmount,
    nextSqrtPrice,
    amountLeft: 0n,
  };
}

/**
 * Calculates the swap result from exact input
 * @param poolState - The pool state
 * @param amountIn - The amount in
 * @returns The swap result from exact input
 */
export function calculateBtoAFromAmountInForConcentratedLiquidity(
  sqrtMaxPrice: bigint,
  sqrtPrice: bigint,
  liquidity: bigint,
  amountIn: bigint,
): {
  outputAmount: bigint;
  nextSqrtPrice: bigint;
  amountLeft: bigint;
} {
  // finding new target price
  const nextSqrtPrice = getNextSqrtPriceFromInput(
    sqrtPrice,
    liquidity,
    amountIn,
    false,
  );

  if (nextSqrtPrice > sqrtMaxPrice) {
    throw new PriceRangeViolationError();
  }

  // finding output amount
  const outputAmount = getAmountAFromLiquidityDeltaForConcentratedLiquidity(
    sqrtPrice,
    nextSqrtPrice,
    liquidity,
    Rounding.Down,
  );

  return {
    outputAmount,
    nextSqrtPrice,
    amountLeft: 0n,
  };
}

/**
 * Calculates the swap result from partial input
 * @param poolState - The pool state
 * @param amountIn - The amount in
 * @returns The swap result from partial input
 */
export function calculateAtoBFromPartialAmountInForConcentratedLiquidity(
  sqrtMinPrice: bigint,
  sqrtPrice: bigint,
  liquidity: bigint,
  amountIn: bigint,
): {
  outputAmount: bigint;
  nextSqrtPrice: bigint;
  amountLeft: bigint;
} {
  const maxAmountIn = getAmountAFromLiquidityDeltaForConcentratedLiquidity(
    sqrtMinPrice,
    sqrtPrice,
    liquidity,
    Rounding.Up,
  );

  let consumedInAmount: bigint;
  let nextSqrtPrice: bigint;

  if (amountIn >= maxAmountIn) {
    consumedInAmount = maxAmountIn;
    nextSqrtPrice = sqrtMinPrice;
  } else {
    nextSqrtPrice = getNextSqrtPriceFromInput(
      sqrtPrice,
      liquidity,
      amountIn,
      true,
    );
    consumedInAmount = amountIn;
  }

  const outputAmount = getAmountBFromLiquidityDeltaForConcentratedLiquidity(
    nextSqrtPrice,
    sqrtPrice,
    liquidity,
    Rounding.Down,
  );

  const amountLeft = amountIn - consumedInAmount;

  return {
    outputAmount,
    nextSqrtPrice,
    amountLeft,
  };
}

/**
 * Calculates the swap result from partial input
 * @param poolState - The pool state
 * @param amountIn - The amount in
 * @returns The swap result from partial input
 */
export function calculateBtoAFromPartialAmountInForConcentratedLiquidity(
  sqrtMaxPrice: bigint,
  sqrtPrice: bigint,
  liquidity: bigint,
  amountIn: bigint,
): {
  outputAmount: bigint;
  nextSqrtPrice: bigint;
  amountLeft: bigint;
} {
  const maxAmountIn = getAmountBFromLiquidityDeltaForConcentratedLiquidity(
    sqrtPrice,
    sqrtMaxPrice,
    liquidity,
    Rounding.Up,
  );

  let consumedInAmount: bigint;
  let nextSqrtPrice: bigint;

  if (amountIn >= maxAmountIn) {
    consumedInAmount = maxAmountIn;
    nextSqrtPrice = sqrtMaxPrice;
  } else {
    nextSqrtPrice = getNextSqrtPriceFromInput(
      sqrtPrice,
      liquidity,
      amountIn,
      false,
    );
    consumedInAmount = amountIn;
  }

  const outputAmount = getAmountAFromLiquidityDeltaForConcentratedLiquidity(
    sqrtPrice,
    nextSqrtPrice,
    liquidity,
    Rounding.Down,
  );

  const amountLeft = amountIn - consumedInAmount;

  return {
    outputAmount,
    nextSqrtPrice,
    amountLeft,
  };
}

/**
 * Calculates the swap result from exact output
 * @param poolState - The pool state
 * @param amountOut - The amount out
 * @returns The swap result from exact output
 */
export function calculateAtoBFromAmountOutForConcentratedLiquidity(
  sqrtMinPrice: bigint,
  sqrtPrice: bigint,
  liquidity: bigint,
  amountOut: bigint,
): { inputAmount: bigint; nextSqrtPrice: bigint } {
  const nextSqrtPrice = getNextSqrtPriceFromOutput(
    sqrtPrice,
    liquidity,
    amountOut,
    true,
  );

  if (nextSqrtPrice < sqrtMinPrice) {
    throw new PriceRangeViolationError();
  }

  const inputAmount = getAmountAFromLiquidityDeltaForConcentratedLiquidity(
    nextSqrtPrice,
    sqrtPrice,
    liquidity,
    Rounding.Up,
  );

  return {
    inputAmount,
    nextSqrtPrice,
  };
}

/**
 * Calculates the swap result from exact output
 * @param poolState - The pool state
 * @param amountOut - The amount out
 * @returns The swap result from exact output
 */
export function calculateBtoAFromAmountOutForConcentratedLiquidity(
  sqrtMaxPrice: bigint,
  sqrtPrice: bigint,
  liquidity: bigint,
  amountOut: bigint,
): { inputAmount: bigint; nextSqrtPrice: bigint } {
  const nextSqrtPrice = getNextSqrtPriceFromOutput(
    sqrtPrice,
    liquidity,
    amountOut,
    false,
  );

  if (nextSqrtPrice > sqrtMaxPrice) {
    throw new PriceRangeViolationError();
  }

  const inputAmount = getAmountBFromLiquidityDeltaForConcentratedLiquidity(
    sqrtPrice,
    nextSqrtPrice,
    liquidity,
    Rounding.Up,
  );

  return {
    inputAmount,
    nextSqrtPrice,
  };
}

/**
 * Gets the delta amount of token_b for given liquidity and price range. (get_delta_amount_b_unsigned)
 * @param lowerSqrtPrice - lower sqrt price (bigint)
 * @param upperSqrtPrice - upper sqrt price (bigint)
 * @param liquidity - current liquidity (bigint)
 * @param rounding - rounding (Rounding)
 * @returns delta amount of token_b (bigint)
 */
export function getAmountBFromLiquidityDeltaForConcentratedLiquidity(
  lowerSqrtPrice: bigint,
  upperSqrtPrice: bigint,
  liquidity: bigint,
  rounding: Rounding,
): bigint {
  // delta_sqrt_price = upper_sqrt_price - lower_sqrt_price
  const deltaSqrtPrice = upperSqrtPrice - lowerSqrtPrice;
  const prod = liquidity * deltaSqrtPrice;

  const shift = SCALE_OFFSET * 2;

  if (rounding === Rounding.Up) {
    // denominator = 1 << (SCALE_OFFSET * 2)
    const denominator = 1n << BigInt(shift);
    // result = ceil(prod / denominator)
    const result = (prod + (denominator - 1n)) / denominator;
    return result;
  } else {
    // result = prod >> (RESOLUTION * 2)
    const result = prod >> BigInt(shift);
    return result;
  }
}

/**
 * Computes L * (√P_upper - √P_lower) / (√P_upper * √P_lower) (get_delta_amount_a_unsigned)
 * @param lowerSqrtPrice - lower sqrt price (bigint)
 * @param upperSqrtPrice - upper sqrt price (bigint)
 * @param liquidity - current liquidity (bigint)
 * @param rounding - rounding (Rounding)
 * @returns delta amount of token_a (bigint)
 */
export function getAmountAFromLiquidityDeltaForConcentratedLiquidity(
  lowerSqrtPrice: bigint,
  upperSqrtPrice: bigint,
  liquidity: bigint,
  rounding: Rounding,
): bigint {
  const numerator1 = liquidity;
  const numerator2 = upperSqrtPrice - lowerSqrtPrice;

  const denominator = lowerSqrtPrice * upperSqrtPrice;

  if (denominator <= 0n) {
    throw new MathOverflowError("Denominator must be greater than zero");
  }

  const result = mulDiv(numerator1, numerator2, denominator, rounding);
  return result;
}

/**
 * Gets the next sqrt price given an input amount of token_a or token_b
 * @param sqrtPrice - current sqrt price (bigint)
 * @param liquidity - current liquidity (bigint)
 * @param amountIn - input amount (bigint)
 * @param aForB - true if swapping A for B, false if B for A
 * @returns next sqrt price (bigint)
 */
export function getNextSqrtPriceFromInput(
  sqrtPrice: bigint,
  liquidity: bigint,
  amountIn: bigint,
  aForB: boolean,
): bigint {
  if (sqrtPrice <= 0n) {
    throw new InvalidInputError("sqrtPrice must be greater than 0");
  }
  if (liquidity <= 0n) {
    throw new InvalidInputError("liquidity must be greater than 0");
  }

  if (aForB) {
    // Rounding up for A to B
    return getNextSqrtPriceFromAmountInARoundingUp(
      sqrtPrice,
      liquidity,
      amountIn,
    );
  } else {
    // Rounding down for B to A
    return getNextSqrtPriceFromAmountInBRoundingDown(
      sqrtPrice,
      liquidity,
      amountIn,
    );
  }
}

/**
 * Gets the next sqrt price given an output amount of token_a or token_b.
 * @param sqrtPrice - current sqrt price (bigint)
 * @param liquidity - current liquidity (bigint)
 * @param amountOut - output amount (bigint)
 * @param aForB - true if swapping A for B, false if B for A
 * @returns next sqrt price (bigint)
 */
export function getNextSqrtPriceFromOutput(
  sqrtPrice: bigint,
  liquidity: bigint,
  amountOut: bigint,
  aForB: boolean,
): bigint {
  if (sqrtPrice <= 0n) {
    throw new InvalidInputError("sqrtPrice must be greater than 0");
  }
  if (liquidity <= 0n) {
    throw new InvalidInputError("liquidity must be greater than 0");
  }

  if (aForB) {
    return getNextSqrtPriceFromAmountOutBRoundingDown(
      sqrtPrice,
      liquidity,
      amountOut,
    );
  } else {
    return getNextSqrtPriceFromAmountOutARoundingUp(
      sqrtPrice,
      liquidity,
      amountOut,
    );
  }
}

/**
 * Gets the next sqrt price √P' given a delta of token_a, rounding up.
 * √P' = √P * L / (L + Δa * √P)
 * @param sqrtPrice - current sqrt price (bigint)
 * @param liquidity - current liquidity (bigint)
 * @param amount - delta of token_a (bigint)
 * @returns next sqrt price (bigint)
 */
export function getNextSqrtPriceFromAmountInARoundingUp(
  sqrtPrice: bigint,
  liquidity: bigint,
  amount: bigint,
): bigint {
  if (amount === 0n) {
    return sqrtPrice;
  }

  // product = amountIn * sqrtPrice
  const product = amount * sqrtPrice;

  // denominator = liquidity + product
  const denominator = liquidity + product;

  // result = mulDiv(liquidity, sqrtPrice, denominator, Rounding.Up)
  const result = mulDiv(liquidity, sqrtPrice, denominator, Rounding.Up);

  return result;
}

/**
 * Gets the next sqrt price √P' given a delta of token_a (output), rounding up.
 * √P' = √P * L / (L - Δa * √P)
 * @param sqrtPrice - current sqrt price (bigint)
 * @param liquidity - current liquidity (bigint)
 * @param amount - delta of token_a (bigint)
 * @returns next sqrt price (bigint)
 */
export function getNextSqrtPriceFromAmountOutARoundingUp(
  sqrtPrice: bigint,
  liquidity: bigint,
  amount: bigint,
): bigint {
  if (amount === 0n) {
    return sqrtPrice;
  }

  // product = amount * sqrtPrice
  const product = amount * sqrtPrice;

  const denominator = liquidity - product;
  if (denominator <= 0n) {
    throw new MathOverflowError("Denominator is zero or negative");
  }

  // result = mulDiv(liquidity, sqrtPrice, denominator, Rounding.Up)
  return mulDiv(liquidity, sqrtPrice, denominator, Rounding.Up);
}

/**
 * Gets the next sqrt price given a delta of token_b (input), rounding down.
 * √P' = √P + Δb / L
 * @param sqrtPrice - current sqrt price (bigint)
 * @param liquidity - current liquidity (bigint)
 * @param amount - delta of token_b (bigint)
 * @returns next sqrt price (bigint)
 */
export function getNextSqrtPriceFromAmountInBRoundingDown(
  sqrtPrice: bigint,
  liquidity: bigint,
  amount: bigint,
): bigint {
  // quotient = (amount << (SCALE_OFFSET * 2)) / liquidity
  const quotient = (amount << BigInt(SCALE_OFFSET * 2)) / liquidity;

  // result = sqrtPrice + quotient
  const result = sqrtPrice + quotient;

  return result;
}

/**
 * Gets the next sqrt price given a delta of token_b (output), rounding down.
 * √P' = √P - Δb / L
 * @param sqrtPrice - current sqrt price (bigint)
 * @param liquidity - current liquidity (bigint)
 * @param amount - delta of token_b (bigint)
 * @returns next sqrt price (bigint)
 */
export function getNextSqrtPriceFromAmountOutBRoundingDown(
  sqrtPrice: bigint,
  liquidity: bigint,
  amount: bigint,
): bigint {
  // quotient = ceil((amount << (SCALE_OFFSET * 2)) / liquidity)
  const numerator = amount << BigInt(SCALE_OFFSET * 2);
  const quotient = (numerator + liquidity - 1n) / liquidity;

  // result = sqrtPrice - quotient
  const result = sqrtPrice - quotient;

  if (result < 0n) {
    throw new MathOverflowError("sqrt price cannot be negative");
  }

  return result;
}

/**
 * Gets the liquidity delta from amount A
 * Δa = L * (1 / √P_lower - 1 / √P_upper)
 * Δa = L * (√P_upper - √P_lower) / (√P_upper * √P_lower)
 * L = Δa * √P_upper * √P_lower / (√P_upper - √P_lower)
 * @param amountA - The amount of token A
 * @param lowerSqrtPrice - The lower sqrt price
 * @param upperSqrtPrice - The upper sqrt price
 * @returns The liquidity delta from amount A
 */
export function getLiquidityDeltaFromAmountAForConcentratedLiquidity(
  amountA: bigint,
  lowerSqrtPrice: bigint, // current sqrt price
  upperSqrtPrice: bigint, // max sqrt price
): bigint {
  const product = amountA * lowerSqrtPrice * upperSqrtPrice; // Q128.128
  const denominator = upperSqrtPrice - lowerSqrtPrice; // Q64.64

  return product / denominator;
}

/**
 * Gets the liquidity delta from amount B
 * Δb = L (√P_upper - √P_lower)
 * L = Δb / (√P_upper - √P_lower)
 * @param amountB - The amount of token B
 * @param lowerSqrtPrice - The lower sqrt price
 * @param upperSqrtPrice - The upper sqrt price
 * @returns The liquidity delta from amount B
 */
export function getLiquidityDeltaFromAmountBForConcentratedLiquidity(
  amountB: bigint,
  lowerSqrtPrice: bigint, // min sqrt price
  upperSqrtPrice: bigint, // current sqrt price,
): bigint {
  const denominator = upperSqrtPrice - lowerSqrtPrice;
  const product = amountB << 128n;
  return product / denominator;
}
