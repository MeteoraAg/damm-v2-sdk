import {
  generateKeyPairSigner,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  AddLiquidityParams,
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  derivePositionNftAccount,
  getBaseFeeParams,
  getTokenProgram,
  InitializeCustomizeablePoolParams,
  MathOverflowError,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
  PoolState,
  SwapMode,
  U64_MAX,
} from "../src";
import {
  createAndFundWallet,
  createSvmRpc,
  DECIMALS,
  getPool,
  initializeSVM,
  sendTransaction,
  setupTestContext,
} from "./helpers";

async function createPoolWithLiquidity(
  svm: LiteSVM,
  ammInstance: CpAmm,
  payer: KeyPairSigner,
  tokenX: Address,
  tokenY: Address,
  collectFeeMode: CollectFeeMode,
  compoundingFeeBps: number,
): Promise<{ pool: Address; position: Address; positionNft: KeyPairSigner }> {
  const baseFee = getBaseFeeParams({
    baseFeeMode: BaseFeeMode.FeeTimeSchedulerLinear,
    feeTimeSchedulerParam: {
      startingFeeBps: 2500,
      endingFeeBps: 2500,
      numberOfPeriod: 0,
      totalDuration: 0,
    },
  });

  const poolFees: PoolFeesParams = {
    baseFee,
    compoundingFeeBps,
    padding: 0,
    dynamicFee: null,
  };

  const positionNft = await generateKeyPairSigner();
  const tokenAAmount = BigInt(1000 * 10 ** DECIMALS);
  const tokenBAmount = BigInt(1000 * 10 ** DECIMALS);

  const { liquidityDelta: initPoolLiquidityDelta, initSqrtPrice } =
    ammInstance.preparePoolCreationParams({
      tokenAAmount,
      tokenBAmount,
      minSqrtPrice: MIN_SQRT_PRICE,
      maxSqrtPrice: MAX_SQRT_PRICE,
      collectFeeMode,
    });

  const params: InitializeCustomizeablePoolParams = {
    payer,
    creator: payer.address,
    positionNft,
    tokenAMint: tokenX,
    tokenBMint: tokenY,
    tokenAAmount,
    tokenBAmount,
    sqrtMinPrice: MIN_SQRT_PRICE,
    sqrtMaxPrice: MAX_SQRT_PRICE,
    liquidityDelta: initPoolLiquidityDelta,
    initSqrtPrice,
    poolFees,
    hasAlphaVault: false,
    activationType: 1,
    collectFeeMode,
    activationPoint: null,
    tokenAProgram: TOKEN_PROGRAM_ADDRESS,
    tokenBProgram: TOKEN_PROGRAM_ADDRESS,
  };

  const createResult = await ammInstance.createCustomPool(params);
  await sendTransaction(svm, createResult.instructions, payer);

  const poolState = getPool(svm, createResult.pool);
  const { liquidityDelta } = ammInstance.getDepositQuote({
    inAmount: BigInt(1000 * 10 ** DECIMALS),
    isTokenA: true,
    sqrtPrice: poolState.sqrtPrice,
    minSqrtPrice: poolState.sqrtMinPrice,
    maxSqrtPrice: poolState.sqrtMaxPrice,
    collectFeeMode: poolState.collectFeeMode,
    tokenAAmount: poolState.tokenAAmount,
    tokenBAmount: poolState.tokenBAmount,
    liquidity: poolState.liquidity,
  });

  const addLiquidityParams: AddLiquidityParams = {
    owner: payer,
    position: createResult.position,
    pool: createResult.pool,
    positionNftAccount: await derivePositionNftAccount(positionNft.address),
    liquidityDelta,
    maxAmountTokenA: BigInt(1000 * 10 ** DECIMALS),
    maxAmountTokenB: BigInt(1000 * 10 ** DECIMALS),
    tokenAAmountThreshold: U64_MAX,
    tokenBAmountThreshold: U64_MAX,
    tokenAMint: poolState.tokenAMint,
    tokenBMint: poolState.tokenBMint,
    tokenAVault: poolState.tokenAVault,
    tokenBVault: poolState.tokenBVault,
    tokenAProgram: getTokenProgram(poolState.tokenAFlag),
    tokenBProgram: getTokenProgram(poolState.tokenBFlag),
  };
  const addLiquidity = await ammInstance.addLiquidity(addLiquidityParams);
  await sendTransaction(svm, addLiquidity.instructions, payer);

  return {
    pool: createResult.pool,
    position: createResult.position,
    positionNft,
  };
}

