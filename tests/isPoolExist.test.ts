import { generateKeyPairSigner, lamports } from "@solana/kit";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
import { CpAmm } from "../src";
import { createSvmRpc, initializeSVM } from "./helpers";

describe("isPoolExist", () => {
  let svm: LiteSVM;
  let ammInstance: CpAmm;

  beforeEach(() => {
    svm = initializeSVM();
    ammInstance = new CpAmm(createSvmRpc(svm));
  });

  it("returns false for an address with no account", async () => {
    const { address } = await generateKeyPairSigner();

    expect(await ammInstance.isPoolExist(address)).toBe(false);
  });

  it("returns false for an address that holds lamports and no data", async () => {
    const { address } = await generateKeyPairSigner();
    svm.airdrop(address, lamports(1_000_000_000n));

    expect(await ammInstance.isPoolExist(address)).toBe(false);
  });
});
