import type { ReadonlyUint8Array } from "@solana/kit";
import { describe, expect, it } from "vitest";
import {
  DEAD_LIQUIDITY,
  LIQUIDITY_SCALE,
  TOTAL_REWARD_SCALE,
  U128_MAX,
  U256_MODULUS,
  U64_MAX,
  U64_MODULUS,
} from "../src/constants";
import {
  InvalidCompoundingFeeBpsError,
  InvalidDynamicFeeParametersError,
  InvalidRewardIndexError,
  MathOverflowError,
} from "../src/errors";
import type { RewardInfo } from "../src/generated";
import {
  bpsToFeeNumerator,
  calculatePositionFeeOrReward,
  encodeFeeMarketCapSchedulerParams,
  encodeFeeTimeSchedulerParams,
  getAvailableVestingLiquidity,
  getBaseFeeParams,
  getDeadLiquidityReward,
  getDynamicFeeParams,
  getRewardInfo,
  getUnClaimLpFee,
  getUserRewardPending,
  mulShr256WrappingU64,
  pendingPositionReward,
  positionLiquidity,
  readU256Le,
  saturatingAddU64,
  validatePoolFees,
  wrappingAddU256,
  wrappingSubU256,
  wrappingSubU64,
} from "../src/helpers";
import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  type PoolFeesParams,
  type PoolState,
  type PositionState,
  type VestingState,
} from "../src/types";

const U256_MAX = U256_MODULUS - 1n;

function leBytes(value: bigint): ReadonlyUint8Array {
  return Uint8Array.from({ length: 32 }, (_, index) =>
    Number((value >> BigInt(8 * index)) & 0xffn),
  );
}

function staticFees(compoundingFeeBps: number): PoolFeesParams {
  return {
    baseFee: getBaseFeeParams({
      baseFeeMode: BaseFeeMode.FeeTimeSchedulerLinear,
      feeTimeSchedulerParam: {
        startingFeeBps: 2500,
        endingFeeBps: 2500,
        numberOfPeriod: 0,
        totalDuration: 0,
      },
    }),
    compoundingFeeBps,
    padding: 0,
    dynamicFee: null,
  };
}

function feePosition(
  liquidity: bigint,
  feeACheckpoint: bigint,
  feeAPending: bigint = 0n,
): PositionState {
  return {
    unlockedLiquidity: liquidity,
    vestedLiquidity: 0n,
    permanentLockedLiquidity: 0n,
    feeAPerTokenCheckpoint: leBytes(feeACheckpoint),
    feeBPerTokenCheckpoint: leBytes(0n),
    feeAPending,
    feeBPending: 0n,
    rewardInfos: [] as PositionState["rewardInfos"],
  } as PositionState;
}

function feePool(feeAPerLiquidity: bigint): PoolState {
  return {
    feeAPerLiquidity: leBytes(feeAPerLiquidity),
    feeBPerLiquidity: leBytes(0n),
  } as PoolState;
}

function pendingReward(params: {
  poolLiquidity: bigint;
  positionLiquidity: bigint;
  stored: bigint;
  checkpoint: bigint;
  rewardRate: bigint;
  lastUpdateTime: bigint;
  currentTime: bigint;
  pending?: bigint;
  emptySeconds?: bigint;
}) {
  const poolState = {
    liquidity: params.poolLiquidity,
    rewardInfos: [
      {
        initialized: 1,
        rewardDurationEnd: params.currentTime + 10_000n,
        lastUpdateTime: params.lastUpdateTime,
        rewardRate: params.rewardRate,
        rewardPerTokenStored: leBytes(params.stored),
        cumulativeSecondsWithEmptyLiquidityReward: params.emptySeconds ?? 0n,
        deadLiquidityRewardCheckpoint: 0n,
      } as RewardInfo,
    ],
  } as PoolState;

  const positionState = {
    unlockedLiquidity: params.positionLiquidity,
    vestedLiquidity: 0n,
    permanentLockedLiquidity: 0n,
    rewardInfos: [
      {
        rewardPerTokenCheckpoint: leBytes(params.checkpoint),
        rewardPendings: params.pending ?? 0n,
      },
    ],
  } as PositionState;

  return getUserRewardPending(
    poolState,
    positionState,
    0,
    params.currentTime,
    0n,
  );
}

