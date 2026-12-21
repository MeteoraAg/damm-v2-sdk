import { describe, expect, it } from "vitest";
import { address, generateKeyPairSigner } from "@solana/kit";
import { NATIVE_MINT } from "../src/constants";
import { UnsupportedNativeMintToken2022Error } from "../src/errors";
import {
  isConfigPermissionAllow,
  validateNotNativeMintToken2022,
  validateTokenMints,
} from "../src/helpers";
import { ConfigPermission } from "../src/types";

const NATIVE_MINT_2022 = address(
  "9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP",
);

describe("ConfigPermission", () => {
  it("isConfigPermissionAllow matches Config::is_permission_allow", () => {
    const none = 0n;
    const bypass =
      1n << BigInt(ConfigPermission.CreatePoolWithoutMintValidation);

    expect(
      isConfigPermissionAllow(
        none,
        ConfigPermission.CreatePoolWithoutMintValidation,
      ),
    ).toBe(false);
    expect(
      isConfigPermissionAllow(
        bypass,
        ConfigPermission.CreatePoolWithoutMintValidation,
      ),
    ).toBe(true);
  });
});

describe("Token-2022 native mint", () => {
  it("rejects NATIVE_MINT_2022 and allows SPL wrapped SOL", () => {
    expect(() => validateNotNativeMintToken2022(NATIVE_MINT_2022)).toThrow(
      UnsupportedNativeMintToken2022Error,
    );
    expect(() => validateNotNativeMintToken2022(NATIVE_MINT)).not.toThrow();
  });

  it("validateTokenMints rejects NATIVE_MINT_2022 on either side", async () => {
    const { address: otherMint } = await generateKeyPairSigner();

    expect(() => validateTokenMints(NATIVE_MINT_2022, otherMint)).toThrow(
      UnsupportedNativeMintToken2022Error,
    );
    expect(() => validateTokenMints(otherMint, NATIVE_MINT_2022)).toThrow(
      UnsupportedNativeMintToken2022Error,
    );
    expect(() => validateTokenMints(NATIVE_MINT, otherMint)).not.toThrow();
  });
});
