import { Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import {
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";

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
  DECIMALS,
  LiteSVM,
  createAndFundWallet,
  createSvmConnection,
  executeTransaction,
  getPosition,
  initializeSVM,
  setupTestContext,
} from "./helpers";
import { beforeEach, describe, it, expect } from "vitest";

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
      let payer: Keypair;
      let poolCreator: Keypair;
      let user: Keypair;
      let tokenX: PublicKey;
      let tokenY: PublicKey;
      let ammInstance: CpAmm;

      beforeEach(() => {
        svm = initializeSVM();
        const root = createAndFundWallet(svm);
        const prepareContext = setupTestContext(svm, root, false);

        poolCreator = prepareContext.poolCreator;
        user = prepareContext.user;
        payer = prepareContext.payer;
        tokenX = prepareContext.tokenAMint;
        tokenY = prepareContext.tokenBMint;
        ammInstance = new CpAmm(createSvmConnection(svm));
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
        const firstPositionNft = Keypair.generate();
        const tokenAAmount = new BN(1000 * 10 ** DECIMALS);
        const tokenBAmount = new BN(1000 * 10 ** DECIMALS);
        const { liquidityDelta: initPoolLiquidityDelta, initSqrtPrice } =
          ammInstance.preparePoolCreationParams({
            tokenAAmount,
            tokenBAmount,
            minSqrtPrice: MIN_SQRT_PRICE,
            maxSqrtPrice: MAX_SQRT_PRICE,
            collectFeeMode,
          });

        const createPoolParams: InitializeCustomizeablePoolParams = {
          payer: payer.publicKey,
          creator: poolCreator.publicKey,
          positionNft: firstPositionNft.publicKey,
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
          activationType: 1, // 0 slot, 1 timestamp
          collectFeeMode,
          activationPoint: null,
          tokenAProgram: TOKEN_PROGRAM_ID,
          tokenBProgram: TOKEN_PROGRAM_ID,
        };

        const {
          tx: createPoolTransaction,
          pool,
          position: firstPosition,
        } = await ammInstance.createCustomPool(createPoolParams);

        executeTransaction(svm, createPoolTransaction, [
          payer,
          firstPositionNft,
        ]);

        // 2. Create second position (owned by user)
        const secondPositionNft = Keypair.generate();
        const createSecondPositionParams: CreatePositionParams = {
          owner: user.publicKey,
          payer: user.publicKey,
          pool,
          positionNft: secondPositionNft.publicKey,
        };
        const createSecondPositionTx = await ammInstance.createPosition(
          createSecondPositionParams,
        );
        executeTransaction(svm, createSecondPositionTx, [
          user,
          secondPositionNft,
        ]);

        const secondPosition = derivePositionAddress(
          secondPositionNft.publicKey,
        );

        // 3. Execute split position
        const splitPositionParams: SplitPositionParams = {
          firstPositionOwner: poolCreator.publicKey,
          secondPositionOwner: user.publicKey,
          pool,
          firstPosition,
          firstPositionNftAccount: derivePositionNftAccount(
            firstPositionNft.publicKey,
          ),
          secondPosition,
          secondPositionNftAccount: derivePositionNftAccount(
            secondPositionNft.publicKey,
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
        executeTransaction(svm, splitPositionTx, [poolCreator, user]);

        const afterFirstPositionState = getPosition(
          svm,
          ammInstance._program,
          firstPosition,
        );
        const afterSecondPositionState = getPosition(
          svm,
          ammInstance._program,
          secondPosition,
        );

        expect(afterFirstPositionState.unlockedLiquidity.toString()).toBe(
          afterSecondPositionState.unlockedLiquidity.toString(),
        );
        expect(
          afterFirstPositionState.permanentLockedLiquidity.toString(),
        ).toBe(afterSecondPositionState.permanentLockedLiquidity.toString());
        expect(afterFirstPositionState.feeAPending.toString()).toBe(
          afterSecondPositionState.feeAPending.toString(),
        );
        expect(afterFirstPositionState.feeBPending.toString()).toBe(
          afterSecondPositionState.feeBPending.toString(),
        );
      });
    },
  );

  describe.each(poolModes)(
    "Split position with Token 2022 ($label)",
    ({ collectFeeMode, compoundingFeeBps }) => {
      let svm: LiteSVM;
      let payer: Keypair;
      let poolCreator: Keypair;
      let user: Keypair;
      let tokenX: PublicKey;
      let tokenY: PublicKey;
      let ammInstance: CpAmm;

      beforeEach(() => {
        svm = initializeSVM();
        const root = createAndFundWallet(svm);
        const extensions = [ExtensionType.TransferFeeConfig];
        const prepareContext = setupTestContext(svm, root, true, extensions);

        poolCreator = prepareContext.poolCreator;
        user = prepareContext.user;
        payer = prepareContext.payer;
        tokenX = prepareContext.tokenAMint;
        tokenY = prepareContext.tokenBMint;

        ammInstance = new CpAmm(createSvmConnection(svm));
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
        const firstPositionNft = Keypair.generate();
        const tokenAAmount = new BN(1000 * 10 ** DECIMALS);
        const tokenBAmount = new BN(1000 * 10 ** DECIMALS);
        const { liquidityDelta: initPoolLiquidityDelta, initSqrtPrice } =
          ammInstance.preparePoolCreationParams({
            tokenAAmount,
            tokenBAmount,
            minSqrtPrice: MIN_SQRT_PRICE,
            maxSqrtPrice: MAX_SQRT_PRICE,
            collectFeeMode,
          });

        const createPoolParams: InitializeCustomizeablePoolParams = {
          payer: payer.publicKey,
          creator: poolCreator.publicKey,
          positionNft: firstPositionNft.publicKey,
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
          activationType: 1, // 0 slot, 1 timestamp
          collectFeeMode,
          activationPoint: null,
          tokenAProgram: TOKEN_2022_PROGRAM_ID,
          tokenBProgram: TOKEN_2022_PROGRAM_ID,
        };

        const {
          tx: createPoolTransaction,
          pool,
          position: firstPosition,
        } = await ammInstance.createCustomPool(createPoolParams);

        executeTransaction(svm, createPoolTransaction, [
          payer,
          firstPositionNft,
        ]);

        // 2. Create second position (owned by user)
        const secondPositionNft = Keypair.generate();
        const createSecondPositionParams: CreatePositionParams = {
          owner: user.publicKey,
          payer: user.publicKey,
          pool,
          positionNft: secondPositionNft.publicKey,
        };
        const createSecondPositionTx = await ammInstance.createPosition(
          createSecondPositionParams,
        );
        executeTransaction(svm, createSecondPositionTx, [
          user,
          secondPositionNft,
        ]);

        const secondPosition = derivePositionAddress(
          secondPositionNft.publicKey,
        );

        // 3. Execute split position
        const splitPositionParams: SplitPositionParams = {
          firstPositionOwner: poolCreator.publicKey,
          secondPositionOwner: user.publicKey,
          pool,
          firstPosition,
          firstPositionNftAccount: derivePositionNftAccount(
            firstPositionNft.publicKey,
          ),
          secondPosition,
          secondPositionNftAccount: derivePositionNftAccount(
            secondPositionNft.publicKey,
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
        executeTransaction(svm, splitPositionTx, [poolCreator, user]);

        const afterFirstPositionState = getPosition(
          svm,
          ammInstance._program,
          firstPosition,
        );
        const afterSecondPositionState = getPosition(
          svm,
          ammInstance._program,
          secondPosition,
        );

        expect(afterFirstPositionState.unlockedLiquidity.toString()).toBe(
          afterSecondPositionState.unlockedLiquidity.toString(),
        );
        expect(
          afterFirstPositionState.permanentLockedLiquidity.toString(),
        ).toBe(afterSecondPositionState.permanentLockedLiquidity.toString());
        expect(afterFirstPositionState.feeAPending.toString()).toBe(
          afterSecondPositionState.feeAPending.toString(),
        );
        expect(afterFirstPositionState.feeBPending.toString()).toBe(
          afterSecondPositionState.feeBPending.toString(),
        );
      });
    },
  );
});