describe("base fee and dynamic fee limits", () => {
  const reductionFactor = 10_001n;

  it.each([
    [
      "time",
      encodeFeeTimeSchedulerParams(
        bpsToFeeNumerator(2500),
        10,
        1n,
        reductionFactor,
        BaseFeeMode.FeeTimeSchedulerExponential,
      ),
    ],
    [
      "market cap",
      encodeFeeMarketCapSchedulerParams(
        bpsToFeeNumerator(2500),
        10,
        1,
        1,
        reductionFactor,
        BaseFeeMode.FeeMarketCapSchedulerExponential,
      ),
    ],
  ])(
    "rejects a reduction factor over 10000 in an exponential %s scheduler",
    (_, data) => {
      expect(() =>
        validatePoolFees(
          { ...staticFees(0), baseFee: { data } },
          CollectFeeMode.BothToken,
          ActivationType.Timestamp,
        ),
      ).toThrow(MathOverflowError);
    },
  );

  it.each([1, 3])(
    "getDynamicFeeParams rejects a max price change of %i bps",
    (maxPriceChangeBps) => {
      expect(() => getDynamicFeeParams(25, maxPriceChangeBps)).toThrow(
        InvalidDynamicFeeParametersError,
      );
    },
  );
});

describe("compounding fee validation", () => {
  it("accepts compounding fee bps 0", () => {
    expect(() =>
      validatePoolFees(
        staticFees(0),
        CollectFeeMode.Compounding,
        ActivationType.Timestamp,
      ),
    ).not.toThrow();
  });

  it("accepts the max compounding fee", () => {
    expect(() =>
      validatePoolFees(
        staticFees(10_000),
        CollectFeeMode.Compounding,
        ActivationType.Timestamp,
      ),
    ).not.toThrow();
  });

  it("rejects a compounding fee above the max", () => {
    expect(() =>
      validatePoolFees(
        staticFees(10_001),
        CollectFeeMode.Compounding,
        ActivationType.Timestamp,
      ),
    ).toThrow(InvalidCompoundingFeeBpsError);
  });

  it("rejects a compounding fee on a non-compounding pool", () => {
    expect(() =>
      validatePoolFees(
        staticFees(1),
        CollectFeeMode.OnlyB,
        ActivationType.Timestamp,
      ),
    ).toThrow(InvalidCompoundingFeeBpsError);
  });
});

describe("unclaimed fee", () => {
  it("credits one raw token per unit of liquidity", () => {
    const onePerLiquidity = 1n << BigInt(LIQUIDITY_SCALE);
    const position = feePosition(1_000_000n, 0n);
    const fee = getUnClaimLpFee(feePool(onePerLiquidity), position);
    const expected = saturatingAddU64(
      position.feeAPending,
      calculatePositionFeeOrReward(
        positionLiquidity(position),
        wrappingSubU256(
          onePerLiquidity,
          readU256Le(position.feeAPerTokenCheckpoint),
        ),
        LIQUIDITY_SCALE,
      ),
    );

    expect(fee.feeTokenA.toString()).toBe("1000000");
    expect(fee.feeTokenA === expected).toBe(true);
  });

  it("rounds down a delta that is one short of a whole token", () => {
    const justUnder = (1n << BigInt(LIQUIDITY_SCALE)) - 1n;
    const fee = getUnClaimLpFee(feePool(justUnder), feePosition(1n, 0n));

    expect(fee.feeTokenA.toString()).toBe("0");
  });

  it("reads a fee delta across an accumulator wrap", () => {
    const growth = 1n << BigInt(LIQUIDITY_SCALE);
    const start = U256_MAX - (growth >> 1n);
    const wrapped = wrappingAddU256(start, growth);

    const wrappedFee = getUnClaimLpFee(
      feePool(wrapped),
      feePosition(1n, start),
    );
    const unwrappedFee = getUnClaimLpFee(feePool(growth), feePosition(1n, 0n));

    expect(wrappedFee.feeTokenA.toString()).toBe("1");
    expect(wrappedFee.feeTokenA.toString()).toBe(
      unwrappedFee.feeTokenA.toString(),
    );
  });

  it("clamps a fee above u64::MAX and saturates the pending balance", () => {
    const onePerLiquidity = 1n << BigInt(LIQUIDITY_SCALE);
    const clamped = getUnClaimLpFee(
      feePool(onePerLiquidity),
      feePosition(1n << 64n, 0n),
    );
    expect(clamped.feeTokenA.toString()).toBe(U64_MAX.toString());

    const saturated = getUnClaimLpFee(
      feePool(onePerLiquidity),
      feePosition(1n, 0n, U64_MAX),
    );
    expect(saturated.feeTokenA.toString()).toBe(U64_MAX.toString());
  });
});

