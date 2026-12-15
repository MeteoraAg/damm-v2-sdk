import {
  generateKeyPairSigner,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import {
  TOKEN_2022_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, it } from "vitest";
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
  PermanentLockParams,
  PoolFeesParams,
  U64_MAX,
} from "../src";
import {
  createAndFundWallet,
  createSvmRpc,
  DECIMALS,
  FEE_BASIS_POINT,
  getPool,
  getPosition,
  initializeSVM,
  MAX_FEE,
  sendTransaction,
  setupTestContext,
  type Token2022MintExtension,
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

describe("Permanant Lock Postion", () => {
  describe.each(poolModes)(
    "Permanant Lock Position with SPL-Token ($label)",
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

      it("Permanant lock Position", async () => {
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
        const positionState = getPosition(svm, position);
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
        const addLiquidityTx =
          await ammInstance.addLiquidity(addLiquidityParams);
        await sendTransaction(svm, addLiquidityTx.instructions, creator);

        // permanant lock position

        const permanantLockPositionParams: PermanentLockParams = {
          owner: creator,
          position,
          positionNftAccount: await derivePositionNftAccount(
            positionState.nftMint,
          ),
          pool,
          unlockedLiquidity: positionState.unlockedLiquidity,
        };

        const lockPositionTx = await ammInstance.permanentLockPosition(
          permanantLockPositionParams,
        );

        await sendTransaction(svm, lockPositionTx.instructions, creator);
      });
    },
  );

  describe.each(poolModes)(
    "Permanant lock position with Token 2022 ($label)",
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
        const extensions: Token2022MintExtension[] = [
          {
            type: "TransferFeeConfig",
            transferFeeBasisPoints: FEE_BASIS_POINT,
            maximumFee: MAX_FEE,
          },
        ];
        const prepareContext = await setupTestContext(
          svm,
          root,
          true,
          extensions,
        );

        creator = prepareContext.poolCreator;
        payer = prepareContext.payer;
        tokenX = prepareContext.tokenAMint;
        tokenY = prepareContext.tokenBMint;

        ammInstance = new CpAmm(createSvmRpc(svm));
      });

      it("Permanant lock position", async () => {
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
          tokenAProgram: TOKEN_2022_PROGRAM_ADDRESS,
          tokenBProgram: TOKEN_2022_PROGRAM_ADDRESS,
        };

        const { instructions, pool, position } =
          await ammInstance.createCustomPool(params);

        await sendTransaction(svm, instructions, payer);

        // add liquidity
        const poolState = getPool(svm, pool);
        const positionState = getPosition(svm, position);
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
          pool,
          position,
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
        const addLiquidityTx =
          await ammInstance.addLiquidity(addLiquidityParams);
        await sendTransaction(svm, addLiquidityTx.instructions, creator);

        // permanant lock position

        const permanantLockPositionParams: PermanentLockParams = {
          owner: creator,
          position,
          positionNftAccount: await derivePositionNftAccount(
            positionState.nftMint,
          ),
          pool,
          unlockedLiquidity: positionState.unlockedLiquidity,
        };

        const lockPositionTx = await ammInstance.permanentLockPosition(
          permanantLockPositionParams,
        );

        await sendTransaction(svm, lockPositionTx.instructions, creator);
      });
    },
  );
});
