import type {
  Account,
  Address,
  GetAccountInfoApi,
  GetBlockTimeApi,
  GetMinimumBalanceForRentExemptionApi,
  GetMultipleAccountsApi,
  GetProgramAccountsApi,
  GetSlotApi,
  GetTokenAccountsByOwnerApi,
  Instruction,
  Rpc,
  TransactionSigner,
} from "@solana/kit";
import type { Mint } from "@solana-program/token-2022";
import Decimal from "decimal.js";
import type {
  BaseFeeParameters,
  Config,
  DynamicFeeParameters,
  PodAlignedFeeMarketCapScheduler,
  PodAlignedFeeRateLimiter,
  PodAlignedFeeTimeScheduler,
  Pool,
  Position,
  SwapResult2,
  TokenBadge,
  Vesting,
} from "./generated";

/**
 * The RPC methods the SDK calls. Reads carry no commitment of their own: they
 * use the default the RPC was created with.
 */
export type CpAmmRpc = Rpc<
  GetAccountInfoApi &
    GetBlockTimeApi &
    GetMinimumBalanceForRentExemptionApi &
    GetMultipleAccountsApi &
    GetProgramAccountsApi &
    GetSlotApi &
    GetTokenAccountsByOwnerApi
>;

export type TxBuilder = Promise<{ instructions: Instruction[] }>;

// enums
export enum Rounding {
  Up,
  Down,
}

export enum ActivationPoint {
  Timestamp,
  Slot,
}

export enum BaseFeeMode {
  // fee = cliff_fee_numerator - passed_period * reduction_factor
  // passed_period = (current_point - activation_point) / period_frequency
  FeeTimeSchedulerLinear,
  // fee = cliff_fee_numerator * (1-reduction_factor/BASIS_POINT_MAX)^passed_period
  FeeTimeSchedulerExponential,
  // Deprecated. Existing pools charge cliff_fee_numerator as a flat base fee.
  // New configs and new pools cannot use RateLimiter.
  RateLimiter,
  // fee = cliff_fee_numerator - passed_period * reduction_factor
  // passed_period = changed_price / sqrt_price_step_bps
  // passed_period = (current_sqrt_price - init_sqrt_price) * BASIS_POINT_MAX / init_sqrt_price / sqrt_price_step_bps
  FeeMarketCapSchedulerLinear,
  // fee = cliff_fee_numerator * (1-reduction_factor/BASIS_POINT_MAX)^passed_period
  FeeMarketCapSchedulerExponential,
}

export enum CollectFeeMode {
  /// Both token, in this mode only out token is collected
  BothToken,
  /// Only token B, we just need token B, because if user want to collect fee in token A, they just need to flip order of tokens
  OnlyB,
  /// In the compounding, a percentage fees will be accumulated in liquidity, while remainings are used for clamining, fees are always be in token B
  /// Pool with compounding won't have price range, instead of using constant-product formula: x * y = constant
  Compounding,
}

export enum TradeDirection {
  AtoB,
  BtoA,
}

export enum ActivationType {
  Slot,
  Timestamp,
}

export enum LayoutVersion {
  V0, // 0
  V1, // 1
}

export enum PoolStatus {
  Enable,
  Disable,
}

export enum SwapMode {
  ExactIn,
  PartialFill,
  ExactOut,
}

export enum PositionDelegatePermission {
  AddLiquidity = 0,
  RemoveLiquidity = 1,
  RemoveLiquidityToOwner = 2,
  ClaimPositionFee = 3,
  ClaimPositionFeeToOwner = 4,
  ClaimReward = 5,
  ClaimRewardToOwner = 6,
  LockPosition = 7,
}

export enum ConfigPermission {
  // Skip is_permissionless_supported_mint and token badge checks when initializing a pool with this config.
  CreatePoolWithoutMintValidation = 0,
}

export type FeeMode = {
  feesOnInput: boolean;
  feesOnTokenA: boolean;
  hasReferral: boolean;
};

// account state types
export type PoolState = Pool;
export type PositionState = Position;
export type VestingState = Vesting;
export type ConfigState = Config;
export type TokenBadgeState = TokenBadge;

/**
 * Dynamic fee parameters
 * @param binStep
 * @param binStepU128
 * @param filterPeriod
 * @param decayPeriod
 * @param reductionFactor
 * @param maxVolatilityAccumulator
 * @param variableFeeControl
 */
export type DynamicFee = DynamicFeeParameters;

/**
 * Base fee parameters
 * @param data // number[]
 */
export type BaseFee = BaseFeeParameters;

