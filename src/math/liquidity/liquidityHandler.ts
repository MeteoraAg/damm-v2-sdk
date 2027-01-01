import {
  CollectFeeMode,
  InitialPoolInformation,
  LiquidityHandler,
  PoolState,
  Rounding,
  SwapAmountFromInput,
  SwapAmountFromOutput,
  TradeDirection,
} from "../../types";
import { U64_MAX } from "../../constants";
import { assertU64Amount } from "../utilsMath";

import {
  getInitialCompoundingPoolInformation,
  getAmountsForModifyForCompoundingLiquidity,
  calculateAtoBFromAmountInForCompoundingLiquidity,
  calculateBtoAFromAmountInForCompoundingLiquidity,
  calculateAtoBFromPartialAmountInForCompoundingLiquidity,
  calculateBtoAFromPartialAmountInForCompoundingLiquidity,
  calculateAtoBFromAmountOutForCompoundingLiquidity,
  calculateBtoAFromAmountOutForCompoundingLiquidity,
  getNextSqrtPriceForCompoundingLiquidity,
  getLiquidityDeltaFromAmountAForCompoundingLiquidity,
  getLiquidityDeltaFromAmountBForCompoundingLiquidity,
  getAmountAFromLiquidityDeltaForCompoundingLiquidity,
  getAmountBFromLiquidityDeltaForCompoundingLiquidity,
  getPoolCreationLiquidityDeltaFromAmountBForCompoundingLiquidity,
  getPoolCreationLiquidityDeltaFromAmountAForCompoundingLiquidity,
  getPoolCreationAmountAFromLiquidityDeltaForCompoundingLiquidity,
  getPoolCreationAmountBFromLiquidityDeltaForCompoundingLiquidity,
} from "./compoundingLiquidity";

import {
  getInitialConcentratedLiquidityPoolInformation,
  getAmountsForModifyForConcentratedLiquidity,
  calculateAtoBFromAmountInForConcentratedLiquidity,
  calculateBtoAFromAmountInForConcentratedLiquidity,
  calculateAtoBFromPartialAmountInForConcentratedLiquidity,
  calculateBtoAFromPartialAmountInForConcentratedLiquidity,
  calculateAtoBFromAmountOutForConcentratedLiquidity,
  calculateBtoAFromAmountOutForConcentratedLiquidity,
  getAmountAFromLiquidityDeltaForConcentratedLiquidity,
  getAmountBFromLiquidityDeltaForConcentratedLiquidity,
  getLiquidityDeltaFromAmountAForConcentratedLiquidity,
  getLiquidityDeltaFromAmountBForConcentratedLiquidity,
} from "./concentratedLiquidity";

export class CompoundingLiquidityHandler implements LiquidityHandler {
  constructor(
    public tokenAAmount: bigint,
    public tokenBAmount: bigint,
    public liquidity: bigint,
  ) {}

  getAmountsForModifyLiquidity(
    liquidityDelta: bigint,
    round: Rounding,
  ): [bigint, bigint] {
    return getAmountsForModifyForCompoundingLiquidity(
      this.tokenAAmount,
      this.tokenBAmount,
      this.liquidity,
      liquidityDelta,
      round,
    );
  }

  calculateAtoBFromAmountIn(amountIn: bigint): SwapAmountFromInput {
    return calculateAtoBFromAmountInForCompoundingLiquidity(
      this.tokenAAmount,
      this.tokenBAmount,
      amountIn,
    );
  }

  calculateBtoAFromAmountIn(amountIn: bigint): SwapAmountFromInput {
    return calculateBtoAFromAmountInForCompoundingLiquidity(
      this.tokenAAmount,
      this.tokenBAmount,
      amountIn,
    );
  }

  calculateAtoBFromPartialAmountIn(amountIn: bigint): SwapAmountFromInput {
    return calculateAtoBFromPartialAmountInForCompoundingLiquidity(
      this.tokenAAmount,
      this.tokenBAmount,
      amountIn,
    );
  }

  calculateBtoAFromPartialAmountIn(amountIn: bigint): SwapAmountFromInput {
    return calculateBtoAFromPartialAmountInForCompoundingLiquidity(
      this.tokenAAmount,
      this.tokenBAmount,
      amountIn,
    );
  }