describe("getQuote2", () => {
  describe("Concentrated liquidity pool (BothToken)", () => {
    let svm: LiteSVM;
    let payer: KeyPairSigner;
    let ammInstance: CpAmm;
    let pool: Address;
    let poolState: PoolState;

    beforeEach(async () => {
      svm = initializeSVM();
      const root = await createAndFundWallet(svm);
      const prepareContext = await setupTestContext(svm, root, false);

      payer = prepareContext.payer;
      ammInstance = new CpAmm(createSvmRpc(svm));

      const result = await createPoolWithLiquidity(
        svm,
        ammInstance,
        payer,
        prepareContext.tokenAMint,
        prepareContext.tokenBMint,
        CollectFeeMode.BothToken,
        0,
      );
      pool = result.pool;

      poolState = getPool(svm, pool);
    });

    it("ExactIn: returns valid quote with zero compounding fee", async () => {
      const clock = svm.getClock();
      const currentPoint = clock.unixTimestamp;
      const amountIn = BigInt(100 * 10 ** DECIMALS);

      const quote = ammInstance.getQuote2({
        inputTokenMint: poolState.tokenAMint,
        slippage: 100,
        currentPoint,
        poolState,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: false,
        swapMode: SwapMode.ExactIn,
        amountIn,
      });

      expect(quote.outputAmount).toBeGreaterThan(0n);
      expect(quote.includedFeeInputAmount).toBe(amountIn);
      expect(quote.minimumAmountOut).toBeDefined();
      expect(quote.minimumAmountOut).toBeLessThanOrEqual(quote.outputAmount);
      expect(quote.claimingFee).toBeGreaterThan(0n);
      expect(quote.compoundingFee).toBe(0n);
    });

    it("ExactOut: returns valid quote with required input amount", async () => {
      const clock = svm.getClock();
      const currentPoint = clock.unixTimestamp;
      const amountOut = BigInt(50 * 10 ** DECIMALS);

      const quote = ammInstance.getQuote2({
        inputTokenMint: poolState.tokenAMint,
        slippage: 100,
        currentPoint,
        poolState,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: false,
        swapMode: SwapMode.ExactOut,
        amountOut,
      });

      expect(quote.outputAmount).toBe(amountOut);
      expect(quote.includedFeeInputAmount).toBeGreaterThan(0n);
      expect(quote.maximumAmountIn).toBeDefined();
      expect(quote.maximumAmountIn).toBeGreaterThanOrEqual(
        quote.includedFeeInputAmount,
      );
      expect(quote.compoundingFee).toBe(0n);
    });

    it("PartialFill: returns valid quote allowing partial consumption", async () => {
      const clock = svm.getClock();
      const currentPoint = clock.unixTimestamp;
      const amountIn = BigInt(100 * 10 ** DECIMALS);

      const quote = ammInstance.getQuote2({
        inputTokenMint: poolState.tokenAMint,
        slippage: 100,
        currentPoint,
        poolState,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: false,
        swapMode: SwapMode.PartialFill,
        amountIn,
      });

      expect(quote.outputAmount).toBeGreaterThan(0n);
      expect(quote.minimumAmountOut).toBeDefined();
      expect(quote.compoundingFee).toBe(0n);
    });

    it("ExactIn B-to-A: returns valid quote for reverse direction", async () => {
      const clock = svm.getClock();
      const currentPoint = clock.unixTimestamp;
      const amountIn = BigInt(100 * 10 ** DECIMALS);

      const quote = ammInstance.getQuote2({
        inputTokenMint: poolState.tokenBMint,
        slippage: 100,
        currentPoint,
        poolState,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: false,
        swapMode: SwapMode.ExactIn,
        amountIn,
      });

      expect(quote.outputAmount).toBeGreaterThan(0n);
      expect(quote.claimingFee).toBeGreaterThan(0n);
      expect(quote.compoundingFee).toBe(0n);
    });
  });

  describe("Compounding liquidity pool", () => {
    let svm: LiteSVM;
    let payer: KeyPairSigner;
    let ammInstance: CpAmm;
    let pool: Address;
    let poolState: PoolState;

    beforeEach(async () => {
      svm = initializeSVM();
      const root = await createAndFundWallet(svm);
      const prepareContext = await setupTestContext(svm, root, false);

      payer = prepareContext.payer;
      ammInstance = new CpAmm(createSvmRpc(svm));

      const result = await createPoolWithLiquidity(
        svm,
        ammInstance,
        payer,
        prepareContext.tokenAMint,
        prepareContext.tokenBMint,
        CollectFeeMode.Compounding,
        5000,
      );
      pool = result.pool;

      poolState = getPool(svm, pool);
    });

    it("ExactIn A-to-B: returns valid quote with compounding fee split", async () => {
      const clock = svm.getClock();
      const currentPoint = clock.unixTimestamp;
      const amountIn = BigInt(100 * 10 ** DECIMALS);

      const quote = ammInstance.getQuote2({
        inputTokenMint: poolState.tokenAMint,
        slippage: 100,
        currentPoint,
        poolState,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: false,
        swapMode: SwapMode.ExactIn,
        amountIn,
      });

      expect(quote.outputAmount).toBeGreaterThan(0n);
      expect(quote.includedFeeInputAmount).toBe(amountIn);
      expect(quote.minimumAmountOut).toBeDefined();
      expect(quote.minimumAmountOut).toBeLessThanOrEqual(quote.outputAmount);

      const totalFee =
        quote.claimingFee +
        quote.compoundingFee +
        quote.protocolFee +
        quote.referralFee;
      expect(totalFee).toBeGreaterThan(0n);
    });

    it("ExactIn B-to-A: returns valid quote with fees on input", async () => {
      const clock = svm.getClock();
      const currentPoint = clock.unixTimestamp;
      const amountIn = BigInt(100 * 10 ** DECIMALS);

      const quote = ammInstance.getQuote2({
        inputTokenMint: poolState.tokenBMint,
        slippage: 100,
        currentPoint,
        poolState,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: false,
        swapMode: SwapMode.ExactIn,
        amountIn,
      });

      expect(quote.outputAmount).toBeGreaterThan(0n);
      expect(quote.excludedFeeInputAmount).toBeLessThan(amountIn);

      const totalFee =
        quote.claimingFee +
        quote.compoundingFee +
        quote.protocolFee +
        quote.referralFee;
      expect(totalFee).toBeGreaterThan(0n);
    });

    it("ExactOut: refuses an input amount over u64", () => {
      expect(() =>
        ammInstance.getQuote2({
          inputTokenMint: poolState.tokenBMint,
          slippage: 0,
          currentPoint: svm.getClock().unixTimestamp,
          poolState: { ...poolState, tokenBAmount: U64_MAX },
          tokenADecimal: DECIMALS,
          tokenBDecimal: DECIMALS,
          hasReferral: false,
          swapMode: SwapMode.ExactOut,
          amountOut: poolState.tokenAAmount / 2n,
        }),
      ).toThrow(MathOverflowError);
    });

    it("ExactOut: returns valid quote for compounding pool", async () => {
      const clock = svm.getClock();
      const currentPoint = clock.unixTimestamp;
      const amountOut = BigInt(50 * 10 ** DECIMALS);

      const quote = ammInstance.getQuote2({
        inputTokenMint: poolState.tokenAMint,
        slippage: 100,
        currentPoint,
        poolState,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: false,
        swapMode: SwapMode.ExactOut,
        amountOut,
      });

      expect(quote.outputAmount).toBe(amountOut);
      expect(quote.includedFeeInputAmount).toBeGreaterThan(0n);
      expect(quote.maximumAmountIn).toBeDefined();
      expect(quote.maximumAmountIn).toBeGreaterThanOrEqual(
        quote.includedFeeInputAmount,
      );
    });

    it("PartialFill: returns valid quote for compounding pool", async () => {
      const clock = svm.getClock();
      const currentPoint = clock.unixTimestamp;
      const amountIn = BigInt(100 * 10 ** DECIMALS);

      const quote = ammInstance.getQuote2({
        inputTokenMint: poolState.tokenAMint,
        slippage: 100,
        currentPoint,
        poolState,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: false,
        swapMode: SwapMode.PartialFill,
        amountIn,
      });

      expect(quote.outputAmount).toBeGreaterThan(0n);
      expect(quote.minimumAmountOut).toBeDefined();
    });

    it("ExactIn with referral: splits referral fee correctly", async () => {
      const clock = svm.getClock();
      const currentPoint = clock.unixTimestamp;
      const amountIn = BigInt(100 * 10 ** DECIMALS);

      const quoteNoReferral = ammInstance.getQuote2({
        inputTokenMint: poolState.tokenAMint,
        slippage: 100,
        currentPoint,
        poolState,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: false,
        swapMode: SwapMode.ExactIn,
        amountIn,
      });

      const quoteWithReferral = ammInstance.getQuote2({
        inputTokenMint: poolState.tokenAMint,
        slippage: 100,
        currentPoint,
        poolState,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: true,
        swapMode: SwapMode.ExactIn,
        amountIn,
      });

      expect(quoteNoReferral.referralFee).toBe(0n);
      expect(quoteWithReferral.referralFee).toBeGreaterThanOrEqual(0n);

      const totalFeeNoRef =
        quoteNoReferral.claimingFee +
        quoteNoReferral.compoundingFee +
        quoteNoReferral.protocolFee;
      const totalFeeWithRef =
        quoteWithReferral.claimingFee +
        quoteWithReferral.compoundingFee +
        quoteWithReferral.protocolFee +
        quoteWithReferral.referralFee;

      expect(totalFeeNoRef).toBe(totalFeeWithRef);
    });
  });
});
