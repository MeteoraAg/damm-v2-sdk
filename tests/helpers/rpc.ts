import {
  containsBytes,
  createSolanaRpcFromTransport,
  getAddressEncoder,
  getBase58Encoder,
  getBase64Decoder,
  getBase64Encoder,
  type Address,
  type EncodedAccount,
  type ReadonlyUint8Array,
  type Rpc,
  type SolanaRpcApi,
} from "@solana/kit";
import { getTokenSize } from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";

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
  | { dataSize: number | bigint }
  | {
      memcmp: {
        offset: number | bigint;
        bytes: string;
        encoding: "base58" | "base64";
      };
    };

type ProgramAccountsConfig = { filters?: AccountFilter[] };

const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const MAX_MULTIPLE_ACCOUNTS = 100;
const TOKEN_ACCOUNT_OWNER_OFFSET = 32;

const addressEncoder = getAddressEncoder();
const filterEncoders = {
  base58: getBase58Encoder(),
  base64: getBase64Encoder(),
};

// Kit requests base64 for every account read the SDK makes.
function encodeAccount(account: EncodedAccount) {
  return {
    lamports: account.lamports,
    owner: account.programAddress,
    data: [getBase64Decoder().decode(account.data), "base64"],
    executable: account.executable,
    rentEpoch: 0,
    space: account.data.length,
  };
}

function readAccount(svm: LiteSVM, address: Address) {
  const account = svm.getAccount(address);
  return account.exists ? encodeAccount(account) : null;
}

function matchesFilter(
  data: ReadonlyUint8Array,
  filter: AccountFilter,
): boolean {
  if ("dataSize" in filter) {
    return data.length === Number(filter.dataSize);
  }
  return containsBytes(
    data,
    filterEncoders[filter.memcmp.encoding].encode(filter.memcmp.bytes),
    Number(filter.memcmp.offset),
  );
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
      return ok({ context, value: readAccount(svm, params[0] as Address) });
    case "getMultipleAccounts": {
      const addresses = params[0] as Address[];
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
    case "getProgramAccounts": {
      const { filters = [] } = params[1] as ProgramAccountsConfig;
      return ok(
        svm
          .getProgramAccounts(params[0] as Address)
          .filter((account) =>
            filters.every((filter) => matchesFilter(account.data, filter)),
          )
          .map((account) => ({
            pubkey: account.address,
            account: encodeAccount(account),
          })),
      );
    }
    case "getTokenAccountsByOwner": {
      const owner = addressEncoder.encode(params[0] as Address);
      const { programId } = params[1] as { programId: Address };
      return ok({
        context,
        value: svm
          .getProgramAccounts(programId)
          .filter(
            (account) =>
              account.data.length >= getTokenSize() &&
              containsBytes(account.data, owner, TOKEN_ACCOUNT_OWNER_OFFSET),
          )
          .map((account) => ({
            pubkey: account.address,
            account: encodeAccount(account),
          })),
      });
    }
    default:
      return fail(
        METHOD_NOT_FOUND,
        `LiteSVM RPC does not support method: ${method}`,
      );
  }
}

/**
 * A Kit RPC whose JSON-RPC transport is served from LiteSVM state, so the SDK
 * reads the local bank instead of a live RPC node.
 */
export function createSvmRpc(svm: LiteSVM): Rpc<SolanaRpcApi> {
  return createSolanaRpcFromTransport(
    async <TResponse>({ payload }: { payload: unknown }) =>
      respond(svm, payload as JsonRpcRequest) as TResponse,
  );
}