export type DecodedPoolFees =
  | PodAlignedFeeTimeScheduler
  | PodAlignedFeeRateLimiter
  | PodAlignedFeeMarketCapScheduler;

export type PoolFeesParams = {
  baseFee: BaseFee;
  compoundingFeeBps: number;
  padding: number;
  dynamicFee: DynamicFee | null;
};

export type PrepareTokenAccountParams = {
  payer: TransactionSigner;
  tokenAOwner: Address;
  tokenBOwner: Address;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
};

export type PrepareCustomizablePoolParams = {
  pool: Address;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAAmount: bigint;
  tokenBAmount: bigint;
  payer: TransactionSigner;
  positionNft: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
};

// The creator signs the permanent lock that `isLockLiquidity` adds to the transaction.
export type PoolCreator =
  | { creator: Address; isLockLiquidity?: false }
  | { creator: TransactionSigner; isLockLiquidity?: boolean };

export type InitializeCustomizeablePoolParams = PoolCreator & {
  payer: TransactionSigner;
  positionNft: TransactionSigner;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAAmount: bigint;
  tokenBAmount: bigint;
  sqrtMinPrice: bigint;
  sqrtMaxPrice: bigint;
  liquidityDelta: bigint;
  initSqrtPrice: bigint;
  poolFees: PoolFeesParams;
  hasAlphaVault: boolean;
  activationType: number;
  collectFeeMode: number;
  activationPoint: bigint | null;
  tokenAProgram: Address;
  tokenBProgram: Address;
};

export type InitializeCustomizeablePoolWithDynamicConfigParams =
  InitializeCustomizeablePoolParams & {
    config: Address;
    poolCreatorAuthority: TransactionSigner;
  };

export type PreparePoolCreationParams = {
  tokenAAmount: bigint;
  tokenBAmount: bigint;
  minSqrtPrice: bigint;
  maxSqrtPrice: bigint;
  tokenAInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  tokenBInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  collectFeeMode: CollectFeeMode;
};

export type PreparedPoolCreation = {
  initSqrtPrice: bigint;
  liquidityDelta: bigint;
};

export type PreparePoolCreationSingleSide = {
  tokenAAmount: bigint;
  minSqrtPrice: bigint;
  maxSqrtPrice: bigint;
  initSqrtPrice: bigint;
  tokenAInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  collectFeeMode: CollectFeeMode;
};

export type CreatePoolParams = PoolCreator & {
  payer: TransactionSigner;
  config: Address;
  positionNft: TransactionSigner;
  tokenAMint: Address;
  tokenBMint: Address;
  initSqrtPrice: bigint;
  liquidityDelta: bigint;
  tokenAAmount: bigint;
  tokenBAmount: bigint;
  activationPoint: bigint | null;
  tokenAProgram: Address;
  tokenBProgram: Address;
};

export type CreatePositionParams = {
  owner: Address;
  payer: TransactionSigner;
  pool: Address;
  positionNft: TransactionSigner;
};

export type UpdateDelegatePermissionParams = {
  owner: TransactionSigner;
  position: Address;
  positionNftAccount: Address;
  delegate: Address;
  permission: number;
};

export type AddLiquidityParams = {
  owner: TransactionSigner;
  position: Address;
  pool: Address;
  positionNftAccount: Address;
  liquidityDelta: bigint;
  maxAmountTokenA: bigint;
  maxAmountTokenB: bigint;
  tokenAAmountThreshold: bigint;
  tokenBAmountThreshold: bigint;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAVault: Address;
  tokenBVault: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
};

export type CreatePositionAndAddLiquidity = {
  owner: TransactionSigner;
  pool: Address;
  positionNft: TransactionSigner;
  liquidityDelta: bigint;
  maxAmountTokenA: bigint;
  maxAmountTokenB: bigint;
  tokenAAmountThreshold: bigint;
  tokenBAmountThreshold: bigint;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
};

export type LiquidityDeltaParams = {
  maxAmountTokenA: bigint;
  maxAmountTokenB: bigint;
  sqrtPrice: bigint;
  sqrtMinPrice: bigint;
  sqrtMaxPrice: bigint;
  tokenAInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  tokenBInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  collectFeeMode: CollectFeeMode;
  tokenAAmount?: bigint; // tokenA reserves for when the pool has already been created
  tokenBAmount?: bigint; // tokenB reserves for when the pool has already been created
  liquidity?: bigint; // used for when the pool has already been created
};

