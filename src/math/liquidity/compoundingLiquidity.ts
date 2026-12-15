import {
  InitialPoolInformation,
  Rounding,
  SwapAmountFromInput,
  SwapAmountFromOutput,
} from "../../types";
import { mulDiv, sqrt } from "../utilsMath";
import { DEAD_LIQUIDITY, U128_MAX } from "../../constants";
import {
  InsufficientLiquidityError,
  InvalidMinimumLiquidityError,
} from "../../errors";

/**
 * Calculate initial pool information given sqrtPrice and liquidity.
 * Computes the initial token A and B amounts, calculates actual initial liquidity,
 * and derives the min and max sqrt price bounds for the pool.
 * @param sqrtPrice - Initial sqrt price as bigint
 * @param liquidity - Initial liquidity as bigint
 * @throws {InvalidMinimumLiquidityError} If liquidity is not greater than DEAD_LIQUIDITY
 * @returns {InitialPoolInformation} The pool initialization info
 */
export function getInitialCompoundingPoolInformation(
  sqrtPrice: bigint,
  liquidity: bigint,
): InitialPoolInformation {
  if (liquidity <= DEAD_LIQUIDITY) {
    throw new InvalidMinimumLiquidityError();
  }

  // a * b = liquidity^2
  // b / a = sqrtPrice^2
  // b = liquidity * sqrtPrice
  // a = liquidity / sqrtPrice

  const tokenAAmount =
    getPoolCreationAmountAFromLiquidityDeltaForCompoundingLiquidity(
      sqrtPrice,
      liquidity,
    );
  const tokenBAmount =
    getPoolCreationAmountBFromLiquidityDeltaForCompoundingLiquidity(
      sqrtPrice,
      liquidity,
    );

  return {
    tokenAAmount,
    tokenBAmount,
    sqrtPrice: getSqrtPriceFromAmountsForCompoundingLiquidity(
      tokenAAmount,
      tokenBAmount,
    ),
    initialLiquidity: liquidity - DEAD_LIQUIDITY,
    sqrtMinPrice: 0n,
    sqrtMaxPrice: U128_MAX,
  };
}

/**
 * Get the proportional token amounts for a given liquidity delta in a compounding pool.
 * @param tokenAAmount - Pool's token A reserve (bigint)
 * @param tokenBAmount - Pool's token B reserve (bigint)
 * @param liquidity - Current pool total liquidity (bigint)
 * @param liquidityDelta - Change in liquidity, positive or negative (bigint)
 * @param round - Rounding mode (Rounding)
 * @returns {[bigint, bigint]} [amountA, amountB] as a tuple of bigints
 */
export function getAmountsForModifyForCompoundingLiquidity(
  tokenAAmount: bigint,
  tokenBAmount: bigint,
  liquidity: bigint,
  liquidityDelta: bigint,
  round: Rounding,
): [bigint, bigint] {
  const amountA = mulDiv(liquidityDelta, tokenAAmount, liquidity, round);
  const amountB = mulDiv(liquidityDelta, tokenBAmount, liquidity, round);

  return [amountA, amountB];
}

/**
 * Calculates the output amount B received from an input amount A in a compounding pool (constant product: a * b = k).
 * Formula: outputAmount = tokenBAmount * amountIn / (tokenAAmount + amountIn)
 * @param tokenAAmount - Current token A reserve (bigint)
 * @param tokenBAmount - Current token B reserve (bigint)
 * @param amountIn - Input amount of token A (bigint)
 * @returns {SwapAmountFromInput} The result with output amount B and meta info
 */
export function calculateAtoBFromAmountInForCompoundingLiquidity(
  tokenAAmount: bigint,
  tokenBAmount: bigint,
  amountIn: bigint,
): SwapAmountFromInput {
  // outputAmount = b * amountIn / (a + amountIn)
  const denominator = tokenAAmount + amountIn;
  const outputAmount = mulDiv(
    tokenBAmount,
    amountIn,
    denominator,
    Rounding.Down,
  );

  return {
    amountLeft: 0n,
    outputAmount,
    nextSqrtPrice: 0n,
  };
}

