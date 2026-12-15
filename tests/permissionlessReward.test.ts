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
  "Permissionless reward ($label)",
  ({ collectFeeMode, compoundingFeeBps }) => {
    let svm: LiteSVM;
    let payer: KeyPairSigner;
    let creator: KeyPairSigner;
    let tokenAMint: Address;
    let tokenBMint: Address;
    let rewardMint: Address;
    let ammInstance: CpAmm;

    beforeEach(async () => {
      svm = initializeSVM();
      const root = await createAndFundWallet(svm);
      const prepareContext = await setupTestContext(svm, root, false);

      creator = prepareContext.poolCreator;
      payer = prepareContext.payer;
      tokenAMint = prepareContext.tokenAMint;
      tokenBMint = prepareContext.tokenBMint;
      rewardMint = prepareContext.rewardMint;
      ammInstance = new CpAmm(createSvmRpc(svm));
    });

    it("Full flow ", async () => {
      const { pool } = await createPool(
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
      const rewardDuration = BigInt(24 * 60 * 60);
      await rewardFlow(
        svm,
        ammInstance,
        creator,
        payer,
        rewardMint,
        rewardIndex,
        payer.address,
        pool,
        rewardDuration,
      );
    });
  },
);

async function createPool(
  svm: LiteSVM,
  ammInstance: CpAmm,
  payer: KeyPairSigner,
  creator: KeyPairSigner,
  tokenAMint: Address,
  tokenBMint: Address,
  collectFeeMode: CollectFeeMode,
  compoundingFeeBps: number,
): Promise<{ pool: Address; position: Address }> {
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
    tokenAMint,
    tokenBMint,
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

  return { pool, position };
}

async function rewardFlow(
  svm: LiteSVM,
  ammInstance: CpAmm,
  creator: KeyPairSigner,
  payer: KeyPairSigner,
  rewardMint: Address,
  rewardIndex: number,
  funder: Address,
  pool: Address,
  rewardDuration: bigint,
) {
  const transaction = await ammInstance.initializeReward({
    rewardDuration,
    rewardIndex,
    rewardMint,
    pool,
    funder,
    payer,
    creator,
    rewardMintProgram: TOKEN_PROGRAM_ADDRESS,
  });

  await sendTransaction(svm, transaction.instructions, payer);

  // update reward duration
  const updateRewardDuration = await ammInstance.updateRewardDuration({
    pool,
    signer: creator,
    rewardIndex,
    newDuration: BigInt(2 * 24 * 60 * 60),
  });

  await sendTransaction(svm, updateRewardDuration.instructions, creator);

  // update reward funder
  const updateRewardFunder = await ammInstance.updateRewardFunder({
    pool,
    signer: creator,
    rewardIndex,
    newFunder: creator.address,
  });

  await sendTransaction(svm, updateRewardFunder.instructions, creator);
}
