import {
  fetchEncodedAccount,
  unwrapOption,
  type Account,
  type Address,
} from "@solana/kit";
import {
  decodeMint,
  TOKEN_2022_PROGRAM_ADDRESS,
  type Mint,
  type TransferFee,
} from "@solana-program/token-2022";
import { assertU64Amount } from "../math/utilsMath";
import type { CpAmmRpc } from "../types";

const MAX_FEE_BASIS_POINTS = 10_000;
const ONE_IN_BASIS_POINTS = 10_000n;

interface TransferFeeIncludedAmount {
  amount: bigint;
  transferFee: bigint;
}

function getEpochFee(
  mint: Account<Mint>,
  currentEpoch: bigint,
): TransferFee | null {
  const transferFeeConfig = unwrapOption(mint.data.extensions)?.find(
    (extension) => extension.__kind === "TransferFeeConfig",
  );
  if (!transferFeeConfig) {
    return null;
  }
  return currentEpoch >= transferFeeConfig.newerTransferFee.epoch
    ? transferFeeConfig.newerTransferFee
    : transferFeeConfig.olderTransferFee;
}

function calculateFee(transferFee: TransferFee, preFeeAmount: bigint): bigint {
  if (transferFee.transferFeeBasisPoints === 0 || preFeeAmount === 0n) {
    return 0n;
  }
  const numerator = preFeeAmount * BigInt(transferFee.transferFeeBasisPoints);
  const rawFee = (numerator + ONE_IN_BASIS_POINTS - 1n) / ONE_IN_BASIS_POINTS;
  return rawFee > transferFee.maximumFee ? transferFee.maximumFee : rawFee;
}

/**
 * Calculates the pre fee amount
 * @param transferFee - The transfer fee
 * @param postFeeAmount - The post fee amount
 * @returns The pre fee amount
 */
function calculatePreFeeAmount(
  transferFee: TransferFee,
  postFeeAmount: bigint,
) {
  if (postFeeAmount === 0n) {
    return 0n;
  }

  if (transferFee.transferFeeBasisPoints === 0) {
    return postFeeAmount;
  }

  const maximumFee = transferFee.maximumFee;

  if (transferFee.transferFeeBasisPoints === MAX_FEE_BASIS_POINTS) {
    return postFeeAmount + maximumFee;
  }

  const numerator = postFeeAmount * ONE_IN_BASIS_POINTS;
  const denominator =
    ONE_IN_BASIS_POINTS - BigInt(transferFee.transferFeeBasisPoints);

  const rawPreFeeAmount = (numerator + denominator - 1n) / denominator;

  if (rawPreFeeAmount - postFeeAmount >= maximumFee) {
    return postFeeAmount + maximumFee;
  }

  return rawPreFeeAmount;
}

/**
 * Calculates the inverse fee
 * @param transferFee - The transfer fee
 * @param postFeeAmount - The post fee amount
 * @returns The inverse fee
 */
function calculateInverseFee(transferFee: TransferFee, postFeeAmount: bigint) {
  const preFeeAmount = calculatePreFeeAmount(transferFee, postFeeAmount);
  return calculateFee(transferFee, preFeeAmount);
}

/**
 * Calculates the transfer fee included amount
 * @param transferFeeExcludedAmount - The transfer fee excluded amount
 * @param mint - The mint
 * @param currentEpoch - The current epoch
 * @returns The transfer fee included amount
 */
export function calculateTransferFeeIncludedAmount(
  transferFeeExcludedAmount: bigint,
  mint: Account<Mint>,
  currentEpoch: bigint,
): TransferFeeIncludedAmount {
  if (transferFeeExcludedAmount === 0n) {
    return {
      amount: 0n,
      transferFee: 0n,
    };
  }

  const epochFee = getEpochFee(mint, currentEpoch);

  if (epochFee === null) {
    return {
      amount: assertU64Amount(transferFeeExcludedAmount),
      transferFee: 0n,
    };
  }

  const transferFee =
    epochFee.transferFeeBasisPoints == MAX_FEE_BASIS_POINTS
      ? epochFee.maximumFee
      : calculateInverseFee(epochFee, transferFeeExcludedAmount);

  const transferFeeIncludedAmount = transferFeeExcludedAmount + transferFee;

  return {
    amount: assertU64Amount(transferFeeIncludedAmount),
    transferFee,
  };
}

