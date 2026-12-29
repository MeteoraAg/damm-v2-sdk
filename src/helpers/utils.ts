import {
  BASIS_POINT_MAX,
  DEAD_LIQUIDITY,
  LIQUIDITY_SCALE,
  TOTAL_REWARD_SCALE,
  U128_MAX,
  U64_MAX,
} from "../constants";
import { MathOverflowError } from "../errors";
import { validateRewardIndex } from "./validation";
import type { ReadonlyUint8Array } from "@solana/kit";
import Decimal from "decimal.js";
import type { RewardInfo } from "../generated";
import { CollectFeeMode, PoolState, PositionState, SwapMode } from "../types";

// A rate can carry a fraction of a basis point, so the factor is scaled to an integer.
const SLIPPAGE_SCALE = 1_000_000;

const scaleByBps = (amount: bigint, bps: number): bigint =>
  (amount * BigInt(Math.round(bps * SLIPPAGE_SCALE))) /
  BigInt(BASIS_POINT_MAX * SLIPPAGE_SCALE);

/**
 * It takes an amount and a slippage rate, and returns the maximum amount that can be received with
 * that slippage rate
 * @param {bigint} amount - The amount of tokens you want to buy.
 * @param {number} rate - The maximum percentage of slippage you're willing to accept. (Max to 2 decimal place)
 * @returns The maximum amount of tokens that can be bought with the given amount of ETH, given the
 * slippage rate.
 */
export const getMaxAmountWithSlippage = (amount: bigint, rate: number) => {
  return scaleByBps(amount, BASIS_POINT_MAX + rate * 100);
};

/**
 * Calculates minimum amount out or maximum amount in based on slippage and swap mode.
 * For ExactIn/PartialFill: returns minimum amount out.
 * For ExactOut: returns maximum amount in.
 *
 * @param {bigint} amount - The base amount (outputAmount for ExactIn/PartialFill, includedFeeInputAmount for ExactOut)
 * @param {number} slippageBps - Slippage in basis points (1% = 100)
 * @param {SwapMode} swapMode - Swap mode (ExactIn, PartialFill, ExactOut)
 * @returns {bigint} - Minimum amount out (for ExactIn/PartialFill) or maximum amount in (for ExactOut)
 */
export const getAmountWithSlippage = (
  amount: bigint,
  slippageBps: number,
  swapMode: SwapMode,
): bigint => {
  let result: bigint;

  if (slippageBps > 0) {
    if (swapMode === SwapMode.ExactOut) {
      // maximum amount in: amount * (10000 + slippageBps) / 10000
      result = scaleByBps(amount, BASIS_POINT_MAX + slippageBps);
    } else {
      // minimum amount out: amount * (10000 - slippageBps) / 10000
      result = scaleByBps(amount, BASIS_POINT_MAX - slippageBps);
    }
  } else {
    result = amount;
  }

  return result;
};

/**
 * Calculate price impact as a percentage
 * Price impact measures how much worse the user's execution was compared to the current market price
 * @param amountIn - Input amount (in base units)
 * @param amountOut - Output amount (in base units)
 * @param currentSqrtPrice - Current pool sqrt price (spot price)
 * @param aToB - Direction of swap: true for token A to token B, false for token B to token A
 * @param tokenADecimal - Decimal places for token A
 * @param tokenBDecimal - Decimal places for token B
 * @returns Price impact as a percentage (e.g., 1.5 means 1.5% worse than spot price)
 */
