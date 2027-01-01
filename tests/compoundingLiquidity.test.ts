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
  InvalidCollectFeeModeError,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
  RemoveAllLiquidityParams,
  SwapParams,
  U64_MAX,
} from "../src";
import {
  createAndFundWallet,
  createSvmRpc,
  DECIMALS,
  getBalance,
  getPool,
  initializeSVM,
  sendTransaction,
  setupTestContext,
} from "./helpers";

describe("Compounding liquidity", () => {
  let svm: LiteSVM;
  let payer: KeyPairSigner;
  let creator: KeyPairSigner;
  let tokenX: Address;
  let tokenY: Address;
  let ammInstance: CpAmm;

  beforeEach(async () => {
    svm = initializeSVM();
    const root = await createAndFundWallet(svm);
    const prepareContext = await setupTestContext(svm, root, false);

    creator = prepareContext.poolCreator;
    payer = prepareContext.payer;
    tokenX = prepareContext.tokenAMint;
    tokenY = prepareContext.tokenBMint;
    ammInstance = new CpAmm(createSvmRpc(svm));
  });

  it("Full flow: create pool, add liquidity, swap, remove all liquidity", async () => {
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

    const positionNft = await generateKeyPairSigner();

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
      creator: creator.address,
      positionNft,
      tokenAMint: tokenX,
      tokenBMint: tokenY,
      tokenAAmount: BigInt(1000 * 10 ** DECIMALS),
      tokenBAmount: BigInt(1000 * 10 ** DECIMALS),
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

    const { instructions, pool, position } =
      await ammInstance.createCustomPool(params);

    await sendTransaction(svm, instructions, payer);

    // add liquidity
    const poolState = getPool(svm, pool);
    const { liquidityDelta } = await ammInstance.getDepositQuote({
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
      owner: creator,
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
    const addLiquidityTx = await ammInstance.addLiquidity(addLiquidityParams);
    await sendTransaction(svm, addLiquidityTx.instructions, creator);

    // swap
    const poolStateAfterAdd = getPool(svm, pool);
    const swapParams: SwapParams = {
      payer,
      pool,
      inputTokenMint: poolStateAfterAdd.tokenAMint,
      outputTokenMint: poolStateAfterAdd.tokenBMint,
      amountIn: BigInt(100 * 10 ** DECIMALS),
      minimumAmountOut: 0n,
      tokenAMint: poolStateAfterAdd.tokenAMint,
      tokenBMint: poolStateAfterAdd.tokenBMint,
      tokenAVault: poolStateAfterAdd.tokenAVault,
      tokenBVault: poolStateAfterAdd.tokenBVault,
      tokenAProgram: getTokenProgram(poolStateAfterAdd.tokenAFlag),
      tokenBProgram: getTokenProgram(poolStateAfterAdd.tokenBFlag),
      referralTokenAccount: null,
    };
    const swapTx = await ammInstance.swap(swapParams);
    await sendTransaction(svm, swapTx.instructions, payer);

    // remove all liquidity
    const removeAllLiquidityParams: RemoveAllLiquidityParams = {
      owner: creator,
      position,
      pool,
      positionNftAccount: await derivePositionNftAccount(positionNft.address),
      tokenAAmountThreshold: 0n,
      tokenBAmountThreshold: 0n,
      tokenAMint: poolState.tokenAMint,
      tokenBMint: poolState.tokenBMint,
      tokenAVault: poolState.tokenAVault,
      tokenBVault: poolState.tokenBVault,
      tokenAProgram: getTokenProgram(poolState.tokenAFlag),
      tokenBProgram: getTokenProgram(poolState.tokenBFlag),
      vestings: [],
      currentPoint: 0n,
    };
    const removeAllLiquidityTx = await ammInstance.removeAllLiquidity(
      removeAllLiquidityParams,
    );
    await sendTransaction(svm, removeAllLiquidityTx.instructions, creator);
  });

  it("takes the initial price from the amounts, not from a price range", async () => {
    const tokenAAmount = BigInt(10 * 10 ** DECIMALS);
    const tokenBAmount = BigInt(1000 * 10 ** DECIMALS);
    const { initSqrtPrice, liquidityDelta } =
      ammInstance.preparePoolCreationParams({
        tokenAAmount,
        tokenBAmount,
        minSqrtPrice: 1n << 63n,
        maxSqrtPrice: 1n << 65n,
        collectFeeMode: CollectFeeMode.Compounding,
      });
    expect(initSqrtPrice).toBe(10n << 64n);

    const positionNft = await generateKeyPairSigner();
    const { instructions, pool } = await ammInstance.createCustomPool({
      payer,
      creator: creator.address,
      positionNft,
      tokenAMint: tokenX,
      tokenBMint: tokenY,
      tokenAAmount,
      tokenBAmount,
      sqrtMinPrice: MIN_SQRT_PRICE,
      sqrtMaxPrice: MAX_SQRT_PRICE,
      liquidityDelta,
      initSqrtPrice,
      poolFees: {
        baseFee: getBaseFeeParams({
          baseFeeMode: BaseFeeMode.FeeTimeSchedulerLinear,
          feeTimeSchedulerParam: {
            startingFeeBps: 2500,
            endingFeeBps: 2500,
            numberOfPeriod: 0,
            totalDuration: 0,
          },
        }),
        compoundingFeeBps: 5000,
        padding: 0,
        dynamicFee: null,
      },
      hasAlphaVault: false,
      activationType: 1,
      collectFeeMode: CollectFeeMode.Compounding,
      activationPoint: null,
      tokenAProgram: TOKEN_PROGRAM_ADDRESS,
      tokenBProgram: TOKEN_PROGRAM_ADDRESS,
    });
    await sendTransaction(svm, instructions, payer);

    const poolState = getPool(svm, pool);
    expect(poolState.sqrtPrice).toBe(initSqrtPrice);
    expect(poolState.tokenAAmount).toBeLessThanOrEqual(tokenAAmount);
    expect(poolState.tokenBAmount).toBeLessThanOrEqual(tokenBAmount);
  });

  it("has no single sided pool creation", () => {
    expect(() =>
      ammInstance.preparePoolCreationSingleSide({
        tokenAAmount: 1_000_000n,
        initSqrtPrice: 1n << 64n,
        minSqrtPrice: 1n << 64n,
        maxSqrtPrice: 1n << 65n,
        collectFeeMode: CollectFeeMode.Compounding,
      }),
    ).toThrow(InvalidCollectFeeModeError);
  });

  it("creates a compounding pool with zero compounding fee bps", async () => {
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
      compoundingFeeBps: 0,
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
        collectFeeMode: CollectFeeMode.Compounding,
      });

    const { instructions, pool } = await ammInstance.createCustomPool({
      payer,
      creator: creator.address,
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
    });

    await sendTransaction(svm, instructions, payer);

    const stateBefore = getPool(svm, pool);
    const vaultBefore = getBalance(svm, stateBefore.tokenBVault);

    const swapTx = await ammInstance.swap({
      payer,
      pool,
      inputTokenMint: stateBefore.tokenAMint,
      outputTokenMint: stateBefore.tokenBMint,
      amountIn: BigInt(100 * 10 ** DECIMALS),
      minimumAmountOut: 0n,
      tokenAMint: stateBefore.tokenAMint,
      tokenBMint: stateBefore.tokenBMint,
      tokenAVault: stateBefore.tokenAVault,
      tokenBVault: stateBefore.tokenBVault,
      tokenAProgram: getTokenProgram(stateBefore.tokenAFlag),
      tokenBProgram: getTokenProgram(stateBefore.tokenBFlag),
      referralTokenAccount: null,
    });
    await sendTransaction(svm, swapTx.instructions, payer);

    const stateAfter = getPool(svm, pool);
    const vaultAfter = getBalance(svm, stateAfter.tokenBVault);

    expect(stateAfter.poolFees.compoundingFeeBps).toBe(0);

    const feeCharged =
      stateAfter.metrics.totalLpBFee -
      stateBefore.metrics.totalLpBFee +
      (stateAfter.metrics.totalProtocolBFee -
        stateBefore.metrics.totalProtocolBFee);
    expect(feeCharged).toBeGreaterThan(0n);

    const heldOutsideReserve =
      vaultAfter -
      vaultBefore -
      (stateAfter.tokenBAmount - stateBefore.tokenBAmount);
    expect(heldOutsideReserve).toBe(feeCharged);
  });
});
