import {
  generateKeyPairSigner,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import {
  findAssociatedTokenPda,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  getBaseFeeParams,
  getLiquidityDeltaFromAmountB,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  NATIVE_MINT,
  type PoolFeesParams,
} from "../src";
import {
  createAndFundWallet,
  createConfig,
  createDynamicConfig,
  createNativeMint,
  createOperator,
  createSvmRpc,
  DECIMALS,
  encodePermissions,
  getPool,
  initializeSVM,
  LOCAL_ADMIN_KEYPAIR,
  OperatorPermission,
  sendTransaction,
  setupTestContext,
} from "./helpers";

const poolFees: PoolFeesParams = {
  baseFee: getBaseFeeParams({
    baseFeeMode: BaseFeeMode.FeeTimeSchedulerLinear,
    feeTimeSchedulerParam: {
      startingFeeBps: 100,
      endingFeeBps: 100,
      numberOfPeriod: 0,
      totalDuration: 0,
    },
  }),
  compoundingFeeBps: 0,
  padding: 0,
  dynamicFee: null,
};

describe("Pools with native SOL", () => {
  let svm: LiteSVM;
  let payer: KeyPairSigner;
  let creator: KeyPairSigner;
  let ammInstance: CpAmm;
  let shared: Awaited<ReturnType<typeof poolParams>>;

  async function poolParams(tokenAMint: Address) {
    const tokenAAmount = BigInt(1000 * 10 ** DECIMALS);
    const tokenBAmount = 1_000_000_000n;
    const { liquidityDelta, initSqrtPrice } =
      ammInstance.preparePoolCreationParams({
        tokenAAmount,
        tokenBAmount,
        minSqrtPrice: MIN_SQRT_PRICE,
        maxSqrtPrice: MAX_SQRT_PRICE,
        collectFeeMode: CollectFeeMode.BothToken,
      });
    return {
      payer,
      positionNft: await generateKeyPairSigner(),
      tokenAMint,
      tokenBMint: NATIVE_MINT,
      tokenAAmount,
      tokenBAmount,
      liquidityDelta,
      initSqrtPrice,
      activationPoint: null,
      tokenAProgram: TOKEN_PROGRAM_ADDRESS,
      tokenBProgram: TOKEN_PROGRAM_ADDRESS,
    };
  }

  const customParams = {
    sqrtMinPrice: MIN_SQRT_PRICE,
    sqrtMaxPrice: MAX_SQRT_PRICE,
    poolFees,
    hasAlphaVault: false,
    activationType: ActivationType.Timestamp,
    collectFeeMode: CollectFeeMode.BothToken,
  };

  beforeEach(async () => {
    svm = initializeSVM();
    createNativeMint(svm);
    const root = await createAndFundWallet(svm);
    const context = await setupTestContext(svm, root, false);
    payer = context.payer;
    creator = context.poolCreator;
    ammInstance = new CpAmm(createSvmRpc(svm));
    shared = await poolParams(context.tokenAMint);

    await createOperator(svm, {
      admin: LOCAL_ADMIN_KEYPAIR,
      whitelistAddress: LOCAL_ADMIN_KEYPAIR.address,
      permission: encodePermissions([OperatorPermission.CreateConfigKey]),
    });
  });

  async function expectWrappedSolClosed() {
    const [wrappedSol] = await findAssociatedTokenPda({
      mint: NATIVE_MINT,
      owner: payer.address,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    expect(svm.getAccount(wrappedSol).exists).toBe(false);
  }

  it("createPool closes the payer's wrapped SOL account", async () => {
    const { instructions } = await ammInstance.createPool({
      ...shared,
      creator,
      config: await createConfig(svm, LOCAL_ADMIN_KEYPAIR, 1n, poolFees),
      isLockLiquidity: true,
    });
    await sendTransaction(svm, instructions, payer);

    await expectWrappedSolClosed();
  });

  it("createCustomPool closes the payer's wrapped SOL account", async () => {
    const { instructions, pool } = await ammInstance.createCustomPool({
      ...shared,
      ...customParams,
      creator: creator.address,
    });
    await sendTransaction(svm, instructions, payer);

    expect(getPool(svm, pool).liquidity).toBe(shared.liquidityDelta);
    await expectWrappedSolClosed();
  });

  it("createCustomPool deposits only token B when token A is SOL", async () => {
    const { tokenAMint: tokenBMint, tokenAAmount: tokenBAmount } = shared;
    const { instructions, pool } = await ammInstance.createCustomPool({
      ...shared,
      ...customParams,
      creator: creator.address,
      tokenAMint: NATIVE_MINT,
      tokenBMint,
      tokenAAmount: 0n,
      tokenBAmount,
      initSqrtPrice: MAX_SQRT_PRICE,
      liquidityDelta: getLiquidityDeltaFromAmountB(
        tokenBAmount,
        MIN_SQRT_PRICE,
        MAX_SQRT_PRICE,
        CollectFeeMode.BothToken,
      ),
    });
    await sendTransaction(svm, instructions, payer);

    expect(getPool(svm, pool).tokenBAmount).toBe(tokenBAmount);
    await expectWrappedSolClosed();
  });

  it("createCustomPoolWithDynamicConfig closes the payer's wrapped SOL account", async () => {
    const { instructions, pool } =
      await ammInstance.createCustomPoolWithDynamicConfig({
        ...shared,
        ...customParams,
        creator: creator.address,
        config: await createDynamicConfig(
          svm,
          LOCAL_ADMIN_KEYPAIR,
          2n,
          creator.address,
        ),
        poolCreatorAuthority: creator,
      });
    await sendTransaction(svm, instructions, payer);

    expect(getPool(svm, pool).liquidity).toBe(shared.liquidityDelta);
    await expectWrappedSolClosed();
  });
});
