import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { NATIVE_MINT, TOKEN_PROGRAM_ID } from "@solana/spl-token";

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
  PoolFeesParams,
  PoolState,
} from "../src";
import {
  createAndFundWallet,
  createSvmConnection,
  DECIMALS,
  executeTransaction,
  getPool,
  initializeSVM,
  LiteSVM,
  setupTestContext,
  transferSol,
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

describe.each(poolModes)(
  "Claim Fee ($label)",
  ({ collectFeeMode, compoundingFeeBps }) => {
    let svm: LiteSVM;
    let payer: Keypair;
    let tokenX: PublicKey;
    let tokenY: PublicKey;
    let ammInstance: CpAmm;
    let poolAddress: PublicKey;
    let positionAddress: PublicKey;
    let positionNftMint: PublicKey;
    let tempWSolAccountKP: Keypair;
    let recipientKP: Keypair;
    let poolState: PoolState;

    beforeEach(async () => {
      svm = initializeSVM();
      const root = createAndFundWallet(svm);
      const prepareContext = setupTestContext(svm, root, false);
      tempWSolAccountKP = Keypair.generate();
      recipientKP = Keypair.generate();
      transferSol(
        svm,
        root,
        tempWSolAccountKP.publicKey,
        new BN(LAMPORTS_PER_SOL),
      );

      transferSol(svm, root, recipientKP.publicKey, new BN(LAMPORTS_PER_SOL));

      payer = prepareContext.payer;
      tokenX = prepareContext.tokenAMint;
      tokenY = NATIVE_MINT;
      ammInstance = new CpAmm(createSvmConnection(svm));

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

      const tokenAAmount = new BN(1_000_000 * 10 ** DECIMALS);
      const tokenBAmount = new BN(100 * 10 ** DECIMALS);
      const { liquidityDelta: initPoolLiquidityDelta, initSqrtPrice } =
        ammInstance.preparePoolCreationParams({
          tokenAAmount,
          tokenBAmount,
          minSqrtPrice: MIN_SQRT_PRICE,
          maxSqrtPrice: MAX_SQRT_PRICE,
          collectFeeMode,
        });

      const params: InitializeCustomizeablePoolParams = {
        payer: payer.publicKey,
        creator: payer.publicKey,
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
        activationType: 1, // 0 slot, 1 timestamp
        collectFeeMode,
        activationPoint: null,
        tokenAProgram: TOKEN_PROGRAM_ID,
        tokenBProgram: TOKEN_PROGRAM_ID,
      };

      const {
        tx: transaction,
        pool,
        position,
      } = await ammInstance.createCustomPool(params);
      poolAddress = pool;
      positionAddress = position;
      positionNftMint = positionNft.publicKey;

      executeTransaction(svm, transaction, [payer, positionNft]);

      poolState = getPool(svm, ammInstance._program, poolAddress);
    });

    it("Claim position fee to owner", async () => {
      // swap A -> B
      const swapAtoBTx = await ammInstance.swap({
        payer: payer.publicKey,
        pool: poolAddress,
        inputTokenMint: poolState.tokenAMint,
        outputTokenMint: poolState.tokenBMint,
        amountIn: new BN(100_000 * 10 ** DECIMALS),
        minimumAmountOut: new BN(0),
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
        referralTokenAccount: null,
      });
      executeTransaction(svm, swapAtoBTx, [payer]);

      // claim position fee
      const claimFeeTx = await ammInstance.claimPositionFee({
        receiver: null,
        tempWSolAccount: null,
        owner: payer.publicKey,
        pool: poolAddress,
        position: positionAddress,
        positionNftAccount: derivePositionNftAccount(positionNftMint),
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
      });
      executeTransaction(svm, claimFeeTx, [payer]);
    });

    it("Claim position fee to receiver", async () => {
      // swap A -> B
      const swapAtoBTx = await ammInstance.swap({
        payer: payer.publicKey,
        pool: poolAddress,
        inputTokenMint: poolState.tokenAMint,
        outputTokenMint: poolState.tokenBMint,
        amountIn: new BN(100_000 * 10 ** DECIMALS),
        minimumAmountOut: new BN(0),
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
        referralTokenAccount: null,
      });
      executeTransaction(svm, swapAtoBTx, [payer]);

      // claim position fee
      const claimFeeReceiverTx = await ammInstance.claimPositionFee({
        tempWSolAccount: tempWSolAccountKP.publicKey,
        receiver: recipientKP.publicKey,
        feePayer: payer.publicKey,
        owner: payer.publicKey,
        pool: poolAddress,
        position: positionAddress,
        positionNftAccount: derivePositionNftAccount(positionNftMint),
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
      });
      executeTransaction(svm, claimFeeReceiverTx, [payer, tempWSolAccountKP]);
    });
  },
);
