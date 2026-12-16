import { BN, Program } from "@coral-xyz/anchor";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { deriveOperatorAddress } from "../../src";
import type { CpAmm as CpAmmTypes } from "../../src/idl/cp_amm";
import type { LiteSVM } from "./litesvm";
import { sendTransaction } from "./svm";

export enum OperatorPermission {
  CreateConfigKey = 0,
  RemoveConfigKey = 1,
  CreateTokenBadge = 2,
  CloseTokenBadge = 3,
  SetPoolStatus = 4,
  InitializeReward = 5,
  UpdateRewardDuration = 6,
  UpdateRewardFunder = 7,
  UpdatePoolFees = 8,
  ClaimProtocolFee = 9,
  ZapProtocolFee = 10,
  FixPool = 11,
}

export function encodePermissions(permissions: OperatorPermission[]): BN {
  return permissions.reduce((acc, perm) => {
    return acc.or(new BN(1).shln(perm));
  }, new BN(0));
}

export type CreateOperatorParams = {
  admin: Keypair;
  whitelistAddress: PublicKey;
  permission: BN;
};

export async function createOperator(
  svm: LiteSVM,
  program: Program<CpAmmTypes>,
  params: CreateOperatorParams,
): Promise<PublicKey> {
  const { admin, whitelistAddress, permission } = params;
  const operator = deriveOperatorAddress(whitelistAddress);

  const transaction = await program.methods
    .createOperatorAccount(permission)
    .accountsPartial({
      operator,
      whitelistedAddress: whitelistAddress,
      signer: admin.publicKey,
      payer: admin.publicKey,
      systemProgram: SystemProgram.programId,
    })
    .transaction();

  sendTransaction(svm, transaction, [admin]);
  return operator;
}
