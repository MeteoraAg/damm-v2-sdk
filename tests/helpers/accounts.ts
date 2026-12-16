import { BN, Program } from "@coral-xyz/anchor";
import { AccountLayout } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import type { PoolState, PositionState } from "../../src";
import type { CpAmm as CpAmmTypes } from "../../src/idl/cp_amm";
import type { LiteSVM } from "./litesvm";

function readAccountData(svm: LiteSVM, address: PublicKey): Buffer {
  const account = svm.getAccount(address);
  if (!account) {
    throw new Error(`account ${address.toBase58()} not found`);
  }
  return Buffer.from(account.data);
}

export function getPool(
  svm: LiteSVM,
  program: Program<CpAmmTypes>,
  pool: PublicKey,
): PoolState {
  return program.coder.accounts.decode("pool", readAccountData(svm, pool));
}

export function getPosition(
  svm: LiteSVM,
  program: Program<CpAmmTypes>,
  position: PublicKey,
): PositionState {
  return program.coder.accounts.decode(
    "position",
    readAccountData(svm, position),
  );
}

/**
 * Returns the SPL token balance of a token account, or 0 if it does not exist.
 */
export function getBalance(svm: LiteSVM, ata: PublicKey): BN {
  const account = svm.getAccount(ata);
  if (!account) return new BN(0);
  return new BN(
    AccountLayout.decode(Buffer.from(account.data)).amount.toString(),
  );
}
