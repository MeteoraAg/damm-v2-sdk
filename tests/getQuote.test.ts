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
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
  SwapParams,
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

const poolModes = [
  {
    label: "BothToken",
    collectFeeMode: CollectFeeMode.BothToken,
    compoundingFeeBps: 0,
  },
  {
    label: "Compounding",
    collectFeeMode: CollectFeeMode.Compounding,
    compoundingFeeBps: 5000,
  },
] as const;

describe("getQuote", () => {
  describe.each(poolModes)(
    "Concentrated liquidity pool (BothToken) ($label)",
    ({ collectFeeMode, compoundingFeeBps }) => {
      let svm: LiteSVM;
      let payer: KeyPairSigner;
      let ammInstance: CpAmm;
      let pool: Address;
      let position: Address;
      let positionNft: KeyPairSigner;

      beforeEach(async () => {
        svm = initializeSVM();
        const root = await createAndFundWallet(svm);
        const prepareContext = await setupTestContext(svm, root, false);

        payer = prepareContext.payer;
        const tokenX = prepareContext.tokenAMint;
        const tokenY = prepareContext.tokenBMint;
        ammInstance = new CpAmm(createSvmRpc(svm));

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

        positionNft = await generateKeyPairSigner();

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
        pool = createResult.pool;
        position = createResult.position;

        await sendTransaction(svm, createResult.instructions, payer);

        const poolState = getPool(svm, pool);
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
          position,
          pool,
          positionNftAccount: await derivePositionNftAccount(
            positionNft.address,
          ),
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
      });

      it("quotes A-to-B swap with valid output and fees", async () => {
        const poolState = getPool(svm, pool);
        const clock = svm.getClock();
        const currentTime = clock.unixTimestamp;
        const currentSlot = clock.slot;

        const inAmount = BigInt(100 * 10 ** DECIMALS);
        const quote = ammInstance.getQuote({
          inAmount,
          inputTokenMint: poolState.tokenAMint,
          slippage: 100,
          poolState,
          currentTime,
          currentSlot,
          tokenADecimal: DECIMALS,
          tokenBDecimal: DECIMALS,
          hasReferral: false,
        });

        expect(quote.swapInAmount).toBe(inAmount);
        expect(quote.swapOutAmount).toBeGreaterThan(0n);
        expect(quote.consumedInAmount).toBeGreaterThan(0n);
        expect(quote.totalFee).toBeGreaterThan(0n);
        expect(quote.minSwapOutAmount).toBeLessThanOrEqual(quote.swapOutAmount);

        // execute swap using the quoted minSwapOutAmount
        const swapParams: SwapParams = {
          payer,
          pool,
          inputTokenMint: poolState.tokenAMint,
          outputTokenMint: poolState.tokenBMint,
          amountIn: inAmount,
          minimumAmountOut: quote.minSwapOutAmount,
          tokenAMint: poolState.tokenAMint,
          tokenBMint: poolState.tokenBMint,
          tokenAVault: poolState.tokenAVault,
          tokenBVault: poolState.tokenBVault,
          tokenAProgram: getTokenProgram(poolState.tokenAFlag),
          tokenBProgram: getTokenProgram(poolState.tokenBFlag),
          referralTokenAccount: null,
        };
        const swap = await ammInstance.swap(swapParams);
        await sendTransaction(svm, swap.instructions, payer);
      });

      it("quotes B-to-A swap with valid output and fees", async () => {
        const poolState = getPool(svm, pool);
        const clock = svm.getClock();
        const currentTime = clock.unixTimestamp;
        const currentSlot = clock.slot;

        const inAmount = BigInt(50 * 10 ** DECIMALS);
        const quote = ammInstance.getQuote({
          inAmount,
          inputTokenMint: poolState.tokenBMint,
          slippage: 100,
          poolState,
          currentTime,
          currentSlot,
          tokenADecimal: DECIMALS,
          tokenBDecimal: DECIMALS,
          hasReferral: false,
        });

        expect(quote.swapOutAmount).toBeGreaterThan(0n);
        expect(quote.totalFee).toBeGreaterThan(0n);

        const swapParams: SwapParams = {
          payer,
          pool,
          inputTokenMint: poolState.tokenBMint,
          outputTokenMint: poolState.tokenAMint,
          amountIn: inAmount,
          minimumAmountOut: quote.minSwapOutAmount,
          tokenAMint: poolState.tokenAMint,
          tokenBMint: poolState.tokenBMint,
          tokenAVault: poolState.tokenAVault,
          tokenBVault: poolState.tokenBVault,
          tokenAProgram: getTokenProgram(poolState.tokenAFlag),
          tokenBProgram: getTokenProgram(poolState.tokenBFlag),
          referralTokenAccount: null,
        };
        const swap = await ammInstance.swap(swapParams);
        await sendTransaction(svm, swap.instructions, payer);
      });
    },
  );

  describe("Compounding liquidity pool", () => {
    let svm: LiteSVM;
    let payer: KeyPairSigner;
    let ammInstance: CpAmm;
    let pool: Address;
    let position: Address;
    let positionNft: KeyPairSigner;

    beforeEach(async () => {
      svm = initializeSVM();
      const root = await createAndFundWallet(svm);
      const prepareContext = await setupTestContext(svm, root, false);

      payer = prepareContext.payer;
      const tokenX = prepareContext.tokenAMint;
      const tokenY = prepareContext.tokenBMint;
      ammInstance = new CpAmm(createSvmRpc(svm));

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
        compoundingFeeBps: 5000,
        padding: 0,
        dynamicFee: null,
      };

      positionNft = await generateKeyPairSigner();

      const tokenAAmount = BigInt(1000 * 10 ** DECIMALS);
      const tokenBAmount = BigInt(1000 * 10 ** DECIMALS);
      const { liquidityDelta: initPoolLiquidityDelta, initSqrtPrice } =
        ammInstance.preparePoolCreationParams({
          tokenAAmount,
          tokenBAmount,
          minSqrtPrice: MIN_SQRT_PRICE,
          maxSqrtPrice: MAX_SQRT_PRICE,
          collectFeeMode: CollectFeeMode.Compounding,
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
        collectFeeMode: CollectFeeMode.Compounding,
        activationPoint: null,
        tokenAProgram: TOKEN_PROGRAM_ADDRESS,
        tokenBProgram: TOKEN_PROGRAM_ADDRESS,
      };

      const createResult = await ammInstance.createCustomPool(params);
      pool = createResult.pool;
      position = createResult.position;

      await sendTransaction(svm, createResult.instructions, payer);

      const poolState = getPool(svm, pool);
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
        position,
        pool,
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
    });

    it("quotes A-to-B swap with compounding fees", async () => {
      const poolState = getPool(svm, pool);
      const clock = svm.getClock();
      const currentTime = clock.unixTimestamp;
      const currentSlot = clock.slot;

      const inAmount = BigInt(100 * 10 ** DECIMALS);
      const quote = ammInstance.getQuote({
        inAmount,
        inputTokenMint: poolState.tokenAMint,
        slippage: 100,
        poolState,
        currentTime,
        currentSlot,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: false,
      });

      expect(quote.swapOutAmount).toBeGreaterThan(0n);
      expect(quote.totalFee).toBeGreaterThan(0n);
      expect(quote.minSwapOutAmount).toBeLessThanOrEqual(quote.swapOutAmount);

      const swapParams: SwapParams = {
        payer,
        pool,
        inputTokenMint: poolState.tokenAMint,
        outputTokenMint: poolState.tokenBMint,
        amountIn: inAmount,
        minimumAmountOut: quote.minSwapOutAmount,
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
        referralTokenAccount: null,
      };
      const swap = await ammInstance.swap(swapParams);
      await sendTransaction(svm, swap.instructions, payer);
    });

    it("quotes B-to-A swap with compounding fees", async () => {
      const poolState = getPool(svm, pool);
      const clock = svm.getClock();
      const currentTime = clock.unixTimestamp;
      const currentSlot = clock.slot;

      const inAmount = BigInt(50 * 10 ** DECIMALS);
      const quote = ammInstance.getQuote({
        inAmount,
        inputTokenMint: poolState.tokenBMint,
        slippage: 100,
        poolState,
        currentTime,
        currentSlot,
        tokenADecimal: DECIMALS,
        tokenBDecimal: DECIMALS,
        hasReferral: false,
      });

      expect(quote.swapOutAmount).toBeGreaterThan(0n);
      expect(quote.totalFee).toBeGreaterThan(0n);

      const swapParams: SwapParams = {
        payer,
        pool,
        inputTokenMint: poolState.tokenBMint,
        outputTokenMint: poolState.tokenAMint,
        amountIn: inAmount,
        minimumAmountOut: quote.minSwapOutAmount,
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
        referralTokenAccount: null,
      };
      const swap = await ammInstance.swap(swapParams);
      await sendTransaction(svm, swap.instructions, payer);
    });
  });
});