export const getPriceImpact = (
  amountIn: bigint,
  amountOut: bigint,
  currentSqrtPrice: bigint,
  aToB: boolean,
  tokenADecimal: number,
  tokenBDecimal: number,
): Decimal => {
  if (amountIn === 0n) {
    return new Decimal(0);
  }
  if (amountOut === 0n) {
    throw new Error("Amount out must be greater than 0");
  }

  // spot price: (sqrtPrice)^2 * 10^(base_decimal - quote_decimal) / 2^128
  const spotPrice = getPriceFromSqrtPrice(
    currentSqrtPrice,
    tokenADecimal,
    tokenBDecimal,
  );

  // execution price: amountIn / amountOut
  const executionPrice = new Decimal(amountIn.toString())
    .div(new Decimal(amountOut.toString()))
    .mul(
      Decimal.pow(
        10,
        aToB ? tokenBDecimal - tokenADecimal : tokenADecimal - tokenBDecimal,
      ),
    );

  let priceImpact: Decimal;
  let actualExecutionPrice: Decimal;
  if (aToB) {
    actualExecutionPrice = new Decimal(1).div(executionPrice);
  } else {
    actualExecutionPrice = executionPrice;
  }

  // price impact = abs(execution_price - spot_price) / spot_price * 100%
  priceImpact = actualExecutionPrice
    .sub(spotPrice)
    .abs()
    .div(spotPrice)
    .mul(100);

  return priceImpact;
};

/**
 * Calculate price change as a percentage (old implementation)
 * This measures the percentage change in pool price after a swap
 * @param nextSqrtPrice sqrt price after swap
 * @param currentSqrtPrice current pool sqrt price
 * @returns Price change as a percentage (e.g., 1.5 means 1.5% change)
 */
export const getPriceChange = (
  nextSqrtPrice: bigint,
  currentSqrtPrice: bigint,
): number => {
  // price = (sqrtPrice)^2 * 10 ** (base_decimal - quote_decimal) / 2^128
  // k = 10^(base_decimal - quote_decimal) / 2^128
  // priceA = (sqrtPriceA)^2 * k
  // priceB = (sqrtPriceB)^2 * k
  // => price_change = k * abs ( (sqrtPriceA)^2 - (sqrtPriceB)^2  )  * 100 /  (sqrtPriceB)^2 * k
  // => price_change = abs ( (sqrtPriceA)^2 - (sqrtPriceB)^2  )  * 100 / (sqrtPriceB)^2
  const diff = nextSqrtPrice ** 2n - currentSqrtPrice ** 2n;

  return new Decimal(diff.toString())
    .abs()
    .div(new Decimal((currentSqrtPrice ** 2n).toString()))
    .mul(100)
    .toNumber();
};

/**
 * Converts a sqrt price to a price
 * (sqrtPrice)^2 * 10 ** (base_decimal - quote_decimal) / 2^128
 *
 * The result is quote-natural per base-natural (unscaled). Convert with
 * {@link TokenScale.scalePrice} only when displaying a wallet-visible price.
 *
 * @param sqrtPrice - The sqrt price
 * @param tokenADecimal - The token A decimal
 * @param tokenBDecimal - The token B decimal
 * @returns The price
 */
export const getPriceFromSqrtPrice = (
  sqrtPrice: bigint,
  tokenADecimal: number,
  tokenBDecimal: number,
): Decimal => {
  const decimalSqrtPrice = new Decimal(sqrtPrice.toString());
  const price = decimalSqrtPrice
    .mul(decimalSqrtPrice)
    .mul(new Decimal(10 ** (tokenADecimal - tokenBDecimal)))
    .div(Decimal.pow(2, 128));

  return price;
};

/**
 * Converts a price to a sqrt price
 * sqrt(price / 10^(tokenADecimal - tokenBDecimal)) * 2^64
 *
 * `price` must be quote-natural per base-natural. If the caller has a
 * wallet-visible ScaledUiAmount price, convert it with
 * {@link TokenScale.unscalePrice} first. Do not scale inside this helper.
 *
 * @param price - The price
 * @param tokenADecimal - The token A decimal
 * @param tokenBDecimal - The token B decimal
 * @returns The sqrt price
 */
