import {
  generateKeyPairSigner,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, it } from "vitest";
import {
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  derivePositionNftAccount,
  getBaseFeeParams,
  getTokenProgram,
  InitializeCustomizeablePoolParams,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  NATIVE_MINT,
  PoolFeesParams,
  PoolState,
} from "../src";
import {
  createAndFundWallet,
  createNativeMint,
  createSvmRpc,
  DECIMALS,
  getPool,
  initializeSVM,
  LAMPORTS_PER_SOL,
  sendTransaction,
  setupTestContext,
  transferSol,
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
  "Claim Fee ($label)",
  ({ collectFeeMode, compoundingFeeBps }) => {
    let svm: LiteSVM;
    let payer: KeyPairSigner;
    let tokenX: Address;
    let tokenY: Address;
    let ammInstance: CpAmm;
    let poolAddress: Address;
    let positionAddress: Address;
    let positionNftMint: Address;
    let tempWSolAccountKP: KeyPairSigner;
    let recipientKP: KeyPairSigner;
    let poolState: PoolState;

    beforeEach(async () => {
      svm = initializeSVM();
      createNativeMint(svm);
      const root = await createAndFundWallet(svm);
      const prepareContext = await setupTestContext(svm, root, false);
      tempWSolAccountKP = await generateKeyPairSigner();
      recipientKP = await generateKeyPairSigner();
      await transferSol(svm, root, tempWSolAccountKP.address, LAMPORTS_PER_SOL);

      await transferSol(svm, root, recipientKP.address, LAMPORTS_PER_SOL);

      payer = prepareContext.payer;
      tokenX = prepareContext.tokenAMint;
      tokenY = NATIVE_MINT;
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

      const positionNft = await generateKeyPairSigner();

      const tokenAAmount = BigInt(1_000_000 * 10 ** DECIMALS);
      const tokenBAmount = BigInt(100 * 10 ** DECIMALS);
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
        activationType: 1, // 0 slot, 1 timestamp
        collectFeeMode,
        activationPoint: null,
        tokenAProgram: TOKEN_PROGRAM_ADDRESS,
        tokenBProgram: TOKEN_PROGRAM_ADDRESS,
      };

      const { instructions, pool, position } =
        await ammInstance.createCustomPool(params);
      poolAddress = pool;
      positionAddress = position;
      positionNftMint = positionNft.address;

      await sendTransaction(svm, instructions, payer);

      poolState = getPool(svm, poolAddress);
    });

    it("Claim position fee to owner", async () => {
      // swap A -> B
      const swapAtoBTx = await ammInstance.swap({
        payer,
        pool: poolAddress,
        inputTokenMint: poolState.tokenAMint,
        outputTokenMint: poolState.tokenBMint,
        amountIn: BigInt(100_000 * 10 ** DECIMALS),
        minimumAmountOut: 0n,
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
        referralTokenAccount: null,
      });
      await sendTransaction(svm, swapAtoBTx.instructions, payer);

      // claim position fee
      const claimFeeTx = await ammInstance.claimPositionFee({
        owner: payer,
        pool: poolAddress,
        position: positionAddress,
        positionNftAccount: await derivePositionNftAccount(positionNftMint),
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
      });
      await sendTransaction(svm, claimFeeTx.instructions, payer);
    });

    it("Claim position fee to receiver", async () => {
      // swap A -> B
      const swapAtoBTx = await ammInstance.swap({
        payer,
        pool: poolAddress,
        inputTokenMint: poolState.tokenAMint,
        outputTokenMint: poolState.tokenBMint,
        amountIn: BigInt(100_000 * 10 ** DECIMALS),
        minimumAmountOut: 0n,
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
        referralTokenAccount: null,
      });
      await sendTransaction(svm, swapAtoBTx.instructions, payer);

      // claim position fee
      const claimFeeReceiverTx = await ammInstance.claimPositionFee({
        tempWSolAccount: tempWSolAccountKP,
        receiver: recipientKP.address,
        feePayer: payer,
        owner: payer,
        pool: poolAddress,
        position: positionAddress,
        positionNftAccount: await derivePositionNftAccount(positionNftMint),
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
      });
      await sendTransaction(svm, claimFeeReceiverTx.instructions, payer);
    });

    it("Claim position fee to owner with a temporary wSOL account", async () => {
      // swap A -> B
      const swapAtoBTx = await ammInstance.swap({
        payer,
        pool: poolAddress,
        inputTokenMint: poolState.tokenAMint,
        outputTokenMint: poolState.tokenBMint,
        amountIn: BigInt(100_000 * 10 ** DECIMALS),
        minimumAmountOut: 0n,
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
        referralTokenAccount: null,
      });
      await sendTransaction(svm, swapAtoBTx.instructions, payer);

      // claim position fee
      const claimFeeTx = await ammInstance.claimPositionFee({
        tempWSolAccount: tempWSolAccountKP,
        owner: payer,
        pool: poolAddress,
        position: positionAddress,
        positionNftAccount: await derivePositionNftAccount(positionNftMint),
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
      });
      await sendTransaction(svm, claimFeeTx.instructions, payer);
    });
  },
);
