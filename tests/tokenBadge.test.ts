import {
  createInitializeMint2Instruction,
  createInitializePermanentDelegateInstruction,
  ExtensionType,
  getMintLen,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import BN from "bn.js";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ACCESS_REGISTRY_PROGRAM_ID,
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  deriveAccessRegistryTokenBadgeAddress,
  deriveTokenBadgeAddress,
  getBaseFeeParams,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
} from "../src";
import {
  createAndFundWallet,
  createPool,
  createSvmConnection,
  createToken,
  CP_AMM_PROGRAM_ID,
  DECIMALS,
  executeTransaction,
  expectProgramError,
  initializeSVM,
  LiteSVM,
  mintTo,
  mintToToken2022,
  sendTransaction,
} from "./helpers";

const TOKEN_BADGE_DISCRIMINATOR = Buffer.from([
  116, 219, 204, 229, 249, 116, 255, 150,
]);
const ACCESS_REGISTRY_TOKEN_BADGE_SIZE = 72;
const LEGACY_TOKEN_BADGE_SIZE = 168;
const INVALID_TOKEN_BADGE = "0x1784";
const MINT_AMOUNT = BigInt(100_000_000 * 10 ** DECIMALS);

function writeTokenBadge(
  svm: LiteSVM,
  address: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
  size: number,
) {
  const data = Buffer.alloc(size);
  TOKEN_BADGE_DISCRIMINATOR.copy(data, 0);
  mint.toBuffer().copy(data, 8);
  svm.setAccount(address, {
    lamports: Number(svm.minimumBalanceForRentExemption(BigInt(size))),
    data,
    owner,
    executable: false,
  });
}

function writeAccessRegistryTokenBadge(svm: LiteSVM, mint: PublicKey) {
  writeTokenBadge(
    svm,
    deriveAccessRegistryTokenBadgeAddress(mint),
    ACCESS_REGISTRY_PROGRAM_ID,
    mint,
    ACCESS_REGISTRY_TOKEN_BADGE_SIZE,
  );
}

function writeLegacyTokenBadge(svm: LiteSVM, mint: PublicKey) {
  writeTokenBadge(
    svm,
    deriveTokenBadgeAddress(mint),
    CP_AMM_PROGRAM_ID,
    mint,
    LEGACY_TOKEN_BADGE_SIZE,
  );
}

/** A Token-2022 mint whose only extension is PermanentDelegate. */
function createPermanentDelegateMint(svm: LiteSVM, payer: Keypair): PublicKey {
  const mint = Keypair.generate();
  const space = getMintLen([ExtensionType.PermanentDelegate]);
  const transaction = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mint.publicKey,
      space,
      lamports: Number(svm.minimumBalanceForRentExemption(BigInt(space))),
      programId: TOKEN_2022_PROGRAM_ID,
    }),
    createInitializePermanentDelegateInstruction(
      mint.publicKey,
      payer.publicKey,
      TOKEN_2022_PROGRAM_ID,
    ),
    createInitializeMint2Instruction(
      mint.publicKey,
      DECIMALS,
      payer.publicKey,
      null,
      TOKEN_2022_PROGRAM_ID,
    ),
  );
  sendTransaction(svm, transaction, [payer, mint]);
  return mint.publicKey;
}

