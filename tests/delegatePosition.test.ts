import {
  address,
  generateKeyPairSigner,
  isSome,
  lamports,
  unwrapOption,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_2022_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CpAmm,
  derivePositionAddress,
  derivePositionNftAccount,
  encodeDelegatePermissions,
  getTokenProgram,
  InvalidParametersError,
  PositionDelegatePermission,
  U64_MAX,
} from "../src";
import { NATIVE_MINT } from "../src/constants";
import {
  advanceTimeBy,
  createAndFundWallet,
  createNativeMint,
  createPool,
  createSvmRpc,
  createUsersAndFund,
  DECIMALS,
  expectProgramError,
  getBalance,
  getPool,
  getPosition,
  getTokenAccount,
  initializeSVM,
  mintTo,
  sendTransaction,
  setupTestContext,
} from "./helpers";

const FULL_AMOUNT = BigInt(1_000_000 * 10 ** DECIMALS);
const DELEGATE = address("3mpTM845pEnwcwz9J79BphZAxv12xAsSgAe4QfBZosmz");

describe("Delegate Position", () => {
  let svm: LiteSVM;
  let payer: KeyPairSigner;
  let creator: KeyPairSigner;
  let user: KeyPairSigner;
  let funder: KeyPairSigner;
  let delegate: KeyPairSigner;
  let nonAuthorized: KeyPairSigner;
  let tokenAMint: Address;
  let tokenBMint: Address;
  let rewardMint: Address;
  let ammInstance: CpAmm;
  let pool: Address;

  const rewardIndex = 0;
  const rewardDuration = BigInt(24 * 60 * 60);

  beforeEach(async () => {
    svm = initializeSVM();
    const root = await createAndFundWallet(svm);
    const prepareContext = await setupTestContext(svm, root, false);

    payer = prepareContext.payer;
    creator = prepareContext.poolCreator;
    user = prepareContext.user;
    funder = prepareContext.funder;
    tokenAMint = prepareContext.tokenAMint;
    tokenBMint = prepareContext.tokenBMint;
    rewardMint = prepareContext.rewardMint;

    delegate = await createUsersAndFund(svm, root);
    nonAuthorized = await createUsersAndFund(svm, root);

    // delegate needs its own token balances to add liquidity on behalf of the owner
    for (const mint of [tokenAMint, tokenBMint]) {
      await mintTo(svm, root, mint, root, delegate.address, FULL_AMOUNT);
    }

    ammInstance = new CpAmm(createSvmRpc(svm));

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
      funder: funder.address,
      payer,
      creator,
      rewardMintProgram: TOKEN_PROGRAM_ADDRESS,
    });
    await sendTransaction(svm, initRewardTx.instructions, payer);

    const rewardVault = getPool(svm, pool).rewardInfos[rewardIndex].vault;
    const fundRewardTx = await ammInstance.fundReward({
      rewardIndex,
      funder,
      pool,
      carryForward: true,
      amount: rewardDuration * 1000n,
      rewardMint,
      rewardVault,
      rewardMintProgram: TOKEN_PROGRAM_ADDRESS,
    });
    await sendTransaction(svm, fundRewardTx.instructions, funder);
  });

  async function createUserPosition(): Promise<{
    position: Address;
    positionNft: Address;
    positionNftAccount: Address;
  }> {
    const positionNft = await generateKeyPairSigner();
    const tx = await ammInstance.createPosition({
      owner: user.address,
      payer: user,
      pool,
      positionNft,
    });
    await sendTransaction(svm, tx.instructions, user);

    return {
      position: await derivePositionAddress(positionNft.address),
      positionNft: positionNft.address,
      positionNftAccount: await derivePositionNftAccount(positionNft.address),
    };
  }

  async function addLiquidity(owner: KeyPairSigner, position: Address) {
    const poolState = getPool(svm, pool);
    const positionState = getPosition(svm, position);
    const { liquidityDelta } = ammInstance.getDepositQuote({
      inAmount: BigInt(100 * 10 ** DECIMALS),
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
      owner,
      pool,
      position,
      positionNftAccount: await derivePositionNftAccount(positionState.nftMint),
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
    await sendTransaction(svm, tx.instructions, owner);
  }

  function grantPermission(
    owner: KeyPairSigner,
    position: Address,
    positionNftAccount: Address,
    delegateKey: Address,
    permissions: PositionDelegatePermission[],
  ) {
    return ammInstance.updateDelegatePermission({
      owner,
      position,
      positionNftAccount,
      delegate: delegateKey,
      permission: encodeDelegatePermissions(permissions),
    });
  }

  async function getBalances(owner: Address, mints: Address[]) {
    return Promise.all(
      mints.map(async (mint) => {
        const [ata] = await findAssociatedTokenPda({
          mint,
          owner,
          tokenProgram: TOKEN_PROGRAM_ADDRESS,
        });
        return getBalance(svm, ata);
      }),
    );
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
      await derivePositionNftAccount(positionNft),
      delegate.address,
      permissions,
    );
    await sendTransaction(svm, tx.instructions, user);

    const positionState = getPosition(svm, position);
    expect(positionState.delegatePermission).toBe(
      encodeDelegatePermissions(permissions),
    );

    const nftAccount = getTokenAccount(svm, positionNftAccount);
    expect(isSome(nftAccount.delegate)).toBe(true);
    expect(unwrapOption(nftAccount.delegate)).toBe(delegate.address);
  });

  it("updateDelegatePermission rejects bits outside the permission flags", async () => {
    const { position, positionNftAccount } = await createUserPosition();

    for (const permission of [256, -1, 1.5]) {
      await expect(
        ammInstance.updateDelegatePermission({
          owner: user,
          position,
          positionNftAccount,
          delegate: delegate.address,
          permission,
        }),
      ).rejects.toThrow(InvalidParametersError);
    }
  });

  it("updateDelegatePermission uses the token account that holds the NFT", async () => {
    const { position, positionNft, positionNftAccount } =
      await createUserPosition();
    const [destination] = await findAssociatedTokenPda({
      mint: positionNft,
      owner: user.address,
      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
    });
    await sendTransaction(
      svm,
      [
        getCreateAssociatedTokenIdempotentInstruction({
          payer: user,
          ata: destination,
          owner: user.address,
          mint: positionNft,
          tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
        }),
        getTransferCheckedInstruction(
          {
            source: positionNftAccount,
            mint: positionNft,
            destination,
            authority: user,
            amount: 1n,
            decimals: 0,
          },
          { programAddress: TOKEN_2022_PROGRAM_ADDRESS },
        ),
      ],
      user,
    );

    const tx = await grantPermission(
      user,
      position,
      destination,
      delegate.address,
      [PositionDelegatePermission.ClaimPositionFee],
    );
    await sendTransaction(svm, tx.instructions, user);

    const moved = getTokenAccount(svm, destination);
    expect(moved.amount.toString()).toBe("1");
    expect(unwrapOption(moved.delegate)).toBe(delegate.address);

    const pda = getTokenAccount(svm, positionNftAccount);
    expect(pda.amount.toString()).toBe("0");
  });

  it("delegate with AddLiquidity permission can add liquidity", async () => {
    const { position, positionNft } = await createUserPosition();

    const tx = await grantPermission(
      user,
      position,
      await derivePositionNftAccount(positionNft),
      delegate.address,
      [PositionDelegatePermission.AddLiquidity],
    );
    await sendTransaction(svm, tx.instructions, user);

    const before = getPosition(svm, position);
    expect(before.unlockedLiquidity).toBe(0n);

    await addLiquidity(delegate, position);

    const after = getPosition(svm, position);
    expect(after.unlockedLiquidity).toBeGreaterThan(before.unlockedLiquidity);
  });

  it("delegate with RemoveLiquidity permission can remove liquidity", async () => {
    const { position, positionNft } = await createUserPosition();
    await addLiquidity(user, position);

    const tx = await grantPermission(
      user,
      position,
      await derivePositionNftAccount(positionNft),
      delegate.address,
      [PositionDelegatePermission.RemoveLiquidity],
    );
    await sendTransaction(svm, tx.instructions, user);

    const before = getPosition(svm, position);
    expect(before.unlockedLiquidity).toBeGreaterThan(0n);

    const poolState = getPool(svm, pool);
    const removeTx = await ammInstance.removeLiquidity({
      owner: delegate,
      pool,
      position,
      positionNftAccount: await derivePositionNftAccount(before.nftMint),
      liquidityDelta: before.unlockedLiquidity / 2n,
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
    await sendTransaction(svm, removeTx.instructions, delegate);

    const after = getPosition(svm, position);
    expect(after.unlockedLiquidity).toBeLessThan(before.unlockedLiquidity);
  });

  it.each(["removeLiquidity", "removeAllLiquidity"] as const)(
    "%s lets a delegate take the liquidity a vesting account releases",
    async (method) => {
      const { position, positionNftAccount } = await createUserPosition();
      await addLiquidity(user, position);
      const { unlockedLiquidity } = getPosition(svm, position);

      const vesting = await generateKeyPairSigner();
      const lockTx = await ammInstance.lockPosition({
        owner: user,
        payer: user,
        pool,
        position,
        positionNftAccount,
        vestingAccount: vesting,
        cliffPoint: null,
        periodFrequency: 1n,
        cliffUnlockLiquidity: unlockedLiquidity / 2n,
        liquidityPerPeriod: unlockedLiquidity / 20n,
        numberOfPeriod: 10,
        innerPosition: false,
      });
      await sendTransaction(svm, lockTx.instructions, user);
      const grantTx = await grantPermission(
        user,
        position,
        positionNftAccount,
        delegate.address,
        [PositionDelegatePermission.RemoveLiquidity],
      );
      await sendTransaction(svm, grantTx.instructions, user);
      advanceTimeBy(svm, 60);

      const [vestingInfo] =
        await ammInstance.getAllVestingsByPosition(position);
      const poolState = getPool(svm, pool);
      const removeTx = await ammInstance[method]({
        owner: delegate,
        pool,
        position,
        positionNftAccount,
        liquidityDelta: unlockedLiquidity,
        tokenAAmountThreshold: 0n,
        tokenBAmountThreshold: 0n,
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
        vestings: [
          { account: vestingInfo.publicKey, vestingState: vestingInfo.account },
        ],
        currentPoint: svm.getClock().unixTimestamp,
      });
      await sendTransaction(svm, removeTx.instructions, delegate);

      const after = getPosition(svm, position);
      expect(after.vestedLiquidity).toBe(0n);
      expect(after.unlockedLiquidity).toBe(0n);
      expect(svm.getAccount(vesting.address).exists).toBe(false);
    },
  );

  it("delegate with ClaimReward permission can claim reward", async () => {
    const { position, positionNft } = await createUserPosition();
    await addLiquidity(user, position);

    const tx = await grantPermission(
      user,
      position,
      await derivePositionNftAccount(positionNft),
      delegate.address,
      [PositionDelegatePermission.ClaimReward],
    );
    await sendTransaction(svm, tx.instructions, user);

    advanceTimeBy(svm, 60 * 60);

    const poolState = getPool(svm, pool);
    const positionState = getPosition(svm, position);
    const [delegateRewardAta] = await findAssociatedTokenPda({
      mint: rewardMint,
      owner: delegate.address,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    const before = getBalance(svm, delegateRewardAta);

    const claimTx = await ammInstance.claimReward({
      user: delegate,
      position,
      poolState,
      positionState,
      positionNftAccount: await derivePositionNftAccount(positionState.nftMint),
      rewardIndex,
      isSkipReward: false,
    });
    await sendTransaction(svm, claimTx.instructions, delegate);

    const after = getBalance(svm, delegateRewardAta);
    expect(after).toBeGreaterThan(before);
  });

  it("delegate with LockPosition permission can permanently lock the position", async () => {
    const { position, positionNft } = await createUserPosition();
    await addLiquidity(user, position);

    const tx = await grantPermission(
      user,
      position,
      await derivePositionNftAccount(positionNft),
      delegate.address,
      [PositionDelegatePermission.LockPosition],
    );
    await sendTransaction(svm, tx.instructions, user);

    const before = getPosition(svm, position);
    const lockTx = await ammInstance.permanentLockPosition({
      owner: delegate,
      position,
      positionNftAccount: await derivePositionNftAccount(before.nftMint),
      pool,
      unlockedLiquidity: before.unlockedLiquidity,
    });
    await sendTransaction(svm, lockTx.instructions, delegate);

    const after = getPosition(svm, position);
    expect(after.permanentLockedLiquidity).toBeGreaterThan(0n);
    expect(after.unlockedLiquidity).toBe(0n);
  });

  it.each([
    { quote: "another token", isSol: false },
    { quote: "SOL", isSol: true },
  ])(
    "delegate with the ToOwner permissions pays the owner in a pool with $quote",
    async ({ isSol }) => {
      if (isSol) {
        createNativeMint(svm);
        for (const { address } of [payer, user]) {
          svm.airdrop(address, lamports(BigInt(2_000 * 10 ** 9)));
        }
        tokenBMint = NATIVE_MINT;
        ({ pool } = await createPool(
          svm,
          ammInstance,
          payer,
          creator,
          tokenAMint,
          tokenBMint,
        ));
      }
      const { position, positionNftAccount } = await createUserPosition();
      await addLiquidity(user, position);
      const grantTx = await grantPermission(
        user,
        position,
        positionNftAccount,
        delegate.address,
        [
          PositionDelegatePermission.RemoveLiquidityToOwner,
          PositionDelegatePermission.ClaimPositionFeeToOwner,
        ],
      );
      await sendTransaction(svm, grantTx.instructions, user);

      const poolState = getPool(svm, pool);
      const poolAccounts = {
        pool,
        tokenAMint,
        tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: getTokenProgram(poolState.tokenAFlag),
        tokenBProgram: getTokenProgram(poolState.tokenBFlag),
      };
      const mints = [tokenAMint, tokenBMint];
      for (const [inputTokenMint, outputTokenMint] of [
        mints,
        [tokenBMint, tokenAMint],
      ]) {
        const swapTx = await ammInstance.swap({
          ...poolAccounts,
          payer,
          inputTokenMint,
          outputTokenMint,
          amountIn: BigInt(10 ** DECIMALS),
          minimumAmountOut: 0n,
          referralTokenAccount: null,
        });
        await sendTransaction(svm, swapTx.instructions, payer);
      }

      const params = {
        ...poolAccounts,
        owner: delegate,
        receiver: user.address,
        position,
        positionNftAccount,
      };
      const removeParams = {
        ...params,
        tokenAAmountThreshold: 0n,
        tokenBAmountThreshold: 0n,
        vestings: [],
        currentPoint: 0n,
      };
      const delegateBalances = await getBalances(delegate.address, mints);
      for (const build of [
        () => ammInstance.claimPositionFee(params),
        () =>
          ammInstance.removeLiquidity({
            ...removeParams,
            liquidityDelta: getPosition(svm, position).unlockedLiquidity / 2n,
          }),
        () => ammInstance.removeAllLiquidity(removeParams),
      ]) {
        const [beforeA, beforeB] = await getBalances(user.address, mints);
        const { instructions } = await build();
        await sendTransaction(svm, instructions, delegate);

        const [afterA, afterB] = await getBalances(user.address, mints);
        expect(afterA).toBeGreaterThan(beforeA);
        expect(afterB).toBeGreaterThan(beforeB);
      }
      expect(await getBalances(delegate.address, mints)).toEqual(
        delegateBalances,
      );
      expect(getPosition(svm, position).unlockedLiquidity).toBe(0n);
    },
  );

  it("delegate with ClaimRewardToOwner permission claims the reward for the owner", async () => {
    const { position, positionNftAccount } = await createUserPosition();
    await addLiquidity(user, position);
    const grantTx = await grantPermission(
      user,
      position,
      positionNftAccount,
      delegate.address,
      [PositionDelegatePermission.ClaimRewardToOwner],
    );
    await sendTransaction(svm, grantTx.instructions, user);
    advanceTimeBy(svm, 60 * 60);

    const [before] = await getBalances(user.address, [rewardMint]);
    const claimTx = await ammInstance.claimReward({
      user: delegate,
      receiver: user.address,
      position,
      positionNftAccount,
      rewardIndex,
      poolState: getPool(svm, pool),
      positionState: getPosition(svm, position),
      isSkipReward: false,
    });
    await sendTransaction(svm, claimTx.instructions, delegate);

    const [after] = await getBalances(user.address, [rewardMint]);
    expect(after).toBeGreaterThan(before);
  });

  it("rejects a non-authorized signer", async () => {
    const { position, positionNft } = await createUserPosition();
    await addLiquidity(user, position);

    await grantPermission(
      user,
      position,
      await derivePositionNftAccount(positionNft),
      delegate.address,
      [PositionDelegatePermission.AddLiquidity],
    ).then((tx) => sendTransaction(svm, tx.instructions, user));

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
      await derivePositionNftAccount(positionNft),
      delegate.address,
      [PositionDelegatePermission.AddLiquidity],
    ).then((tx) => sendTransaction(svm, tx.instructions, user));

    await addLiquidity(delegate, position);

    // revoke: empty permission set
    await grantPermission(
      user,
      position,
      await derivePositionNftAccount(positionNft),
      delegate.address,
      [],
    ).then((tx) => sendTransaction(svm, tx.instructions, user));

    const positionState = getPosition(svm, position);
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
      await derivePositionNftAccount(positionNft),
      DELEGATE,
      [PositionDelegatePermission.ClaimPositionFee],
    );
    await sendTransaction(svm, tx.instructions, user);

    const cpAmm = new CpAmm(createSvmRpc(svm));

    const byPool = await cpAmm.getDelegatePositionByPool(pool, DELEGATE);
    expect(byPool.map((item) => item.position)).toEqual([position]);
    expect(byPool[0].positionNftAccount).toBe(positionNftAccount);

    const byDelegate = await cpAmm.getPositionsByDelegate(DELEGATE);
    expect(byDelegate.map((item) => item.position)).toEqual([position]);

    const byMint = await cpAmm.getPositionsByDelegateAndTokenMint(
      DELEGATE,
      tokenAMint,
    );
    expect(byMint.map((item) => item.pool)).toEqual([pool]);

    const otherMint = await cpAmm.getPositionsByDelegateAndTokenMint(
      DELEGATE,
      (await generateKeyPairSigner()).address,
    );
    expect(otherMint).toHaveLength(0);

    const otherDelegate = await cpAmm.getDelegatePositionByPool(
      pool,
      user.address,
    );
    expect(otherDelegate).toHaveLength(0);

    const revokeTx = await grantPermission(
      user,
      position,
      await derivePositionNftAccount(positionNft),
      DELEGATE,
      [],
    );
    await sendTransaction(svm, revokeTx.instructions, user);

    const afterRevoke = await cpAmm.getPositionsByDelegate(DELEGATE);
    expect(afterRevoke).toHaveLength(0);
  });
});
