import {
  calculateTransferFeeExcludedAmount,
  calculateTransferFeeIncludedAmount,
  getAmountWithSlippage,
  getPriceImpact,
  isSwapEnabled,
} from "../helpers";
import {
  CollectFeeMode,
  FeeMode,
  PoolState,
  Quote2Result,
  SwapMode,
  TradeDirection,
} from "../types";
import type { SwapResult2 } from "../generated";

import {
  getFeeMode,
  getFeeOnAmount,
  getIncludedFeeAmount,
  getMaxFeeNumerator,
  getTotalTradingFeeNumerator,
  splitFees,
} from "./feeMath";
import type { Account } from "@solana/kit";
import type { Mint } from "@solana-program/token-2022";
import { AmountIsZeroError, SwapDisabledError } from "../errors";
import {
  getLiquidityHandler,
  getNextSqrtPriceForCompoundingLiquidity,
} from "./liquidity";
import { assertU64Amount } from "./utilsMath";

/**
 * Applies the swap result to the pool state
 * @param poolState - The pool state
 * @param result - The swap result
 * @param feeMode - The fee mode
 * @param tradeDirection - The trade direction
 * @returns The post-swap sqrt price
 */
export function applySwapResult(
  poolState: PoolState,
  result: SwapResult2,
  feeMode: FeeMode,
  tradeDirection: TradeDirection,
): bigint {
  if (poolState.collectFeeMode !== CollectFeeMode.Compounding) {
    return result.nextSqrtPrice;
  }

  const tradingFee = result.claimingFee + result.compoundingFee;

  const includedFeeOutputAmount = feeMode.feesOnInput
    ? result.outputAmount
    : result.outputAmount +
      tradingFee +
      result.protocolFee +
      result.referralFee;

  let newTokenAAmount: bigint;
  let newTokenBAmount: bigint;

  if (tradeDirection === TradeDirection.AtoB) {
    newTokenAAmount = poolState.tokenAAmount + result.excludedFeeInputAmount;
    newTokenBAmount = poolState.tokenBAmount - includedFeeOutputAmount;
  } else {
    newTokenBAmount = poolState.tokenBAmount + result.excludedFeeInputAmount;
    newTokenAAmount = poolState.tokenAAmount - includedFeeOutputAmount;
  }

  newTokenBAmount = newTokenBAmount + result.compoundingFee;

  return getNextSqrtPriceForCompoundingLiquidity(
    newTokenAAmount,
    newTokenBAmount,
  );
}

/**
 * Gets the swap result from exact input
 * @param poolState - The pool state
 * @param amountIn - The amount in
 * @param feeMode - The fee mode
 * @param tradeDirection - The trade direction
 * @param currentPoint - The current point
 * @returns The swap result from exact input
 */