/**
 * Calculates the output amount A received from an input amount B in a compounding pool (constant product: a * b = k).
 * Formula: outputAmount = tokenAAmount * amountIn / (tokenBAmount + amountIn)
 * @param tokenAAmount - Current token A reserve (bigint)
 * @param tokenBAmount - Current token B reserve (bigint)
 * @param amountIn - Input amount of token B (bigint)
 * @returns {SwapAmountFromInput} The result with output amount A and meta info
 */
export function calculateBtoAFromAmountInForCompoundingLiquidity(
  tokenAAmount: bigint,
  tokenBAmount: bigint,
  amountIn: bigint,
): SwapAmountFromInput {
  // outputAmount = a * amountIn / (b + amountIn)
  const denominator = tokenBAmount + amountIn;
  const outputAmount = mulDiv(
    tokenAAmount,
    amountIn,
    denominator,
    Rounding.Down,
  );

  return {
    amountLeft: 0n,
    outputAmount,
    nextSqrtPrice: 0n,
  };
}

/**
 * Calculates the output amount B for a partial input amount A in a compounding pool.
 * (Simply delegates to calculateAtoBFromAmountInForCompoundingLiquidity)
 * @param tokenAAmount - Current token A reserve (bigint)
 * @param tokenBAmount - Current token B reserve (bigint)
 * @param amountIn - Partial input amount of token A (bigint)
 * @returns {SwapAmountFromInput} The result with output amount B and meta info
 */
export function calculateAtoBFromPartialAmountInForCompoundingLiquidity(
  tokenAAmount: bigint,
  tokenBAmount: bigint,
  amountIn: bigint,
): SwapAmountFromInput {
  // it is constant-product, so no price range
  return calculateAtoBFromAmountInForCompoundingLiquidity(
    tokenAAmount,
    tokenBAmount,
    amountIn,
  );
}

/**
 * Calculates the output amount A for a partial input amount B in a compounding pool.
 * (Simply delegates to calculateBtoAFromAmountInForCompoundingLiquidity)
 * @param tokenAAmount - Current token A reserve (bigint)
 * @param tokenBAmount - Current token B reserve (bigint)
 * @param amountIn - Partial input amount of token B (bigint)
 * @returns {SwapAmountFromInput} The result with output amount A and meta info
 */
export function calculateBtoAFromPartialAmountInForCompoundingLiquidity(
  tokenAAmount: bigint,
  tokenBAmount: bigint,
  amountIn: bigint,
): SwapAmountFromInput {
  // it is constant-product, so no price range
  return calculateBtoAFromAmountInForCompoundingLiquidity(
    tokenAAmount,
    tokenBAmount,
    amountIn,
  );
}

/**
 * Calculates the input amount A required for a desired output amount B in a compounding pool (constant product: a * b = k).
 * Formula: amountIn = tokenAAmount * amountOut / (tokenBAmount - amountOut)
 * @param tokenAAmount - Current token A reserve (bigint)
 * @param tokenBAmount - Current token B reserve (bigint)
 * @param amountOut - Desired output amount of token B (bigint)
 * @throws {InsufficientLiquidityError} If requested output >= available reserve
 * @returns {SwapAmountFromOutput} The result with required input amount A and meta info
 */
export function calculateAtoBFromAmountOutForCompoundingLiquidity(
  tokenAAmount: bigint,
  tokenBAmount: bigint,
  amountOut: bigint,
): SwapAmountFromOutput {
  if (amountOut >= tokenBAmount) {
    throw new InsufficientLiquidityError();
  }

  const inputAmount = mulDiv(
    tokenAAmount,
    amountOut,
    tokenBAmount - amountOut,
    Rounding.Up,
  );

  return {
    inputAmount,
    nextSqrtPrice: 0n, // don't need to care for next sqrt price now
  };
}

