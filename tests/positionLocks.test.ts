import {
  generateKeyPairSigner,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CpAmm,
  derivePositionAddress,
  derivePositionNftAccount,
  U64_MAX,
  type VestingState,
} from "../src";
import {
  advanceTimeBy,
  createAndFundWallet,
  createPool,
  createSvmRpc,
  getPool,
  getPosition,
  initializeSVM,
  sendTransaction,
  setupTestContext,
} from "./helpers";

const NUMBER_OF_PERIOD = 10;
const PERIOD_FREQUENCY = 60n;

describe("Position locks", () => {
  let svm: LiteSVM;
  let creator: KeyPairSigner;
  let ammInstance: CpAmm;
  let pool: Address;
  let position: Address;
  let positionNftAccount: Address;

  beforeEach(async () => {
    svm = initializeSVM();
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

  /** Locks half of the position from now on, in its inner vesting or in a vesting account. */
  async function lockHalf(vestingAccount?: KeyPairSigner) {
    const liquidityPerPeriod =
      getPosition(svm, position).unlockedLiquidity /
      2n /
      BigInt(NUMBER_OF_PERIOD);
    const { instructions } = await ammInstance.lockPosition({
      owner: creator,
      payer: creator,
      pool,
      position,
      positionNftAccount,
      cliffPoint: null,
      periodFrequency: PERIOD_FREQUENCY,
      cliffUnlockLiquidity: 0n,
      liquidityPerPeriod,
      numberOfPeriod: NUMBER_OF_PERIOD,
      ...(vestingAccount
        ? { vestingAccount, innerPosition: false }
        : { innerPosition: true }),
    });
    await sendTransaction(svm, instructions, creator);
  }

  const closePosition = async (
    vestings: { account: Address; vestingState: VestingState }[] = [],
  ) =>
    ammInstance.removeAllLiquidityAndClosePosition({
      owner: creator,
      position,
      positionNftAccount,
      positionState: getPosition(svm, position),
      poolState: getPool(svm, pool),
      tokenAAmountThreshold: 0n,
      tokenBAmountThreshold: 0n,
      vestings,
      currentPoint: now(),
    });

  it("a permanently locked position without vesting accounts cannot be unlocked", async () => {
    const { instructions } = await ammInstance.permanentLockPosition({
      owner: creator,
      position,
      positionNftAccount,
      pool,
      unlockedLiquidity: getPosition(svm, position).unlockedLiquidity / 2n,
    });
    await sendTransaction(svm, instructions, creator);

    expect(
      ammInstance.canUnlockPosition(getPosition(svm, position), [], now()),
    ).toEqual({ canUnlock: false, reason: "Position is permanently locked" });
    await expect(closePosition()).rejects.toThrow(
      "Cannot remove liquidity: Position is permanently locked",
    );
  });

  it("an inner vesting holds the position until its last period", async () => {
    await lockHalf();

    advanceTimeBy(svm, Number(PERIOD_FREQUENCY) * (NUMBER_OF_PERIOD - 1));
    expect(
      ammInstance.canUnlockPosition(getPosition(svm, position), [], now()),
    ).toEqual({
      canUnlock: false,
      reason: "Position has incomplete vesting schedule",
    });
    await expect(closePosition()).rejects.toThrow(
      "Cannot remove liquidity: Position has incomplete vesting schedule",
    );

    advanceTimeBy(svm, Number(PERIOD_FREQUENCY));
    expect(
      ammInstance.canUnlockPosition(getPosition(svm, position), [], now()),
    ).toEqual({ canUnlock: true });
    await sendTransaction(svm, (await closePosition()).instructions, creator);
    expect(svm.getAccount(position).exists).toBe(false);
  });

  it("a vesting account that is left out holds the position", async () => {
    await lockHalf(await generateKeyPairSigner());
    advanceTimeBy(svm, Number(PERIOD_FREQUENCY) * NUMBER_OF_PERIOD);

    await expect(closePosition()).rejects.toThrow(
      "Cannot remove liquidity: Position has incomplete vesting schedule",
    );

    const [{ publicKey, account }] =
      await ammInstance.getAllVestingsByPosition(position);
    const { instructions } = await closePosition([
      { account: publicKey, vestingState: account },
    ]);
    await sendTransaction(svm, instructions, creator);
    expect(svm.getAccount(position).exists).toBe(false);
  });

  it("mergePosition moves the liquidity a finished inner vesting releases", async () => {
    await lockHalf();
    advanceTimeBy(svm, Number(PERIOD_FREQUENCY) * NUMBER_OF_PERIOD);

    const targetNft = await generateKeyPairSigner();
    const target = await derivePositionAddress(targetNft.address);
    const createPositionTx = await ammInstance.createPosition({
      owner: creator.address,
      payer: creator,
      pool,
      positionNft: targetNft,
    });
    await sendTransaction(svm, createPositionTx.instructions, creator);

    const { unlockedLiquidity, vestedLiquidity } = getPosition(svm, position);
    const { instructions } = await ammInstance.mergePosition({
      owner: creator,
      positionA: target,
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

    const merged = getPosition(svm, target).unlockedLiquidity;
    const released = unlockedLiquidity + vestedLiquidity;
    expect(merged).toBeLessThanOrEqual(released);
    // The withdrawal rounds the token amounts down.
    expect(merged).toBeGreaterThan((released * 999_999n) / 1_000_000n);
  });
});