export function getSwapResultFromExactInput(
  poolState: PoolState,
  amountIn: bigint,
  feeMode: FeeMode,
  tradeDirection: TradeDirection,
  currentPoint: bigint,
): SwapResult2 {
  let actualProtocolFee = 0n;
  let actualClaimingFee = 0n;
  let actualCompoundingFee = 0n;
  let actualReferralFee = 0n;

  const liquidityHandler = getLiquidityHandler(poolState);
  const maxFeeNumerator = getMaxFeeNumerator(poolState.feeVersion);

  const tradeFeeNumerator = getTotalTradingFeeNumerator(
    poolState.poolFees,
    currentPoint,
    poolState.activationPoint,
    maxFeeNumerator,
    poolState.sqrtPrice,
  );

  let actualAmountIn: bigint;
  if (feeMode.feesOnInput) {
    const { amount, claimingFee, compoundingFee, protocolFee, referralFee } =
      getFeeOnAmount(
        poolState.poolFees,
        amountIn,
        tradeFeeNumerator,
        feeMode.hasReferral,
      );

    actualClaimingFee = claimingFee;
    actualCompoundingFee = compoundingFee;
    actualProtocolFee = protocolFee;
    actualReferralFee = referralFee;

    actualAmountIn = amount;
  } else {
    actualAmountIn = amountIn;
  }

  let swapAmountFromInput;
  if (tradeDirection === TradeDirection.AtoB) {
    swapAmountFromInput =
      liquidityHandler.calculateAtoBFromAmountIn(actualAmountIn);
  } else {
    swapAmountFromInput =
      liquidityHandler.calculateBtoAFromAmountIn(actualAmountIn);
  }
  const { outputAmount, nextSqrtPrice, amountLeft } = swapAmountFromInput;

  let actualAmountOut: bigint;
  if (feeMode.feesOnInput) {
    actualAmountOut = outputAmount;
  } else {
    const { amount, claimingFee, compoundingFee, protocolFee, referralFee } =
      getFeeOnAmount(
        poolState.poolFees,
        outputAmount,
        tradeFeeNumerator,
        feeMode.hasReferral,
      );

    actualClaimingFee = claimingFee;
    actualCompoundingFee = compoundingFee;
    actualProtocolFee = protocolFee;
    actualReferralFee = referralFee;

    actualAmountOut = amount;
  }

  const result: SwapResult2 = {
    amountLeft,
    includedFeeInputAmount: amountIn,
    excludedFeeInputAmount: actualAmountIn,
    outputAmount: actualAmountOut,
    nextSqrtPrice,
    claimingFee: actualClaimingFee,
    compoundingFee: actualCompoundingFee,
    protocolFee: actualProtocolFee,
    referralFee: actualReferralFee,
  };

  result.nextSqrtPrice = applySwapResult(
    poolState,
    result,
    feeMode,
    tradeDirection,
  );

  return result;
}

/**
 * Gets the swap result from partial input
 * @param poolState - The pool state
 * @param amountIn - The amount in
 * @param feeMode - The fee mode
 * @param tradeDirection - The trade direction
 * @param currentPoint - The current point
 * @returns The swap result from partial input
 */
export function getSwapResultFromPartialInput(
  poolState: PoolState,
  amountIn: bigint,
  feeMode: FeeMode,
  tradeDirection: TradeDirection,
  currentPoint: bigint,
): SwapResult2 {
  let actualProtocolFee = 0n;
  let actualClaimingFee = 0n;
  let actualCompoundingFee = 0n;
  let actualReferralFee = 0n;

  const liquidityHandler = getLiquidityHandler(poolState);

  const maxFeeNumerator = getMaxFeeNumerator(poolState.feeVersion);

  const tradeFeeNumerator = getTotalTradingFeeNumerator(
    poolState.poolFees,
    currentPoint,
    poolState.activationPoint,
    maxFeeNumerator,
    poolState.sqrtPrice,
  );

  let actualAmountIn: bigint;
  if (feeMode.feesOnInput) {
    const { amount, claimingFee, compoundingFee, protocolFee, referralFee } =
      getFeeOnAmount(
        poolState.poolFees,
        amountIn,
        tradeFeeNumerator,
        feeMode.hasReferral,
      );

    actualProtocolFee = protocolFee;
    actualClaimingFee = claimingFee;
    actualCompoundingFee = compoundingFee;
    actualReferralFee = referralFee;
    actualAmountIn = amount;
  } else {
    actualAmountIn = amountIn;
  }

  let swapAmountFromInput;
  if (tradeDirection === TradeDirection.AtoB) {
    swapAmountFromInput =
      liquidityHandler.calculateAtoBFromPartialAmountIn(actualAmountIn);
  } else {
    swapAmountFromInput =
      liquidityHandler.calculateBtoAFromPartialAmountIn(actualAmountIn);
  }
  let { amountLeft, outputAmount, nextSqrtPrice } = swapAmountFromInput;

  let includedFeeInputAmount: bigint;
  if (amountLeft > 0n) {
    actualAmountIn = actualAmountIn - amountLeft;

    if (feeMode.feesOnInput) {
      const { includedFeeAmount, feeAmount } = getIncludedFeeAmount(
        tradeFeeNumerator,
        actualAmountIn,
      );

      const { claimingFee, compoundingFee, protocolFee, referralFee } =
        splitFees(poolState.poolFees, feeAmount, feeMode.hasReferral);

      actualProtocolFee = protocolFee;
      actualClaimingFee = claimingFee;
      actualCompoundingFee = compoundingFee;
      actualReferralFee = referralFee;

      includedFeeInputAmount = includedFeeAmount;
    } else {
      includedFeeInputAmount = actualAmountIn;
    }
  } else {
    includedFeeInputAmount = amountIn;
  }

  let actualAmountOut: bigint;
  if (feeMode.feesOnInput) {
    actualAmountOut = outputAmount;
  } else {
    const { amount, claimingFee, compoundingFee, protocolFee, referralFee } =
      getFeeOnAmount(
        poolState.poolFees,
        outputAmount,
        tradeFeeNumerator,
        feeMode.hasReferral,
      );
    actualProtocolFee = protocolFee;
    actualClaimingFee = claimingFee;
    actualCompoundingFee = compoundingFee;
    actualReferralFee = referralFee;

    actualAmountOut = amount;
  }

  const result: SwapResult2 = {
    includedFeeInputAmount,
    excludedFeeInputAmount: actualAmountIn,
    amountLeft,
    outputAmount: actualAmountOut,
    nextSqrtPrice,
    claimingFee: actualClaimingFee,
    compoundingFee: actualCompoundingFee,
    protocolFee: actualProtocolFee,
    referralFee: actualReferralFee,
  };

  result.nextSqrtPrice = applySwapResult(
    poolState,
    result,
    feeMode,
    tradeDirection,
  );

  return result;
}

