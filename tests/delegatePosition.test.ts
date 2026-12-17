import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import BN from "bn.js";
import {
  CpAmm,
  derivePositionAddress,
  derivePositionNftAccount,
  encodeDelegatePermissions,
  getTokenProgram,
  PositionDelegatePermission,
} from "../src";
import {
  advanceTimeBy,
  createAndFundWallet,
  createPool,
  createSvmConnection,
  createUsersAndFund,
  DECIMALS,
  executeTransaction,
  expectProgramError,
  getBalance,
  getPool,
  getPosition,
  getTokenAccount,
  initializeSVM,
  LiteSVM,
  mintTo,
  setupTestContext,
  U64_MAX,
} from "./helpers";
import { beforeEach, describe, expect, it } from "vitest";

const FULL_AMOUNT = new BN(1_000_000 * 10 ** DECIMALS);
const DELEGATE = new PublicKey("3mpTM845pEnwcwz9J79BphZAxv12xAsSgAe4QfBZosmz");

describe("Delegate Position", () => {
  let svm: LiteSVM;
  let payer: Keypair;
  let creator: Keypair;
  let user: Keypair;
  let funder: Keypair;
  let delegate: Keypair;
  let nonAuthorized: Keypair;
  let tokenAMint: PublicKey;
  let tokenBMint: PublicKey;
  let rewardMint: PublicKey;
  let ammInstance: CpAmm;
  let pool: PublicKey;

  const rewardIndex = 0;
  const rewardDuration = new BN(24 * 60 * 60);

  beforeEach(async () => {
    svm = initializeSVM();
    const root = createAndFundWallet(svm);
    const prepareContext = setupTestContext(svm, root, false);

    payer = prepareContext.payer;
    creator = prepareContext.poolCreator;
    user = prepareContext.user;
    funder = prepareContext.funder;
    tokenAMint = prepareContext.tokenAMint;
    tokenBMint = prepareContext.tokenBMint;
    rewardMint = prepareContext.rewardMint;

    delegate = createUsersAndFund(svm, root);
    nonAuthorized = createUsersAndFund(svm, root);

    // delegate needs its own token balances to add liquidity on behalf of the owner
    for (const mint of [tokenAMint, tokenBMint]) {
      mintTo(
        svm,
        root,
        mint,
        root,
        delegate.publicKey,
        BigInt(FULL_AMOUNT.toString()),
      );
    }

    ammInstance = new CpAmm(createSvmConnection(svm));

    ({ pool } = await createPool(
      svm,
      ammInstance,
      payer,
      creator,
      tokenAMint,
      tokenBMint,
    ));

    // initialize and fund a reward so delegate reward-claim flows can be tested
    const initRewardTx = await ammInstance.initializeReward({
      rewardIndex,
      rewardDuration,
      rewardMint,
      pool,
      funder: funder.publicKey,
      payer: payer.publicKey,
      creator: creator.publicKey,
      rewardMintProgram: TOKEN_PROGRAM_ID,
    });
    executeTransaction(svm, initRewardTx, [payer, creator]);

    const rewardVault = getPool(svm, ammInstance._program, pool).rewardInfos[
      rewardIndex
    ].vault;
    const fundRewardTx = await ammInstance.fundReward({
      rewardIndex,
      funder: funder.publicKey,
      pool,
      carryForward: true,
      amount: new BN(rewardDuration.toNumber() * 1000),
      rewardMint,
      rewardVault,
      rewardMintProgram: TOKEN_PROGRAM_ID,
    });
    executeTransaction(svm, fundRewardTx, [funder]);
  });

  async function createUserPosition(): Promise<{
    position: PublicKey;
    positionNft: PublicKey;
    positionNftAccount: PublicKey;
  }> {
    const positionNft = Keypair.generate();
    const tx = await ammInstance.createPosition({
      owner: user.publicKey,
      payer: user.publicKey,
      pool,
      positionNft: positionNft.publicKey,
    });
    executeTransaction(svm, tx, [user, positionNft]);

    return {
      position: derivePositionAddress(positionNft.publicKey),
      positionNft: positionNft.publicKey,
      positionNftAccount: derivePositionNftAccount(positionNft.publicKey),
    };
  }

  async function addLiquidity(owner: Keypair, position: PublicKey) {
    const poolState = getPool(svm, ammInstance._program, pool);
    const positionState = getPosition(svm, ammInstance._program, position);
    const { liquidityDelta } = ammInstance.getDepositQuote({
      inAmount: new BN(100 * 10 ** DECIMALS),
      isTokenA: true,
      sqrtPrice: poolState.sqrtPrice,
      minSqrtPrice: poolState.sqrtMinPrice,
      maxSqrtPrice: poolState.sqrtMaxPrice,
      collectFeeMode: poolState.collectFeeMode,
      tokenAAmount: poolState.tokenAAmount,
      tokenBAmount: poolState.tokenBAmount,
      liquidity: poolState.liquidity,
    });
    const tx = await ammInstance.addLiquidity({
      owner: owner.publicKey,
      pool,
      position,
      positionNftAccount: derivePositionNftAccount(positionState.nftMint),
      liquidityDelta,
      maxAmountTokenA: FULL_AMOUNT,
      maxAmountTokenB: FULL_AMOUNT,
      tokenAAmountThreshold: U64_MAX,
      tokenBAmountThreshold: U64_MAX,
      tokenAMint: poolState.tokenAMint,
      tokenBMint: poolState.tokenBMint,
      tokenAVault: poolState.tokenAVault,
      tokenBVault: poolState.tokenBVault,
      tokenAProgram: getTokenProgram(poolState.tokenAFlag),
      tokenBProgram: getTokenProgram(poolState.tokenBFlag),
    });
    executeTransaction(svm, tx, [owner]);
  }

  function grantPermission(
    owner: Keypair,
    position: PublicKey,
    positionNftAccount: PublicKey,
    delegateKey: PublicKey,
    permissions: PositionDelegatePermission[],
  ) {
    return ammInstance.updateDelegatePermission({
      owner: owner.publicKey,
      position,
      positionNftAccount,
      delegate: delegateKey,
      permission: encodeDelegatePermissions(permissions),
    });
  }

  it("updateDelegatePermission grants permission and approves the delegate", async () => {
    const { position, positionNft, positionNftAccount } =
      await createUserPosition();

    const permissions = [
      PositionDelegatePermission.AddLiquidity,
      PositionDelegatePermission.RemoveLiquidity,
      PositionDelegatePermission.ClaimPositionFee,
      PositionDelegatePermission.ClaimReward,
      PositionDelegatePermission.LockPosition,
    ];
    const tx = await grantPermission(
      user,
      position,
      derivePositionNftAccount(positionNft),
      delegate.publicKey,
      permissions,
    );
    executeTransaction(svm, tx, [user]);

    const positionState = getPosition(svm, ammInstance._program, position);
    expect(positionState.delegatePermission).toBe(
      encodeDelegatePermissions(permissions),
    );

    const nftAccount = getTokenAccount(svm, positionNftAccount);
    expect(nftAccount.delegateOption).toBe(1);
    expect(nftAccount.delegate.toBase58()).toBe(delegate.publicKey.toBase58());
  });

  it("updateDelegatePermission uses the token account that holds the NFT", async () => {
    const { position, positionNft, positionNftAccount } =
      await createUserPosition();
    const destination = getAssociatedTokenAddressSync(
      positionNft,
      user.publicKey,
      false,
      TOKEN_2022_PROGRAM_ID,
    );
    const transferTx = new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(
        user.publicKey,
        destination,
        user.publicKey,
        positionNft,
        TOKEN_2022_PROGRAM_ID,
      ),
      createTransferCheckedInstruction(
        positionNftAccount,
        positionNft,
        destination,
        user.publicKey,
        1,
        0,
        [],
        TOKEN_2022_PROGRAM_ID,
      ),
    );
    executeTransaction(svm, transferTx, [user]);

    const tx = await grantPermission(
      user,
      position,
      destination,
      delegate.publicKey,
      [PositionDelegatePermission.ClaimPositionFee],
    );
    executeTransaction(svm, tx, [user]);

    const moved = getTokenAccount(svm, destination);
    expect(moved.amount.toString()).toBe("1");
    expect(moved.delegate.toBase58()).toBe(delegate.publicKey.toBase58());

    const pda = getTokenAccount(svm, positionNftAccount);
    expect(pda.amount.toString()).toBe("0");
  });

  it("delegate with AddLiquidity permission can add liquidity", async () => {
    const { position, positionNft } = await createUserPosition();

    const tx = await grantPermission(
      user,
      position,
      derivePositionNftAccount(positionNft),
      delegate.publicKey,
      [PositionDelegatePermission.AddLiquidity],
    );
    executeTransaction(svm, tx, [user]);

    const before = getPosition(svm, ammInstance._program, position);
    expect(before.unlockedLiquidity.isZero()).toBe(true);

    await addLiquidity(delegate, position);

    const after = getPosition(svm, ammInstance._program, position);
    expect(after.unlockedLiquidity.gt(before.unlockedLiquidity)).toBe(true);
  });

  it("delegate with RemoveLiquidity permission can remove liquidity", async () => {
    const { position, positionNft } = await createUserPosition();
    await addLiquidity(user, position);

    const tx = await grantPermission(
      user,
      position,
      derivePositionNftAccount(positionNft),
      delegate.publicKey,
      [PositionDelegatePermission.RemoveLiquidity],
    );
    executeTransaction(svm, tx, [user]);

    const before = getPosition(svm, ammInstance._program, position);
    expect(before.unlockedLiquidity.gtn(0)).toBe(true);

    const poolState = getPool(svm, ammInstance._program, pool);
    const removeTx = await ammInstance.removeLiquidity({
      owner: delegate.publicKey,
      pool,
      position,
      positionNftAccount: derivePositionNftAccount(before.nftMint),
      liquidityDelta: before.unlockedLiquidity.divn(2),
      tokenAAmountThreshold: new BN(0),
      tokenBAmountThreshold: new BN(0),
      tokenAMint: poolState.tokenAMint,
      tokenBMint: poolState.tokenBMint,
      tokenAVault: poolState.tokenAVault,
      tokenBVault: poolState.tokenBVault,
      tokenAProgram: getTokenProgram(poolState.tokenAFlag),
      tokenBProgram: getTokenProgram(poolState.tokenBFlag),
      vestings: [],
      currentPoint: new BN(0),
    });
    executeTransaction(svm, removeTx, [delegate]);

    const after = getPosition(svm, ammInstance._program, position);
    expect(after.unlockedLiquidity.lt(before.unlockedLiquidity)).toBe(true);
  });

  it("delegate with ClaimReward permission can claim reward", async () => {
    const { position, positionNft } = await createUserPosition();
    await addLiquidity(user, position);

    const tx = await grantPermission(
      user,
      position,
      derivePositionNftAccount(positionNft),
      delegate.publicKey,
      [PositionDelegatePermission.ClaimReward],
    );
    executeTransaction(svm, tx, [user]);

    advanceTimeBy(svm, 60 * 60);

    const poolState = getPool(svm, ammInstance._program, pool);
    const positionState = getPosition(svm, ammInstance._program, position);
    const delegateRewardAta = getAssociatedTokenAddressSync(
      rewardMint,
      delegate.publicKey,
      true,
      TOKEN_PROGRAM_ID,
    );
    const before = getBalance(svm, delegateRewardAta);

    const claimTx = await ammInstance.claimReward({
      user: delegate.publicKey,
      position,
      poolState,
      positionState,
      positionNftAccount: derivePositionNftAccount(positionState.nftMint),
      rewardIndex,
      isSkipReward: false,
    });
    executeTransaction(svm, claimTx, [delegate]);

    const after = getBalance(svm, delegateRewardAta);
    expect(after.gt(before)).toBe(true);
  });

  it("delegate with LockPosition permission can permanently lock the position", async () => {
    const { position, positionNft } = await createUserPosition();
    await addLiquidity(user, position);

    const tx = await grantPermission(
      user,
      position,
      derivePositionNftAccount(positionNft),
      delegate.publicKey,
      [PositionDelegatePermission.LockPosition],
    );
    executeTransaction(svm, tx, [user]);

    const before = getPosition(svm, ammInstance._program, position);
    const lockTx = await ammInstance.permanentLockPosition({
      owner: delegate.publicKey,
      position,
      positionNftAccount: derivePositionNftAccount(before.nftMint),
      pool,
      unlockedLiquidity: before.unlockedLiquidity,
    });
    executeTransaction(svm, lockTx, [delegate]);

    const after = getPosition(svm, ammInstance._program, position);
    expect(after.permanentLockedLiquidity.gt(new BN(0))).toBe(true);
    expect(after.unlockedLiquidity.isZero()).toBe(true);
  });

  it("rejects a non-authorized signer", async () => {
    const { position, positionNft } = await createUserPosition();
    await addLiquidity(user, position);

    await grantPermission(
      user,
      position,
      derivePositionNftAccount(positionNft),
      delegate.publicKey,
      [PositionDelegatePermission.AddLiquidity],
    ).then((tx) => executeTransaction(svm, tx, [user]));

    // InvalidAuthority = 6053 = 0x17a5
    await expectProgramError(
      () => addLiquidity(nonAuthorized, position),
      "0x17a5",
    );
  });

  it("rejects after the owner revokes the delegate permission", async () => {
    const { position, positionNft } = await createUserPosition();

    await grantPermission(
      user,
      position,
      derivePositionNftAccount(positionNft),
      delegate.publicKey,
      [PositionDelegatePermission.AddLiquidity],
    ).then((tx) => executeTransaction(svm, tx, [user]));

    await addLiquidity(delegate, position);

    // revoke: empty permission set
    await grantPermission(
      user,
      position,
      derivePositionNftAccount(positionNft),
      delegate.publicKey,
      [],
    ).then((tx) => executeTransaction(svm, tx, [user]));

    const positionState = getPosition(svm, ammInstance._program, position);
    expect(positionState.delegatePermission).toBe(0);

    // InvalidPermission = 6054 = 0x17a6
    await expectProgramError(() => addLiquidity(delegate, position), "0x17a6");
  });

  it("finds positions delegated to 3mpTM845pEnwcwz9J79BphZAxv12xAsSgAe4QfBZosmz", async () => {
    const { position, positionNft, positionNftAccount } =
      await createUserPosition();
    const tx = await grantPermission(
      user,
      position,
      derivePositionNftAccount(positionNft),
      DELEGATE,
      [PositionDelegatePermission.ClaimPositionFee],
    );
    executeTransaction(svm, tx, [user]);

    const byPool = await ammInstance.getDelegatePositionByPool(pool, DELEGATE);
    expect(byPool.map((item) => item.position.toBase58())).toEqual([
      position.toBase58(),
    ]);
    expect(byPool[0].positionNftAccount.equals(positionNftAccount)).toBe(true);

    const byDelegate = await ammInstance.getPositionsByDelegate(DELEGATE);
    expect(byDelegate.map((item) => item.position.toBase58())).toEqual([
      position.toBase58(),
    ]);

    const byMint = await ammInstance.getPositionsByDelegateAndTokenMint(
      DELEGATE,
      tokenAMint,
    );
    expect(byMint.map((item) => item.pool.toBase58())).toEqual([
      pool.toBase58(),
    ]);

    const otherMint = await ammInstance.getPositionsByDelegateAndTokenMint(
      DELEGATE,
      Keypair.generate().publicKey,
    );
    expect(otherMint).toHaveLength(0);

    const otherDelegate = await ammInstance.getDelegatePositionByPool(
      pool,
      user.publicKey,
    );
    expect(otherDelegate).toHaveLength(0);

    const revokeTx = await grantPermission(
      user,
      position,
      derivePositionNftAccount(positionNft),
      DELEGATE,
      [],
    );
    executeTransaction(svm, revokeTx, [user]);

    const afterRevoke = await ammInstance.getPositionsByDelegate(DELEGATE);
    expect(afterRevoke).toHaveLength(0);
  });
});
