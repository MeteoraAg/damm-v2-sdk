import { assertAccountExists, type Address } from "@solana/kit";
import type { LiteSVM } from "litesvm";
import { getPoolDecoder, getPositionDecoder } from "../../src/generated";
import type { PoolState, PositionState } from "../../src/types";

export function getPool(svm: LiteSVM, pool: Address): PoolState {
  const account = svm.getAccount(pool);
  assertAccountExists(account);
  return getPoolDecoder().decode(account.data);
}

export function getPosition(svm: LiteSVM, position: Address): PositionState {
  const account = svm.getAccount(position);
  assertAccountExists(account);
  return getPositionDecoder().decode(account.data);
}
