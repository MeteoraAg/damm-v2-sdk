import { BN } from "@coral-xyz/anchor";
import { ExtensionType } from "@solana/spl-token";
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { DECIMALS } from "./constants";
import type { LiteSVM } from "./litesvm";
import { createAndFundWallet, sendTransaction } from "./svm";
import { createToken, createToken2022, mintTo, mintToToken2022 } from "./token";

export function transferSol(
  svm: LiteSVM,
  from: Keypair,
  to: PublicKey,
  amount: BN,
) {
  const systemTransferIx = SystemProgram.transfer({
    fromPubkey: from.publicKey,
    toPubkey: to,
    lamports: BigInt(amount.toString()),
  });

  sendTransaction(svm, new Transaction().add(systemTransferIx), [from]);
}

export function createUsersAndFund(
  svm: LiteSVM,
  payer: Keypair,
  user?: Keypair,
): Keypair {
  if (!user) {
    user = Keypair.generate();
  }

  transferSol(svm, payer, user.publicKey, new BN(LAMPORTS_PER_SOL));

  return user;
}

export function setupTestContext(
  svm: LiteSVM,
  rootKeypair: Keypair,
  token2022: boolean,
  extensions?: ExtensionType[],
) {
  const [admin, payer, poolCreator, user, funder, operator] = Array.from(
    { length: 6 },
    () => createAndFundWallet(svm),
  );

  const rawAmount = 100_000_000 * 10 ** DECIMALS; // 1 millions

  const tokenAMintKeypair = Keypair.generate();
  const tokenBMintKeypair = Keypair.generate();
  const rewardMintKeypair = Keypair.generate();

  if (token2022) {
    createToken2022(svm, rootKeypair, tokenAMintKeypair, extensions);
    createToken2022(svm, rootKeypair, tokenBMintKeypair, extensions);
    createToken2022(svm, rootKeypair, rewardMintKeypair, extensions);

    for (const publicKey of [
      payer.publicKey,
      user.publicKey,
      poolCreator.publicKey,
    ]) {
      mintToToken2022(
        svm,
        rootKeypair,
        rootKeypair,
        tokenAMintKeypair.publicKey,
        publicKey,
        BigInt(rawAmount),
      );
    }

    for (const publicKey of [
      payer.publicKey,
      user.publicKey,
      poolCreator.publicKey,
    ]) {
      mintToToken2022(
        svm,
        rootKeypair,
        rootKeypair,
        tokenBMintKeypair.publicKey,
        publicKey,
        BigInt(rawAmount),
      );
    }

    mintToToken2022(
      svm,
      rootKeypair,
      rootKeypair,
      rewardMintKeypair.publicKey,
      funder.publicKey,
      BigInt(rawAmount),
    );

    mintToToken2022(
      svm,
      rootKeypair,
      rootKeypair,
      rewardMintKeypair.publicKey,
      user.publicKey,
      BigInt(rawAmount),
    );
  } else {
    createToken(svm, rootKeypair, tokenAMintKeypair, rootKeypair.publicKey);
    createToken(svm, rootKeypair, tokenBMintKeypair, rootKeypair.publicKey);
    createToken(svm, rootKeypair, rewardMintKeypair, rootKeypair.publicKey);

    for (const publicKey of [
      payer.publicKey,
      user.publicKey,
      poolCreator.publicKey,
    ]) {
      mintTo(
        svm,
        rootKeypair,
        tokenAMintKeypair.publicKey,
        rootKeypair,
        publicKey,
        BigInt(rawAmount),
      );
    }

    for (const publicKey of [
      payer.publicKey,
      user.publicKey,
      poolCreator.publicKey,
    ]) {
      mintTo(
        svm,
        rootKeypair,
        tokenBMintKeypair.publicKey,
        rootKeypair,
        publicKey,
        BigInt(rawAmount),
      );
    }

    mintTo(
      svm,
      rootKeypair,
      rewardMintKeypair.publicKey,
      rootKeypair,
      funder.publicKey,
      BigInt(rawAmount),
    );

    mintTo(
      svm,
      rootKeypair,
      rewardMintKeypair.publicKey,
      rootKeypair,
      user.publicKey,
      BigInt(rawAmount),
    );
  }

  return {
    admin,
    payer,
    poolCreator,
    tokenAMint: tokenAMintKeypair.publicKey,
    tokenBMint: tokenBMintKeypair.publicKey,
    rewardMint: rewardMintKeypair.publicKey,
    funder,
    user,
    operator,
  };
}