export type RemoveLiquidityParams = {
  owner: TransactionSigner;
  position: Address;
  pool: Address;
  positionNftAccount: Address;
  liquidityDelta: bigint;
  tokenAAmountThreshold: bigint;
  tokenBAmountThreshold: bigint;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAVault: Address;
  tokenBVault: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
  vestings: Array<{
    account: Address;
    vestingState: VestingState;
  }>;
  currentPoint: bigint;
  receiver?: Address;
};

export type RemoveAllLiquidityParams = Omit<
  RemoveLiquidityParams,
  "liquidityDelta"
>;

export type BuildAddLiquidityParams = {
  owner: TransactionSigner;
  position: Address;
  pool: Address;
  positionNftAccount: Address;
  liquidityDelta: bigint;
  tokenAAccount: Address;
  tokenBAccount: Address;
  tokenAAmountThreshold: bigint;
  tokenBAmountThreshold: bigint;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAVault: Address;
  tokenBVault: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
};

export type BuildLiquidatePositionInstructionParams = {
  owner: TransactionSigner;
  position: Address;
  positionNftAccount: Address;
  positionState: PositionState;
  poolState: PoolState;
  tokenAAccount: Address;
  tokenBAccount: Address;
  tokenAAmountThreshold: bigint;
  tokenBAmountThreshold: bigint;
  isSkipReward?: boolean;
};

export type BuildRemoveAllLiquidityInstructionParams = {
  poolAuthority: Address;
  owner: TransactionSigner;
  position: Address;
  pool: Address;
  positionNftAccount: Address;
  tokenAAccount: Address;
  tokenBAccount: Address;
  tokenAAmountThreshold: bigint;
  tokenBAmountThreshold: bigint;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAVault: Address;
  tokenBVault: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
};

export type ClosePositionParams = {
  owner: TransactionSigner;
  pool: Address;
  position: Address;
  positionNftMint: Address;
  positionNftAccount: Address;
};

export type RemoveAllLiquidityAndClosePositionParams = {
  owner: TransactionSigner;
  position: Address;
  positionNftAccount: Address;
  poolState: PoolState;
  positionState: PositionState;
  tokenAAmountThreshold: bigint;
  tokenBAmountThreshold: bigint;
  vestings: Array<{
    account: Address;
    vestingState: VestingState;
  }>;
  currentPoint: bigint;
  isSkipReward?: boolean;
};

export type MergePositionParams = {
  owner: TransactionSigner;
  positionA: Address;
  positionB: Address;
  poolState: PoolState;
  positionBNftAccount: Address;
  positionANftAccount: Address;
  positionBState: PositionState;
  tokenAAmountAddLiquidityThreshold: bigint;
  tokenBAmountAddLiquidityThreshold: bigint;
  tokenAAmountRemoveLiquidityThreshold: bigint;
  tokenBAmountRemoveLiquidityThreshold: bigint;
  positionBVestings: Array<{
    account: Address;
    vestingState: VestingState;
  }>;
  currentPoint: bigint;
  isSkipReward?: boolean;
  tokenAInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  tokenBInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
};

export type GetQuoteParams = {
  inAmount: bigint;
  inputTokenMint: Address;
  slippage: number;
  poolState: PoolState;
  currentTime: bigint;
  currentSlot: bigint;
  inputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  outputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  tokenADecimal: number;
  tokenBDecimal: number;
  hasReferral?: boolean;
};

export type GetQuote2Params = {
  inputTokenMint: Address;
  slippage: number;
  currentPoint: bigint;
  poolState: PoolState;
  inputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  outputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  tokenADecimal: number;
  tokenBDecimal: number;
  hasReferral: boolean;
} & (
  | {
      swapMode: SwapMode.ExactIn;
      amountIn: bigint;
    }
  | {
      swapMode: SwapMode.PartialFill;
      amountIn: bigint;
    }
  | {
      swapMode: SwapMode.ExactOut;
      amountOut: bigint;
    }
);

export type SwapAmount = {
  outputAmount: bigint;
  nextSqrtPrice: bigint;
};

export interface Quote2Result extends SwapResult2 {
  priceImpact: Decimal;
  minimumAmountOut?: bigint;
  maximumAmountIn?: bigint;
}

export type SwapParams = {
  payer: TransactionSigner;
  pool: Address;
  inputTokenMint: Address;
  outputTokenMint: Address;
  amountIn: bigint;
  minimumAmountOut: bigint;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAVault: Address;
  tokenBVault: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
  referralTokenAccount: Address | null;
  receiver?: TransactionSigner;
};

