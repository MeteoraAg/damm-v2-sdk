import { bs58 } from "@coral-xyz/anchor/dist/cjs/utils/bytes";
import { Connection, PublicKey, type FetchFn } from "@solana/web3.js";
import type { LiteSVM, SvmAccount } from "./litesvm";

type JsonRpcRequest = {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: unknown[];
};

type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: string | number;
  result?: unknown;
  error?: { code: number; message: string };
};

type AccountFilter =
  | { dataSize: number }
  | {
      memcmp: {
        offset: number;
        bytes: string;
        encoding?: "base58" | "base64";
      };
    };

type ProgramAccountsConfig = {
  filters?: AccountFilter[];
  withContext?: boolean;
};

const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const MAX_MULTIPLE_ACCOUNTS = 100;
const TOKEN_ACCOUNT_SIZE = 165;
const TOKEN_ACCOUNT_OWNER_OFFSET = 32;

// web3.js requests base64 for every account read the SDK makes.
function encodeAccount(account: SvmAccount) {
  const data = Buffer.from(account.data);
  return {
    lamports: account.lamports,
    owner: account.owner.toBase58(),
    data: [data.toString("base64"), "base64"],
    executable: account.executable,
    rentEpoch: 0,
    space: data.length,
  };
}

function readAccount(svm: LiteSVM, address: string) {
  const account = svm.getAccount(new PublicKey(address));
  return account ? encodeAccount(account) : null;
}

function containsBytes(
  data: Uint8Array,
  bytes: Uint8Array,
  offset: number,
): boolean {
  return (
    offset + bytes.length <= data.length &&
    Buffer.from(data)
      .subarray(offset, offset + bytes.length)
      .equals(bytes)
  );
}

function matchesFilter(data: Uint8Array, filter: AccountFilter): boolean {
  if ("dataSize" in filter) {
    return data.length === filter.dataSize;
  }
  const { offset, bytes, encoding = "base58" } = filter.memcmp;
  const expected =
    encoding === "base64"
      ? Buffer.from(bytes, "base64")
      : Buffer.from(bs58.decode(bytes));
  return containsBytes(data, expected, offset);
}

function respond(svm: LiteSVM, request: JsonRpcRequest): JsonRpcResponse {
  const { id, method } = request;
  const params = request.params ?? [];
  const context = { slot: Number(svm.getClock().slot) };
  const ok = (result: unknown): JsonRpcResponse => ({
    jsonrpc: "2.0",
    id,
    result,
  });
  const fail = (code: number, message: string): JsonRpcResponse => ({
    jsonrpc: "2.0",
    id,
    error: { code, message },
  });

  switch (method) {
    case "getAccountInfo":
      return ok({ context, value: readAccount(svm, params[0] as string) });
    case "getMultipleAccounts": {
      const addresses = params[0] as string[];
      if (addresses.length > MAX_MULTIPLE_ACCOUNTS) {
        return fail(
          INVALID_PARAMS,
          `Too many inputs provided; max ${MAX_MULTIPLE_ACCOUNTS}`,
        );
      }
      return ok({
        context,
        value: addresses.map((address) => readAccount(svm, address)),
      });
    }
    case "getSlot":
      return ok(context.slot);
    case "getBlockTime":
      return ok(Number(svm.getClock().unixTimestamp));
    case "getLatestBlockhash":
      return ok({
        context,
        value: {
          blockhash: svm.latestBlockhash(),
          lastValidBlockHeight: context.slot,
        },
      });
    case "getBalance": {
      const account = svm.getAccount(new PublicKey(params[0] as string));
      return ok({ context, value: account ? account.lamports : 0 });
    }
    case "getMinimumBalanceForRentExemption":
      return ok(
        Number(svm.minimumBalanceForRentExemption(BigInt(params[0] as number))),
      );
    case "getProgramAccounts": {
      const { filters = [], withContext } = (params[1] ??
        {}) as ProgramAccountsConfig;
      const value = svm
        .getProgramAccounts(new PublicKey(params[0] as string))
        .filter((account) =>
          filters.every((filter) => matchesFilter(account.data, filter)),
        )
        .map((account) => ({
          pubkey: account.address.toBase58(),
          account: encodeAccount(account),
        }));
      return ok(withContext ? { context, value } : value);
    }
    case "getTokenAccountsByOwner": {
      const owner = new PublicKey(params[0] as string).toBuffer();
      const { programId } = params[1] as { programId: string };
      return ok({
        context,
        value: svm
          .getProgramAccounts(new PublicKey(programId))
          .filter(
            (account) =>
              account.data.length >= TOKEN_ACCOUNT_SIZE &&
              containsBytes(account.data, owner, TOKEN_ACCOUNT_OWNER_OFFSET),
          )
          .map((account) => ({
            pubkey: account.address.toBase58(),
            account: encodeAccount(account),
          })),
      });
    }
    default:
      return fail(
        METHOD_NOT_FOUND,
        `LiteSVM connection does not support RPC method: ${method}`,
      );
  }
}

/**
 * A web3.js Connection whose JSON-RPC transport is served from LiteSVM state,
 * so Anchor and the SDK read the local bank instead of a live RPC node.
 */
export function createSvmConnection(svm: LiteSVM): Connection {
  const fetch: FetchFn = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as
      JsonRpcRequest | JsonRpcRequest[];
    const payload = Array.isArray(body)
      ? body.map((request) => respond(svm, request))
      : respond(svm, body);
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return new Connection("http://127.0.0.1:8899", {
    commitment: "confirmed",
    fetch,
  });
}
