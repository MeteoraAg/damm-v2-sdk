import {
  generateKeyPairSigner,
  getAddressEncoder,
  lamports,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import {
  getCreateAccountInstruction,
  SYSTEM_PROGRAM_ADDRESS,
} from "@solana-program/system";
import {
  extension,
  getInitializeMint2Instruction,
  getInitializePermanentDelegateInstruction,
  getMintSize,
  TOKEN_2022_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ACCESS_REGISTRY_PROGRAM_ADDRESS,
  BaseFeeMode,
  CollectFeeMode,
  CP_AMM_PROGRAM_ADDRESS,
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
  createSvmRpc,
  createToken,
  DECIMALS,
  expectProgramError,
  initializeSVM,
  mintTo,
  sendTransaction,
} from "./helpers";

const TOKEN_BADGE_DISCRIMINATOR = new Uint8Array([
  116, 219, 204, 229, 249, 116, 255, 150,
]);
const ACCESS_REGISTRY_TOKEN_BADGE_SIZE = 72;
const LEGACY_TOKEN_BADGE_SIZE = 168;
const INVALID_TOKEN_BADGE = "0x1784";
const MINT_AMOUNT = BigInt(100_000_000 * 10 ** DECIMALS);

function writeTokenBadge(
  svm: LiteSVM,
  address: Address,
  programAddress: Address,
  mint: Address,
  size: number,
) {
  const data = new Uint8Array(size);
  data.set(TOKEN_BADGE_DISCRIMINATOR, 0);
  data.set(getAddressEncoder().encode(mint), 8);
  svm.setAccount({
    address,
    lamports: lamports(svm.minimumBalanceForRentExemption(BigInt(size))),
    data,
    programAddress,
    executable: false,
    space: BigInt(size),
  });
}

async function writeAccessRegistryTokenBadge(svm: LiteSVM, mint: Address) {
  writeTokenBadge(
    svm,
    await deriveAccessRegistryTokenBadgeAddress(mint),
    ACCESS_REGISTRY_PROGRAM_ADDRESS,
    mint,
    ACCESS_REGISTRY_TOKEN_BADGE_SIZE,
  );
}

async function writeLegacyTokenBadge(svm: LiteSVM, mint: Address) {
  writeTokenBadge(
    svm,
    await deriveTokenBadgeAddress(mint),
    CP_AMM_PROGRAM_ADDRESS,
    mint,
    LEGACY_TOKEN_BADGE_SIZE,
  );
}

/** A Token-2022 mint whose only extension is PermanentDelegate. */
async function createPermanentDelegateMint(
  svm: LiteSVM,
  payer: KeyPairSigner,
): Promise<Address> {
  const mint = await generateKeyPairSigner();
  const space = getMintSize([
    extension("PermanentDelegate", { delegate: payer.address }),
  ]);
  await sendTransaction(
    svm,
    [
      getCreateAccountInstruction({
        payer,
        newAccount: mint,
        lamports: svm.minimumBalanceForRentExemption(BigInt(space)),
        space,
        programAddress: TOKEN_2022_PROGRAM_ADDRESS,
      }),
      getInitializePermanentDelegateInstruction({
        mint: mint.address,
        delegate: payer.address,
      }),
      getInitializeMint2Instruction(
        {
          mint: mint.address,
          decimals: DECIMALS,
          mintAuthority: payer.address,
          freezeAuthority: null,
        },
        { programAddress: TOKEN_2022_PROGRAM_ADDRESS },
      ),
    ],
    payer,
  );
  return mint.address;
}

describe("Token badge", () => {
  let svm: LiteSVM;
  let root: KeyPairSigner;
  let payer: KeyPairSigner;
  let creator: KeyPairSigner;
  let tokenAMint: Address;
  let tokenBMint: Address;
  let ammInstance: CpAmm;

  beforeEach(async () => {
    svm = initializeSVM();
    root = await createAndFundWallet(svm);
    payer = await createAndFundWallet(svm);
    creator = await createAndFundWallet(svm);
    ammInstance = new CpAmm(createSvmRpc(svm));

    tokenAMint = await createPermanentDelegateMint(svm, root);
    tokenBMint = await createToken(svm, root);

    await mintTo(
      svm,
      root,
      tokenAMint,
      root,
      payer.address,
      MINT_AMOUNT,
      TOKEN_2022_PROGRAM_ADDRESS,
    );
    await mintTo(svm, root, tokenBMint, root, payer.address, MINT_AMOUNT);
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
    const positionNft = await generateKeyPairSigner();
    const tokenAAmount = BigInt(1000 * 10 ** DECIMALS);
    const tokenBAmount = BigInt(1000 * 10 ** DECIMALS);
    const { liquidityDelta, initSqrtPrice } =
      ammInstance.preparePoolCreationParams({
        tokenAAmount,
        tokenBAmount,
        minSqrtPrice: MIN_SQRT_PRICE,
        maxSqrtPrice: MAX_SQRT_PRICE,
        collectFeeMode,
      });

    const { instructions, pool } = await ammInstance.createCustomPool({
      payer,
      creator: creator.address,
      positionNft,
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
      tokenAProgram: TOKEN_2022_PROGRAM_ADDRESS,
      tokenBProgram: TOKEN_PROGRAM_ADDRESS,
    });
    return { instructions, pool };
  }

  function poolCreationKeys(
    instructions: Awaited<ReturnType<typeof buildCreatePool>>["instructions"],
  ): Address[] {
    const instruction = instructions.find(
      (ix) => ix.programAddress === CP_AMM_PROGRAM_ADDRESS,
    );
    return instruction!.accounts!.map((account) => account.address);
  }

  it("rejects pool creation without a token badge", async () => {
    const { instructions } = await buildCreatePool();

    await expectProgramError(async () => {
      await sendTransaction(svm, instructions, payer);
    }, INVALID_TOKEN_BADGE);
  });

  it("creates a pool with an access-registry token badge", async () => {
    await writeAccessRegistryTokenBadge(svm, tokenAMint);
    const { instructions, pool } = await buildCreatePool();

    expect(poolCreationKeys(instructions)).toContainEqual(
      await deriveAccessRegistryTokenBadgeAddress(tokenAMint),
    );
    await sendTransaction(svm, instructions, payer);
    expect(svm.getAccount(pool).exists).toBe(true);
  });

  it("creates a pool with a legacy token badge", async () => {
    await writeLegacyTokenBadge(svm, tokenAMint);
    const { instructions, pool } = await buildCreatePool();

    expect(poolCreationKeys(instructions)).toContainEqual(
      await deriveTokenBadgeAddress(tokenAMint),
    );
    await sendTransaction(svm, instructions, payer);
    expect(svm.getAccount(pool).exists).toBe(true);
  });

  it("prefers the access-registry token badge over the legacy one", async () => {
    await writeAccessRegistryTokenBadge(svm, tokenAMint);
    await writeLegacyTokenBadge(svm, tokenAMint);
    const { instructions, pool } = await buildCreatePool();

    const keys = poolCreationKeys(instructions);
    expect(keys).toContainEqual(
      await deriveAccessRegistryTokenBadgeAddress(tokenAMint),
    );
    expect(keys).not.toContainEqual(await deriveTokenBadgeAddress(tokenAMint));
    await sendTransaction(svm, instructions, payer);
    expect(svm.getAccount(pool).exists).toBe(true);
  });

  it("uses the legacy token badge when the access-registry badge address holds no badge", async () => {
    await writeLegacyTokenBadge(svm, tokenAMint);
    const accessRegistryBadge =
      await deriveAccessRegistryTokenBadgeAddress(tokenAMint);
    svm.setAccount({
      address: accessRegistryBadge,
      lamports: lamports(svm.minimumBalanceForRentExemption(0n)),
      data: new Uint8Array(0),
      programAddress: SYSTEM_PROGRAM_ADDRESS,
      executable: false,
      space: 0n,
    });
    const { instructions, pool } = await buildCreatePool();

    const keys = poolCreationKeys(instructions);
    expect(keys).toContainEqual(await deriveTokenBadgeAddress(tokenAMint));
    expect(keys).not.toContainEqual(accessRegistryBadge);
    await sendTransaction(svm, instructions, payer);
    expect(svm.getAccount(pool).exists).toBe(true);
  });

  it("initializes a reward with an access-registry token badge", async () => {
    const plainMintA = await createToken(svm, root);
    const plainMintB = await createToken(svm, root);
    for (const mint of [plainMintA, plainMintB]) {
      await mintTo(svm, root, mint, root, payer.address, MINT_AMOUNT);
    }
    const { pool } = await createPool(
      svm,
      ammInstance,
      payer,
      creator,
      plainMintA,
      plainMintB,
    );

    const rewardMint = await createPermanentDelegateMint(svm, root);
    await writeAccessRegistryTokenBadge(svm, rewardMint);

    const { instructions } = await ammInstance.initializeReward({
      rewardDuration: 24n * 60n * 60n,
      rewardIndex: 0,
      rewardMint,
      pool,
      funder: payer.address,
      payer,
      creator,
      rewardMintProgram: TOKEN_2022_PROGRAM_ADDRESS,
    });
    await sendTransaction(svm, instructions, payer);
  });
});
