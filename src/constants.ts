import { address } from "@solana/kit";

export const NATIVE_MINT = address(
  "So11111111111111111111111111111111111111112",
);

export const ACCESS_REGISTRY_PROGRAM_ADDRESS = address(
  "regUFehW9oycnaV2auYyfqyYjKG1W1uLNT7rtUeemQr",
);

export const LIQUIDITY_SCALE = 128;
export const TOTAL_REWARD_SCALE = 192;
export const SCALE_OFFSET = 64;
export const BASIS_POINT_MAX = 10_000;
export const FEE_DENOMINATOR = 1_000_000_000;

export const ONE_Q64 = 1n << BigInt(SCALE_OFFSET);
export const MAX_EXPONENTIAL = 0x80000n;
export const MAX = (1n << 128n) - 1n;

export const MIN_FEE_BPS = 1; // 0.01%
export const MIN_FEE_NUMERATOR = 100_000; // 0.01%

export const MAX_FEE_BPS_V0 = 5000; // 50%
export const MAX_FEE_NUMERATOR_V0 = 500_000_000; // 50%

export const MAX_FEE_BPS_V1 = 9900; // 99%
export const MAX_FEE_NUMERATOR_V1 = 990_000_000; // 99%

export const MIN_SQRT_PRICE = 4295048016n;
export const MAX_SQRT_PRICE = 79226673521066979257578248091n;

export const DYNAMIC_FEE_SCALING_FACTOR = 100_000_000_000n;
export const DYNAMIC_FEE_ROUNDING_OFFSET = 99_999_999_999n;
export const DYNAMIC_FEE_FILTER_PERIOD_DEFAULT = 10;
export const DYNAMIC_FEE_DECAY_PERIOD_DEFAULT = 120;
export const DYNAMIC_FEE_REDUCTION_FACTOR_DEFAULT = 5000; // 50%
export const BIN_STEP_BPS_DEFAULT = 1;
//  bin_step << 64 / BASIS_POINT_MAX
export const BIN_STEP_BPS_U128_DEFAULT = 1844674407370955n;
export const MAX_PRICE_CHANGE_BPS_DEFAULT = 1500; // 15%

export const U128_MAX = 340282366920938463463374607431768211455n;
export const U64_MAX = 18446744073709551615n;
export const U64_MODULUS = 1n << 64n;
export const U256_MODULUS = 1n << 256n;
export const U24_MAX = 16_777_215;
export const U16_MAX = 65535;

export const SPLIT_POSITION_DENOMINATOR = 1_000_000_000;

export const CURRENT_POOL_VERSION = 1;

export const DEAD_LIQUIDITY = 100n << BigInt(SCALE_OFFSET); // 100 << 64, matches on-chain DEAD_LIQUIDITY for compounding pools

export const NUM_REWARDS = 2;
export const MIN_REWARD_DURATION = 86_400; // 1 day in seconds
export const MAX_REWARD_DURATION = 31_536_000; // 1 year in seconds

// Byte offsets inside the Pool account, used for getProgramAccounts memcmp filters.
// Layout: 8-byte anchor discriminator + 160-byte `poolFees` struct, then the token mints.
export const POOL_TOKEN_A_MINT_OFFSET = 168;
export const POOL_TOKEN_B_MINT_OFFSET = 200;