/**
 * Gets the swap result from exact output
 * @param poolState - The pool state
 * @param amountOut - The desired output amount
 * @param feeMode - The fee mode
 * @param tradeDirection - The trade direction
 * @param currentPoint - The current point
 * @returns The swap result from exact output
 */
export function getSwapResultFromExactOutput(
  poolState: PoolState,
  amountOut: bigint,
  feeMode: FeeMode,
  tradeDirection: TradeDirection,
  currentPoint: bigint,
): SwapResult2 {
  let actualProtocolFee = 0n;
  let actualCompoundingFee = 0n;
  let actualClaimingFee = 0n;
  let actualReferralFee = 0n;

  const liquidityHandler = getLiquidityHandler(poolState);

  const maxFeeNumerator = getMaxFeeNumerator(poolState.feeVersion);

  const tradeFeeNumerator = getTotalTradingFeeNumerator(
    poolState.poolFees,
    currentPoint,
    poolState.activationPoint,
    maxFeeNumerator,
    poolState.sqrtPrice,
  );

  let includedFeeAmountOut: bigint;
  if (feeMode.feesOnInput) {
    includedFeeAmountOut = amountOut;
  } else {
    const { includedFeeAmount, feeAmount } = getIncludedFeeAmount(
      tradeFeeNumerator,
      amountOut,
    );

    const { compoundingFee, claimingFee, protocolFee, referralFee } = splitFees(
      poolState.poolFees,
      feeAmount,
      feeMode.hasReferral,
    );

    actualProtocolFee = protocolFee;
    actualClaimingFee = claimingFee;
    actualCompoundingFee = compoundingFee;
    actualReferralFee = referralFee;

    includedFeeAmountOut = includedFeeAmount;
  }

  let swapAmountFromOutput;
  if (tradeDirection === TradeDirection.AtoB) {
    swapAmountFromOutput =
      liquidityHandler.calculateAtoBFromAmountOut(includedFeeAmountOut);
  } else {
    swapAmountFromOutput =
      liquidityHandler.calculateBtoAFromAmountOut(includedFeeAmountOut);
  }
  const { inputAmount, nextSqrtPrice } = swapAmountFromOutput;

  let includedFeeInputAmount: bigint;
  if (feeMode.feesOnInput) {
    const { includedFeeAmount, feeAmount } = getIncludedFeeAmount(
      tradeFeeNumerator,
      inputAmount,
    );

    const { compoundingFee, claimingFee, protocolFee, referralFee } = splitFees(
      poolState.poolFees,
      feeAmount,
      feeMode.hasReferral,
    );

    actualProtocolFee = protocolFee;
    actualClaimingFee = claimingFee;
    actualCompoundingFee = compoundingFee;
    actualReferralFee = referralFee;

    includedFeeInputAmount = includedFeeAmount;
  } else {
    includedFeeInputAmount = inputAmount;
  }

  const result: SwapResult2 = {
    amountLeft: 0n,
    includedFeeInputAmount: includedFeeInputAmount,
    excludedFeeInputAmount: inputAmount,
    outputAmount: amountOut,
    nextSqrtPrice: nextSqrtPrice,
    claimingFee: actualClaimingFee,
    compoundingFee: actualCompoundingFee,
    protocolFee: actualProtocolFee,
    referralFee: actualReferralFee,
  };

  result.nextSqrtPrice = applySwapResult(
    poolState,
    result,
    feeMode,
    tradeDirection,
  );

  return result;
}

