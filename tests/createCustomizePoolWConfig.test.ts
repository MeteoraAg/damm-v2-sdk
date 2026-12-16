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
  getBaseFeeParams,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
} from "../src";
import {
  createAndFundWallet,
  createDynamicConfig,
  createOperator,
  createSvmConnection,
  DECIMALS,
  encodePermissions,
  executeTransaction,
  initializeSVM,
  LiteSVM,
  LOCAL_ADMIN_KEYPAIR,
  OperatorPermission,
  setupTestContext,
} from "./helpers";
import { beforeEach, describe, it } from "vitest";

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

describe("Initialize customizable pool with dynamic config", () => {
  describe.each(poolModes)(
    "SPL-Token ($label)",
    ({ collectFeeMode, compoundingFeeBps }) => {
      let svm: LiteSVM;
      let payer: Keypair;
      let creator: Keypair;
      let tokenX: PublicKey;
      let tokenY: PublicKey;
      let ammInstance: CpAmm;
      let config: PublicKey;

      beforeEach(async () => {
        svm = initializeSVM();
        const root = createAndFundWallet(svm);
        const prepareContext = setupTestContext(svm, root, false);

        creator = prepareContext.poolCreator;
        payer = prepareContext.payer;
        tokenX = prepareContext.tokenAMint;
        tokenY = prepareContext.tokenBMint;
        ammInstance = new CpAmm(createSvmConnection(svm));

        await createOperator(svm, ammInstance._program, {
          admin: LOCAL_ADMIN_KEYPAIR,
          whitelistAddress: LOCAL_ADMIN_KEYPAIR.publicKey,
          permission: encodePermissions([OperatorPermission.CreateConfigKey]),
        });

        config = await createDynamicConfig(
          svm,
          ammInstance._program,
          LOCAL_ADMIN_KEYPAIR,
          new BN(1),
          creator.publicKey,
        );
      });

      it("Initialize customizeable pool with spl token", async () => {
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

        const positionNft = Keypair.generate();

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

        const params: any = {
          payer: payer.publicKey,
          creator: creator.publicKey,
          positionNft: positionNft.publicKey,
          config,
          poolCreatorAuthority: creator.publicKey,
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

        const { tx: transaction } =
          await ammInstance.createCustomPoolWithDynamicConfig(params);
        executeTransaction(svm, transaction, [payer, positionNft, creator]);
      });

      it("Initialize customizeable pool with FeeMarketCapSchedulerLinear", async () => {
        const baseFee = getBaseFeeParams({
          baseFeeMode: BaseFeeMode.FeeMarketCapSchedulerLinear,
          feeMarketCapSchedulerParam: {
            startingFeeBps: 5000,
            endingFeeBps: 100,
            numberOfPeriod: 180,
            priceMultiple: 1000, // e.g. $20k → $20M market cap
            schedulerExpirationDuration: 2592000, // 30 days
          },
        });

        const poolFees: PoolFeesParams = {
          baseFee,
          compoundingFeeBps,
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
            collectFeeMode,
          });

        const params: any = {
          payer: payer.publicKey,
          creator: creator.publicKey,
          positionNft: positionNft.publicKey,
          config,
          poolCreatorAuthority: creator.publicKey,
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

        const { tx: transaction } =
          await ammInstance.createCustomPoolWithDynamicConfig(params);
        executeTransaction(svm, transaction, [payer, positionNft, creator]);
      });

      it("Initialize customizeable pool with FeeMarketCapSchedulerExponential", async () => {
        const baseFee = getBaseFeeParams({
          baseFeeMode: BaseFeeMode.FeeMarketCapSchedulerExponential,
          feeMarketCapSchedulerParam: {
            startingFeeBps: 5000,
            endingFeeBps: 100,
            numberOfPeriod: 180,
            priceMultiple: 1000, // e.g. $20k → $20M market cap
            schedulerExpirationDuration: 2592000, // 30 days
          },
        });

        const poolFees: PoolFeesParams = {
          baseFee,
          compoundingFeeBps,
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
            collectFeeMode,
          });

        const params: any = {
          payer: payer.publicKey,
          creator: creator.publicKey,
          positionNft: positionNft.publicKey,
          config,
          poolCreatorAuthority: creator.publicKey,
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

        const { tx: transaction } =
          await ammInstance.createCustomPoolWithDynamicConfig(params);
        executeTransaction(svm, transaction, [payer, positionNft, creator]);
      });
    },
  );

  describe.each(poolModes)(
    "Token 2022 ($label)",
    ({ collectFeeMode, compoundingFeeBps }) => {
      let svm: LiteSVM;
      let payer: Keypair;
      let creator: Keypair;
      let tokenX: PublicKey;
      let tokenY: PublicKey;
      let ammInstance: CpAmm;
      let config: PublicKey;

      beforeEach(async () => {
        svm = initializeSVM();
        const root = createAndFundWallet(svm);
        const extensions = [ExtensionType.TransferFeeConfig];
        const prepareContext = setupTestContext(svm, root, true, extensions);

        creator = prepareContext.poolCreator;
        payer = prepareContext.payer;
        tokenX = prepareContext.tokenAMint;
        tokenY = prepareContext.tokenBMint;

        ammInstance = new CpAmm(createSvmConnection(svm));

        await createOperator(svm, ammInstance._program, {
          admin: LOCAL_ADMIN_KEYPAIR,
          whitelistAddress: LOCAL_ADMIN_KEYPAIR.publicKey,
          permission: encodePermissions([OperatorPermission.CreateConfigKey]),
        });

        config = await createDynamicConfig(
          svm,
          ammInstance._program,
          LOCAL_ADMIN_KEYPAIR,
          new BN(2),
          creator.publicKey,
        );
      });

      it("Initialize customizeable pool with spl token", async () => {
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

        const positionNft = Keypair.generate();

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

        const params: any = {
          payer: payer.publicKey,
          creator: creator.publicKey,
          positionNft: positionNft.publicKey,
          config,
          poolCreatorAuthority: creator.publicKey,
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

        const { tx: transaction } =
          await ammInstance.createCustomPoolWithDynamicConfig(params);
        executeTransaction(svm, transaction, [payer, positionNft, creator]);
      });
    },
  );
});