describe("pending reward", () => {
  it("reads a reward delta across an accumulator wrap", () => {
    const growth = 1n << BigInt(TOTAL_REWARD_SCALE);
    const start = U256_MAX - (growth >> 1n);
    const wrapped = wrappingAddU256(start, growth);
    const position = {
      unlockedLiquidity: 1n,
      vestedLiquidity: 0n,
      permanentLockedLiquidity: 0n,
      rewardInfos: [
        {
          rewardPerTokenCheckpoint: leBytes(start),
          rewardPendings: 0n,
        },
      ],
    } as PositionState;

    const fromStoredWrap = pendingReward({
      poolLiquidity: 1n,
      positionLiquidity: 1n,
      stored: wrapped,
      checkpoint: start,
      rewardRate: 0n,
      lastUpdateTime: 0n,
      currentTime: 0n,
    });
    const fromElapsedWrap = pendingReward({
      poolLiquidity: 1n,
      positionLiquidity: 1n,
      stored: start,
      checkpoint: start,
      rewardRate: 1n << 64n,
      lastUpdateTime: 0n,
      currentTime: 1n,
    });

    expect(fromStoredWrap.userPendingReward.toString()).toBe("1");
    expect(
      fromStoredWrap.userPendingReward ===
        pendingPositionReward(position, 0, wrapped),
    ).toBe(true);
    expect(fromElapsedWrap.userPendingReward.toString()).toBe("1");
  });

  it("clamps a reward above u64::MAX and saturates the pending balance", () => {
    const clamped = pendingReward({
      poolLiquidity: 1n,
      positionLiquidity: 1n << 64n,
      stored: 1n << BigInt(TOTAL_REWARD_SCALE),
      checkpoint: 0n,
      rewardRate: 0n,
      lastUpdateTime: 0n,
      currentTime: 0n,
    });
    expect(clamped.userPendingReward.toString()).toBe(U64_MAX.toString());

    const saturated = pendingReward({
      poolLiquidity: 1n,
      positionLiquidity: 1n,
      stored: 1n << BigInt(TOTAL_REWARD_SCALE),
      checkpoint: 0n,
      rewardRate: 0n,
      lastUpdateTime: 0n,
      currentTime: 0n,
      pending: U64_MAX,
    });
    expect(saturated.userPendingReward.toString()).toBe(U64_MAX.toString());
  });

  it("keeps the checkpoint delta when pool liquidity is zero", () => {
    const stored = 1n << BigInt(TOTAL_REWARD_SCALE);
    const pending = pendingReward({
      poolLiquidity: 0n,
      positionLiquidity: 1n,
      stored,
      checkpoint: 0n,
      rewardRate: 1n << 64n,
      lastUpdateTime: 0n,
      currentTime: 10n,
      pending: 5n,
    });

    expect(pending.userPendingReward.toString()).toBe("6");
    expect(pending.userRewardPerPeriod.toString()).toBe("0");
  });

  it("throws when a reward step does not fit in a u128", () => {
    expect(() =>
      pendingReward({
        poolLiquidity: 1n,
        positionLiquidity: 1n,
        stored: 0n,
        checkpoint: 0n,
        rewardRate: U128_MAX,
        lastUpdateTime: 0n,
        currentTime: 2n,
      }),
    ).toThrow(MathOverflowError);
  });

  it("throws when empty-liquidity reward time does not fit in a u64", () => {
    expect(() =>
      pendingReward({
        poolLiquidity: 0n,
        positionLiquidity: 1n,
        stored: 0n,
        checkpoint: 0n,
        rewardRate: 0n,
        lastUpdateTime: 0n,
        currentTime: 1n,
        emptySeconds: U64_MAX,
      }),
    ).toThrow(MathOverflowError);
  });

  it("throws when the reward clock moves backwards", () => {
    expect(() =>
      pendingReward({
        poolLiquidity: 1n,
        positionLiquidity: 1n,
        stored: 0n,
        checkpoint: 0n,
        rewardRate: 0n,
        lastUpdateTime: 5n,
        currentTime: 1n,
      }),
    ).toThrow(MathOverflowError);
  });
});

