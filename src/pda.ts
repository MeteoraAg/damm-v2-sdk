import {
  getAddressEncoder,
  getProgramDerivedAddress,
  type Address,
  type ReadonlyUint8Array,
} from "@solana/kit";
import {
  CUSTOMIZABLE_POOL_PREFIX,
  findConfigPda,
  findOperatorPda,
  findPositionNftAccountPda,
  findPositionPda,
  findRewardVaultPda,
  findTokenAVaultPda,
  findTokenBadgePda,
  CP_AMM_PROGRAM_ADDRESS,
  POOL_AUTHORITY_PREFIX,
  POOL_PREFIX,
} from "./generated";
import { ACCESS_REGISTRY_PROGRAM_ADDRESS } from "./constants";

const addressEncoder = getAddressEncoder();

function isGreater(key1: ReadonlyUint8Array, key2: ReadonlyUint8Array) {
  const index = key1.findIndex((byte, i) => byte !== key2[i]);
  return index !== -1 && key1[index] > key2[index];
}

// Private function: Only use to derive pool account
export function getFirstKey(key1: Address, key2: Address) {
  const buf1 = addressEncoder.encode(key1);
  const buf2 = addressEncoder.encode(key2);
  // Buf1 > buf2
  return isGreater(buf1, buf2) ? buf1 : buf2;
}

export function getSecondKey(key1: Address, key2: Address) {
  const buf1 = addressEncoder.encode(key1);
  const buf2 = addressEncoder.encode(key2);
  // Buf1 > buf2
  return isGreater(buf1, buf2) ? buf2 : buf1;
}

async function derive(
  seeds: (ReadonlyUint8Array | string)[],
): Promise<Address> {
  const [address] = await getProgramDerivedAddress({
    programAddress: CP_AMM_PROGRAM_ADDRESS,
    seeds,
  });
  return address;
}

export function derivePoolAuthority(): Promise<Address> {
  return derive([POOL_AUTHORITY_PREFIX]);
}

export async function deriveConfigAddress(index: bigint): Promise<Address> {
  const [address] = await findConfigPda({ index });
  return address;
}

export function derivePoolAddress(
  config: Address,
  tokenAMint: Address,
  tokenBMint: Address,
): Promise<Address> {
  return derive([
    POOL_PREFIX,
    addressEncoder.encode(config),
    getFirstKey(tokenAMint, tokenBMint),
    getSecondKey(tokenAMint, tokenBMint),
  ]);
}

export async function derivePositionAddress(
  positionNft: Address,
): Promise<Address> {
  const [address] = await findPositionPda({ positionNftMint: positionNft });
  return address;
}

export async function deriveTokenVaultAddress(
  tokenMint: Address,
  pool: Address,
): Promise<Address> {
  const [address] = await findTokenAVaultPda({ tokenAMint: tokenMint, pool });
  return address;
}

export async function deriveRewardVaultAddress(
  pool: Address,
  rewardIndex: number,
): Promise<Address> {
  const [address] = await findRewardVaultPda({ pool, rewardIndex });
  return address;
}

export function deriveCustomizablePoolAddress(
  tokenAMint: Address,
  tokenBMint: Address,
): Promise<Address> {
  return derive([
    CUSTOMIZABLE_POOL_PREFIX,
    getFirstKey(tokenAMint, tokenBMint),
    getSecondKey(tokenAMint, tokenBMint),
  ]);
}

export async function deriveTokenBadgeAddress(
  tokenMint: Address,
): Promise<Address> {
  const [address] = await findTokenBadgePda({ tokenMint });
  return address;
}

export async function deriveAccessRegistryTokenBadgeAddress(
  tokenMint: Address,
): Promise<Address> {
  const [address] = await getProgramDerivedAddress({
    programAddress: ACCESS_REGISTRY_PROGRAM_ADDRESS,
    seeds: ["token_badge", addressEncoder.encode(tokenMint)],
  });
  return address;
}

/** @deprecated The program no longer has this account. */
export function deriveClaimFeeOperatorAddress(
  operator: Address,
): Promise<Address> {
  return derive(["cf_operator", addressEncoder.encode(operator)]);
}

export async function derivePositionNftAccount(
  positionNftMint: Address,
): Promise<Address> {
  const [address] = await findPositionNftAccountPda({ positionNftMint });
  return address;
}

export async function deriveOperatorAddress(
  whitelistedAddress: Address,
): Promise<Address> {
  const [address] = await findOperatorPda({ whitelistedAddress });
  return address;
}

export function deriveEventAuthority(): Promise<Address> {
  return derive(["__event_authority"]);
}