/**
 * Swaps quote exact input
 * @param pool - The pool
 * @param currentPoint - The current point
 * @param amountIn - The amount in
 * @param slippage - The slippage
 * @param aToB - The trade direction
 * @param hasReferral - The has referral
 * @param tokenADecimal - The token A decimal
 * @param tokenBDecimal - The token B decimal
 * @param inputTokenInfo - The input token info
 * @param outputTokenInfo - The output token info
 * @returns The swap quote exact input
 */
export function swapQuoteExactInput(
  pool: PoolState,
  currentPoint: bigint,
  amountIn: bigint,
  slippage: number,
  aToB: boolean,
  hasReferral: boolean,
  tokenADecimal: number,
  tokenBDecimal: number,
  inputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  },
  outputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  },
): Quote2Result & { minimumAmountOut: bigint } {
  if (amountIn <= 0n) {
    throw new AmountIsZeroError("Amount in must be greater than 0");
  }

  if (!isSwapEnabled(pool, currentPoint)) {
    throw new SwapDisabledError();
  }

  const tradeDirection = aToB ? TradeDirection.AtoB : TradeDirection.BtoA;

  const feeMode = getFeeMode(pool.collectFeeMode, tradeDirection, hasReferral);

  let actualAmountIn = amountIn;
  if (inputTokenInfo) {
    actualAmountIn = calculateTransferFeeExcludedAmount(
      amountIn,
      inputTokenInfo.mint,
      inputTokenInfo.currentEpoch,
    ).amount;
  }

  if (actualAmountIn === 0n) {
    throw new AmountIsZeroError("Amount in after transfer fee is 0");
  }

  const swapResult = getSwapResultFromExactInput(
    pool,
    actualAmountIn,
    feeMode,
    tradeDirection,
    currentPoint,
  );

  let actualAmountOut = swapResult.outputAmount;
  if (outputTokenInfo) {
    actualAmountOut = calculateTransferFeeExcludedAmount(
      swapResult.outputAmount,
      outputTokenInfo.mint,
      outputTokenInfo.currentEpoch,
    ).amount;
  }

  const minimumAmountOut = getAmountWithSlippage(
    actualAmountOut,
    slippage,
    SwapMode.ExactIn,
  );

  const priceImpact = getPriceImpact(
    actualAmountIn,
    actualAmountOut,
    pool.sqrtPrice,
    aToB,
    tokenADecimal,
    tokenBDecimal,
  );

  return {
    ...swapResult,
    minimumAmountOut,
    priceImpact,
  };
}

/**
 * Swaps quote exact output
 * @param pool - The pool
 * @param currentPoint - The current point
 * @param amountOut - The amount out
 * @param slippage - The slippage
 * @param aToB - The trade direction
 * @param hasReferral - The has referral
 * @param tokenADecimal - The token A decimal
 * @param tokenBDecimal - The token B decimal
 * @param inputTokenInfo - The input token info
 * @param outputTokenInfo - The output token info
 * @returns The swap quote exact output
 */
