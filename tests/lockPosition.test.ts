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
  AddLiquidityParams,
  BaseFeeMode,
  CollectFeeMode,
  CP_AMM_PROGRAM_ADDRESS,
  CpAmm,
  deriveEventAuthority,
  derivePositionNftAccount,
  getBaseFeeParams,
  getLockInnerPositionInstruction,
  getTokenProgram,
  InitializeCustomizeablePoolParams,
  InvalidVestingInfoError,
  LockPositionParams,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
  U64_MAX,
} from "../src";
import {
  createAndFundWallet,
  createPool,
  createSvmRpc,
  DECIMALS,
  expectProgramError,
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

describe("Lock Postion", () => {
  describe.each(poolModes)(
    "Lock Position with SPL-Token ($label)",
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

      it("Lock Position", async () => {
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
        const addLiquidity = await ammInstance.addLiquidity(addLiquidityParams);
        await sendTransaction(svm, addLiquidity.instructions, creator);

        // lock position
        const liquidityToLock = positionState.unlockedLiquidity / 2n;
        const numberOfPeriod = 10;
        const periodFrequency = 1n;
        let cliffUnlockLiquidity = liquidityToLock / 2n;
        const liquidityPerPeriod =
          (liquidityToLock - cliffUnlockLiquidity) / BigInt(numberOfPeriod);

        const loss =
          liquidityToLock -
          (cliffUnlockLiquidity + liquidityPerPeriod * BigInt(numberOfPeriod));
        cliffUnlockLiquidity = cliffUnlockLiquidity + loss;

        const vestingAccount = await generateKeyPairSigner();
        const lockPositionParams: LockPositionParams = {
          owner: creator,
          payer: creator,
          vestingAccount,
          position,
          positionNftAccount: await derivePositionNftAccount(
            positionState.nftMint,
          ),
          pool,
          liquidityPerPeriod,
          cliffPoint: null,
          periodFrequency,
          cliffUnlockLiquidity,
          numberOfPeriod,
        };

        const lockPositionTx =
          await ammInstance.lockPosition(lockPositionParams);

        await sendTransaction(svm, lockPositionTx.instructions, creator);
      });
    },
  );

  describe.each(poolModes)(
    "Lock position with Token 2022 ($label)",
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

      it("Lock position", async () => {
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
        const addLiquidity = await ammInstance.addLiquidity(addLiquidityParams);
        await sendTransaction(svm, addLiquidity.instructions, creator);

        // lock position
        const liquidityToLock = positionState.unlockedLiquidity / 2n;
        const numberOfPeriod = 10;
        const periodFrequency = 1n;
        let cliffUnlockLiquidity = liquidityToLock / 2n;
        const liquidityPerPeriod =
          (liquidityToLock - cliffUnlockLiquidity) / BigInt(numberOfPeriod);

        const loss =
          liquidityToLock -
          (cliffUnlockLiquidity + liquidityPerPeriod * BigInt(numberOfPeriod));
        cliffUnlockLiquidity = cliffUnlockLiquidity + loss;

        const vestingAccount = await generateKeyPairSigner();
        const lockPositionParams: LockPositionParams = {
          owner: creator,
          payer: creator,
          vestingAccount,
          position,
          positionNftAccount: await derivePositionNftAccount(
            positionState.nftMint,
          ),
          pool,
          liquidityPerPeriod,
          cliffPoint: null,
          periodFrequency,
          cliffUnlockLiquidity,
          numberOfPeriod,
        };

        const lockPositionTx =
          await ammInstance.lockPosition(lockPositionParams);

        await sendTransaction(svm, lockPositionTx.instructions, creator);
      });
    },
  );

  it("refuses a schedule without a cliff point and without periods", async () => {
    const svm = initializeSVM();
    const root = await createAndFundWallet(svm);
    const { payer, poolCreator, tokenAMint, tokenBMint } =
      await setupTestContext(svm, root, false);
    const ammInstance = new CpAmm(createSvmRpc(svm));
    const { pool, position, positionNft } = await createPool(
      svm,
      ammInstance,
      payer,
      poolCreator,
      tokenAMint,
      tokenBMint,
    );
    const positionNftAccount = await derivePositionNftAccount(positionNft);
    const schedule = {
      cliffPoint: null,
      periodFrequency: 0n,
      cliffUnlockLiquidity: 1n,
      liquidityPerPeriod: 0n,
      numberOfPeriod: 0,
    };

    await expect(
      ammInstance.lockPosition({
        ...schedule,
        owner: poolCreator,
        payer: poolCreator,
        pool,
        position,
        positionNftAccount,
        innerPosition: true,
      }),
    ).rejects.toThrow(InvalidVestingInfoError);

    const instruction = getLockInnerPositionInstruction({
      pool,
      position,
      positionNftAccount,
      signer: poolCreator,
      eventAuthority: await deriveEventAuthority(),
      program: CP_AMM_PROGRAM_ADDRESS,
      params: schedule,
    });
    await expectProgramError(async () => {
      await sendTransaction(svm, [instruction], poolCreator);
    }, "0x1786");
  });
});