  calculateAtoBFromAmountOut(amountOut: bigint): SwapAmountFromOutput {
    return calculateAtoBFromAmountOutForCompoundingLiquidity(
      this.tokenAAmount,
      this.tokenBAmount,
      amountOut,
    );
  }

  calculateBtoAFromAmountOut(amountOut: bigint): SwapAmountFromOutput {
    return calculateBtoAFromAmountOutForCompoundingLiquidity(
      this.tokenAAmount,
      this.tokenBAmount,
      amountOut,
    );
  }

  getNextSqrtPrice(_nextSqrtPrice: bigint): bigint {
    return getNextSqrtPriceForCompoundingLiquidity(
      this.tokenAAmount,
      this.tokenBAmount,
    );
  }

  getMaxAmountIn(_tradeDirection: TradeDirection): bigint {
    return U64_MAX;
  }
}

export class ConcentratedLiquidityHandler implements LiquidityHandler {
  private sqrtMaxPrice: bigint;
  private sqrtMinPrice: bigint;
  private sqrtPrice: bigint;
  private liquidity: bigint;

  constructor(
    sqrtMaxPrice: bigint,
    sqrtMinPrice: bigint,
    sqrtPrice: bigint,
    liquidity: bigint,
  ) {
    this.sqrtMaxPrice = sqrtMaxPrice;
    this.sqrtMinPrice = sqrtMinPrice;
    this.sqrtPrice = sqrtPrice;
    this.liquidity = liquidity;
  }

  getAmountsForModifyLiquidity(
    liquidityDelta: bigint,
    round: Rounding,
  ): [bigint, bigint] {
    return getAmountsForModifyForConcentratedLiquidity(
      this.sqrtPrice,
      this.sqrtMinPrice,
      this.sqrtMaxPrice,
      liquidityDelta,
      round,
    );
  }

  calculateAtoBFromAmountIn(amountIn: bigint): SwapAmountFromInput {
    return calculateAtoBFromAmountInForConcentratedLiquidity(
      this.sqrtMinPrice,
      this.sqrtPrice,
      this.liquidity,
      amountIn,
    );
  }

  calculateBtoAFromAmountIn(amountIn: bigint): SwapAmountFromInput {
    return calculateBtoAFromAmountInForConcentratedLiquidity(
      this.sqrtMaxPrice,
      this.sqrtPrice,
      this.liquidity,
      amountIn,
    );
  }

  calculateAtoBFromPartialAmountIn(amountIn: bigint): SwapAmountFromInput {
    return calculateAtoBFromPartialAmountInForConcentratedLiquidity(
      this.sqrtMinPrice,
      this.sqrtPrice,
      this.liquidity,
      amountIn,
    );
  }

  calculateBtoAFromPartialAmountIn(amountIn: bigint): SwapAmountFromInput {
    return calculateBtoAFromPartialAmountInForConcentratedLiquidity(
      this.sqrtMaxPrice,
      this.sqrtPrice,
      this.liquidity,
      amountIn,
    );
  }

  calculateAtoBFromAmountOut(amountOut: bigint): SwapAmountFromOutput {
    return calculateAtoBFromAmountOutForConcentratedLiquidity(
      this.sqrtMinPrice,
      this.sqrtPrice,
      this.liquidity,
      amountOut,
    );
  }

  calculateBtoAFromAmountOut(amountOut: bigint): SwapAmountFromOutput {
    return calculateBtoAFromAmountOutForConcentratedLiquidity(
      this.sqrtMaxPrice,
      this.sqrtPrice,
      this.liquidity,
      amountOut,
    );
  }

  // it does nothing because next_sqrt_price is computed by swap-path + rounding direction.
  getNextSqrtPrice(nextSqrtPrice: bigint): bigint {
    return nextSqrtPrice;
  }

  getMaxAmountIn(tradeDirection: TradeDirection): bigint {
    let amount: bigint;
    if (tradeDirection === TradeDirection.AtoB) {
      amount = getAmountAFromLiquidityDeltaForConcentratedLiquidity(
        this.sqrtMinPrice,
        this.sqrtPrice,
        this.liquidity,
        Rounding.Up,
      );
    } else {
      amount = getAmountBFromLiquidityDeltaForConcentratedLiquidity(
        this.sqrtPrice,
        this.sqrtMaxPrice,
        this.liquidity,
        Rounding.Up,
      );
    }
    return amount > U64_MAX ? U64_MAX : amount;
  }
}