export function swapQuoteExactOutput(
  pool: PoolState,
  currentPoint: bigint,
  amountOut: bigint,
  slippage: number,
  aToB: boolean,
  hasReferral: boolean,
  tokenADecimal: number,
  tokenBDecimal: number,
  inputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  },
  outputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  },
): Quote2Result {
  if (amountOut <= 0n) {
    throw new AmountIsZeroError("Amount out must be greater than 0");
  }

  if (!isSwapEnabled(pool, currentPoint)) {
    throw new SwapDisabledError();
  }

  const tradeDirection = aToB ? TradeDirection.AtoB : TradeDirection.BtoA;

  const feeMode = getFeeMode(pool.collectFeeMode, tradeDirection, hasReferral);

  let actualAmountOut = amountOut;
  if (outputTokenInfo) {
    actualAmountOut = calculateTransferFeeIncludedAmount(
      amountOut,
      outputTokenInfo.mint,
      outputTokenInfo.currentEpoch,
    ).amount;
  }

  const swapResult = getSwapResultFromExactOutput(
    pool,
    actualAmountOut,
    feeMode,
    tradeDirection,
    currentPoint,
  );

  let actualAmountIn = swapResult.includedFeeInputAmount;
  if (inputTokenInfo) {
    actualAmountIn = calculateTransferFeeIncludedAmount(
      swapResult.includedFeeInputAmount,
      inputTokenInfo.mint,
      inputTokenInfo.currentEpoch,
    ).amount;
  }

  assertU64Amount(actualAmountOut);
  assertU64Amount(actualAmountIn);

  const maximumAmountIn = getAmountWithSlippage(
    actualAmountIn,
    slippage,
    SwapMode.ExactOut,
  );

  const priceImpact = getPriceImpact(
    actualAmountIn,
    actualAmountOut,
    pool.sqrtPrice,
    aToB,
    tokenADecimal,
    tokenBDecimal,
  );

  return {
    ...swapResult,
    maximumAmountIn,
    priceImpact,
  };
}

/**
 * Swaps quote partial input
 * @param pool - The pool
 * @param currentPoint - The current point
 * @param amountIn - The amount in
 * @param slippage - The slippage
 * @param aToB - The trade direction
 * @param hasReferral - The has referral
 * @param tokenADecimal - The token A decimal
 * @param tokenBDecimal - The token B decimal
 * @param inputTokenInfo - The input token info
 * @param outputTokenInfo - The output token info
 * @returns The swap quote partial input
 */
export function swapQuotePartialInput(
  pool: PoolState,
  currentPoint: bigint,
  amountIn: bigint,
  slippage: number,
  aToB: boolean,
  hasReferral: boolean,
  tokenADecimal: number,
  tokenBDecimal: number,
  inputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  },
  outputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  },
): Quote2Result {
  if (amountIn <= 0n) {
    throw new AmountIsZeroError("Amount in must be greater than 0");
  }

  if (!isSwapEnabled(pool, currentPoint)) {
    throw new SwapDisabledError();
  }

  const tradeDirection = aToB ? TradeDirection.AtoB : TradeDirection.BtoA;

  const feeMode = getFeeMode(pool.collectFeeMode, tradeDirection, hasReferral);

  let actualAmountIn = amountIn;
  if (inputTokenInfo) {
    actualAmountIn = calculateTransferFeeExcludedAmount(
      amountIn,
      inputTokenInfo.mint,
      inputTokenInfo.currentEpoch,
    ).amount;
  }

  if (actualAmountIn === 0n) {
    throw new AmountIsZeroError("Amount in after transfer fee is 0");
  }

  const swapResult = getSwapResultFromPartialInput(
    pool,
    actualAmountIn,
    feeMode,
    tradeDirection,
    currentPoint,
  );

  if (swapResult.includedFeeInputAmount === 0n) {
    throw new AmountIsZeroError("Consumed amount in is 0");
  }

  let actualAmountOut = swapResult.outputAmount;
  if (outputTokenInfo) {
    actualAmountOut = calculateTransferFeeExcludedAmount(
      swapResult.outputAmount,
      outputTokenInfo.mint,
      outputTokenInfo.currentEpoch,
    ).amount;
  }

  const minimumAmountOut = getAmountWithSlippage(
    actualAmountOut,
    slippage,
    SwapMode.PartialFill,
  );

  const priceImpact = getPriceImpact(
    swapResult.includedFeeInputAmount,
    actualAmountOut,
    pool.sqrtPrice,
    aToB,
    tokenADecimal,
    tokenBDecimal,
  );

  return {
    ...swapResult,
    minimumAmountOut,
    priceImpact,
  };
}