export const getSqrtPriceFromPrice = (
  price: string,
  tokenADecimal: number,
  tokenBDecimal: number,
): bigint => {
  const decimalPrice = new Decimal(price);

  const adjustedByDecimals = decimalPrice.div(
    new Decimal(10 ** (tokenADecimal - tokenBDecimal)),
  );

  const sqrtValue = Decimal.sqrt(adjustedByDecimals);

  const sqrtValueQ64 = sqrtValue.mul(Decimal.pow(2, 64));

  return BigInt(sqrtValueQ64.floor().toFixed());
};

export function readU256Le(bytes: ReadonlyUint8Array): bigint {
  return bytes.reduceRight((value, byte) => (value << 8n) | BigInt(byte), 0n);
}

export function wrappingAddU256(value: bigint, delta: bigint): bigint {
  return BigInt.asUintN(256, value + delta);
}

export function wrappingSubU256(value: bigint, checkpoint: bigint): bigint {
  return BigInt.asUintN(256, value - checkpoint);
}

export function calculatePositionFeeOrReward(
  positionLiquidity: bigint,
  tokenPerLiquidityDelta: bigint,
  offset: number,
): bigint {
  const shifted =
    (positionLiquidity * tokenPerLiquidityDelta) >> BigInt(offset);
  return shifted > U64_MAX ? U64_MAX : shifted;
}

export function saturatingAddU64(pending: bigint, amount: bigint): bigint {
  const sum = pending + amount;
  return sum > U64_MAX ? U64_MAX : sum;
}

export function wrappingSubU64(value: bigint, checkpoint: bigint): bigint {
  return BigInt.asUintN(64, value - checkpoint);
}

export function mulShr256WrappingU64(
  x: bigint,
  y: bigint,
  offset: number,
): bigint {
  return BigInt.asUintN(64, (x * y) >> BigInt(offset));
}

export function positionLiquidity(positionState: PositionState): bigint {
  return (
    positionState.unlockedLiquidity +
    positionState.vestedLiquidity +
    positionState.permanentLockedLiquidity
  );
}

export function pendingPositionReward(
  positionState: PositionState,
  rewardIndex: number,
  rewardPerTokenStored: bigint,
): bigint {
  const userRewardInfo = positionState.rewardInfos[rewardIndex];
  const accrued = calculatePositionFeeOrReward(
    positionLiquidity(positionState),
    wrappingSubU256(
      rewardPerTokenStored,
      readU256Le(userRewardInfo.rewardPerTokenCheckpoint),
    ),
    TOTAL_REWARD_SCALE,
  );
  return saturatingAddU64(userRewardInfo.rewardPendings, accrued);
}

// fee = totalLiquidity * feePerTokenStore
// precision: (totalLiquidity * feePerTokenStore) >> 128
/**
 * Gets the unclaimed reward
 * fee = totalLiquidity * feePerTokenStore
 * precision: (totalLiquidity * feePerTokenStore) >> 128
 * @param poolState - The pool state
 * @param positionState - The position state
 * @param currentTime - Slot or timestamp used to project reward accrual. Omit it to use the stored accumulator.
 * @returns The unclaimed reward
 */
export const getUnClaimLpFee = (
  poolState: PoolState,
  positionState: PositionState,
  currentTime?: bigint,
): {
  feeTokenA: bigint;
  feeTokenB: bigint;
  rewards: bigint[];
} => {
  const totalPositionLiquidity = positionLiquidity(positionState);

  const feeAPerTokenStored = wrappingSubU256(
    readU256Le(poolState.feeAPerLiquidity),
    readU256Le(positionState.feeAPerTokenCheckpoint),
  );

  const feeBPerTokenStored = wrappingSubU256(
    readU256Le(poolState.feeBPerLiquidity),
    readU256Le(positionState.feeBPerTokenCheckpoint),
  );

  const feeA = calculatePositionFeeOrReward(
    totalPositionLiquidity,
    feeAPerTokenStored,
    LIQUIDITY_SCALE,
  );
  const feeB = calculatePositionFeeOrReward(
    totalPositionLiquidity,
    feeBPerTokenStored,
    LIQUIDITY_SCALE,
  );

  return {
    feeTokenA: saturatingAddU64(positionState.feeAPending, feeA),
    feeTokenB: saturatingAddU64(positionState.feeBPending, feeB),
    rewards: positionState.rewardInfos.map((_, rewardIndex) =>
      quotePositionReward(poolState, positionState, rewardIndex, currentTime),
    ),
  };
};