describe("unclaimed reward", () => {
  function rewardPool(params: {
    liquidity: bigint;
    stored: bigint;
    rewardRate: bigint;
    lastUpdateTime: bigint;
    rewardDurationEnd: bigint;
    initialized?: number;
  }): PoolState {
    return {
      liquidity: params.liquidity,
      feeAPerLiquidity: leBytes(0n),
      feeBPerLiquidity: leBytes(0n),
      rewardInfos: [
        {
          initialized: params.initialized ?? 1,
          rewardDurationEnd: params.rewardDurationEnd,
          lastUpdateTime: params.lastUpdateTime,
          rewardRate: params.rewardRate,
          rewardPerTokenStored: leBytes(params.stored),
          cumulativeSecondsWithEmptyLiquidityReward: 0n,
        } as RewardInfo,
      ],
    } as PoolState;
  }

  function rewardPosition(
    liquidity: bigint,
    checkpoint: bigint,
    pending: bigint,
  ): PositionState {
    return {
      unlockedLiquidity: liquidity,
      vestedLiquidity: 0n,
      permanentLockedLiquidity: 0n,
      feeAPerTokenCheckpoint: leBytes(0n),
      feeBPerTokenCheckpoint: leBytes(0n),
      feeAPending: 0n,
      feeBPending: 0n,
      rewardInfos: [
        {
          rewardPerTokenCheckpoint: leBytes(checkpoint),
          rewardPendings: pending,
        },
      ],
    } as PositionState;
  }

  it("projects emissions when currentTime is passed", () => {
    const pool = rewardPool({
      liquidity: 1n,
      stored: 0n,
      rewardRate: 1n << 64n,
      lastUpdateTime: 0n,
      rewardDurationEnd: 100n,
    });
    const position = rewardPosition(1n, 0n, 0n);

    const storedOnly = getUnClaimLpFee(pool, position);
    const projected = getUnClaimLpFee(pool, position, 1n);

    expect(storedOnly.rewards[0].toString()).toBe("0");
    expect(projected.rewards[0].toString()).toBe("1");
  });

  it("leaves an uninitialized reward slot at its pending balance", () => {
    const pool = rewardPool({
      liquidity: 1n,
      stored: 1n << BigInt(TOTAL_REWARD_SCALE),
      rewardRate: 0n,
      lastUpdateTime: 0n,
      rewardDurationEnd: 100n,
      initialized: 0,
    });
    const fee = getUnClaimLpFee(pool, rewardPosition(1n, 0n, 7n), 1n);

    expect(fee.rewards[0].toString()).toBe("7");

    const pending = getUserRewardPending(
      pool,
      rewardPosition(1n, 0n, 7n),
      0,
      1n,
      1n,
    );
    expect(pending.userPendingReward.toString()).toBe("7");
    expect(pending.userRewardPerPeriod.toString()).toBe("0");
  });

  it("reports the raw reward emission when pool liquidity is zero", () => {
    const info = getRewardInfo(
      rewardPool({
        liquidity: 0n,
        stored: 1n << BigInt(TOTAL_REWARD_SCALE),
        rewardRate: 1n << 64n,
        lastUpdateTime: 0n,
        rewardDurationEnd: 100n,
      }),
      0,
      1n,
      0n,
    );

    expect(info.rewardPerPeriod.toString()).toBe("1");
    expect(info.rewardBalance.toString()).toBe("100");
    expect(info.totalRewardDistributed.toString()).toBe("0");
  });
});

