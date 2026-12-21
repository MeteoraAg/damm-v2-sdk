import {
  generateKeyPairSigner,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";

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
  createOperator,
  createSvmRpc,
  DECIMALS,
  encodePermissions,
  initializeSVM,
  LOCAL_ADMIN_KEYPAIR,
  OperatorPermission,
  sendTransaction,
  setupTestContext,
} from "./helpers";

describe("Operator reward", () => {
  let svm: LiteSVM;
  let payer: KeyPairSigner;
  let creator: KeyPairSigner;
  let operator: KeyPairSigner;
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
    operator = await createAndFundWallet(svm);

    await createOperator(svm, {
      admin: LOCAL_ADMIN_KEYPAIR,
      whitelistAddress: operator.address,
      permission: encodePermissions([
        OperatorPermission.InitializeReward,
        OperatorPermission.UpdateRewardDuration,
        OperatorPermission.UpdateRewardFunder,
      ]),
    });
  });

  it("Operator initializes and updates reward index 1", async () => {
    const { pool } = await createPool(
      svm,
      ammInstance,
      payer,
      creator,
      tokenAMint,
      tokenBMint,
    );
    const rewardIndex = 1;

    const initializeReward = await ammInstance.initializeReward({
      rewardDuration: BigInt(24 * 60 * 60),
      rewardIndex,
      rewardMint,
      pool,
      funder: payer.address,
      payer,
      creator: operator,
      rewardMintProgram: TOKEN_PROGRAM_ADDRESS,
    });
    await sendTransaction(svm, initializeReward.instructions, payer);

    const newDuration = BigInt(2 * 24 * 60 * 60);
    const updateRewardDuration = await ammInstance.updateRewardDuration({
      pool,
      signer: operator,
      rewardIndex,
      newDuration,
    });
    await sendTransaction(svm, updateRewardDuration.instructions, operator);

    const updateRewardFunder = await ammInstance.updateRewardFunder({
      pool,
      signer: operator,
      rewardIndex,
      newFunder: operator.address,
    });
    await sendTransaction(svm, updateRewardFunder.instructions, operator);

    const poolState = await ammInstance.fetchPoolState(pool);
    expect(poolState.rewardInfos[rewardIndex].rewardDuration).toBe(newDuration);
    expect(poolState.rewardInfos[rewardIndex].funder).toBe(operator.address);
  });
});

async function createPool(
  svm: LiteSVM,
  ammInstance: CpAmm,
  payer: KeyPairSigner,
  creator: KeyPairSigner,
  tokenAMint: Address,
  tokenBMint: Address,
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
    compoundingFeeBps: 0,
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
      collectFeeMode: CollectFeeMode.BothToken,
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
    collectFeeMode: CollectFeeMode.BothToken,
    activationPoint: null,
    tokenAProgram: TOKEN_PROGRAM_ADDRESS,
    tokenBProgram: TOKEN_PROGRAM_ADDRESS,
  };

  const { instructions, pool, position } =
    await ammInstance.createCustomPool(params);

  await sendTransaction(svm, instructions, payer);

  return { pool, position };
}