/**
 * Factory function to get the appropriate liquidity handler based on pool state.
 * @param poolState - The pool state
 * @returns A LiquidityHandler instance
 */
export function getLiquidityHandler(poolState: PoolState): LiquidityHandler {
  const collectFeeMode = poolState.collectFeeMode as CollectFeeMode;

  if (collectFeeMode === CollectFeeMode.Compounding) {
    return new CompoundingLiquidityHandler(
      poolState.tokenAAmount,
      poolState.tokenBAmount,
      poolState.liquidity,
    );
  } else {
    return new ConcentratedLiquidityHandler(
      poolState.sqrtMaxPrice,
      poolState.sqrtMinPrice,
      poolState.sqrtPrice,
      poolState.liquidity,
    );
  }
}

/**
 * Gets the initial pool information based on collect fee mode.
 * Dispatches to compounding or concentrated liquidity based on the mode.
 * @param collectFeeMode - The collect fee mode
 * @param sqrtMinPrice - The minimum sqrt price
 * @param sqrtMaxPrice - The maximum sqrt price
 * @param sqrtPrice - The current sqrt price
 * @param liquidity - The initial liquidity
 * @returns InitialPoolInformation
 */
export function getInitialPoolInformation(
  collectFeeMode: CollectFeeMode,
  sqrtMinPrice: bigint,
  sqrtMaxPrice: bigint,
  sqrtPrice: bigint,
  liquidity: bigint,
): InitialPoolInformation {
  if (collectFeeMode === CollectFeeMode.Compounding) {
    return getInitialCompoundingPoolInformation(sqrtPrice, liquidity);
  } else {
    return getInitialConcentratedLiquidityPoolInformation(
      sqrtMinPrice,
      sqrtMaxPrice,
      sqrtPrice,
      liquidity,
    );
  }
}

/**
 * Computes liquidityDelta from a user's token A amount.
 * - Compounding (existing pool): proportional formula using pool reserves
 * - Compounding (pool creation): sqrtPrice-based formula when tokenAAmount is not provided
 * - Concentrated: sqrtPrice-based formula
 * @param amountA - User's token A amount (bigint)
 * @param sqrtPrice - The current sqrt price (bigint)
 * @param sqrtMaxPrice - The maximum sqrt price (bigint)
 * @param collectFeeMode - The collect fee mode
 * @param tokenAAmount - Pool's token A reserve (bigint)
 * @param liquidity - Pool's total liquidity (bigint)
 * @returns The liquidity delta (bigint)
 */
export function getLiquidityDeltaFromAmountA(
  amountA: bigint,
  sqrtPrice: bigint,
  sqrtMaxPrice: bigint,
  collectFeeMode: CollectFeeMode,
  tokenAAmount?: bigint,
  liquidity?: bigint,
): bigint {
  if (collectFeeMode === CollectFeeMode.Compounding) {
    if (tokenAAmount !== undefined && liquidity !== undefined) {
      return getLiquidityDeltaFromAmountAForCompoundingLiquidity(
        amountA,
        tokenAAmount,
        liquidity,
      );
    }
    return getPoolCreationLiquidityDeltaFromAmountAForCompoundingLiquidity(
      amountA,
      sqrtPrice,
    );
  }
  return getLiquidityDeltaFromAmountAForConcentratedLiquidity(
    amountA,
    sqrtPrice,
    sqrtMaxPrice,
  );
}

/**
 * Computes liquidityDelta from a user's token B amount.
 * - Compounding (existing pool): proportional formula using pool reserves
 * - Compounding (pool creation): sqrtPrice-based formula when tokenBAmount is not provided
 * - Concentrated: sqrtPrice-based formula
 * @param amountB - User's token B amount (bigint)
 * @param sqrtMinPrice - The minimum sqrt price (bigint)
 * @param sqrtPrice - The current sqrt price (bigint)
 * @param collectFeeMode - The collect fee mode
 * @param tokenBAmount - Pool's token B reserve (bigint)
 * @param liquidity - Pool's total liquidity (bigint)
 * @returns The liquidity delta (bigint)
 */
