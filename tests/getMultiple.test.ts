import { generateKeyPairSigner, type Address } from "@solana/kit";
import type { LiteSVM } from "litesvm";
import { beforeEach, describe, expect, it } from "vitest";
import { CpAmm } from "../src";
import {
  createAndFundWallet,
  createDynamicConfig,
  createOperator,
  createPool,
  createSvmRpc,
  encodePermissions,
  initializeSVM,
  LOCAL_ADMIN_KEYPAIR,
  OperatorPermission,
  setupTestContext,
} from "./helpers";

describe("getMultipleConfigs / getMultiplePools / getMultiplePositions", () => {
  let svm: LiteSVM;
  let ammInstance: CpAmm;
  let configs: Address[];
  let pools: Address[];
  let positions: Address[];
  let tokenAMints: Address[];

  beforeEach(async () => {
    svm = initializeSVM();
    const root = await createAndFundWallet(svm);
    const prepareContext = await setupTestContext(svm, root, false);

    ammInstance = new CpAmm(createSvmRpc(svm));

    await createOperator(svm, {
      admin: LOCAL_ADMIN_KEYPAIR,
      whitelistAddress: LOCAL_ADMIN_KEYPAIR.address,
      permission: encodePermissions([OperatorPermission.CreateConfigKey]),
    });
    configs = [];
    for (const index of [1, 2]) {
      configs.push(
        await createDynamicConfig(
          svm,
          LOCAL_ADMIN_KEYPAIR,
          BigInt(index),
          prepareContext.poolCreator.address,
        ),
      );
    }

    // user holds both rewardMint and tokenBMint, so it can fund a second pool
    tokenAMints = [prepareContext.tokenAMint, prepareContext.rewardMint];
    const first = await createPool(
      svm,
      ammInstance,
      prepareContext.payer,
      prepareContext.poolCreator,
      tokenAMints[0],
      prepareContext.tokenBMint,
    );
    const second = await createPool(
      svm,
      ammInstance,
      prepareContext.user,
      prepareContext.poolCreator,
      tokenAMints[1],
      prepareContext.tokenBMint,
    );
    pools = [first.pool, second.pool];
    positions = [first.position, second.position];
  });

  it("returns configs in input order", async () => {
    const states = await ammInstance.getMultipleConfigs([
      configs[1],
      configs[0],
    ]);

    expect(states.map((state) => state.index)).toEqual([2n, 1n]);
    expect(states[0]).toEqual(await ammInstance.fetchConfigState(configs[1]));
  });

  it("returns pools in input order", async () => {
    const states = await ammInstance.getMultiplePools([pools[1], pools[0]]);

    expect(states.map((state) => state.tokenAMint)).toEqual([
      tokenAMints[1],
      tokenAMints[0],
    ]);
    expect(states[0]).toEqual(await ammInstance.fetchPoolState(pools[1]));
  });

  it("returns positions in input order", async () => {
    const states = await ammInstance.getMultiplePositions([
      positions[1],
      positions[0],
    ]);

    expect(states.map((state) => state.pool)).toEqual([pools[1], pools[0]]);
    expect(states[0]).toEqual(
      await ammInstance.fetchPositionState(positions[1]),
    );
  });

  it("throws on a missing account", async () => {
    const { address: missing } = await generateKeyPairSigner();

    await expect(
      ammInstance.getMultipleConfigs([configs[0], missing]),
    ).rejects.toThrow(`Config account: ${missing} not found`);
    await expect(
      ammInstance.getMultiplePools([pools[0], missing]),
    ).rejects.toThrow(`Pool account: ${missing} not found`);
    await expect(
      ammInstance.getMultiplePositions([positions[0], missing]),
    ).rejects.toThrow(`Position account: ${missing} not found`);
  });

  it("reads more accounts than one request allows", async () => {
    const many = Array.from({ length: 250 }, (_, index) => pools[index % 2]);

    const states = await ammInstance.getMultiplePools(many);

    expect(states.map((state) => state.tokenAMint)).toEqual(
      many.map((_, index) => tokenAMints[index % 2]),
    );
  });

  it("returns an empty array for empty input", async () => {
    expect(await ammInstance.getMultipleConfigs([])).toEqual([]);
    expect(await ammInstance.getMultiplePools([])).toEqual([]);
    expect(await ammInstance.getMultiplePositions([])).toEqual([]);
  });
});
