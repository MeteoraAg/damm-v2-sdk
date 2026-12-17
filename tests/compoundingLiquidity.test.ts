import { Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";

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
  RemoveAllLiquidityParams,
  SwapParams,
} from "../src";
import {
  DECIMALS,
  LiteSVM,
  U64_MAX,
  createAndFundWallet,
  createSvmConnection,
  executeTransaction,
  getBalance,
  getPool,
  getPosition,
  initializeSVM,
  setupTestContext,
} from "./helpers";
import { beforeEach, describe, expect, it } from "vitest";

describe("Compounding liquidity", () => {
  let svm: LiteSVM;
  let payer: Keypair;
  let creator: Keypair;
  let tokenX: PublicKey;
  let tokenY: PublicKey;
  let ammInstance: CpAmm;

  beforeEach(() => {
    svm = initializeSVM();
    const root = createAndFundWallet(svm);
    const prepareContext = setupTestContext(svm, root, false);

    creator = prepareContext.poolCreator;
    payer = prepareContext.payer;
    tokenX = prepareContext.tokenAMint;
    tokenY = prepareContext.tokenBMint;
    ammInstance = new CpAmm(createSvmConnection(svm));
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

    const positionNft = Keypair.generate();

    const tokenAAmount = new BN(1000 * 10 ** DECIMALS);
    const tokenBAmount = new BN(1000 * 10 ** DECIMALS);
    const { liquidityDelta: initPoolLiquidityDelta, initSqrtPrice } =
      ammInstance.preparePoolCreationParams({
        tokenAAmount,
        tokenBAmount,
        minSqrtPrice: MIN_SQRT_PRICE,
        maxSqrtPrice: MAX_SQRT_PRICE,
        collectFeeMode: CollectFeeMode.Compounding,
      });

    const params: InitializeCustomizeablePoolParams = {
      payer: payer.publicKey,
      creator: creator.publicKey,
      positionNft: positionNft.publicKey,
      tokenAMint: tokenX,
      tokenBMint: tokenY,
      tokenAAmount: new BN(1000 * 10 ** DECIMALS),
      tokenBAmount: new BN(1000 * 10 ** DECIMALS),
      sqrtMinPrice: MIN_SQRT_PRICE,
      sqrtMaxPrice: MAX_SQRT_PRICE,
      liquidityDelta: initPoolLiquidityDelta,
      initSqrtPrice,
      poolFees,
      hasAlphaVault: false,
      activationType: 1,
      collectFeeMode: CollectFeeMode.Compounding,
      activationPoint: null,
      tokenAProgram: TOKEN_PROGRAM_ID,
      tokenBProgram: TOKEN_PROGRAM_ID,
    };

    const {
      tx: transaction,
      pool,
      position,
    } = await ammInstance.createCustomPool(params);

    executeTransaction(svm, transaction, [payer, positionNft]);

    // add liquidity
    const poolState = getPool(svm, ammInstance._program, pool);
    const positionState = getPosition(svm, ammInstance._program, position);
    const { liquidityDelta } = await ammInstance.getDepositQuote({
      inAmount: new BN(1000 * 10 ** DECIMALS),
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
      owner: creator.publicKey,
      position,
      pool,
      positionNftAccount: derivePositionNftAccount(positionNft.publicKey),
      liquidityDelta,
      maxAmountTokenA: new BN(1000 * 10 ** DECIMALS),
      maxAmountTokenB: new BN(1000 * 10 ** DECIMALS),
      tokenAAmountThreshold: new BN(U64_MAX),
      tokenBAmountThreshold: new BN(U64_MAX),
      tokenAMint: poolState.tokenAMint,
      tokenBMint: poolState.tokenBMint,
      tokenAVault: poolState.tokenAVault,
      tokenBVault: poolState.tokenBVault,
      tokenAProgram: getTokenProgram(poolState.tokenAFlag),
      tokenBProgram: getTokenProgram(poolState.tokenBFlag),
    };
    const addLiquidityTx = await ammInstance.addLiquidity(addLiquidityParams);
    executeTransaction(svm, addLiquidityTx, [creator]);

    // swap
    const poolStateAfterAdd = getPool(svm, ammInstance._program, pool);
    const swapParams: SwapParams = {
      payer: payer.publicKey,
      pool,
      inputTokenMint: poolStateAfterAdd.tokenAMint,
      outputTokenMint: poolStateAfterAdd.tokenBMint,
      amountIn: new BN(100 * 10 ** DECIMALS),
      minimumAmountOut: new BN(0),
      tokenAMint: poolStateAfterAdd.tokenAMint,
      tokenBMint: poolStateAfterAdd.tokenBMint,
      tokenAVault: poolStateAfterAdd.tokenAVault,
      tokenBVault: poolStateAfterAdd.tokenBVault,
      tokenAProgram: getTokenProgram(poolStateAfterAdd.tokenAFlag),
      tokenBProgram: getTokenProgram(poolStateAfterAdd.tokenBFlag),
      referralTokenAccount: null,
    };
    const swapTx = await ammInstance.swap(swapParams);
    executeTransaction(svm, swapTx, [payer]);

    // remove all liquidity
    const removeAllLiquidityParams: RemoveAllLiquidityParams = {
      owner: creator.publicKey,
      position,
      pool,
      positionNftAccount: derivePositionNftAccount(positionNft.publicKey),
      tokenAAmountThreshold: new BN(0),
      tokenBAmountThreshold: new BN(0),
      tokenAMint: poolState.tokenAMint,
      tokenBMint: poolState.tokenBMint,
      tokenAVault: poolState.tokenAVault,
      tokenBVault: poolState.tokenBVault,
      tokenAProgram: getTokenProgram(poolState.tokenAFlag),
      tokenBProgram: getTokenProgram(poolState.tokenBFlag),
      vestings: [],
      currentPoint: new BN(0),
    };
    const removeAllLiquidityTx = await ammInstance.removeAllLiquidity(
      removeAllLiquidityParams,
    );
    executeTransaction(svm, removeAllLiquidityTx, [creator]);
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

    const positionNft = Keypair.generate();
    const tokenAAmount = new BN(1000 * 10 ** DECIMALS);
    const tokenBAmount = new BN(1000 * 10 ** DECIMALS);
    const { liquidityDelta: initPoolLiquidityDelta, initSqrtPrice } =
      ammInstance.preparePoolCreationParams({
        tokenAAmount,
        tokenBAmount,
        minSqrtPrice: MIN_SQRT_PRICE,
        maxSqrtPrice: MAX_SQRT_PRICE,
        collectFeeMode: CollectFeeMode.Compounding,
      });

    const { tx: transaction, pool } = await ammInstance.createCustomPool({
      payer: payer.publicKey,
      creator: creator.publicKey,
      positionNft: positionNft.publicKey,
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
      tokenAProgram: TOKEN_PROGRAM_ID,
      tokenBProgram: TOKEN_PROGRAM_ID,
    });

    executeTransaction(svm, transaction, [payer, positionNft]);

    const stateBefore = getPool(svm, ammInstance._program, pool);
    const vaultBefore = getBalance(svm, stateBefore.tokenBVault);

    const swapTx = await ammInstance.swap({
      payer: payer.publicKey,
      pool,
      inputTokenMint: stateBefore.tokenAMint,
      outputTokenMint: stateBefore.tokenBMint,
      amountIn: new BN(100 * 10 ** DECIMALS),
      minimumAmountOut: new BN(0),
      tokenAMint: stateBefore.tokenAMint,
      tokenBMint: stateBefore.tokenBMint,
      tokenAVault: stateBefore.tokenAVault,
      tokenBVault: stateBefore.tokenBVault,
      tokenAProgram: getTokenProgram(stateBefore.tokenAFlag),
      tokenBProgram: getTokenProgram(stateBefore.tokenBFlag),
      referralTokenAccount: null,
    });
    executeTransaction(svm, swapTx, [payer]);

    const stateAfter = getPool(svm, ammInstance._program, pool);
    const vaultAfter = getBalance(svm, stateAfter.tokenBVault);

    expect(stateAfter.poolFees.compoundingFeeBps).toBe(0);

    const feeCharged = stateAfter.metrics.totalLpBFee
      .sub(stateBefore.metrics.totalLpBFee)
      .add(
        stateAfter.metrics.totalProtocolBFee.sub(
          stateBefore.metrics.totalProtocolBFee,
        ),
      );
    expect(feeCharged.gt(new BN(0))).toBe(true);

    const heldOutsideReserve = vaultAfter
      .sub(vaultBefore)
      .sub(stateAfter.tokenBAmount.sub(stateBefore.tokenBAmount));
    expect(heldOutsideReserve.toString()).toBe(feeCharged.toString());
  });
});