export function getLiquidityDeltaFromAmountB(
  amountB: bigint,
  sqrtMinPrice: bigint,
  sqrtPrice: bigint,
  collectFeeMode: CollectFeeMode,
  tokenBAmount?: bigint,
  liquidity?: bigint,
): bigint {
  if (collectFeeMode === CollectFeeMode.Compounding) {
    if (tokenBAmount !== undefined && liquidity !== undefined) {
      return getLiquidityDeltaFromAmountBForCompoundingLiquidity(
        amountB,
        tokenBAmount,
        liquidity,
      );
    }
    return getPoolCreationLiquidityDeltaFromAmountBForCompoundingLiquidity(
      amountB,
      sqrtPrice,
    );
  }
  return getLiquidityDeltaFromAmountBForConcentratedLiquidity(
    amountB,
    sqrtMinPrice,
    sqrtPrice,
  );
}

/**
 * Computes token A amount from a liquidityDelta.
 * - Compounding (existing pool): proportional formula using pool reserves
 * - Compounding (pool creation): sqrtPrice-based formula when tokenAAmount is not provided
 * - Concentrated: sqrtPrice-based formula
 */
export function getAmountAFromLiquidityDelta(
  sqrtPrice: bigint,
  sqrtMaxPrice: bigint,
  liquidityDelta: bigint,
  rounding: Rounding,
  collectFeeMode: CollectFeeMode,
  tokenAAmount?: bigint,
  liquidity?: bigint,
): bigint {
  if (collectFeeMode === CollectFeeMode.Compounding) {
    if (tokenAAmount !== undefined && liquidity !== undefined) {
      return assertU64Amount(
        getAmountAFromLiquidityDeltaForCompoundingLiquidity(
          liquidityDelta,
          tokenAAmount,
          liquidity,
          rounding,
        ),
      );
    }
    return assertU64Amount(
      getPoolCreationAmountAFromLiquidityDeltaForCompoundingLiquidity(
        sqrtPrice,
        liquidityDelta,
      ),
    );
  }
  return assertU64Amount(
    getAmountAFromLiquidityDeltaForConcentratedLiquidity(
      sqrtPrice,
      sqrtMaxPrice,
      liquidityDelta,
      rounding,
    ),
  );
}

/**
 * Computes token B amount from a liquidityDelta.
 * - Compounding (existing pool): proportional formula using pool reserves
 * - Compounding (pool creation): sqrtPrice-based formula when tokenBAmount is not provided
 * - Concentrated: sqrtPrice-based formula
 * @param sqrtMinPrice - The minimum sqrt price (bigint)
 * @param sqrtPrice - The current sqrt price (bigint)
 * @param liquidityDelta - The liquidity delta (bigint)
 * @param rounding - The rounding (Rounding)
 * @param collectFeeMode - The collect fee mode
 * @param tokenBAmount - Pool's token B reserve (bigint)
 * @param liquidity - Pool's total liquidity (bigint)
 * @returns The token B amount (bigint)
 */
export function getAmountBFromLiquidityDelta(
  sqrtMinPrice: bigint,
  sqrtPrice: bigint,
  liquidityDelta: bigint,
  rounding: Rounding,
  collectFeeMode: CollectFeeMode,
  tokenBAmount?: bigint,
  liquidity?: bigint,
): bigint {
  if (collectFeeMode === CollectFeeMode.Compounding) {
    if (tokenBAmount !== undefined && liquidity !== undefined) {
      return assertU64Amount(
        getAmountBFromLiquidityDeltaForCompoundingLiquidity(
          liquidityDelta,
          tokenBAmount,
          liquidity,
          rounding,
        ),
      );
    }
    return assertU64Amount(
      getPoolCreationAmountBFromLiquidityDeltaForCompoundingLiquidity(
        sqrtPrice,
        liquidityDelta,
      ),
    );
  }
  return assertU64Amount(
    getAmountBFromLiquidityDeltaForConcentratedLiquidity(
      sqrtMinPrice,
      sqrtPrice,
      liquidityDelta,
      rounding,
    ),
  );
}
