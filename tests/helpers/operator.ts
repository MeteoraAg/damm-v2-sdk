import {
  getProgramDerivedAddress,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import type { LiteSVM } from "litesvm";
import {
  CP_AMM_PROGRAM_ADDRESS,
  getCreateDynamicConfigInstruction,
  getCreateOperatorAccountInstruction,
} from "../../src/generated";
import { deriveConfigAddress, deriveOperatorAddress } from "../../src/pda";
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

export function encodePermissions(permissions: OperatorPermission[]): bigint {
  return permissions.reduce((acc, perm) => acc | (1n << BigInt(perm)), 0n);
}

export type CreateOperatorParams = {
  admin: KeyPairSigner;
  whitelistAddress: Address;
  permission: bigint;
};

async function deriveEventAuthority(): Promise<Address> {
  const [address] = await getProgramDerivedAddress({
    programAddress: CP_AMM_PROGRAM_ADDRESS,
    seeds: ["__event_authority"],
  });
  return address;
}

export async function createOperator(
  svm: LiteSVM,
  params: CreateOperatorParams,
): Promise<Address> {
  const { admin, whitelistAddress, permission } = params;
  const operator = await deriveOperatorAddress(whitelistAddress);

  await sendTransaction(
    svm,
    [
      getCreateOperatorAccountInstruction({
        operator,
        whitelistedAddress: whitelistAddress,
        signer: admin,
        payer: admin,
        permission,
      }),
    ],
    admin,
  );
  return operator;
}

export async function createDynamicConfig(
  svm: LiteSVM,
  admin: KeyPairSigner,
  index: bigint,
  poolCreatorAuthority: Address,
): Promise<Address> {
  const [config, operator, eventAuthority] = await Promise.all([
    deriveConfigAddress(index),
    deriveOperatorAddress(admin.address),
    deriveEventAuthority(),
  ]);

  await sendTransaction(
    svm,
    [
      getCreateDynamicConfigInstruction({
        config,
        operator,
        signer: admin,
        payer: admin,
        eventAuthority,
        program: CP_AMM_PROGRAM_ADDRESS,
        index,
        configParameters: { poolCreatorAuthority, permission: 0n },
      }),
    ],
    admin,
  );
  return config;
}
