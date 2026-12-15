import {
  AccountRole,
  assertAccountExists,
  fetchEncodedAccount,
  getBase58Decoder,
  getBase64Encoder,
  isSome,
  type Address,
  type Base58EncodedBytes,
  type Base64EncodedBytes,
  type EncodedAccount,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCloseAccountInstruction,
  getCreateAssociatedTokenIdempotentInstruction,
  getMintDecoder,
  getMintSize,
  getMultisigSize,
  getSyncNativeInstructionDataEncoder,
  getTokenDecoder,
  getTokenSize,
  TOKEN_2022_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import { NATIVE_MINT } from "../constants";
import type { CpAmmRpc } from "../types";

type PositionNftAccount = {
  positionNft: Address;
  positionNftAccount: Address;
};

const base58Decoder = getBase58Decoder();
const base64Encoder = getBase64Encoder();
const tokenDecoder = getTokenDecoder();

// Decodes the base layout only. The decoder throws on a Token 2022 extension
// type it does not know, and the wallet's other token accounts can hold any.
function decodeTokenAccount(data: Base64EncodedBytes) {
  return tokenDecoder.decode(
    base64Encoder.encode(data).subarray(0, getTokenSize()),
  );
}

// A token account's `amount` of 1 as a u64, and a `delegateOption` of Some as a u32.
const AMOUNT_ONE = base58Decoder.decode(
  Uint8Array.of(1, 0, 0, 0, 0, 0, 0, 0),
) as Base58EncodedBytes;
const DELEGATE_SOME = base58Decoder.decode(
  Uint8Array.of(1, 0, 0, 0),
) as Base58EncodedBytes;

const ACCOUNT_TYPE_MINT = 1;

// A mint is the base layout alone or, with Token 2022 extensions, the base
// layout padded to the size of a token account, then the account type.
function isMint(account: EncodedAccount): boolean {
  const { data, programAddress } = account;
  if (
    programAddress !== TOKEN_PROGRAM_ADDRESS &&
    programAddress !== TOKEN_2022_PROGRAM_ADDRESS
  ) {
    return false;
  }
  return (
    data.length === getMintSize() ||
    (data.length > getTokenSize() &&
      data.length !== getMultisigSize() &&
      data[getTokenSize()] === ACCOUNT_TYPE_MINT)
  );
}

/**
 * Gets the token program
 * @param flag - The flag
 * @returns The token program
 */
export function getTokenProgram(flag: number): Address {
  return flag == 0 ? TOKEN_PROGRAM_ADDRESS : TOKEN_2022_PROGRAM_ADDRESS;
}

/**
 * Gets the token decimals
 * @param rpc - The RPC
 * @param mint - The mint
 * @returns The token decimals
 */
export const getTokenDecimals = async (
  rpc: CpAmmRpc,
  mint: Address,
): Promise<number> => {
  const account = await fetchEncodedAccount(rpc, mint);
  assertAccountExists(account);
  if (!isMint(account)) {
    throw new Error(`Account ${mint} is not a token mint`);
  }
  return getMintDecoder().decode(account.data.subarray(0, getMintSize()))
    .decimals;
};

/**
 * Gets the or creates the ATA instruction
 * @param tokenMint - The token mint
 * @param owner - The owner
 * @param payer - The payer
 * @param tokenProgram - The token program
 * @returns The ATA instruction
 */
export const getOrCreateATAInstruction = async (
  tokenMint: Address,
  owner: Address,
  payer: TransactionSigner,
  tokenProgram: Address,
): Promise<{ ataPubkey: Address; ix: Instruction }> => {
  const [ataPubkey] = await findAssociatedTokenPda({
    mint: tokenMint,
    owner,
    tokenProgram,
  });

  const ix = getCreateAssociatedTokenIdempotentInstruction({
    payer,
    ata: ataPubkey,
    owner,
    mint: tokenMint,
    tokenProgram,
  });

  return { ataPubkey, ix };
};

/**
 * Gets the wrap SOL instruction
 * @param from - The from
 * @param to - The to
 * @param amount - The amount
 * @returns The wrap SOL instruction
 */
export const wrapSOLInstruction = (
  from: TransactionSigner,
  to: Address,
  amount: bigint,
): Instruction[] => {
  return [
    getTransferSolInstruction({ source: from, destination: to, amount }),
    // The client's SyncNative builder adds the rent sysvar, which the SPL
    // Token program does not read.
    {
      programAddress: TOKEN_PROGRAM_ADDRESS,
      accounts: [{ address: to, role: AccountRole.WRITABLE }],
      data: getSyncNativeInstructionDataEncoder().encode({}),
    },
  ];
};

/**
 * Gets the unwrap SOL instruction
 * @param owner - The owner
 * @param receiver - The receiver
 * @returns The unwrap SOL instruction
 */
export const unwrapSOLInstruction = async (
  owner: TransactionSigner,
  receiver: Address = owner.address,
): Promise<Instruction> => {
  const [wSolATAAccount] = await findAssociatedTokenPda({
    mint: NATIVE_MINT,
    owner: owner.address,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  return getCloseAccountInstruction(
    { account: wSolATAAccount, destination: receiver, owner },
    { programAddress: TOKEN_PROGRAM_ADDRESS },
  );
};

/**
 * Gets all the user position NFT accounts
 * @param rpc - The RPC
 * @param user - The user
 * @returns The user position NFT accounts
 */
export async function getAllUserPositionNftAccount(
  rpc: CpAmmRpc,
  user: Address,
): Promise<PositionNftAccount[]> {
  const tokenAccountsRaw = await rpc
    .getProgramAccounts(TOKEN_2022_PROGRAM_ADDRESS, {
      encoding: "base64",
      filters: [
        {
          memcmp: { offset: 32n, bytes: user, encoding: "base58" },
        },
        {
          memcmp: { offset: 64n, bytes: AMOUNT_ONE, encoding: "base58" },
        },
      ],
    })
    .send();

  return tokenAccountsRaw.map(({ account, pubkey }) => ({
    positionNft: decodeTokenAccount(account.data[0]).mint,
    positionNftAccount: pubkey,
  }));
}

/**
 * Gets all the position NFT accounts by owner
 * @param rpc - The RPC
 * @param user - The user
 * @returns The position NFT accounts by owner
 */
export async function getAllPositionNftAccountByOwner(
  rpc: CpAmmRpc,
  user: Address,
): Promise<PositionNftAccount[]> {
  const tokenAccounts = await rpc
    .getTokenAccountsByOwner(
      user,
      { programId: TOKEN_2022_PROGRAM_ADDRESS },
      { encoding: "base64" },
    )
    .send();

  const userPositionNftAccount: PositionNftAccount[] = [];
  for (const { account, pubkey } of tokenAccounts.value) {
    const tokenAccountData = decodeTokenAccount(account.data[0]);
    if (tokenAccountData.amount === 1n) {
      userPositionNftAccount.push({
        positionNft: tokenAccountData.mint,
        positionNftAccount: pubkey,
      });
    }
  }

  return userPositionNftAccount;
}

/**
 * Gets all the position NFT accounts by delegate
 * @param rpc - The RPC
 * @param delegate - The delegate
 * @returns The position NFT accounts by delegate
 */
export async function getAllPositionNftAccountByDelegate(
  rpc: CpAmmRpc,
  delegate: Address,
): Promise<PositionNftAccount[]> {
  const tokenAccountsRaw = await rpc
    .getProgramAccounts(TOKEN_2022_PROGRAM_ADDRESS, {
      encoding: "base64",
      filters: [
        {
          memcmp: { offset: 76n, bytes: delegate, encoding: "base58" },
        },
        {
          memcmp: { offset: 72n, bytes: DELEGATE_SOME, encoding: "base58" },
        },
        {
          memcmp: { offset: 64n, bytes: AMOUNT_ONE, encoding: "base58" },
        },
      ],
    })
    .send();

  const delegatedPositionNftAccount: PositionNftAccount[] = [];
  for (const { account, pubkey } of tokenAccountsRaw) {
    const tokenAccountData = decodeTokenAccount(account.data[0]);
    if (
      isSome(tokenAccountData.delegate) &&
      tokenAccountData.delegate.value === delegate &&
      tokenAccountData.amount === 1n
    ) {
      delegatedPositionNftAccount.push({
        positionNft: tokenAccountData.mint,
        positionNftAccount: pubkey,
      });
    }
  }

  return delegatedPositionNftAccount;
}