export type Swap2Params = {
  payer: TransactionSigner;
  pool: Address;
  inputTokenMint: Address;
  outputTokenMint: Address;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAVault: Address;
  tokenBVault: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
  referralTokenAccount: Address | null;
  receiver?: TransactionSigner;
} & (
  | {
      swapMode: SwapMode.ExactIn;
      amountIn: bigint;
      minimumAmountOut: bigint;
    }
  | {
      swapMode: SwapMode.PartialFill;
      amountIn: bigint;
      minimumAmountOut: bigint;
    }
  | {
      swapMode: SwapMode.ExactOut;
      amountOut: bigint;
      maximumAmountIn: bigint;
    }
);

type _LockPositionParams = {
  owner: TransactionSigner;
  payer: TransactionSigner;
  position: Address;
  positionNftAccount: Address;
  pool: Address;
  cliffPoint: bigint | null;
  periodFrequency: bigint;
  cliffUnlockLiquidity: bigint;
  liquidityPerPeriod: bigint;
  numberOfPeriod: number;
};

export type LockPositionParams =
  | (_LockPositionParams & {
      innerPosition?: false;
      vestingAccount: TransactionSigner;
    }) // lockPosition
  | (_LockPositionParams & {
      innerPosition: true;
      vestingAccount?: never;
    }); // lockInnerPosition

export type SetupFeeClaimAccountsParams = {
  payer: TransactionSigner;
  owner: TransactionSigner;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
  receiver?: Address;
  tempWSolAccount?: TransactionSigner;
};

export type ClaimPositionFeeInstructionParams = {
  owner: TransactionSigner;
  poolAuthority: Address;
  pool: Address;
  position: Address;
  positionNftAccount: Address;
  tokenAAccount: Address;
  tokenBAccount: Address;
  tokenAVault: Address;
  tokenBVault: Address;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
};

export type ClaimPositionFeeParams = {
  owner: TransactionSigner;
  position: Address;
  pool: Address;
  positionNftAccount: Address;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAVault: Address;
  tokenBVault: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
  receiver?: Address;
  feePayer?: TransactionSigner;
  tempWSolAccount?: TransactionSigner;
};

export type ClaimPositionFeeParams2 = {
  owner: TransactionSigner;
  position: Address;
  pool: Address;
  positionNftAccount: Address;
  tokenAMint: Address;
  tokenBMint: Address;
  tokenAVault: Address;
  tokenBVault: Address;
  tokenAProgram: Address;
  tokenBProgram: Address;
  receiver: Address;
  feePayer?: TransactionSigner;
};

export type ClosePositionInstructionParams = {
  owner: TransactionSigner;
  poolAuthority: Address;
  pool: Address;
  position: Address;
  positionNftMint: Address;
  positionNftAccount: Address;
};

export type InitializeRewardParams = {
  rewardIndex: number; // 0: for creators or admins, 1: for admins only
  rewardDuration: bigint;
  pool: Address;
  rewardMint: Address;
  funder: Address;
  payer: TransactionSigner;
  creator: TransactionSigner;
  rewardMintProgram: Address;
};

export type InitializeAndFundReward = {
  rewardIndex: number; // 0: for creators or admins, 1: for admins only
  rewardDuration: bigint;
  pool: Address;
  creator: TransactionSigner;
  payer: TransactionSigner;
  rewardMint: Address;
  carryForward: boolean;
  amount: bigint;
  rewardMintProgram: Address;
};

export type UpdateRewardDurationParams = {
  pool: Address;
  signer: TransactionSigner;
  rewardIndex: number;
  newDuration: bigint;
};

export type UpdateRewardFunderParams = {
  pool: Address;
  signer: TransactionSigner;
  rewardIndex: number;
  newFunder: Address;
};

export type FundRewardParams = {
  funder: TransactionSigner;
  rewardIndex: number;
  pool: Address;
  carryForward: boolean;
  amount: bigint;
  rewardMint: Address;
  rewardVault: Address;
  rewardMintProgram: Address;
};

export type WithdrawIneligibleRewardParams = {
  rewardIndex: number;
  pool: Address;
  funder: TransactionSigner;
};

export type WithdrawDeadLiquidityRewardParams = {
  rewardIndex: number;
  pool: Address;
  funder: TransactionSigner;
};

export type ClaimRewardParams = {
  user: TransactionSigner;
  position: Address;
  poolState: PoolState;
  positionState: PositionState;
  positionNftAccount: Address;
  rewardIndex: number;
  isSkipReward: boolean;
  feePayer?: TransactionSigner;
  receiver?: Address;
};

export type RefreshVestingParams = {
  owner: Address;
  position: Address;
  positionNftAccount: Address;
  pool: Address;
  vestingAccounts: Address[];
};

