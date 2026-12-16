import { Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  CreatePositionParams,
  derivePositionAddress,
  getBaseFeeParams,
  InitializeCustomizeablePoolParams,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
  POOL_TOKEN_A_MINT_OFFSET,
  POOL_TOKEN_B_MINT_OFFSET,
} from "../src";
import {
  createAndFundWallet,
  createSvmConnection,
  createToken,
  DECIMALS,
  executeTransaction,
  initializeSVM,
  LiteSVM,
  mintTo,
  setupTestContext,
} from "./helpers";
import { beforeEach, describe, expect, it } from "vitest";

describe("getPositionsByUserAndTokenMint", () => {
  let svm: LiteSVM;
  let root: Keypair;
  let payer: Keypair;
  let user: Keypair;
  let creator: Keypair;
  let tokenX: PublicKey;
  let tokenY: PublicKey;
  let tokenZ: PublicKey;
  let ammInstance: CpAmm;
  let poolXY: PublicKey;
  let poolZY: PublicKey;
  let positionXY: PublicKey;
  let positionZY: PublicKey;

  const createPoolAndUserPosition = async (
    tokenAMint: PublicKey,
    tokenBMint: PublicKey,
  ): Promise<{ pool: PublicKey; position: PublicKey; nftMint: PublicKey }> => {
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

    const tokenAAmount = new BN(1000 * 10 ** DECIMALS);
    const tokenBAmount = new BN(1000 * 10 ** DECIMALS);
    const { liquidityDelta, initSqrtPrice } =
      ammInstance.preparePoolCreationParams({
        tokenAAmount,
        tokenBAmount,
        minSqrtPrice: MIN_SQRT_PRICE,
        maxSqrtPrice: MAX_SQRT_PRICE,
        collectFeeMode: CollectFeeMode.BothToken,
      });

    const poolPositionNft = Keypair.generate();
    const params: InitializeCustomizeablePoolParams = {
      payer: payer.publicKey,
      creator: creator.publicKey,
      positionNft: poolPositionNft.publicKey,
      tokenAMint,
      tokenBMint,
      tokenAAmount,
      tokenBAmount,
      sqrtMinPrice: MIN_SQRT_PRICE,
      sqrtMaxPrice: MAX_SQRT_PRICE,
      liquidityDelta,
      initSqrtPrice,
      poolFees,
      hasAlphaVault: false,
      activationType: ActivationType.Timestamp,
      collectFeeMode: CollectFeeMode.BothToken,
      activationPoint: null,
      tokenAProgram: TOKEN_PROGRAM_ID,
      tokenBProgram: TOKEN_PROGRAM_ID,
    };

    const { tx, pool } = await ammInstance.createCustomPool(params);
    executeTransaction(svm, tx, [payer, poolPositionNft]);

    const userPositionNft = Keypair.generate();
    const createPositionParams: CreatePositionParams = {
      owner: user.publicKey,
      payer: user.publicKey,
      pool,
      positionNft: userPositionNft.publicKey,
    };
    const createPositionTx =
      await ammInstance.createPosition(createPositionParams);
    executeTransaction(svm, createPositionTx, [user, userPositionNft]);

    return {
      pool,
      position: derivePositionAddress(userPositionNft.publicKey),
      nftMint: userPositionNft.publicKey,
    };
  };

  beforeEach(async () => {
    svm = initializeSVM();
    root = createAndFundWallet(svm);

    const prepareContext = setupTestContext(svm, root, false);
    payer = prepareContext.payer;
    creator = prepareContext.poolCreator;
    user = prepareContext.user;
    tokenX = prepareContext.tokenAMint;
    tokenY = prepareContext.tokenBMint;

    // a third mint so the user has positions in a pool that does NOT contain tokenX
    const tokenZKeypair = Keypair.generate();
    createToken(svm, root, tokenZKeypair, root.publicKey);
    tokenZ = tokenZKeypair.publicKey;
    mintTo(
      svm,
      root,
      tokenZ,
      root,
      payer.publicKey,
      BigInt(100_000_000 * 10 ** DECIMALS),
    );

    ammInstance = new CpAmm(createSvmConnection(svm));

    const xy = await createPoolAndUserPosition(tokenX, tokenY);
    const zy = await createPoolAndUserPosition(tokenZ, tokenY);
    poolXY = xy.pool;
    poolZY = zy.pool;
    positionXY = xy.position;
    positionZY = zy.position;
  });

  it("stores token mints at the offsets used by the pool memcmp filters", async () => {
    for (const [pool, tokenAMint, tokenBMint] of [
      [poolXY, tokenX, tokenY],
      [poolZY, tokenZ, tokenY],
    ] as const) {
      const account = svm.getAccount(pool);
      expect(account).not.toBeNull();

      const data = Buffer.from(account.data);
      const tokenAMintOnChain = new PublicKey(
        data.subarray(POOL_TOKEN_A_MINT_OFFSET, POOL_TOKEN_A_MINT_OFFSET + 32),
      );
      const tokenBMintOnChain = new PublicKey(
        data.subarray(POOL_TOKEN_B_MINT_OFFSET, POOL_TOKEN_B_MINT_OFFSET + 32),
      );

      expect(tokenAMintOnChain.toBase58()).toBe(tokenAMint.toBase58());
      expect(tokenBMintOnChain.toBase58()).toBe(tokenBMint.toBase58());
    }
  });

  it("returns only the user's positions in pools containing the mint", async () => {
    // tokenX is only in pool XY
    const byTokenX = await ammInstance.getPositionsByUserAndTokenMint(
      user.publicKey,
      tokenX,
    );
    expect(byTokenX.map((p) => p.position.toBase58())).toEqual([
      positionXY.toBase58(),
    ]);
    expect(byTokenX[0].pool.toBase58()).toBe(poolXY.toBase58());
    expect(byTokenX[0].poolState.tokenAMint.toBase58()).toBe(tokenX.toBase58());
    expect(byTokenX[0].positionState.pool.toBase58()).toBe(poolXY.toBase58());

    // tokenZ is only in pool ZY
    const byTokenZ = await ammInstance.getPositionsByUserAndTokenMint(
      user.publicKey,
      tokenZ,
    );
    expect(byTokenZ.map((p) => p.position.toBase58())).toEqual([
      positionZY.toBase58(),
    ]);

    // tokenY is on the B side of both pools
    const byTokenY = await ammInstance.getPositionsByUserAndTokenMint(
      user.publicKey,
      tokenY,
    );
    expect(byTokenY.map((p) => p.position.toBase58()).sort()).toEqual(
      [positionXY.toBase58(), positionZY.toBase58()].sort(),
    );
    for (const position of byTokenY) {
      expect(position.poolState.tokenBMint.toBase58()).toBe(tokenY.toBase58());
    }

    // an unrelated mint matches nothing
    const byRandomMint = await ammInstance.getPositionsByUserAndTokenMint(
      user.publicKey,
      Keypair.generate().publicKey,
    );
    expect(byRandomMint).toEqual([]);
  });
});
