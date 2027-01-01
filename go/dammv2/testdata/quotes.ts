// Writes quotes.json, which quote_test.go checks the Go quotes against:
//   pnpm exec tsx go/dammv2/testdata/quotes.ts
import { writeFileSync } from "node:fs";
import { address, type Account, type Address } from "@solana/kit";
import { type Mint } from "@solana-program/token-2022";
import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  DEAD_LIQUIDITY,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  SwapMode,
  getSqrtPriceFromAmountsForCompoundingLiquidity,
  type PoolState,
} from "../../../src";
import {
  getPodAlignedFeeMarketCapSchedulerEncoder,
  getPodAlignedFeeRateLimiterEncoder,
  getPodAlignedFeeTimeSchedulerEncoder,
  getPoolDecoder,
  getPoolEncoder,
} from "../../../src/generated";

const POOL_SIZE = 1112;
const ACTIVATION_POINT = 1_000n;
const MINT_A = address("So11111111111111111111111111111111111111112");
const MINT_B = address("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

const sdk = new CpAmm(undefined as never);

let seed = 20_270_101n;
function random(min: bigint, max: bigint): bigint {
  seed =
    (seed * 6_364_136_223_846_793_005n + 1_442_695_040_888_963_407n) %
    (1n << 64n);
  return min + ((seed >> 16n) * (max - min + 1n)) / (1n << 48n);
}

const cliffFeeNumerator = 100_000_000n;
const padding = new Uint8Array(5);
const timeScheduler = (baseFeeMode: BaseFeeMode, reductionFactor: bigint) =>
  getPodAlignedFeeTimeSchedulerEncoder().encode({
    cliffFeeNumerator,
    baseFeeMode,
    padding,
    numberOfPeriod: reductionFactor ? 50 : 0,
    periodFrequency: reductionFactor ? 60n : 0n,
    reductionFactor,
  });
const marketCapScheduler = (
  baseFeeMode: BaseFeeMode,
  reductionFactor: bigint,
) =>
  getPodAlignedFeeMarketCapSchedulerEncoder().encode({
    cliffFeeNumerator,
    baseFeeMode,
    padding,
    numberOfPeriod: 50,
    sqrtPriceStepBps: 100,
    schedulerExpirationDuration: 3_000,
    reductionFactor,
  });
const baseFees = {
  fixed: timeScheduler(BaseFeeMode.FeeTimeSchedulerLinear, 0n),
  linearTime: timeScheduler(BaseFeeMode.FeeTimeSchedulerLinear, 1_900_000n),
  exponentialTime: timeScheduler(BaseFeeMode.FeeTimeSchedulerExponential, 250n),
  rateLimiter: getPodAlignedFeeRateLimiterEncoder().encode({
    cliffFeeNumerator,
    baseFeeMode: BaseFeeMode.RateLimiter,
    padding,
    feeIncrementBps: 10,
    maxLimiterDuration: 600,
    maxFeeBps: 5_000,
    referenceAmount: 1_000_000n,
  }),
  linearMarketCap: marketCapScheduler(
    BaseFeeMode.FeeMarketCapSchedulerLinear,
    1_900_000n,
  ),
  exponentialMarketCap: marketCapScheduler(
    BaseFeeMode.FeeMarketCapSchedulerExponential,
    250n,
  ),
};

const concentratedRanges = [
  [MIN_SQRT_PRICE, MAX_SQRT_PRICE],
  [1n << 63n, 1n << 65n],
];

function createPool(
  collectFeeMode: CollectFeeMode,
  baseFee: Uint8Array,
  dynamicFee: boolean,
  index: number,
): PoolState {
  const empty = getPoolDecoder().decode(new Uint8Array(POOL_SIZE));
  const initSqrtPrice = random(60n << 58n, 68n << 58n);
  const compounding = collectFeeMode === CollectFeeMode.Compounding;
  const tokenAAmount = compounding ? random(1n << 30n, 1n << 45n) : 0n;
  const tokenBAmount = compounding ? random(1n << 30n, 1n << 45n) : 0n;
  const [sqrtMinPrice, sqrtMaxPrice] = compounding
    ? [0n, (1n << 128n) - 1n]
    : concentratedRanges[index % concentratedRanges.length];
  return {
    ...empty,
    poolFees: {
      ...empty.poolFees,
      baseFee: { ...empty.poolFees.baseFee, baseFeeInfo: { data: baseFee } },
      protocolFeePercent: 20,
      referralFeePercent: 20,
      compoundingFeeBps: compounding ? 3_333 : 0,
      initSqrtPrice,
      dynamicFee: {
        ...empty.poolFees.dynamicFee,
        initialized: dynamicFee ? 1 : 0,
        binStep: 1,
        variableFeeControl: 50_000,
        volatilityAccumulator: dynamicFee ? random(0n, 14_460_000n) : 0n,
      },
    },
    tokenAMint: MINT_A,
    tokenBMint: MINT_B,
    liquidity: random(DEAD_LIQUIDITY, 1n << 110n),
    sqrtMinPrice,
    sqrtMaxPrice,
    sqrtPrice: compounding
      ? getSqrtPriceFromAmountsForCompoundingLiquidity(
          tokenAAmount,
          tokenBAmount,
        )
      : random(initSqrtPrice, (initSqrtPrice * 3n) / 2n),
    activationPoint: ACTIVATION_POINT,
    activationType: ActivationType.Timestamp,
    collectFeeMode,
    feeVersion: index % 2,
    tokenAAmount,
    tokenBAmount,
  };
}

function mintWithFee(
  mint: Address,
  transferFeeBasisPoints: number,
  maximumFee: bigint,
) {
  const fee = { epoch: 0n, maximumFee, transferFeeBasisPoints };
  return {
    currentEpoch: 1n,
    mint: {
      address: mint,
      data: {
        extensions: {
          __option: "Some",
          value: [
            {
              __kind: "TransferFeeConfig",
              olderTransferFee: fee,
              newerTransferFee: fee,
            },
          ],
        },
      },
    } as unknown as Account<Mint>,
  };
}

type Case = Record<string, unknown>;

// A failed quote is part of the vectors too, as an error.
function attempt(compute: () => Case): Case {
  try {
    return compute();
  } catch {
    return { error: true };
  }
}

const pools: Case[] = [];
let index = 0;
for (const [baseFeeName, baseFee] of Object.entries(baseFees)) {
  for (const mode of ["BothToken", "OnlyB", "Compounding"] as const) {
    for (const dynamicFee of [false, true]) {
      const pool = createPool(
        CollectFeeMode[mode],
        new Uint8Array(baseFee),
        dynamicFee,
        index,
      );
      const transferFees =
        index % 3 === 0
          ? { bpsA: 0, maxA: 0n, bpsB: 0, maxB: 0n }
          : {
              bpsA: 137,
              maxA: random(1_000n, 1n << 40n),
              bpsB: 25,
              maxB: random(1_000n, 1n << 40n),
            };
      const infoA = mintWithFee(MINT_A, transferFees.bpsA, transferFees.maxA);
      const infoB = mintWithFee(MINT_B, transferFees.bpsB, transferFees.maxB);

      const swaps: Case[] = [];
      for (const aToB of [true, false]) {
        for (const swapMode of [
          SwapMode.ExactIn,
          SwapMode.PartialFill,
          SwapMode.ExactOut,
        ]) {
          const amount = random(1_000n, 1n << random(12n, 44n));
          const currentPoint = ACTIVATION_POINT + random(0n, 5_000n);
          const hasReferral = random(0n, 1n) === 1n;
          const slippage = Number(random(0n, 500n));
          swaps.push({
            aToB,
            swapMode,
            amount,
            currentPoint,
            hasReferral,
            slippage,
            want: attempt(() => {
              const {
                priceImpact,
                minimumAmountOut,
                maximumAmountIn,
                ...result
              } = sdk.getQuote2({
                inputTokenMint: aToB ? MINT_A : MINT_B,
                slippage,
                currentPoint,
                poolState: pool,
                inputTokenInfo: aToB ? infoA : infoB,
                outputTokenInfo: aToB ? infoB : infoA,
                tokenADecimal: 9,
                tokenBDecimal: 6,
                hasReferral,
                ...(swapMode === SwapMode.ExactOut
                  ? { swapMode, amountOut: amount }
                  : { swapMode, amountIn: amount }),
              });
              return {
                ...result,
                threshold: minimumAmountOut ?? maximumAmountIn,
                priceImpact: priceImpact.toNumber(),
              };
            }),
          });
        }
      }

      const state = {
        sqrtPrice: pool.sqrtPrice,
        collectFeeMode: pool.collectFeeMode,
        tokenAAmount: pool.tokenAAmount,
        tokenBAmount: pool.tokenBAmount,
        liquidity: pool.liquidity,
      };
      const range = {
        minSqrtPrice: pool.sqrtMinPrice,
        maxSqrtPrice: pool.sqrtMaxPrice,
      };
      const deposits = [true, false].map((isTokenA) => {
        const amount = random(1_000n, 1n << 40n);
        return {
          isTokenA,
          amount,
          want: attempt(() => {
            const { liquidityDelta, outputAmount } = sdk.getDepositQuote({
              ...state,
              ...range,
              inAmount: amount,
              isTokenA,
              inputTokenInfo: isTokenA ? infoA : infoB,
              outputTokenInfo: isTokenA ? infoB : infoA,
            });
            return { liquidityDelta, outputAmount };
          }),
        };
      });
      const maxAmountA = random(1_000n, 1n << 40n);
      const maxAmountB = random(1_000n, 1n << 40n);
      const liquidityDelta = random(1n << 64n, pool.liquidity);
      pools.push({
        name: `${baseFeeName}/${mode}/${dynamicFee ? "dynamic" : "static"}`,
        account: Buffer.from(getPoolEncoder().encode(pool)).toString("base64"),
        transferFees,
        swaps,
        deposits,
        depositMax: {
          maxAmountA,
          maxAmountB,
          liquidityDelta: sdk.getLiquidityDelta({
            ...state,
            sqrtMinPrice: pool.sqrtMinPrice,
            sqrtMaxPrice: pool.sqrtMaxPrice,
            maxAmountTokenA: maxAmountA,
            maxAmountTokenB: maxAmountB,
            tokenAInfo: infoA,
            tokenBInfo: infoB,
          }),
        },
        withdrawal: (() => {
          const { outAmountA, outAmountB } = sdk.getWithdrawQuote({
            ...state,
            ...range,
            liquidityDelta,
            tokenATokenInfo: infoA,
            tokenBTokenInfo: infoB,
          });
          return { liquidityDelta, outAmountA, outAmountB };
        })(),
      });
      index++;
    }
  }
}

const newPools = concentratedRanges.flatMap(([minSqrtPrice, maxSqrtPrice]) =>
  Array.from({ length: 8 }, () => {
    const tokenAAmount = random(1_000n, 1n << 45n);
    const tokenBAmount = random(1_000n, 1n << 45n);
    return {
      minSqrtPrice,
      maxSqrtPrice,
      tokenAAmount,
      tokenBAmount,
      ...sdk.preparePoolCreationParams({
        tokenAAmount,
        tokenBAmount,
        minSqrtPrice,
        maxSqrtPrice,
        collectFeeMode: CollectFeeMode.BothToken,
      }),
    };
  }),
);

writeFileSync(
  new URL("quotes.json", import.meta.url),
  JSON.stringify(
    { pools, newPools },
    (_, value) => (typeof value === "bigint" ? value.toString() : value),
    1,
  ) + "\n",
);
