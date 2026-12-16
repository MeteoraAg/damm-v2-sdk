import { Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";

import {
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  getBaseFeeParams,
  InitializeCustomizeablePoolParams,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
} from "../src";
import {
  createAndFundWallet,
  createSvmConnection,
  DECIMALS,
  executeTransaction,
  initializeSVM,
  LiteSVM,
  sendTransaction,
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

describe.each(poolModes)(
  "Permissionless reward ($label)",
  ({ collectFeeMode, compoundingFeeBps }) => {
    let svm: LiteSVM;
    let payer: Keypair;
    let creator: Keypair;
    let tokenAMint: PublicKey;
    let tokenBMint: PublicKey;
    let rewardMint: PublicKey;
    let ammInstance: CpAmm;

    beforeEach(() => {
      svm = initializeSVM();
      const root = createAndFundWallet(svm);
      const prepareContext = setupTestContext(svm, root, false);

      creator = prepareContext.poolCreator;
      payer = prepareContext.payer;
      tokenAMint = prepareContext.tokenAMint;
      tokenBMint = prepareContext.tokenBMint;
      rewardMint = prepareContext.rewardMint;
      ammInstance = new CpAmm(createSvmConnection(svm));
    });

    it("Full flow ", async () => {
      const { pool, position } = await createPool(
        svm,
        ammInstance,
        payer,
        creator,
        tokenAMint,
        tokenBMint,
        collectFeeMode,
        compoundingFeeBps,
      );
      const rewardIndex = 0;
      const rewardDuration = new BN(24 * 60 * 60);
      await rewardFlow(
        svm,
        ammInstance,
        creator,
        payer,
        rewardMint,
        rewardIndex,
        payer.publicKey,
        pool,
        rewardDuration,
      );
    });
  },
);

async function createPool(
  svm: LiteSVM,
  ammInstance: CpAmm,
  payer: Keypair,
  creator: Keypair,
  tokenAMint: PublicKey,
  tokenBMint: PublicKey,
  collectFeeMode: CollectFeeMode,
  compoundingFeeBps: number,
): Promise<{ pool: PublicKey; position: PublicKey }> {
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

  const params: InitializeCustomizeablePoolParams = {
    payer: payer.publicKey,
    creator: creator.publicKey,
    positionNft: positionNft.publicKey,
    tokenAMint,
    tokenBMint,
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
    tx: transaction,
    pool,
    position,
  } = await ammInstance.createCustomPool(params);
  executeTransaction(svm, transaction, [payer, positionNft]);

  return { pool, position };
}

async function rewardFlow(
  svm: LiteSVM,
  ammInstance: CpAmm,
  creator: Keypair,
  payer: Keypair,
  rewardMint: PublicKey,
  rewardIndex: number,
  funder: PublicKey,
  pool: PublicKey,
  rewardDuration: BN,
) {
  const transaction = await ammInstance.initializeReward({
    rewardDuration,
    rewardIndex,
    rewardMint,
    pool,
    funder,
    payer: payer.publicKey,
    creator: creator.publicKey,
    rewardMintProgram: TOKEN_PROGRAM_ID,
  });

  sendTransaction(svm, transaction, [payer, creator]);

  // update reward duration
  const updateRewardDuration = await ammInstance.updateRewardDuration({
    pool,
    signer: creator.publicKey,
    rewardIndex,
    newDuration: new BN(2 * 24 * 60 * 60),
  });

  sendTransaction(svm, updateRewardDuration, [creator]);

  // update reward funder
  const updateRewardFunder = await ammInstance.updateRewardFunder({
    pool,
    signer: creator.publicKey,
    rewardIndex,
    newFunder: creator.publicKey,
  });

  sendTransaction(svm, updateRewardFunder, [creator]);
}
