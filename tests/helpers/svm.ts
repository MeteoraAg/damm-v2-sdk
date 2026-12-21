import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  appendTransactionMessageInstructions,
  createTransactionMessage,
  generateKeyPairSigner,
  lamports,
  pipe,
  setTransactionMessageComputeUnitLimit,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  setTransactionMessageLoadedAccountsDataSizeLimit,
  signTransactionMessageWithSigners,
  type Instruction,
  type KeyPairSigner,
  type TransactionSigner,
} from "@solana/kit";
import {
  FailedTransactionMetadata,
  LiteSVM,
  type TransactionMetadata,
} from "litesvm";
import { expect } from "vitest";
import { CP_AMM_PROGRAM_ADDRESS } from "../../src/generated";
import { LOCAL_ADMIN_KEYPAIR } from "./admin";
import { LAMPORTS_PER_SOL } from "./constants";

const helpersDir = path.dirname(fileURLToPath(import.meta.url));

function programSoPath(): string {
  const soPath =
    process.env.CP_AMM_SO_PATH ??
    path.resolve(helpersDir, "../fixtures/cp_amm.so");

  if (!fs.existsSync(soPath)) {
    throw new Error(
      `Program binary not found at ${soPath}. Set CP_AMM_SO_PATH to a built program binary.`,
    );
  }

  return soPath;
}

export function initializeSVM(): LiteSVM {
  const svm = new LiteSVM();
  svm.addProgramFromFile(CP_AMM_PROGRAM_ADDRESS, programSoPath());
  // The clock starts at timestamp 0, so an unfunded reward (duration end 0) would still count as running.
  const clock = svm.getClock();
  clock.unixTimestamp = 1_700_000_000n;
  svm.setClock(clock);
  svm.airdrop(LOCAL_ADMIN_KEYPAIR.address, lamports(100n * LAMPORTS_PER_SOL));
  return svm;
}

export async function createAndFundWallet(
  svm: LiteSVM,
): Promise<KeyPairSigner> {
  const wallet = await generateKeyPairSigner();
  svm.airdrop(wallet.address, lamports(1000n * LAMPORTS_PER_SOL));
  return wallet;
}

/**
 * Sends `instructions` as one v1 transaction, signed by `payer` and by every
 * signer the instructions carry.
 */
export async function sendTransaction(
  svm: LiteSVM,
  instructions: readonly Instruction[],
  payer: TransactionSigner,
): Promise<TransactionMetadata> {
  const message = pipe(
    createTransactionMessage({ version: 1 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: svm.latestBlockhash(), lastValidBlockHeight: 0n },
        m,
      ),
    (m) => setTransactionMessageComputeUnitLimit(1_400_000, m),
    (m) =>
      setTransactionMessageLoadedAccountsDataSizeLimit(64 * 1024 * 1024, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const result = svm.sendTransaction(
    await signTransactionMessageWithSigners(message),
  );
  svm.expireBlockhash();

  if (result instanceof FailedTransactionMetadata) {
    throw new Error(result.meta().prettyLogs());
  }
  return result;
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
