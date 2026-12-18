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
import { beforeEach, describe, expect, it } from "vitest";
import {
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  CreatePositionParams,
  derivePositionAddress,
  derivePositionNftAccount,
  getBaseFeeParams,
  InitializeCustomizeablePoolParams,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
  SplitPositionParams,
} from "../src";
import {
  createAndFundWallet,
  createSvmRpc,
  DECIMALS,
  FEE_BASIS_POINT,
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

describe("Split Position", () => {
  describe.each(poolModes)(
    "Split position with SPL-Token ($label)",
    ({ collectFeeMode, compoundingFeeBps }) => {
      let svm: LiteSVM;
      let payer: KeyPairSigner;
      let poolCreator: KeyPairSigner;
      let user: KeyPairSigner;
      let tokenX: Address;
      let tokenY: Address;
      let ammInstance: CpAmm;

      beforeEach(async () => {
        svm = initializeSVM();
        const root = await createAndFundWallet(svm);
        const prepareContext = await setupTestContext(svm, root, false);

        poolCreator = prepareContext.poolCreator;
        user = prepareContext.user;
        payer = prepareContext.payer;
        tokenX = prepareContext.tokenAMint;
        tokenY = prepareContext.tokenBMint;
        ammInstance = new CpAmm(createSvmRpc(svm));
      });

      it("Should successfully split position between poolCreator and user", async () => {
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

        // 1. Create pool with first position (owned by poolCreator)
        const firstPositionNft = await generateKeyPairSigner();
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

        const createPoolParams: InitializeCustomizeablePoolParams = {
          payer,
          creator: poolCreator.address,
          positionNft: firstPositionNft,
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

        const {
          instructions: createPoolInstructions,
          pool,
          position: firstPosition,
        } = await ammInstance.createCustomPool(createPoolParams);

        await sendTransaction(svm, createPoolInstructions, payer);

        // 2. Create second position (owned by user)
        const secondPositionNft = await generateKeyPairSigner();
        const createSecondPositionParams: CreatePositionParams = {
          owner: user.address,
          payer: user,
          pool,
          positionNft: secondPositionNft,
        };
        const createSecondPositionTx = await ammInstance.createPosition(
          createSecondPositionParams,
        );
        await sendTransaction(svm, createSecondPositionTx.instructions, user);

        const secondPosition = await derivePositionAddress(
          secondPositionNft.address,
        );

        // 3. Execute split position
        const splitPositionParams: SplitPositionParams = {
          firstPositionOwner: poolCreator,
          secondPositionOwner: user,
          pool,
          firstPosition,
          firstPositionNftAccount: await derivePositionNftAccount(
            firstPositionNft.address,
          ),
          secondPosition,
          secondPositionNftAccount: await derivePositionNftAccount(
            secondPositionNft.address,
          ),
          unlockedLiquidityPercentage: 50,
          permanentLockedLiquidityPercentage: 0,
          feeAPercentage: 50,
          feeBPercentage: 50,
          reward0Percentage: 50,
          reward1Percentage: 50,
          innerVestingLiquidityPercentage: 50,
        };

        const splitPositionTx =
          await ammInstance.splitPosition(splitPositionParams);
        await sendTransaction(svm, splitPositionTx.instructions, poolCreator);

        const afterFirstPositionState = getPosition(svm, firstPosition);
        const afterSecondPositionState = getPosition(svm, secondPosition);

        expect(afterFirstPositionState.unlockedLiquidity).toBe(
          afterSecondPositionState.unlockedLiquidity,
        );
        expect(afterFirstPositionState.permanentLockedLiquidity).toBe(
          afterSecondPositionState.permanentLockedLiquidity,
        );
        expect(afterFirstPositionState.feeAPending).toBe(
          afterSecondPositionState.feeAPending,
        );
        expect(afterFirstPositionState.feeBPending).toBe(
          afterSecondPositionState.feeBPending,
        );
      });
    },
  );

  describe.each(poolModes)(
    "Split position with Token 2022 ($label)",
    ({ collectFeeMode, compoundingFeeBps }) => {
      let svm: LiteSVM;
      let payer: KeyPairSigner;
      let poolCreator: KeyPairSigner;
      let user: KeyPairSigner;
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

        poolCreator = prepareContext.poolCreator;
        user = prepareContext.user;
        payer = prepareContext.payer;
        tokenX = prepareContext.tokenAMint;
        tokenY = prepareContext.tokenBMint;

        ammInstance = new CpAmm(createSvmRpc(svm));
      });

      it("Should successfully split position between poolCreator and user with Token 2022", async () => {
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

        // 1. Create pool with first position (owned by poolCreator)
        const firstPositionNft = await generateKeyPairSigner();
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

        const createPoolParams: InitializeCustomizeablePoolParams = {
          payer,
          creator: poolCreator.address,
          positionNft: firstPositionNft,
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

        const {
          instructions: createPoolInstructions,
          pool,
          position: firstPosition,
        } = await ammInstance.createCustomPool(createPoolParams);

        await sendTransaction(svm, createPoolInstructions, payer);

        // 2. Create second position (owned by user)
        const secondPositionNft = await generateKeyPairSigner();
        const createSecondPositionParams: CreatePositionParams = {
          owner: user.address,
          payer: user,
          pool,
          positionNft: secondPositionNft,
        };
        const createSecondPositionTx = await ammInstance.createPosition(
          createSecondPositionParams,
        );
        await sendTransaction(svm, createSecondPositionTx.instructions, user);

        const secondPosition = await derivePositionAddress(
          secondPositionNft.address,
        );

        // 3. Execute split position
        const splitPositionParams: SplitPositionParams = {
          firstPositionOwner: poolCreator,
          secondPositionOwner: user,
          pool,
          firstPosition,
          firstPositionNftAccount: await derivePositionNftAccount(
            firstPositionNft.address,
          ),
          secondPosition,
          secondPositionNftAccount: await derivePositionNftAccount(
            secondPositionNft.address,
          ),
          unlockedLiquidityPercentage: 50,
          permanentLockedLiquidityPercentage: 0,
          feeAPercentage: 50,
          feeBPercentage: 50,
          reward0Percentage: 50,
          reward1Percentage: 50,
          innerVestingLiquidityPercentage: 50,
        };

        const splitPositionTx =
          await ammInstance.splitPosition(splitPositionParams);
        await sendTransaction(svm, splitPositionTx.instructions, poolCreator);

        const afterFirstPositionState = getPosition(svm, firstPosition);
        const afterSecondPositionState = getPosition(svm, secondPosition);

        expect(afterFirstPositionState.unlockedLiquidity).toBe(
          afterSecondPositionState.unlockedLiquidity,
        );
        expect(afterFirstPositionState.permanentLockedLiquidity).toBe(
          afterSecondPositionState.permanentLockedLiquidity,
        );
        expect(afterFirstPositionState.feeAPending).toBe(
          afterSecondPositionState.feeAPending,
        );
        expect(afterFirstPositionState.feeBPending).toBe(
          afterSecondPositionState.feeBPending,
        );
      });
    },
  );
});
