import {
  createAddressWithSeed,
  type Address,
  type GetMinimumBalanceForRentExemptionApi,
  type Instruction,
  type Rpc,
  type TransactionSigner,
} from "@solana/kit";
import {
  getAllocateWithSeedInstruction,
  getTransferSolInstruction,
} from "@solana-program/system";
import {
  getCloseAccountInstruction,
  getInitializeAccount3Instruction,
  getTokenSize,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import { NATIVE_MINT } from "../constants";
import type { CpAmmRpc } from "../types";

/**
 * A wrapped SOL account derived from `owner` and `seed`, to open before and
 * close to `destination` after the instructions that fill it, so its balance
 * arrives at `destination` as SOL with the account's rent.
 */
export async function getTemporaryWrappedSolAccount(params: {
  rpc: CpAmmRpc;
  payer: TransactionSigner;
  owner: TransactionSigner;
  seed: string;
  destination: Address;
}): Promise<{
  address: Address;
  openInstructions: Instruction[];
  closeInstruction: Instruction;
}> {
  const { rpc, payer, owner, seed, destination } = params;
  const address = await createAddressWithSeed({
    baseAddress: owner.address,
    seed,
    programAddress: TOKEN_PROGRAM_ADDRESS,
  });
  const accountSize = getTokenSize();
  // Not part of CpAmmRpc, so a caller's own RPC type does not have to list it
  const rent = await (
    rpc as CpAmmRpc & Rpc<GetMinimumBalanceForRentExemptionApi>
  )
    .getMinimumBalanceForRentExemption(BigInt(accountSize))
    .send();
  return {
    address,
    // createAccountWithSeed fails when the address already holds lamports, so
    // fund and allocate it separately
    openInstructions: [
      getTransferSolInstruction({
        source: payer,
        destination: address,
        amount: rent,
      }),
      getAllocateWithSeedInstruction({
        newAccount: address,
        baseAccount: owner,
        base: owner.address,
        seed,
        space: accountSize,
        programAddress: TOKEN_PROGRAM_ADDRESS,
      }),
      getInitializeAccount3Instruction(
        { account: address, mint: NATIVE_MINT, owner: owner.address },
        { programAddress: TOKEN_PROGRAM_ADDRESS },
      ),
    ],
    closeInstruction: getCloseAccountInstruction(
      { account: address, destination, owner },
      { programAddress: TOKEN_PROGRAM_ADDRESS },
    ),
  };
}
