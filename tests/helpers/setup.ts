import {
  generateKeyPairSigner,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import {
  TOKEN_2022_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import { DECIMALS, LAMPORTS_PER_SOL } from "./constants";
import { createAndFundWallet, sendTransaction } from "./svm";
import {
  createToken,
  createToken2022Mint,
  mintTo,
  type Token2022MintExtension,
} from "./token";

export async function transferSol(
  svm: LiteSVM,
  from: KeyPairSigner,
  to: Address,
  amount: bigint,
) {
  await sendTransaction(
    svm,
    [getTransferSolInstruction({ source: from, destination: to, amount })],
    from,
  );
}

export async function createUsersAndFund(
  svm: LiteSVM,
  payer: KeyPairSigner,
  user?: KeyPairSigner,
): Promise<KeyPairSigner> {
  const funded = user ?? (await generateKeyPairSigner());
  await transferSol(svm, payer, funded.address, LAMPORTS_PER_SOL);
  return funded;
}

export async function setupTestContext(
  svm: LiteSVM,
  rootKeypair: KeyPairSigner,
  token2022: boolean,
  extensions: Token2022MintExtension[] = [],
) {
  const admin = await createAndFundWallet(svm);
  const payer = await createAndFundWallet(svm);
  const poolCreator = await createAndFundWallet(svm);
  const user = await createAndFundWallet(svm);
  const funder = await createAndFundWallet(svm);
  const operator = await createAndFundWallet(svm);

  const rawAmount = 100_000_000n * 10n ** BigInt(DECIMALS);
  const tokenProgram = token2022
    ? TOKEN_2022_PROGRAM_ADDRESS
    : TOKEN_PROGRAM_ADDRESS;
  const createMint = () =>
    token2022
      ? createToken2022Mint(svm, rootKeypair, extensions)
      : createToken(svm, rootKeypair);

  const tokenAMint = await createMint();
  const tokenBMint = await createMint();
  const rewardMint = await createMint();

  for (const mint of [tokenAMint, tokenBMint]) {
    for (const recipient of [payer, user, poolCreator]) {
      await mintTo(
        svm,
        rootKeypair,
        mint,
        rootKeypair,
        recipient.address,
        rawAmount,
        tokenProgram,
      );
    }
  }

  for (const recipient of [funder, user]) {
    await mintTo(
      svm,
      rootKeypair,
      rewardMint,
      rootKeypair,
      recipient.address,
      rawAmount,
      tokenProgram,
    );
  }

  return {
    admin,
    payer,
    poolCreator,
    tokenAMint,
    tokenBMint,
    rewardMint,
    funder,
    user,
    operator,
  };
}
