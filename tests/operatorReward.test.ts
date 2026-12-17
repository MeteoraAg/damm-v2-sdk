import { Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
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
  createSvmConnection,
  DECIMALS,
  encodePermissions,
  executeTransaction,
  initializeSVM,
  LiteSVM,
  LOCAL_ADMIN_KEYPAIR,
  OperatorPermission,
  sendTransaction,
  setupTestContext,
} from "./helpers";

describe("Operator reward", () => {
  let svm: LiteSVM;
  let payer: Keypair;
  let creator: Keypair;
  let operator: Keypair;
  let tokenAMint: PublicKey;
  let tokenBMint: PublicKey;
  let rewardMint: PublicKey;
  let ammInstance: CpAmm;

  beforeEach(async () => {
    svm = initializeSVM();
    const root = createAndFundWallet(svm);
    const prepareContext = setupTestContext(svm, root, false);

    creator = prepareContext.poolCreator;
    payer = prepareContext.payer;
    tokenAMint = prepareContext.tokenAMint;
    tokenBMint = prepareContext.tokenBMint;
    rewardMint = prepareContext.rewardMint;
    ammInstance = new CpAmm(createSvmConnection(svm));
    operator = createAndFundWallet(svm);

    await createOperator(svm, ammInstance._program, {
      admin: LOCAL_ADMIN_KEYPAIR,
      whitelistAddress: operator.publicKey,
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
      rewardDuration: new BN(24 * 60 * 60),
      rewardIndex,
      rewardMint,
      pool,
      funder: payer.publicKey,
      payer: payer.publicKey,
      creator: operator.publicKey,
      rewardMintProgram: TOKEN_PROGRAM_ID,
    });
    sendTransaction(svm, initializeReward, [payer, operator]);

    const newDuration = new BN(2 * 24 * 60 * 60);
    const updateRewardDuration = await ammInstance.updateRewardDuration({
      pool,
      signer: operator.publicKey,
      rewardIndex,
      newDuration,
    });
    sendTransaction(svm, updateRewardDuration, [operator]);

    const updateRewardFunder = await ammInstance.updateRewardFunder({
      pool,
      signer: operator.publicKey,
      rewardIndex,
      newFunder: operator.publicKey,
    });
    sendTransaction(svm, updateRewardFunder, [operator]);

    const poolState = await ammInstance.fetchPoolState(pool);
    expect(
      poolState.rewardInfos[rewardIndex].rewardDuration.eq(newDuration),
    ).toBe(true);
    expect(poolState.rewardInfos[rewardIndex].funder).toEqual(
      operator.publicKey,
    );
  });
});

async function createPool(
  svm: LiteSVM,
  ammInstance: CpAmm,
  payer: Keypair,
  creator: Keypair,
  tokenAMint: PublicKey,
  tokenBMint: PublicKey,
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
    compoundingFeeBps: 0,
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
      collectFeeMode: CollectFeeMode.BothToken,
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
    collectFeeMode: CollectFeeMode.BothToken,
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
