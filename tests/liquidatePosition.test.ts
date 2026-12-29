import {
  generateKeyPairSigner,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CpAmm,
  derivePositionAddress,
  derivePositionNftAccount,
  NATIVE_MINT,
  U64_MAX,
} from "../src";
import {
  advanceTimeBy,
  createAndFundWallet,
  createNativeMint,
  createPool,
  createSvmRpc,
  getPool,
  getPosition,
  initializeSVM,
  sendTransaction,
  setupTestContext,
} from "./helpers";

const REWARD_DURATION = 24n * 60n * 60n;

describe("Close or merge a position", () => {
  let svm: LiteSVM;
  let creator: KeyPairSigner;
  let ammInstance: CpAmm;
  let pool: Address;
  let position: Address;
  let positionNftAccount: Address;

  beforeEach(async () => {
    svm = initializeSVM();
    createNativeMint(svm);
    const root = await createAndFundWallet(svm);
    const { payer, poolCreator, tokenAMint, tokenBMint } =
      await setupTestContext(svm, root, false);

    creator = poolCreator;
    ammInstance = new CpAmm(createSvmRpc(svm));
    const created = await createPool(
      svm,
      ammInstance,
      payer,
      creator,
      tokenAMint,
      tokenBMint,
    );
    pool = created.pool;
    position = created.position;
    positionNftAccount = await derivePositionNftAccount(created.positionNft);
  });

  const now = () => svm.getClock().unixTimestamp;

  async function closePosition() {
    const { instructions } =
      await ammInstance.removeAllLiquidityAndClosePosition({
        owner: creator,
        position,
        positionNftAccount,
        positionState: getPosition(svm, position),
        poolState: getPool(svm, pool),
        tokenAAmountThreshold: 0n,
        tokenBAmountThreshold: 0n,
        vestings: [],
        currentPoint: now(),
      });
    await sendTransaction(svm, instructions, creator);
  }

  async function mergePosition() {
    const targetNft = await generateKeyPairSigner();
    const createPositionTx = await ammInstance.createPosition({
      owner: creator.address,
      payer: creator,
      pool,
      positionNft: targetNft,
    });
    await sendTransaction(svm, createPositionTx.instructions, creator);

    const { instructions } = await ammInstance.mergePosition({
      owner: creator,
      positionA: await derivePositionAddress(targetNft.address),
      positionB: position,
      positionANftAccount: await derivePositionNftAccount(targetNft.address),
      positionBNftAccount: positionNftAccount,
      positionBState: getPosition(svm, position),
      poolState: getPool(svm, pool),
      tokenAAmountAddLiquidityThreshold: U64_MAX,
      tokenBAmountAddLiquidityThreshold: U64_MAX,
      tokenAAmountRemoveLiquidityThreshold: 0n,
      tokenBAmountRemoveLiquidityThreshold: 0n,
      positionBVestings: [],
      currentPoint: now(),
    });
    await sendTransaction(svm, instructions, creator);
  }

  async function removeAllLiquidity() {
    const { tokenAMint, tokenBMint, tokenAVault, tokenBVault } = getPool(
      svm,
      pool,
    );
    const { instructions } = await ammInstance.removeAllLiquidity({
      owner: creator,
      pool,
      position,
      positionNftAccount,
      tokenAAmountThreshold: 0n,
      tokenBAmountThreshold: 0n,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram: TOKEN_PROGRAM_ADDRESS,
      tokenBProgram: TOKEN_PROGRAM_ADDRESS,
      vestings: [],
      currentPoint: now(),
    });
    await sendTransaction(svm, instructions, creator);
  }

  async function claimWholeSolReward() {
    const fundTx = await ammInstance.initializeAndFundReward({
      rewardIndex: 0,
      rewardDuration: REWARD_DURATION,
      pool,
      creator,
      payer: creator,
      rewardMint: NATIVE_MINT,
      carryForward: false,
      amount: 1_000_000_000n,
      rewardMintProgram: TOKEN_PROGRAM_ADDRESS,
    });
    await sendTransaction(svm, fundTx.instructions, creator);
    advanceTimeBy(svm, Number(REWARD_DURATION));

    const claimTx = await ammInstance.claimReward({
      user: creator,
      position,
      positionNftAccount,
      poolState: getPool(svm, pool),
      positionState: getPosition(svm, position),
      rewardIndex: 0,
      isSkipReward: false,
    });
    await sendTransaction(svm, claimTx.instructions, creator);
  }

  it.each([
    ["removeAllLiquidityAndClosePosition", closePosition],
    ["mergePosition", mergePosition],
  ])("%s works without liquidity", async (_, liquidate) => {
    await removeAllLiquidity();
    await liquidate();
    expect(svm.getAccount(position).exists).toBe(false);
  });

  it.each([
    ["removeAllLiquidityAndClosePosition", closePosition],
    ["mergePosition", mergePosition],
  ])("%s works after the whole SOL reward is claimed", async (_, liquidate) => {
    await claimWholeSolReward();
    await liquidate();
    expect(svm.getAccount(position).exists).toBe(false);
  });
});