function quotePositionReward(
  poolState: PoolState,
  positionState: PositionState,
  rewardIndex: number,
  currentTime?: bigint,
): bigint {
  const userRewardInfo = positionState.rewardInfos[rewardIndex];
  const poolReward = poolState.rewardInfos[rewardIndex];
  if (!poolReward?.initialized) {
    return userRewardInfo.rewardPendings;
  }

  const rewardPerTokenStored =
    currentTime !== undefined
      ? getRewardPerTokenStore(poolReward, poolState.liquidity, currentTime)
      : readU256Le(poolReward.rewardPerTokenStored);

  return pendingPositionReward(
    positionState,
    rewardIndex,
    rewardPerTokenStored,
  );
}

// update reward_per_token_store
// refer this implementation in program: https://github.com/MeteoraAg/damm-v2/blob/689a3264484799d833c505523f4ff4e4990690aa/programs/cp-amm/src/state/pool.rs#L315
function elapsedRewardSeconds(
  poolReward: RewardInfo,
  currentTime: bigint,
): bigint {
  const lastTimeRewardApplicable =
    currentTime < poolReward.rewardDurationEnd
      ? currentTime
      : poolReward.rewardDurationEnd;
  const timePeriod = lastTimeRewardApplicable - poolReward.lastUpdateTime;
  if (timePeriod < 0n) {
    throw new MathOverflowError();
  }
  return timePeriod;
}

function rewardPerTokenDelta(
  poolReward: RewardInfo,
  poolLiquidity: bigint,
  currentTime: bigint,
): bigint {
  const timePeriod = elapsedRewardSeconds(poolReward, currentTime);
  if (poolLiquidity === 0n) {
    const emptySeconds =
      poolReward.cumulativeSecondsWithEmptyLiquidityReward + timePeriod;
    if (emptySeconds > U64_MAX) {
      throw new MathOverflowError();
    }
    return 0n;
  }

  const currentTotalReward = timePeriod * poolReward.rewardRate;
  if (currentTotalReward > U128_MAX) {
    throw new MathOverflowError();
  }

  return (currentTotalReward << BigInt(LIQUIDITY_SCALE)) / poolLiquidity;
}

function getRewardPerTokenStore(
  poolReward: RewardInfo,
  poolLiquidity: bigint,
  currentTime: bigint,
): bigint {
  const stored = readU256Le(poolReward.rewardPerTokenStored);
  if (!poolReward.initialized) {
    return stored;
  }

  return wrappingAddU256(
    stored,
    rewardPerTokenDelta(poolReward, poolLiquidity, currentTime),
  );
}

function getRewardPerPeriod(
  poolReward: RewardInfo,
  currentTime: bigint,
  periodTime: bigint,
): bigint {
  const timeRewardApplicable = currentTime + periodTime;
  const period =
    timeRewardApplicable <= poolReward.rewardDurationEnd
      ? periodTime
      : poolReward.rewardDurationEnd - currentTime;
  const rewardPerPeriod = poolReward.rewardRate * period;
  if (rewardPerPeriod > U128_MAX) {
    throw new MathOverflowError();
  }

  return rewardPerPeriod;
}

