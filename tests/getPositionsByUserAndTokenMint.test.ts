import {
  assertAccountExists,
  generateKeyPairSigner,
  getAddressDecoder,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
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
  POOL_TOKEN_A_MINT_OFFSET,
  POOL_TOKEN_B_MINT_OFFSET,
  PoolFeesParams,
} from "../src";
import {
  createAndFundWallet,
  createSvmRpc,
  createToken,
  DECIMALS,
  initializeSVM,
  mintTo,
  sendTransaction,
  setupTestContext,
} from "./helpers";

describe("getPositionsByUserAndTokenMint", () => {
  let svm: LiteSVM;
  let payer: KeyPairSigner;
  let user: KeyPairSigner;
  let creator: KeyPairSigner;
  let tokenX: Address;
  let tokenY: Address;
  let tokenZ: Address;
  let ammInstance: CpAmm;
  let poolXY: Address;
  let poolZY: Address;
  let positionXY: Address;
  let positionZY: Address;

  const createPoolAndUserPosition = async (
    tokenAMint: Address,
    tokenBMint: Address,
  ): Promise<{ pool: Address; position: Address }> => {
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

    const tokenAAmount = BigInt(1000 * 10 ** DECIMALS);
    const tokenBAmount = BigInt(1000 * 10 ** DECIMALS);
    const { liquidityDelta, initSqrtPrice } =
      ammInstance.preparePoolCreationParams({
        tokenAAmount,
        tokenBAmount,
        minSqrtPrice: MIN_SQRT_PRICE,
        maxSqrtPrice: MAX_SQRT_PRICE,
        collectFeeMode: CollectFeeMode.BothToken,
      });

    const poolPositionNft = await generateKeyPairSigner();
    const params: InitializeCustomizeablePoolParams = {
      payer,
      creator: creator.address,
      positionNft: poolPositionNft,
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
      tokenAProgram: TOKEN_PROGRAM_ADDRESS,
      tokenBProgram: TOKEN_PROGRAM_ADDRESS,
    };

    const { instructions, pool } = await ammInstance.createCustomPool(params);
    await sendTransaction(svm, instructions, payer);

    const userPositionNft = await generateKeyPairSigner();
    const createPositionParams: CreatePositionParams = {
      owner: user.address,
      payer: user,
      pool,
      positionNft: userPositionNft,
    };
    const createPositionTx =
      await ammInstance.createPosition(createPositionParams);
    await sendTransaction(svm, createPositionTx.instructions, user);

    return {
      pool,
      position: await derivePositionAddress(userPositionNft.address),
    };
  };

  beforeEach(async () => {
    svm = initializeSVM();
    const root = await createAndFundWallet(svm);

    const prepareContext = await setupTestContext(svm, root, false);
    payer = prepareContext.payer;
    creator = prepareContext.poolCreator;
    user = prepareContext.user;
    tokenX = prepareContext.tokenAMint;
    tokenY = prepareContext.tokenBMint;

    // a third mint so the user has positions in a pool that does NOT contain tokenX
    tokenZ = await createToken(svm, root);
    await mintTo(
      svm,
      root,
      tokenZ,
      root,
      payer.address,
      BigInt(100_000_000 * 10 ** DECIMALS),
    );

    ammInstance = new CpAmm(createSvmRpc(svm));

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
      expect(account.exists).toBe(true);
      assertAccountExists(account);

      const tokenAMintOnChain = getAddressDecoder().decode(
        account.data.subarray(
          POOL_TOKEN_A_MINT_OFFSET,
          POOL_TOKEN_A_MINT_OFFSET + 32,
        ),
      );
      const tokenBMintOnChain = getAddressDecoder().decode(
        account.data.subarray(
          POOL_TOKEN_B_MINT_OFFSET,
          POOL_TOKEN_B_MINT_OFFSET + 32,
        ),
      );

      expect(tokenAMintOnChain).toBe(tokenAMint);
      expect(tokenBMintOnChain).toBe(tokenBMint);
    }
  });

  it("returns only the user's positions in pools containing the mint", async () => {
    // tokenX is only in pool XY
    const byTokenX = await ammInstance.getPositionsByUserAndTokenMint(
      user.address,
      tokenX,
    );
    expect(byTokenX.map((p) => p.position)).toEqual([positionXY]);
    expect(byTokenX[0].pool).toBe(poolXY);
    expect(byTokenX[0].poolState.tokenAMint).toBe(tokenX);
    expect(byTokenX[0].positionState.pool).toBe(poolXY);

    // tokenZ is only in pool ZY
    const byTokenZ = await ammInstance.getPositionsByUserAndTokenMint(
      user.address,
      tokenZ,
    );
    expect(byTokenZ.map((p) => p.position)).toEqual([positionZY]);

    // tokenY is on the B side of both pools
    const byTokenY = await ammInstance.getPositionsByUserAndTokenMint(
      user.address,
      tokenY,
    );
    expect(byTokenY.map((p) => p.position).sort()).toEqual(
      [positionXY, positionZY].sort(),
    );
    for (const position of byTokenY) {
      expect(position.poolState.tokenBMint).toBe(tokenY);
    }

    // an unrelated mint matches nothing
    const byRandomMint = await ammInstance.getPositionsByUserAndTokenMint(
      user.address,
      (await generateKeyPairSigner()).address,
    );
    expect(byRandomMint).toEqual([]);
  });
});
