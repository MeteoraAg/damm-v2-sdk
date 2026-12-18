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
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  CreatePositionParams,
  getBaseFeeParams,
  InitializeCustomizeablePoolParams,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
} from "../src";
import {
  createAndFundWallet,
  createSvmRpc,
  DECIMALS,
  FEE_BASIS_POINT,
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

describe("Create position", () => {
  describe.each(poolModes)(
    "SPL token ($label)",
    ({ collectFeeMode, compoundingFeeBps }) => {
      let svm: LiteSVM;
      let user: KeyPairSigner;
      let payer: KeyPairSigner;
      let creator: KeyPairSigner;
      let tokenX: Address;
      let tokenY: Address;
      let ammInstance: CpAmm;
      let params: InitializeCustomizeablePoolParams;

      beforeEach(async () => {
        svm = initializeSVM();
        const root = await createAndFundWallet(svm);

        const prepareContext = await setupTestContext(svm, root, false);
        payer = prepareContext.payer;
        creator = prepareContext.poolCreator;
        user = prepareContext.user;
        tokenX = prepareContext.tokenAMint;
        tokenY = prepareContext.tokenBMint;
        ammInstance = new CpAmm(createSvmRpc(svm));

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
        const positionNft = await generateKeyPairSigner();
        params = {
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
      });

      it("User create a position", async () => {
        const positionNft = await generateKeyPairSigner();
        params.positionNft = positionNft;
        const { instructions, pool } =
          await ammInstance.createCustomPool(params);

        await sendTransaction(svm, instructions, payer);

        // create position
        const userPositionNft = await generateKeyPairSigner();

        const createPositionParams: CreatePositionParams = {
          owner: user.address,
          payer: user,
          pool,
          positionNft: userPositionNft,
        };
        const createPositionTx =
          await ammInstance.createPosition(createPositionParams);
        await sendTransaction(svm, createPositionTx.instructions, user);
      });
    },
  );

  describe.each(poolModes)(
    "Token 2022 ($label)",
    ({ collectFeeMode, compoundingFeeBps }) => {
      let svm: LiteSVM;
      let payer: KeyPairSigner;
      let user: KeyPairSigner;
      let creator: KeyPairSigner;
      let tokenX: Address;
      let tokenY: Address;
      let ammInstance: CpAmm;
      let params: InitializeCustomizeablePoolParams;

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
        user = prepareContext.user;
        payer = prepareContext.payer;
        creator = prepareContext.poolCreator;
        tokenX = prepareContext.tokenAMint;
        tokenY = prepareContext.tokenBMint;

        ammInstance = new CpAmm(createSvmRpc(svm));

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
        const positionNft = await generateKeyPairSigner();
        params = {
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
      });

      it("User create a position", async () => {
        const positionNft = await generateKeyPairSigner();
        params.positionNft = positionNft;
        const { instructions, pool } =
          await ammInstance.createCustomPool(params);
        await sendTransaction(svm, instructions, payer);

        // create position
        const userPositionNft = await generateKeyPairSigner();

        const createPositionParams: CreatePositionParams = {
          owner: user.address,
          payer: user,
          pool,
          positionNft: userPositionNft,
        };
        const createPositionTx =
          await ammInstance.createPosition(createPositionParams);
        await sendTransaction(svm, createPositionTx.instructions, user);
      });
    },
  );
});