describe("Token badge", () => {
  let svm: LiteSVM;
  let root: Keypair;
  let payer: Keypair;
  let creator: Keypair;
  let tokenAMint: PublicKey;
  let tokenBMint: PublicKey;
  let ammInstance: CpAmm;

  beforeEach(() => {
    svm = initializeSVM();
    root = createAndFundWallet(svm);
    payer = createAndFundWallet(svm);
    creator = createAndFundWallet(svm);
    ammInstance = new CpAmm(createSvmConnection(svm));

    tokenAMint = createPermanentDelegateMint(svm, root);
    const tokenBKeypair = Keypair.generate();
    createToken(svm, root, tokenBKeypair, root.publicKey);
    tokenBMint = tokenBKeypair.publicKey;

    mintToToken2022(svm, root, root, tokenAMint, payer.publicKey, MINT_AMOUNT);
    mintTo(svm, root, tokenBMint, root, payer.publicKey, MINT_AMOUNT);
  });

  async function buildCreatePool() {
    const baseFee = getBaseFeeParams({
      baseFeeMode: BaseFeeMode.FeeTimeSchedulerExponential,
      feeTimeSchedulerParam: {
        startingFeeBps: 5000,
        endingFeeBps: 100,
        numberOfPeriod: 180,
        totalDuration: 180,
      },
    });
    const collectFeeMode = CollectFeeMode.BothToken;
    const positionNft = Keypair.generate();
    const tokenAAmount = new BN(1000 * 10 ** DECIMALS);
    const tokenBAmount = new BN(1000 * 10 ** DECIMALS);
    const { liquidityDelta, initSqrtPrice } =
      ammInstance.preparePoolCreationParams({
        tokenAAmount,
        tokenBAmount,
        minSqrtPrice: MIN_SQRT_PRICE,
        maxSqrtPrice: MAX_SQRT_PRICE,
        collectFeeMode,
      });

    const { tx, pool } = await ammInstance.createCustomPool({
      payer: payer.publicKey,
      creator: creator.publicKey,
      positionNft: positionNft.publicKey,
      tokenAMint,
      tokenBMint,
      tokenAAmount,
      tokenBAmount,
      sqrtMinPrice: MIN_SQRT_PRICE,
      sqrtMaxPrice: MAX_SQRT_PRICE,
      liquidityDelta,
      initSqrtPrice,
      poolFees: {
        baseFee,
        compoundingFeeBps: 0,
        padding: 0,
        dynamicFee: null,
      },
      hasAlphaVault: false,
      activationType: 1, // 0 slot, 1 timestamp
      collectFeeMode,
      activationPoint: null,
      tokenAProgram: TOKEN_2022_PROGRAM_ID,
      tokenBProgram: TOKEN_PROGRAM_ID,
    });
    return { tx, pool, signers: [payer, positionNft] };
  }

  function poolCreationKeys(tx: Transaction): PublicKey[] {
    const instruction = tx.instructions.find((ix) =>
      ix.programId.equals(CP_AMM_PROGRAM_ID),
    );
    return instruction!.keys.map((key) => key.pubkey);
  }

  it("rejects pool creation without a token badge", async () => {
    const { tx, signers } = await buildCreatePool();

    await expectProgramError(async () => {
      executeTransaction(svm, tx, signers);
    }, INVALID_TOKEN_BADGE);
  });

  it("creates a pool with an access-registry token badge", async () => {
    writeAccessRegistryTokenBadge(svm, tokenAMint);
    const { tx, pool, signers } = await buildCreatePool();

    expect(poolCreationKeys(tx)).toContainEqual(
      deriveAccessRegistryTokenBadgeAddress(tokenAMint),
    );
    executeTransaction(svm, tx, signers);
    expect(svm.getAccount(pool)).not.toBeNull();
  });

  it("creates a pool with a legacy token badge", async () => {
    writeLegacyTokenBadge(svm, tokenAMint);
    const { tx, pool, signers } = await buildCreatePool();

    expect(poolCreationKeys(tx)).toContainEqual(
      deriveTokenBadgeAddress(tokenAMint),
    );
    executeTransaction(svm, tx, signers);
    expect(svm.getAccount(pool)).not.toBeNull();
  });

  it("prefers the access-registry token badge over the legacy one", async () => {
    writeAccessRegistryTokenBadge(svm, tokenAMint);
    writeLegacyTokenBadge(svm, tokenAMint);
    const { tx, pool, signers } = await buildCreatePool();

    const keys = poolCreationKeys(tx);
    expect(keys).toContainEqual(
      deriveAccessRegistryTokenBadgeAddress(tokenAMint),
    );
    expect(keys).not.toContainEqual(deriveTokenBadgeAddress(tokenAMint));
    executeTransaction(svm, tx, signers);
    expect(svm.getAccount(pool)).not.toBeNull();
  });

  it("uses the legacy token badge when the access-registry badge address holds no badge", async () => {
    writeLegacyTokenBadge(svm, tokenAMint);
    svm.setAccount(deriveAccessRegistryTokenBadgeAddress(tokenAMint), {
      lamports: Number(svm.minimumBalanceForRentExemption(BigInt(0))),
      data: new Uint8Array(0),
      owner: SystemProgram.programId,
      executable: false,
    });
    const { tx, pool, signers } = await buildCreatePool();

    const keys = poolCreationKeys(tx);
    expect(keys).toContainEqual(deriveTokenBadgeAddress(tokenAMint));
    expect(keys).not.toContainEqual(
      deriveAccessRegistryTokenBadgeAddress(tokenAMint),
    );
    executeTransaction(svm, tx, signers);
    expect(svm.getAccount(pool)).not.toBeNull();
  });

  it("initializes a reward with an access-registry token badge", async () => {
    const plainMintA = Keypair.generate();
    const plainMintB = Keypair.generate();
    createToken(svm, root, plainMintA, root.publicKey);
    createToken(svm, root, plainMintB, root.publicKey);
    for (const mint of [plainMintA, plainMintB]) {
      mintTo(svm, root, mint.publicKey, root, payer.publicKey, MINT_AMOUNT);
    }
    const { pool } = await createPool(
      svm,
      ammInstance,
      payer,
      creator,
      plainMintA.publicKey,
      plainMintB.publicKey,
    );

    const rewardMint = createPermanentDelegateMint(svm, root);
    writeAccessRegistryTokenBadge(svm, rewardMint);

    const transaction = await ammInstance.initializeReward({
      rewardDuration: new BN(24 * 60 * 60),
      rewardIndex: 0,
      rewardMint,
      pool,
      funder: payer.publicKey,
      payer: payer.publicKey,
      creator: creator.publicKey,
      rewardMintProgram: TOKEN_2022_PROGRAM_ID,
    });
    sendTransaction(svm, transaction, [payer, creator]);
  });
});