interface TransferFeeExcludedAmount {
  amount: bigint;
  transferFee: bigint;
}

/**
 * Calculates the transfer fee excluded amount
 * @param transferFeeIncludedAmount - The transfer fee included amount
 * @param mint - The mint
 * @param currentEpoch - The current epoch
 * @returns The transfer fee excluded amount
 */
export function calculateTransferFeeExcludedAmount(
  transferFeeIncludedAmount: bigint,
  mint: Account<Mint>,
  currentEpoch: bigint,
): TransferFeeExcludedAmount {
  const epochFee = getEpochFee(mint, currentEpoch);
  if (epochFee === null) {
    return {
      amount: transferFeeIncludedAmount,
      transferFee: 0n,
    };
  }

  const transferFee = calculateFee(epochFee, transferFeeIncludedAmount);

  return {
    amount: transferFeeIncludedAmount - transferFee,
    transferFee,
  };
}

/**
 * Interface for transfer hook extension state
 */
export interface TransferHookState {
  authority: Address;
  programId: Address;
}

/**
 * Checks if a Token 2022 mint has a transfer hook extension
 * Transfer hooks prevent permissionless pool creation as they require
 * the hook program to approve transfers, which pool creation cannot satisfy.
 *
 * @param rpc - The RPC
 * @param mint - The mint address to check
 * @returns Object containing whether transfer hook exists and its state if found
 */
export async function hasTransferHookExtension(
  rpc: CpAmmRpc,
  mint: Address,
): Promise<{
  hasTransferHook: boolean;
  transferHookState?: TransferHookState;
}> {
  try {
    // First check if it's a Token 2022 mint
    const mintAccount = await fetchEncodedAccount(rpc, mint);
    if (
      !mintAccount.exists ||
      mintAccount.programAddress !== TOKEN_2022_PROGRAM_ADDRESS
    ) {
      return { hasTransferHook: false };
    }

    const transferHookExtension = unwrapOption(
      decodeMint(mintAccount).data.extensions,
    )?.find((extension) => extension.__kind === "TransferHook");

    if (transferHookExtension) {
      return {
        hasTransferHook: true,
        transferHookState: {
          authority: transferHookExtension.authority,
          programId: transferHookExtension.programId,
        },
      };
    }

    return { hasTransferHook: false };
  } catch (error) {
    // If we can't determine, assume no transfer hook to avoid false positives
    // The actual pool creation will fail with error 3007 if transfer hook exists
    return { hasTransferHook: false };
  }
}

/**
 * Validates that tokens don't have transfer hook extensions before pool creation
 * Throws an error if either token has a transfer hook extension
 *
 * @param rpc - The RPC
 * @param tokenAMint - The first token mint address
 * @param tokenBMint - The second token mint address
 * @throws Error if either token has a transfer hook extension
 */
export async function validateNoTransferHook(
  rpc: CpAmmRpc,
  tokenAMint: Address,
  tokenBMint: Address,
): Promise<void> {
  const [tokenACheck, tokenBCheck] = await Promise.all([
    hasTransferHookExtension(rpc, tokenAMint),
    hasTransferHookExtension(rpc, tokenBMint),
  ]);

  if (tokenACheck.hasTransferHook) {
    throw new Error(
      `Token A (${tokenAMint}) has a transfer hook extension. ` +
        `Transfer hook might prevent permissionless pool creation. ` +
        `Transfer hook program: ${tokenACheck.transferHookState?.programId}`,
    );
  }

  if (tokenBCheck.hasTransferHook) {
    throw new Error(
      `Token B (${tokenBMint}) has a transfer hook extension. ` +
        `Transfer hook might prevent permissionless pool creation. ` +
        `Transfer hook program: ${tokenBCheck.transferHookState?.programId}`,
    );
  }
}
