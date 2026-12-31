import type { Address, KeyPairSigner } from "@solana/kit";
import {
  findAssociatedTokenPda,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CpAmm,
  derivePositionNftAccount,
  deriveRewardVaultAddress,
  NATIVE_MINT,
} from "../src";
import {
  advanceTimeBy,
  createAndFundWallet,
  createNativeMint,
  createPool,
  createSvmRpc,
  getBalance,
  getPool,
  getPosition,
  initializeSVM,
  sendTransaction,
  setupTestContext,
} from "./helpers";

const REWARD_DURATION = 24n * 60n * 60n;
const AMOUNT = 1_000_000_000n;

describe("Rewards in native SOL", () => {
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

  async function initializeAndFundReward() {
    const { instructions } = await ammInstance.initializeAndFundReward({
      rewardIndex: 0,
      rewardDuration: REWARD_DURATION,
      pool,
      creator,
      payer: creator,
      rewardMint: NATIVE_MINT,
      carryForward: false,
      amount: AMOUNT,
      rewardMintProgram: TOKEN_PROGRAM_ADDRESS,
    });
    await sendTransaction(svm, instructions, creator);
  }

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
        currentPoint: svm.getClock().unixTimestamp,
      });
    await sendTransaction(svm, instructions, creator);
  }

  async function expectWrappedSolClosed() {
    const [wrappedSol] = await findAssociatedTokenPda({
      mint: NATIVE_MINT,
      owner: creator.address,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    expect(svm.getAccount(wrappedSol).exists).toBe(false);
  }

  it("initializeAndFundReward closes the funder's wrapped SOL account", async () => {
    await initializeAndFundReward();

    expect(getBalance(svm, await deriveRewardVaultAddress(pool, 0))).toBe(
      AMOUNT,
    );
    await expectWrappedSolClosed();
  });

  it("withdrawIneligibleReward returns the reward of a pool without liquidity", async () => {
    await closePosition();
    await initializeAndFundReward();
    advanceTimeBy(svm, Number(REWARD_DURATION) + 1);

    const before = svm.getBalance(creator.address)!;
    const { instructions } = await ammInstance.withdrawIneligibleReward({
      rewardIndex: 0,
      pool,
      funder: creator,
    });
    await sendTransaction(svm, instructions, creator);

    // The creator also pays the transaction fee.
    expect(svm.getBalance(creator.address)! - before).toBeGreaterThan(
      (AMOUNT * 99n) / 100n,
    );
    await expectWrappedSolClosed();
  });
});
