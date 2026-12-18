import type { Address, KeyPairSigner } from "@solana/kit";
import {
  findAssociatedTokenPda,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CollectFeeMode,
  CpAmm,
  DEAD_LIQUIDITY,
  derivePositionNftAccount,
  getTokenProgram,
} from "../src";
import {
  advanceTimeBy,
  createAndFundWallet,
  createPool,
  createSvmRpc,
  expectProgramError,
  getBalance,
  getPool,
  initializeSVM,
  sendTransaction,
  setupTestContext,
} from "./helpers";

const REWARD_INDEX = 0;
const REWARD_DURATION = 24 * 60 * 60; // 1 day
const REWARD_AMOUNT = BigInt(REWARD_DURATION * 1000);

describe("Dead liquidity reward (compounding fee mode)", () => {
  let svm: LiteSVM;
  let payer: KeyPairSigner;
  let creator: KeyPairSigner;
  let funder: KeyPairSigner;
  let tokenAMint: Address;
  let tokenBMint: Address;
  let rewardMint: Address;
  let ammInstance: CpAmm;

  beforeEach(async () => {
    svm = initializeSVM();
    const root = await createAndFundWallet(svm);
    const prepareContext = await setupTestContext(svm, root, false);

    payer = prepareContext.payer;
    creator = prepareContext.poolCreator;
    funder = prepareContext.funder;
    tokenAMint = prepareContext.tokenAMint;
    tokenBMint = prepareContext.tokenBMint;
    rewardMint = prepareContext.rewardMint;

    ammInstance = new CpAmm(createSvmRpc(svm));
  });

  const funderRewardAta = async () =>
    (
      await findAssociatedTokenPda({
        mint: rewardMint,
        owner: funder.address,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      })
    )[0];

  async function setupFundedRewardPool(
    collectFeeMode: CollectFeeMode,
  ): Promise<{
    pool: Address;
    position: Address;
    positionNft: Address;
  }> {
    const { pool, position, positionNft } = await createPool(
      svm,
      ammInstance,
      payer,
      creator,
      tokenAMint,
      tokenBMint,
      collectFeeMode,
    );

    const initRewardTx = await ammInstance.initializeReward({
      rewardIndex: REWARD_INDEX,
      rewardDuration: BigInt(REWARD_DURATION),
      rewardMint,
      pool,
      funder: funder.address,
      payer,
      creator,
      rewardMintProgram: TOKEN_PROGRAM_ADDRESS,
    });
    await sendTransaction(svm, initRewardTx.instructions, payer);

    const rewardVault = getPool(svm, pool).rewardInfos[REWARD_INDEX].vault;

    const fundRewardTx = await ammInstance.fundReward({
      rewardIndex: REWARD_INDEX,
      funder,
      pool,
      carryForward: true,
      amount: REWARD_AMOUNT,
      rewardMint,
      rewardVault,
      rewardMintProgram: TOKEN_PROGRAM_ADDRESS,
    });
    await sendTransaction(svm, fundRewardTx.instructions, funder);

    return { pool, position, positionNft };
  }

  async function removeAllLiquidity(
    pool: Address,
    position: Address,
    positionNft: Address,
  ) {
    const poolState = getPool(svm, pool);
    const tx = await ammInstance.removeAllLiquidity({
      owner: creator,
      pool,
      position,
      positionNftAccount: await derivePositionNftAccount(positionNft),
      tokenAAmountThreshold: 0n,
      tokenBAmountThreshold: 0n,
      tokenAMint: poolState.tokenAMint,
      tokenBMint: poolState.tokenBMint,
      tokenAVault: poolState.tokenAVault,
      tokenBVault: poolState.tokenBVault,
      tokenAProgram: getTokenProgram(poolState.tokenAFlag),
      tokenBProgram: getTokenProgram(poolState.tokenBFlag),
      vestings: [],
      currentPoint: 0n,
    });
    await sendTransaction(svm, tx.instructions, creator);
  }

  it("funder recovers the dead-liquidity reward after the last LP exits", async () => {
    const { pool, position, positionNft } = await setupFundedRewardPool(
      CollectFeeMode.Compounding,
    );

    await removeAllLiquidity(pool, position, positionNft);

    // only the permanent dead liquidity remains in the pool
    const afterExit = getPool(svm, pool);
    expect(afterExit.liquidity).toBe(DEAD_LIQUIDITY);

    // warp past the reward campaign so everything has accrued
    advanceTimeBy(svm, REWARD_DURATION + 1);

    const rewardVault = afterExit.rewardInfos[REWARD_INDEX].vault;
    const funderBefore = getBalance(svm, await funderRewardAta());

    const withdrawTx = await ammInstance.withdrawDeadLiquidityReward({
      rewardIndex: REWARD_INDEX,
      pool,
      funder,
    });
    await sendTransaction(svm, withdrawTx.instructions, funder);

    const recovered = getBalance(svm, await funderRewardAta()) - funderBefore;
    const vaultResidual = getBalance(svm, rewardVault);

    expect(recovered).toBeGreaterThan(0n);
    expect(vaultResidual).toBe(0n);
  });

  it("funder can withdraw dead-liquidity reward mid-campaign and the checkpoint advances", async () => {
    const { pool } = await setupFundedRewardPool(CollectFeeMode.Compounding);

    advanceTimeBy(svm, REWARD_DURATION / 2);

    const funderBefore = getBalance(svm, await funderRewardAta());
    const withdrawTx = await ammInstance.withdrawDeadLiquidityReward({
      rewardIndex: REWARD_INDEX,
      pool,
      funder,
    });
    await sendTransaction(svm, withdrawTx.instructions, funder);

    const funderAfter = getBalance(svm, await funderRewardAta());
    expect(funderAfter).toBeGreaterThan(funderBefore);

    const checkpoint = getPool(svm, pool).rewardInfos[REWARD_INDEX]
      .deadLiquidityRewardCheckpoint;
    expect(checkpoint).toBeGreaterThan(0n);
  });

  it("withdrawDeadLiquidityReward fails on a non-compounding pool", async () => {
    const { pool } = await setupFundedRewardPool(CollectFeeMode.BothToken);

    advanceTimeBy(svm, REWARD_DURATION + 1);

    // InvalidCollectFeeMode = 6017 = 0x1781
    await expectProgramError(async () => {
      const tx = await ammInstance.withdrawDeadLiquidityReward({
        rewardIndex: REWARD_INDEX,
        pool,
        funder,
      });
      await sendTransaction(svm, tx.instructions, funder);
    }, "0x1781");
  });
});