// get pool reward info
export function getRewardInfo(
  poolState: PoolState,
  rewardIndex: number,
  periodTime: bigint,
  currentTime: bigint,
): {
  rewardPerPeriod: bigint;
  rewardBalance: bigint;
  totalRewardDistributed: bigint;
} {
  const poolReward = poolState.rewardInfos[rewardIndex];

  const rewardPerTokenStore = getRewardPerTokenStore(
    poolReward,
    poolState.liquidity,
    currentTime,
  );

  // calculate current reward distributed to user reward.
  const totalRewardDistributed =
    (rewardPerTokenStore * poolState.liquidity) >> BigInt(TOTAL_REWARD_SCALE);

  if (poolReward.rewardDurationEnd <= currentTime) {
    return {
      rewardPerPeriod: 0n,
      rewardBalance: 0n,
      totalRewardDistributed,
    };
  }

  const rewardPerPeriod = getRewardPerPeriod(
    poolReward,
    currentTime,
    periodTime,
  );

  const remainTime = poolReward.rewardDurationEnd - currentTime;
  const rewardBalance = poolReward.rewardRate * remainTime;
  if (rewardBalance > U128_MAX) {
    throw new MathOverflowError();
  }

  return {
    rewardPerPeriod: rewardPerPeriod >> 64n,
    rewardBalance: rewardBalance >> 64n,
    totalRewardDistributed,
  };
}

// get current pending user reward
// refer to this implementation: https://github.com/MeteoraAg/damm-v2/blob/689a3264484799d833c505523f4ff4e4990690aa/programs/cp-amm/src/state/position.rs#L29
export function getUserRewardPending(
  poolState: PoolState,
  positionState: PositionState,
  rewardIndex: number,
  currentTime: bigint,
  periodTime: bigint,
): { userRewardPerPeriod: bigint; userPendingReward: bigint } {
  const poolReward = poolState.rewardInfos[rewardIndex];
  const userRewardInfo = positionState.rewardInfos[rewardIndex];
  if (!poolReward?.initialized) {
    return {
      userPendingReward: userRewardInfo.rewardPendings,
      userRewardPerPeriod: 0n,
    };
  }

  const rewardPerTokenStore = getRewardPerTokenStore(
    poolReward,
    poolState.liquidity,
    currentTime,
  );
  const userPendingReward = pendingPositionReward(
    positionState,
    rewardIndex,
    rewardPerTokenStore,
  );

  if (
    poolState.liquidity === 0n ||
    poolReward.rewardDurationEnd <= currentTime
  ) {
    return {
      userPendingReward,
      userRewardPerPeriod: 0n,
    };
  }

  const rewardPerPeriod = getRewardPerPeriod(
    poolReward,
    currentTime,
    periodTime,
  );
  const rewardPerTokenStorePerPeriod =
    (rewardPerPeriod << BigInt(LIQUIDITY_SCALE)) / poolState.liquidity;

  return {
    userPendingReward,
    userRewardPerPeriod: calculatePositionFeeOrReward(
      positionLiquidity(positionState),
      rewardPerTokenStorePerPeriod,
      TOTAL_REWARD_SCALE,
    ),
  };
}

/**
 * Reward owed to a compounding pool's permanent dead liquidity.
 * Projects the reward accumulator to `currentTime` before reading the checkpoint.
 * @param poolState - The pool state
 * @param rewardIndex - The reward slot
 * @param currentTime - Slot or timestamp
 * @returns The withdrawable dead-liquidity reward
 */
export function getDeadLiquidityReward(
  poolState: PoolState,
  rewardIndex: number,
  currentTime: bigint,
): bigint {
  validateRewardIndex(rewardIndex);

  if (poolState.collectFeeMode !== CollectFeeMode.Compounding) {
    return 0n;
  }

  const poolReward = poolState.rewardInfos[rewardIndex];
  if (!poolReward?.initialized) {
    return 0n;
  }

  const rewardPerTokenStored = getRewardPerTokenStore(
    poolReward,
    poolState.liquidity,
    currentTime,
  );
  const checkpoint = mulShr256WrappingU64(
    DEAD_LIQUIDITY,
    rewardPerTokenStored,
    TOTAL_REWARD_SCALE,
  );

  return wrappingSubU64(checkpoint, poolReward.deadLiquidityRewardCheckpoint);
}
