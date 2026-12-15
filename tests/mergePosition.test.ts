import {
  generateKeyPairSigner,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, it } from "vitest";
import {
  AddLiquidityParams,
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  CreatePositionParams,
  derivePositionAddress,
  derivePositionNftAccount,
  getBaseFeeParams,
  getTokenProgram,
  InitializeCustomizeablePoolParams,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
  U64_MAX,
} from "../src";
import {
  createAndFundWallet,
  createSvmRpc,
  DECIMALS,
  getPool,
  getPosition,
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

describe.each(poolModes)(
  "Merge position ($label)",
  ({ collectFeeMode, compoundingFeeBps }) => {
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

    it("Success merge two position", async () => {
      const baseFee = getBaseFeeParams({
        baseFeeMode: BaseFeeMode.FeeTimeSchedulerExponential,
        feeTimeSchedulerParam: {
          startingFeeBps: 5000,
          endingFeeBps: 100,
          numberOfPeriod: 180,
          totalDuration: 180,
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
        activationType: 1, // 0 slot, 1 timestamp
        collectFeeMode,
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

      // create position 2

      const secondPositionNft = await generateKeyPairSigner();

      const createPositionParams: CreatePositionParams = {
        owner: creator.address,
        payer: creator,
        pool,
        positionNft: secondPositionNft,
      };
      const createPositionTx =
        await ammInstance.createPosition(createPositionParams);
      await sendTransaction(svm, createPositionTx.instructions, creator);

      // add liquidity position 2
      const secondPosition = await derivePositionAddress(
        secondPositionNft.address,
      );
      const addLiquidityParamsSecondPosition: AddLiquidityParams = {
        owner: creator,
        position: secondPosition,
        pool,
        positionNftAccount: await derivePositionNftAccount(
          secondPositionNft.address,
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
      const addLiquiditySecondPositionTx = await ammInstance.addLiquidity(
        addLiquidityParamsSecondPosition,
      );
      await sendTransaction(
        svm,
        addLiquiditySecondPositionTx.instructions,
        creator,
      );

      // // merge two position
      const secondPositionState = getPosition(svm, position);

      const mergeTx = await ammInstance.mergePosition({
        owner: creator,
        positionB: position,
        positionA: await derivePositionAddress(secondPositionNft.address),
        poolState,
        positionBNftAccount: await derivePositionNftAccount(
          positionNft.address,
        ),
        positionANftAccount: await derivePositionNftAccount(
          secondPositionNft.address,
        ),
        positionBState: secondPositionState,
        tokenAAmountAddLiquidityThreshold: U64_MAX,
        tokenBAmountAddLiquidityThreshold: U64_MAX,
        tokenAAmountRemoveLiquidityThreshold: 0n,
        tokenBAmountRemoveLiquidityThreshold: 0n,
        positionBVestings: [],
        currentPoint: 0n,
      });

      await sendTransaction(svm, mergeTx.instructions, creator);
    });
  },
);