/**
 * Calculates the input amount B required for a desired output amount A in a compounding pool (constant product: a * b = k).
 * Formula: amountIn = tokenBAmount * amountOut / (tokenAAmount - amountOut)
 * @param tokenAAmount - Current token A reserve (bigint)
 * @param tokenBAmount - Current token B reserve (bigint)
 * @param amountOut - Desired output amount of token A (bigint)
 * @throws {InsufficientLiquidityError} If requested output >= available reserve
 * @returns {SwapAmountFromOutput} The result with required input amount B and meta info
 */
export function calculateBtoAFromAmountOutForCompoundingLiquidity(
  tokenAAmount: bigint,
  tokenBAmount: bigint,
  amountOut: bigint,
): SwapAmountFromOutput {
  if (amountOut >= tokenAAmount) {
    throw new InsufficientLiquidityError();
  }

  const inputAmount = mulDiv(
    tokenBAmount,
    amountOut,
    tokenAAmount - amountOut,
    Rounding.Up,
  );

  return {
    inputAmount,
    nextSqrtPrice: 0n, // don't need to care for next sqrt price now
  };
}

/**
 * Calculates the next sqrt price from the current reserves for a compounding pool.
 * Formula: sqrtPrice = sqrt((tokenBAmount << 128) / tokenAAmount)
 * @param tokenAAmount - Amount of token A in the pool (bigint)
 * @param tokenBAmount - Amount of token B in the pool (bigint)
 * @returns {bigint} The calculated sqrt price (u128 Q64.64)
 */
export function getNextSqrtPriceForCompoundingLiquidity(
  tokenAAmount: bigint,
  tokenBAmount: bigint,
): bigint {
  return getSqrtPriceFromAmountsForCompoundingLiquidity(
    tokenAAmount,
    tokenBAmount,
  );
}

/**
 * Calculates the Q64.64 sqrt price from given tokenA and tokenB pool reserves.
 * Returns a bigint representing a u128 Q64.64 sqrt price.
 * @param tokenAAmount - Amount of token A in pool (bigint)
 * @param tokenBAmount - Amount of token B in pool (bigint)
 * @returns {bigint} The calculated sqrt price
 */
export function getSqrtPriceFromAmountsForCompoundingLiquidity(
  tokenAAmount: bigint,
  tokenBAmount: bigint,
): bigint {
  // shift tokenBAmount left by 128 bits
  const tokenBShifted = tokenBAmount << 128n;

  // price = (tokenBAmount << 128) / tokenAAmount
  const price = tokenBShifted / tokenAAmount;

  return sqrt(price);
}

/**
 * Calculates the corresponding token A amount for a given liquidity delta in a compounding pool.
 * Formula: amountA = liquidityDelta * tokenAAmount / liquidity
 * @param liquidityDelta - Liquidity change (bigint)
 * @param tokenAAmount - Pool's token A reserve (bigint)
 * @param liquidity - Pool's total liquidity (bigint)
 * @param rounding - Rounding mode (Rounding)
 * @returns {bigint} Proportional token A amount
 */
export function getAmountAFromLiquidityDeltaForCompoundingLiquidity(
  liquidityDelta: bigint,
  tokenAAmount: bigint,
  liquidity: bigint,
  rounding: Rounding,
): bigint {
  return mulDiv(liquidityDelta, tokenAAmount, liquidity, rounding);
}

/**
 * Calculates the corresponding token B amount for a given liquidity delta in a compounding pool.
 * Formula: amountB = liquidityDelta * tokenBAmount / liquidity
 * @param liquidityDelta - Liquidity change (bigint)
 * @param tokenBAmount - Pool's token B reserve (bigint)
 * @param liquidity - Pool's total liquidity (bigint)
 * @param rounding - Rounding mode (Rounding)
 * @returns {bigint} Proportional token B amount
 */
export function getAmountBFromLiquidityDeltaForCompoundingLiquidity(
  liquidityDelta: bigint,
  tokenBAmount: bigint,
  liquidity: bigint,
  rounding: Rounding,
): bigint {
  return mulDiv(liquidityDelta, tokenBAmount, liquidity, rounding);
}