export type PermanentLockParams = {
  owner: TransactionSigner;
  position: Address;
  positionNftAccount: Address;
  pool: Address;
  unlockedLiquidity: bigint;
};

export type GetDepositQuoteParams = {
  inAmount: bigint;
  isTokenA: boolean;
  minSqrtPrice: bigint;
  maxSqrtPrice: bigint;
  sqrtPrice: bigint;
  inputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  outputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  collectFeeMode: CollectFeeMode;
  tokenAAmount: bigint;
  tokenBAmount: bigint;
  liquidity: bigint;
};

export type GetWithdrawQuoteParams = {
  liquidityDelta: bigint;
  minSqrtPrice: bigint;
  maxSqrtPrice: bigint;
  sqrtPrice: bigint;
  tokenATokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  tokenBTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  };
  collectFeeMode: CollectFeeMode;
  tokenAAmount: bigint;
  tokenBAmount: bigint;
  liquidity: bigint;
};

export type DepositQuote = {
  actualInputAmount: bigint;
  consumedInputAmount: bigint;
  outputAmount: bigint;
  liquidityDelta: bigint;
};

export type WithdrawQuote = {
  liquidityDelta: bigint;
  outAmountA: bigint;
  outAmountB: bigint;
};

export type DynamicFeeParams = {
  volatilityAccumulator: bigint;
  binStep: number;
  variableFeeControl: number;
};

export type SplitPositionParams = {
  firstPositionOwner: TransactionSigner;
  secondPositionOwner: TransactionSigner;
  pool: Address;
  firstPosition: Address;
  firstPositionNftAccount: Address;
  secondPosition: Address;
  secondPositionNftAccount: Address;
  permanentLockedLiquidityPercentage: number;
  unlockedLiquidityPercentage: number;
  feeAPercentage: number;
  feeBPercentage: number;
  reward0Percentage: number;
  reward1Percentage: number;
  innerVestingLiquidityPercentage: number;
};

export type SplitPosition2Params = {
  firstPositionOwner: TransactionSigner;
  secondPositionOwner: TransactionSigner;
  pool: Address;
  firstPosition: Address;
  firstPositionNftAccount: Address;
  secondPosition: Address;
  secondPositionNftAccount: Address;
  numerator: number;
};

export interface BaseFeeHandler {
  validate(
    collectFeeMode: CollectFeeMode,
    activationType: ActivationType,
    feeVersion: number,
  ): boolean;
  getCurrentBaseFeeNumerator(
    currentPoint: bigint,
    activationPoint: bigint,
    initSqrtPrice: bigint,
    currentSqrtPrice: bigint,
  ): bigint;
  validateBaseFeeIsStatic(
    currentPoint: bigint,
    activationPoint: bigint,
  ): boolean;
  getMinFeeNumerator(): bigint;
  getMaxFeeNumerator(): bigint;
}

export interface FeeOnAmountResult {
  amount: bigint;
  claimingFee: bigint;
  compoundingFee: bigint;
  protocolFee: bigint;
  referralFee: bigint;
}

export interface SplitFees {
  claimingFee: bigint;
  compoundingFee: bigint;
  protocolFee: bigint;
  referralFee: bigint;
}

export type InitialPoolInformation = {
  tokenAAmount: bigint;
  tokenBAmount: bigint;
  sqrtPrice: bigint;
  initialLiquidity: bigint;
  sqrtMinPrice: bigint;
  sqrtMaxPrice: bigint;
};

export interface SwapAmountFromInput {
  outputAmount: bigint;
  nextSqrtPrice: bigint;
  amountLeft: bigint;
}

export interface SwapAmountFromOutput {
  inputAmount: bigint;
  nextSqrtPrice: bigint;
}

export interface LiquidityHandler {
  getAmountsForModifyLiquidity(
    liquidityDelta: bigint,
    round: Rounding,
  ): [bigint, bigint];

  calculateAtoBFromAmountIn(amountIn: bigint): SwapAmountFromInput;

  calculateBtoAFromAmountIn(amountIn: bigint): SwapAmountFromInput;

  calculateAtoBFromPartialAmountIn(amountIn: bigint): SwapAmountFromInput;

  calculateBtoAFromPartialAmountIn(amountIn: bigint): SwapAmountFromInput;

  calculateAtoBFromAmountOut(amountOut: bigint): SwapAmountFromOutput;

  calculateBtoAFromAmountOut(amountOut: bigint): SwapAmountFromOutput;

  getNextSqrtPrice(nextSqrtPrice: bigint): bigint;

  getMaxAmountIn(tradeDirection: TradeDirection): bigint;
}
