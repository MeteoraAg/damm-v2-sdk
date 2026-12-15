import type { KeyPairSigner, Rpc, SolanaRpcApi } from "@solana/kit";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
import { getTokenDecimals } from "../src";
import {
  createAndFundWallet,
  createSvmRpc,
  createToken,
  createToken2022Mint,
  DECIMALS,
  getOrCreateAssociatedTokenAccount,
  initializeSVM,
} from "./helpers";

describe("getTokenDecimals", () => {
  let svm: LiteSVM;
  let rpc: Rpc<SolanaRpcApi>;
  let payer: KeyPairSigner;

  beforeEach(async () => {
    svm = initializeSVM();
    rpc = createSvmRpc(svm);
    payer = await createAndFundWallet(svm);
  });

  it("reads the decimals of an SPL Token mint", async () => {
    const mint = await createToken(svm, payer);

    expect(await getTokenDecimals(rpc, mint)).toBe(DECIMALS);
  });

  it("reads the decimals of a Token 2022 mint with an extension", async () => {
    const mint = await createToken2022Mint(svm, payer, [
      { type: "MintCloseAuthority" },
    ]);

    expect(await getTokenDecimals(rpc, mint)).toBe(DECIMALS);
  });

  it("rejects a token account", async () => {
    const mint = await createToken(svm, payer);
    const tokenAccount = await getOrCreateAssociatedTokenAccount(
      svm,
      payer,
      mint,
      payer.address,
    );

    await expect(getTokenDecimals(rpc, tokenAccount)).rejects.toThrow(
      "is not a token mint",
    );
  });

  it("rejects an account another program owns", async () => {
    const wallet = await createAndFundWallet(svm);

    await expect(getTokenDecimals(rpc, wallet.address)).rejects.toThrow(
      "is not a token mint",
    );
  });
});