/**
 * Computes the initial amount of token A needed to create a pool, given sqrtPrice and liquidity.
 * Performs ceil(liquidity / sqrtPrice).
 * @param sqrtPrice - The sqrt price as bigint
 * @param liquidity - The liquidity as bigint
 * @returns {bigint} Required token A amount (rounded up)
 */
export function getPoolCreationAmountAFromLiquidityDeltaForCompoundingLiquidity(
  sqrtPrice: bigint,
  liquidity: bigint,
): bigint {
  // ceiling division: (liquidity + sqrtPrice - 1) / sqrtPrice
  const amount = (liquidity + (sqrtPrice - 1n)) / sqrtPrice;
  return amount;
}

/**
 * Computes the initial amount of token B needed to create a pool, given sqrtPrice and liquidity.
 * Performs ceil(liquidity * sqrtPrice / 2^128).
 * @param sqrtPrice - The sqrt price as bigint
 * @param liquidity - The liquidity as bigint
 * @returns {bigint} Required token B amount (rounded up)
 */
export function getPoolCreationAmountBFromLiquidityDeltaForCompoundingLiquidity(
  sqrtPrice: bigint,
  liquidity: bigint,
): bigint {
  // numerator = liquidity * sqrt_price
  // denominator = 1 << 128
  const numerator = liquidity * sqrtPrice;
  const denominator = 1n << 128n;

  // ceiling division: (numerator + denominator - 1) / denominator
  const amount = (numerator + (denominator - 1n)) / denominator;
  return amount;
}

/**
 * Calculates the liquidity delta achievable with a given token A amount in the current pool.
 * Formula: liquidityDelta = floor(amountA * liquidity / tokenAAmount)
 * @param amountA - Provided token A amount (bigint)
 * @param tokenAAmount - Pool's token A reserve (bigint)
 * @param liquidity - Pool's total liquidity (bigint)
 * @returns {bigint} Liquidity delta (how much liquidity user can provide)
 */
export function getLiquidityDeltaFromAmountAForCompoundingLiquidity(
  amountA: bigint,
  tokenAAmount: bigint,
  liquidity: bigint,
): bigint {
  return mulDiv(amountA, liquidity, tokenAAmount, Rounding.Down);
}

/**
 * Calculates the liquidity delta achievable with a given token B amount in the current pool.
 * Formula: liquidityDelta = floor(amountB * liquidity / tokenBAmount)
 * @param amountB - Provided token B amount (bigint)
 * @param tokenBAmount - Pool's token B reserve (bigint)
 * @param liquidity - Pool's total liquidity (bigint)
 * @returns {bigint} Liquidity delta (how much liquidity user can provide)
 */
export function getLiquidityDeltaFromAmountBForCompoundingLiquidity(
  amountB: bigint,
  tokenBAmount: bigint,
  liquidity: bigint,
): bigint {
  return mulDiv(amountB, liquidity, tokenBAmount, Rounding.Down);
}

/**
 * Computes the liquidity delta for pool creation from a given token A amount and sqrt price.
 * Formula: liquidityDelta = amountA * sqrtPrice
 * @param amountA - User's token A amount (bigint)
 * @param sqrtPrice - The sqrt price as bigint
 * @returns {bigint} Liquidity delta to use for pool creation
 */
export function getPoolCreationLiquidityDeltaFromAmountAForCompoundingLiquidity(
  amountA: bigint,
  sqrtPrice: bigint,
): bigint {
  return amountA * sqrtPrice;
}

/**
 * Computes the liquidity delta for pool creation from a given token B amount and sqrt price.
 * Formula: liquidityDelta = (amountB << 128) / sqrtPrice
 * @param amountB - User's token B amount (bigint)
 * @param sqrtPrice - The sqrt price as bigint
 * @returns {bigint} Liquidity delta to use for pool creation
 */
export function getPoolCreationLiquidityDeltaFromAmountBForCompoundingLiquidity(
  amountB: bigint,
  sqrtPrice: bigint,
): bigint {
  return (amountB << 128n) / sqrtPrice;
}