describe("dead liquidity quotes", () => {
  it("reads the compounding dead-liquidity reward, including a u64 wrap", () => {
    const stored = (((1n << 64n) + 9n) << 128n) / 100n;
    const pool = {
      collectFeeMode: CollectFeeMode.Compounding,
      liquidity: 1n,
      feeAPerLiquidity: leBytes(0n),
      feeBPerLiquidity: leBytes(0n),
      rewardInfos: [
        {
          initialized: 1,
          rewardDurationEnd: 0n,
          lastUpdateTime: 0n,
          rewardRate: 0n,
          rewardPerTokenStored: leBytes(stored),
          cumulativeSecondsWithEmptyLiquidityReward: 0n,
          deadLiquidityRewardCheckpoint: 50n,
        } as RewardInfo,
      ],
    } as PoolState;

    const reward = getDeadLiquidityReward(pool, 0, 0n);
    const checkpoint = mulShr256WrappingU64(
      DEAD_LIQUIDITY,
      stored,
      TOTAL_REWARD_SCALE,
    );

    expect(checkpoint.toString()).toBe(
      (((1n << 64n) + 9n) % U64_MODULUS).toString(),
    );
    expect(reward.toString()).toBe(wrappingSubU64(checkpoint, 50n).toString());
  });

  it("returns zero for a non-compounding pool and rejects a bad index", () => {
    const pool = {
      collectFeeMode: CollectFeeMode.OnlyB,
      liquidity: 1n,
      rewardInfos: [
        {
          initialized: 1,
          rewardDurationEnd: 0n,
          lastUpdateTime: 0n,
          rewardRate: 0n,
          rewardPerTokenStored: leBytes(1n << 128n),
          cumulativeSecondsWithEmptyLiquidityReward: 0n,
          deadLiquidityRewardCheckpoint: 0n,
        } as RewardInfo,
      ],
    } as PoolState;

    expect(getDeadLiquidityReward(pool, 0, 0n).toString()).toBe("0");
    expect(() => getDeadLiquidityReward(pool, 2, 0n)).toThrow(
      InvalidRewardIndexError,
    );
  });
});

describe("vesting release", () => {
  function vesting(params: {
    cliffPoint: bigint;
    periodFrequency: bigint;
    cliffUnlockLiquidity: bigint;
    liquidityPerPeriod: bigint;
    numberOfPeriod: number;
    totalReleasedLiquidity: bigint;
  }): VestingState {
    return { innerVesting: params } as VestingState;
  }

  it("subtracts released liquidity when the schedule has no further periods", () => {
    const available = getAvailableVestingLiquidity(
      vesting({
        cliffPoint: 10n,
        periodFrequency: 0n,
        cliffUnlockLiquidity: 100n,
        liquidityPerPeriod: 0n,
        numberOfPeriod: 0,
        totalReleasedLiquidity: 40n,
      }),
      10n,
    );

    expect(available.toString()).toBe("60");
  });

  it("returns zero before the cliff", () => {
    const available = getAvailableVestingLiquidity(
      vesting({
        cliffPoint: 10n,
        periodFrequency: 0n,
        cliffUnlockLiquidity: 100n,
        liquidityPerPeriod: 1n,
        numberOfPeriod: 0,
        totalReleasedLiquidity: 0n,
      }),
      9n,
    );

    expect(available.toString()).toBe("0");
  });
});
