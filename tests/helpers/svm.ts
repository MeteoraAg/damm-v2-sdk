import fs from "node:fs";
import path from "node:path";
import { BN } from "@coral-xyz/anchor";
import {
  MINT_SIZE,
  MintLayout,
  NATIVE_MINT,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Signer,
  Transaction,
} from "@solana/web3.js";
import { FailedTransactionMetadata, type TransactionMetadata } from "litesvm";
import { expect } from "vitest";
import { LOCAL_ADMIN_KEYPAIR } from "./admin";
import { CP_AMM_PROGRAM_ID } from "./constants";
import { LiteSVM } from "./litesvm";

function programSoPath(): string {
  const soPath =
    process.env.CP_AMM_SO_PATH ??
    path.resolve(__dirname, "../fixtures/cp_amm.so");

  if (!fs.existsSync(soPath)) {
    throw new Error(
      `Program binary not found at ${soPath}. Set CP_AMM_SO_PATH to a built program binary.`,
    );
  }

  return soPath;
}

/** Writes the SPL Token native mint, which LiteSVM does not ship. */
function createNativeMint(svm: LiteSVM) {
  const data = Buffer.alloc(MINT_SIZE);
  MintLayout.encode(
    {
      mintAuthorityOption: 0,
      mintAuthority: PublicKey.default,
      supply: BigInt(0),
      decimals: 9,
      isInitialized: true,
      freezeAuthorityOption: 0,
      freezeAuthority: PublicKey.default,
    },
    data,
  );
  svm.setAccount(NATIVE_MINT, {
    lamports: Number(svm.minimumBalanceForRentExemption(BigInt(MINT_SIZE))),
    data,
    owner: TOKEN_PROGRAM_ID,
    executable: false,
  });
}

export function initializeSVM(): LiteSVM {
  const svm = new LiteSVM();
  svm.addProgramFromFile(CP_AMM_PROGRAM_ID, programSoPath());
  createNativeMint(svm);
  // The clock starts at timestamp 0, so an unfunded reward (duration end 0) would still count as running.
  const clock = svm.getClock();
  clock.unixTimestamp = BigInt(1_700_000_000);
  svm.setClock(clock);
  svm.airdrop(LOCAL_ADMIN_KEYPAIR.publicKey, BigInt(100 * LAMPORTS_PER_SOL));
  return svm;
}

export function createAndFundWallet(
  svm: LiteSVM,
  keypair = Keypair.generate(),
): Keypair {
  svm.airdrop(keypair.publicKey, BigInt(1000 * LAMPORTS_PER_SOL));
  return keypair;
}

/**
 * Signs and sends `transaction`, with the first signer as fee payer unless one is set.
 */
export function sendTransaction(
  svm: LiteSVM,
  transaction: Transaction,
  signers: Signer[],
): TransactionMetadata {
  transaction.recentBlockhash = svm.latestBlockhash();
  if (!transaction.feePayer) {
    transaction.feePayer = signers[0].publicKey;
  }
  transaction.sign(...signers);

  const result = svm.sendTransaction(transaction);
  svm.expireBlockhash();

  if (result instanceof FailedTransactionMetadata) {
    throw new Error(result.meta().prettyLogs());
  }
  return result;
}

/**
 * Appends a 400,000 compute unit limit instruction, then signs and sends `transaction`.
 */
export function executeTransaction(
  svm: LiteSVM,
  transaction: Transaction,
  signers: Signer[],
): TransactionMetadata {
  transaction.add(
    ComputeBudgetProgram.setComputeUnitLimit({
      units: 400_000,
    }),
  );
  return sendTransaction(svm, transaction, signers);
}

/**
 * Expects `fn` to throw with a custom program error message containing `hexCode`.
 */
export async function expectProgramError(
  fn: () => Promise<void>,
  hexCode: string,
) {
  let threw = false;
  try {
    await fn();
  } catch (err) {
    threw = true;
    const message = err instanceof Error ? err.message : String(err);
    expect(
      message.includes(hexCode),
      `expected error ${hexCode} but got: ${message}`,
    ).toBe(true);
  }
  expect(threw, "expected transaction to fail but it succeeded").toBe(true);
}

/**
 * Advances the clock forward by the given number of seconds.
 */
export function advanceTimeBy(svm: LiteSVM, seconds: number) {
  const clock = svm.getClock();
  clock.unixTimestamp += BigInt(seconds);
  svm.setClock(clock);
}

export function warpSlotBy(svm: LiteSVM, slots: BN) {
  svm.warpToSlot(svm.getClock().slot + BigInt(slots.toString()));
}
