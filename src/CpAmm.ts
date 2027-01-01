import {
  AccountRole,
  getBase58Decoder,
  getBase64Encoder,
  bytesEqual,
  containsBytes,
  fetchEncodedAccount,
  fetchEncodedAccounts,
  type AccountMeta,
  type Address,
  type Base58EncodedBytes,
  type Decoder,
  type GetProgramAccountsMemcmpFilter,
  type Instruction,
  type MaybeEncodedAccount,
  type ReadonlyUint8Array,
  type TransactionSigner,
} from "@solana/kit";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import {
  TOKEN_2022_PROGRAM_ADDRESS,
  fetchToken,
  getApproveInstruction,
} from "@solana-program/token-2022";

import {
  AmountIsZeroError,
  DepositTokenNotAcceptedError,
  InvalidCollectFeeModeError,
  InvalidParametersError,
} from "./errors";
import {
  AddLiquidityParams,
  BuildAddLiquidityParams,
  BuildLiquidatePositionInstructionParams,
  BuildRemoveAllLiquidityInstructionParams,
  ClaimPositionFeeInstructionParams,
  ClaimPositionFeeParams,
  ClaimPositionFeeParams2,
  ClaimRewardParams,
  ClosePositionInstructionParams,
  ClosePositionParams,
  ConfigState,
  CpAmmRpc,
  CreatePoolParams,
  CreatePositionAndAddLiquidity,
  CreatePositionParams,
  DepositQuote,
  FundRewardParams,
  GetDepositQuoteParams,
  GetQuoteParams,
  GetWithdrawQuoteParams,
  InitializeCustomizeablePoolParams,
  InitializeCustomizeablePoolWithDynamicConfigParams,
  LiquidityDeltaParams,
  LockPositionParams,
  MergePositionParams,
  PermanentLockParams,
  PoolState,
  PositionState,
  PrepareCustomizablePoolParams,
  PreparedPoolCreation,
  PreparePoolCreationParams,
  PreparePoolCreationSingleSide,
  PrepareTokenAccountParams,
  RefreshVestingParams,
  RemoveAllLiquidityAndClosePositionParams,
  RemoveAllLiquidityParams,
  RemoveLiquidityParams,
  Rounding,
  SetupFeeClaimAccountsParams,
  SwapParams,
  TxBuilder,
  UpdateRewardDurationParams,
  UpdateRewardFunderParams,
  VestingState,
  WithdrawIneligibleRewardParams,
  WithdrawQuote,
  SplitPositionParams,
  SplitPosition2Params,
  Quote2Result,
  Swap2Params,
  SwapMode,
  GetQuote2Params,
  InitializeRewardParams,
  InitializeAndFundReward,
  BaseFeeMode,
  CollectFeeMode,
  PositionDelegatePermission,
  DecodedPoolFees,
  WithdrawDeadLiquidityRewardParams,
  UpdateDelegatePermissionParams,
} from "./types";
import {
  deriveCustomizablePoolAddress,
  deriveEventAuthority,
  deriveOperatorAddress,
  derivePoolAddress,
  derivePoolAuthority,
  derivePositionAddress,
  derivePositionNftAccount,
  deriveRewardVaultAddress,
  deriveAccessRegistryTokenBadgeAddress,
  deriveTokenBadgeAddress,
  deriveTokenVaultAddress,
} from "./pda";
import {
  CONFIG_DISCRIMINATOR,
  CP_AMM_PROGRAM_ADDRESS,
  POOL_DISCRIMINATOR,
  POSITION_DISCRIMINATOR,
  VESTING_DISCRIMINATOR,
  getAddLiquidityInstruction,
  getClaimPositionFeeInstruction,
  getClaimRewardInstruction,
  getClosePositionInstruction,
  getConfigDecoder,
  getCreatePositionInstruction,
  getFundRewardInstruction,
  getInitializeCustomizablePoolInstruction,
  getInitializePoolInstruction,
  getInitializePoolWithDynamicConfigInstruction,
  getInitializeRewardInstruction,
  getLockInnerPositionInstruction,
  getLockPositionInstruction,
  getPermanentLockPositionInstruction,
  getPoolDecoder,
  getPositionDecoder,
  getRefreshVestingInstruction,
  getRemoveAllLiquidityInstruction,
  getRemoveLiquidityInstruction,
  getSplitPosition2Instruction,
  getSplitPositionInstruction,
  getSwap2Instruction,
  getSwapInstruction,
  getUpdateDelegatePermissionInstruction,
  getUpdateRewardDurationInstruction,
  getUpdateRewardFunderInstruction,
  getVestingDecoder,
  getWithdrawDeadLiquidityRewardInstruction,
  getWithdrawIneligibleRewardInstruction,
} from "./generated";

import {
  getOrCreateATAInstruction,
  getTokenProgram,
  unwrapSOLInstruction,
  wrapSOLInstruction,
  positionByPoolFilter,
  vestingByPositionFilter,
  calculateTransferFeeExcludedAmount,
  calculateTransferFeeIncludedAmount,
  getAvailableVestingLiquidity,
  getAllPositionNftAccountByDelegate,
  getAllPositionNftAccountByOwner,
  offsetBasedFilter,
  positionLiquidity,
  decodePodAlignedFeeRateLimiter,
  decodePodAlignedFeeTimeScheduler,
  decodePodAlignedFeeMarketCapScheduler,
  getBaseFeeModeFromPodAlignedData,
  assertBaseFeeModeAllowedForNewPool,
  validateCustomizablePoolParams,
  validateCreatePoolParams,
  validateAddLiquidityParams,
  validateRemoveLiquidityParams,
  validateSplitPositionParams,
  validateSplitPosition2Params,
  validateLockPositionParams,
  validateRewardIndex,
  validateRewardDuration,
  validateNotNativeMintToken2022,
  encodeDelegatePermissions,
} from "./helpers";
import { getTemporaryWrappedSolAccount } from "./helpers/temporaryWrappedSol";
import { withRemainingAccounts } from "./helpers/remainingAccounts";
import Decimal from "decimal.js";
import {
  calculateInitSqrtPrice,
  getAmountAFromLiquidityDelta,
  getAmountBFromLiquidityDelta,
  getLiquidityDeltaFromAmountA,
  getLiquidityDeltaFromAmountB,
  getSqrtPriceFromAmountsForCompoundingLiquidity,
  swapQuoteExactInput,
  swapQuoteExactOutput,
  swapQuotePartialInput,
} from "./math";
import {
  ACCESS_REGISTRY_PROGRAM_ADDRESS,
  DEAD_LIQUIDITY,
  NATIVE_MINT,
  POOL_TOKEN_A_MINT_OFFSET,
  POOL_TOKEN_B_MINT_OFFSET,
} from "./constants";

const base58Decoder = getBase58Decoder();
const base64Encoder = getBase64Encoder();

// The RPC rejects a getMultipleAccounts request for more than 100 addresses.
const MAX_MULTIPLE_ACCOUNTS = 100;
const CLAIM_WSOL_SEED = "cp-amm-claim-wsol";

type ProgramAccounts = {
  poolAuthority: Address;
  eventAuthority: Address;
  program: Address;
};

function decodeAccount<T>(
  account: MaybeEncodedAccount,
  discriminator: ReadonlyUint8Array,
  decoder: Decoder<T>,
): T | null {
  // An address that holds lamports and no data has no account yet.
  if (!account.exists || account.data.length === 0) {
    return null;
  }
  if (!containsBytes(account.data, discriminator, 0)) {
    throw new Error("Invalid account discriminator");
  }
  return decoder.decode(account.data);
}

/**
 * CpAmm SDK class to interact with the DAMM-V2
 */
export class CpAmm {
  readonly rpc: CpAmmRpc;
  private derivedProgramAccounts?: Promise<ProgramAccounts>;
  constructor(rpc: CpAmmRpc) {
    this.rpc = rpc;
  }

  //// ANCHOR: PRIVATE FUNCTIONS //////
  private programAccounts(): Promise<ProgramAccounts> {
    this.derivedProgramAccounts ??= Promise.all([
      derivePoolAuthority(),
      deriveEventAuthority(),
    ]).then(([poolAuthority, eventAuthority]) => ({
      poolAuthority,
      eventAuthority,
      program: CP_AMM_PROGRAM_ADDRESS,
    }));
    return this.derivedProgramAccounts;
  }

  private async fetchAccount<T>(
    address: Address,
    discriminator: ReadonlyUint8Array,
    decoder: Decoder<T>,
  ): Promise<T | null> {
    return decodeAccount(
      await fetchEncodedAccount(this.rpc, address),
      discriminator,
      decoder,
    );
  }

  private async fetchAccounts<T>(
    addresses: Address[],
    discriminator: ReadonlyUint8Array,
    decoder: Decoder<T>,
  ): Promise<Array<T | null>> {
    const batches: Address[][] = [];
    for (let i = 0; i < addresses.length; i += MAX_MULTIPLE_ACCOUNTS) {
      batches.push(addresses.slice(i, i + MAX_MULTIPLE_ACCOUNTS));
    }
    const accounts = await Promise.all(
      batches.map((batch) => fetchEncodedAccounts(this.rpc, batch)),
    );
    return accounts
      .flat()
      .map((account) => decodeAccount(account, discriminator, decoder));
  }

  private async fetchProgramAccounts<T>(
    discriminator: ReadonlyUint8Array,
    decoder: Decoder<T>,
    filters: GetProgramAccountsMemcmpFilter[] = [],
  ): Promise<Array<{ publicKey: Address; account: T }>> {
    const accounts = await this.rpc
      .getProgramAccounts(CP_AMM_PROGRAM_ADDRESS, {
        encoding: "base64",
        filters: [
          {
            memcmp: {
              offset: 0n,
              bytes: base58Decoder.decode(discriminator) as Base58EncodedBytes,
              encoding: "base58",
            },
          },
          ...filters,
        ],
      })
      .send();

    return accounts.map(({ pubkey, account }) => ({
      publicKey: pubkey,
      account: decoder.decode(base64Encoder.encode(account.data[0])),
    }));
  }

  /**
   * Prepares token accounts for a transaction by retrieving or creating associated token accounts.
   * @private
   * @param {Address} owner - The owner of the token accounts
   * @param {Address} tokenAMint - Mint address of token A
   * @param {Address} tokenBMint - Mint address of token B
   * @param {Address} tokenAProgram - Program ID for token A (Token or Token2022)
   * @param {Address} tokenBProgram - Program ID for token B (Token or Token2022)
   * @returns {Promise<{tokenAAta: Address, tokenBAta: Address, instructions: Instruction[]}>}
   *          The token account addresses and any instructions needed to create them
   */
  private async prepareTokenAccounts(
    params: PrepareTokenAccountParams,
  ): Promise<{
    tokenAAta: Address;
    tokenBAta: Address;
    instructions: Instruction[];
  }> {
    const {
      payer,
      tokenAOwner,
      tokenBOwner,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    } = params;
    const [
      { ataPubkey: tokenAAta, ix: createInputTokenAccountIx },
      { ataPubkey: tokenBAta, ix: createOutputTokenAccountIx },
    ] = await Promise.all([
      getOrCreateATAInstruction(tokenAMint, tokenAOwner, payer, tokenAProgram),
      getOrCreateATAInstruction(tokenBMint, tokenBOwner, payer, tokenBProgram),
    ]);

    return {
      tokenAAta,
      tokenBAta,
      instructions: [createInputTokenAccountIx, createOutputTokenAccountIx],
    };
  }

  /**
   * Finds the token badge of each mint: its access-registry badge, else its legacy cp-amm badge, else null.
   * An address counts as a badge only when the badge's program owns it.
   * @param tokenMints - Addresses of the token mints
   * @returns The token badge of each mint, in the same order
   */
  private async findTokenBadges(
    tokenMints: Address[],
  ): Promise<Array<Address | null>> {
    const tokenBadges = (
      await Promise.all(
        tokenMints.map((tokenMint) =>
          Promise.all([
            deriveAccessRegistryTokenBadgeAddress(tokenMint),
            deriveTokenBadgeAddress(tokenMint),
          ]),
        ),
      )
    ).flat();
    const accounts = await fetchEncodedAccounts(this.rpc, tokenBadges);
    return tokenMints.map((_, i) => {
      const accessRegistryBadge = accounts[2 * i];
      if (
        accessRegistryBadge.exists &&
        accessRegistryBadge.programAddress === ACCESS_REGISTRY_PROGRAM_ADDRESS
      ) {
        return tokenBadges[2 * i];
      }
      const legacyBadge = accounts[2 * i + 1];
      if (
        legacyBadge.exists &&
        legacyBadge.programAddress === CP_AMM_PROGRAM_ADDRESS
      ) {
        return tokenBadges[2 * i + 1];
      }
      return null;
    });
  }

  /**
   * Gets the token badge accounts for pool creation
   * @param tokenAMint - Public key of token A mint
   * @param tokenBMint - Public key of token B mint
   * @returns The token A and token B badge account metadata, or none when neither mint has a badge
   */
  private async getTokenBadgeAccounts(
    tokenAMint: Address,
    tokenBMint: Address,
  ): Promise<AccountMeta[]> {
    const tokenBadges = await this.findTokenBadges([tokenAMint, tokenBMint]);
    if (tokenBadges.every((tokenBadge) => !tokenBadge)) {
      return [];
    }
    return tokenBadges.map((tokenBadge) => ({
      address: tokenBadge ?? CP_AMM_PROGRAM_ADDRESS,
      role: AccountRole.READONLY,
    }));
  }

  /**
   * Builds an instruction to add liquidity to a position.
   * @private
   * @param {BuildAddLiquidityParams} params - Parameters for adding liquidity
   * @returns {Promise<Instruction>} Instruction to add liquidity
   */
  private async buildAddLiquidityInstruction(
    params: BuildAddLiquidityParams,
  ): Promise<Instruction> {
    const {
      pool,
      position,
      positionNftAccount,
      owner,
      tokenAAccount,
      tokenBAccount,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram,
      tokenBProgram,
      liquidityDelta,
      tokenAAmountThreshold,
      tokenBAmountThreshold,
    } = params;
    return getAddLiquidityInstruction({
      ...(await this.programAccounts()),
      pool,
      position,
      positionNftAccount,
      signer: owner,
      tokenAAccount,
      tokenBAccount,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram,
      tokenBProgram,
      params: {
        liquidityDelta,
        tokenAAmountThreshold,
        tokenBAmountThreshold,
      },
    });
  }

  /**
   * Builds an instruction to remove all liquidity from a position.
   * @private
   * @param {BuildRemoveAllLiquidityInstructionParams} params - Parameters for removing all liquidity
   * @returns {Promise<Instruction>} Instruction to remove all liquidity
   */
  private async buildRemoveAllLiquidityInstruction(
    params: BuildRemoveAllLiquidityInstructionParams,
  ): Promise<Instruction> {
    const {
      poolAuthority,
      owner,
      pool,
      position,
      positionNftAccount,
      tokenAAccount,
      tokenBAccount,
      tokenAAmountThreshold,
      tokenBAmountThreshold,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram,
      tokenBProgram,
    } = params;
    return getRemoveAllLiquidityInstruction({
      ...(await this.programAccounts()),
      poolAuthority,
      pool,
      position,
      positionNftAccount,
      signer: owner,
      tokenAAccount,
      tokenBAccount,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram,
      tokenBProgram,
      tokenAAmountThreshold,
      tokenBAmountThreshold,
    });
  }

  /**
   * Builds an instruction to claim fees accumulated by a position.
   * @private
   * @param {ClaimPositionFeeInstructionParams} params - Parameters for claiming position fees
   * @returns {Promise<Instruction>} Instruction to claim position fees
   */
  private async buildClaimPositionFeeInstruction(
    params: ClaimPositionFeeInstructionParams,
  ): Promise<Instruction> {
    const {
      owner,
      poolAuthority,
      pool,
      position,
      positionNftAccount,
      tokenAAccount,
      tokenBAccount,
      tokenAVault,
      tokenBVault,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    } = params;
    return getClaimPositionFeeInstruction({
      ...(await this.programAccounts()),
      poolAuthority,
      signer: owner,
      pool,
      position,
      positionNftAccount,
      tokenAAccount,
      tokenBAccount,
      tokenAVault,
      tokenBVault,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    });
  }

  /**
   * Builds an instruction to close a position.
   * @private
   * @param {ClosePositionInstructionParams} params - Parameters for closing a position
   * @returns {Promise<Instruction>} Instruction to close the position
   */
  private async buildClosePositionInstruction(
    params: ClosePositionInstructionParams,
  ): Promise<Instruction> {
    const {
      owner,
      poolAuthority,
      pool,
      position,
      positionNftAccount,
      positionNftMint,
    } = params;

    return getClosePositionInstruction({
      ...(await this.programAccounts()),
      positionNftMint,
      positionNftAccount,
      pool,
      position,
      poolAuthority,
      rentReceiver: owner.address,
      owner,
      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
    });
  }

  /**
   * Builds an instruction to refresh vesting for a position
   * @param params Parameters required for the refresh vesting instruction
   * @returns Transaction instruction or null if no vestings to refresh
   */
  private async buildRefreshVestingInstruction(
    params: RefreshVestingParams,
  ): Promise<Instruction> {
    const { owner, position, positionNftAccount, pool, vestingAccounts } =
      params;

    const remainingAccounts: AccountMeta[] = [];
    if (vestingAccounts.length !== 0) {
      remainingAccounts.push(
        ...vestingAccounts.map((vestingAccount: Address) => {
          return {
            role: AccountRole.WRITABLE,
            address: vestingAccount,
          };
        }),
      );
    }

    return withRemainingAccounts(
      getRefreshVestingInstruction({
        position,
        positionNftAccount,
        pool,
        owner,
      }),
      remainingAccounts,
    );
  }

  /**
   * Gets the owner of the position NFT, who is not the signer when a delegate signs.
   * @private
   * @param positionNftAccount - The token account that holds the position NFT
   * @returns The owner's address
   */
  private async fetchPositionOwner(
    positionNftAccount: Address,
  ): Promise<Address> {
    const { data } = await fetchToken(this.rpc, positionNftAccount);
    return data.owner;
  }

  /**
   * Checks if a reward slot can still pay out to a position.
   * @private
   * @param poolState - The pool state
   * @param positionState - The position state
   * @param rewardIndex - The index of the reward slot
   * @returns False when the slot is not initialized or can never yield anything again
   */
  private hasClaimableReward(
    poolState: PoolState,
    positionState: PositionState,
    rewardIndex: number,
  ): boolean {
    const rewardInfo = poolState.rewardInfos[rewardIndex];
    if (!rewardInfo.initialized) {
      return false;
    }

    const positionReward = positionState.rewardInfos[rewardIndex];
    const rewardFullySettled =
      rewardInfo.rewardDurationEnd <= rewardInfo.lastUpdateTime;
    const nothingToClaim =
      positionReward.rewardPendings === 0n &&
      bytesEqual(
        positionReward.rewardPerTokenCheckpoint,
        rewardInfo.rewardPerTokenStored,
      );
    return !(rewardFullySettled && nothingToClaim);
  }

  /**
   * Helper function that builds instructions to claim fees, remove liquidity, claim rewards, and close a position
   * @param {BuildLiquidatePositionInstructionParams} params - Parameters for liquidating a position
   * @returns {Promise<Instruction[]>} Array of instructions
   * @private
   */
  private async buildLiquidatePositionInstruction(
    params: BuildLiquidatePositionInstructionParams,
  ): Promise<Instruction[]> {
    const {
      owner,
      position,
      positionNftAccount,
      positionState,
      poolState,
      tokenAAccount,
      tokenBAccount,
      tokenAAmountThreshold,
      tokenBAmountThreshold,
      isSkipReward,
    } = params;

    const { nftMint: positionNftMint, pool } = positionState;
    const { tokenAMint, tokenBMint, tokenAVault, tokenBVault } = poolState;

    const tokenAProgram = getTokenProgram(poolState.tokenAFlag);
    const tokenBProgram = getTokenProgram(poolState.tokenBFlag);

    const programAccounts = await this.programAccounts();
    const { poolAuthority } = programAccounts;

    const instructions: Instruction[] = [];

    // 1. claim position fee
    const claimPositionFeeInstruction =
      await this.buildClaimPositionFeeInstruction({
        owner,
        poolAuthority,
        pool,
        position,
        positionNftAccount,
        tokenAAccount,
        tokenBAccount,
        tokenAVault,
        tokenBVault,
        tokenAMint,
        tokenBMint,
        tokenAProgram,
        tokenBProgram,
      });

    instructions.push(claimPositionFeeInstruction);

    // 2. remove all liquidity, the program rejects a removal from a position without any
    if (positionLiquidity(positionState) > 0n) {
      const removeAllLiquidityInstruction =
        await this.buildRemoveAllLiquidityInstruction({
          poolAuthority,
          owner,
          pool,
          position,
          positionNftAccount,
          tokenAAccount,
          tokenBAccount,
          tokenAAmountThreshold,
          tokenBAmountThreshold,
          tokenAMint,
          tokenBMint,
          tokenAVault,
          tokenBVault,
          tokenAProgram,
          tokenBProgram,
        });
      instructions.push(removeAllLiquidityInstruction);
    }

    // 3. claim rewards from every reward slot that can still pay out
    for (
      let rewardIndex = 0;
      rewardIndex < poolState.rewardInfos.length;
      rewardIndex++
    ) {
      if (!this.hasClaimableReward(poolState, positionState, rewardIndex)) {
        continue;
      }

      const rewardInfo = poolState.rewardInfos[rewardIndex];
      const rewardTokenProgram = getTokenProgram(rewardInfo.rewardTokenFlag);
      const { ataPubkey: userRewardAccount, ix: createRewardAtaIx } =
        await getOrCreateATAInstruction(
          rewardInfo.mint,
          owner.address,
          owner,
          rewardTokenProgram,
        );
      instructions.push(createRewardAtaIx);

      const claimRewardInstruction = getClaimRewardInstruction({
        ...programAccounts,
        pool,
        positionNftAccount,
        rewardVault: rewardInfo.vault,
        rewardMint: rewardInfo.mint,
        position,
        userTokenAccount: userRewardAccount,
        signer: owner,
        tokenProgram: rewardTokenProgram,
        rewardIndex,
        skipReward: isSkipReward ? 1 : 0,
      });
      instructions.push(claimRewardInstruction);
    }

    // 4. close position
    const closePositionInstruction = await this.buildClosePositionInstruction({
      owner,
      poolAuthority,
      pool,
      position,
      positionNftMint,
      positionNftAccount,
    });
    instructions.push(closePositionInstruction);

    return instructions;
  }

  /**
   * Builds a instruction to create a position.
   * @param {CreatePositionParams} params - Parameters for position creation.
   * @returns Transaction instruction.
   */
  private async buildCreatePositionInstruction(
    params: CreatePositionParams,
  ): Promise<{
    ix: Instruction;
    position: Address;
    positionNftAccount: Address;
  }> {
    const { owner, payer, pool, positionNft } = params;

    const [position, positionNftAccount, programAccounts] = await Promise.all([
      derivePositionAddress(positionNft.address),
      derivePositionNftAccount(positionNft.address),
      this.programAccounts(),
    ]);

    const ix = getCreatePositionInstruction({
      ...programAccounts,
      owner,
      positionNftMint: positionNft,
      positionNftAccount,
      payer: payer,
      pool,
      position,
      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
      systemProgram: SYSTEM_PROGRAM_ADDRESS,
    });

    return {
      ix,
      position,
      positionNftAccount,
    };
  }

  /**
   * Private helper method to prepare common customizable pool creation logic
   * @param {PrepareCustomizablePoolParams} params - Common parameters for pool creation
   * @returns Prepared transaction data including instructions and accounts
   */
  private async prepareCreatePoolParams(params: PrepareCustomizablePoolParams) {
    const {
      pool,
      tokenAMint,
      tokenBMint,
      tokenAAmount,
      tokenBAmount,
      payer,
      positionNft,
      tokenAProgram,
      tokenBProgram,
    } = params;

    const [position, positionNftAccount, tokenAVault, tokenBVault] =
      await Promise.all([
        derivePositionAddress(positionNft),
        derivePositionNftAccount(positionNft),
        deriveTokenVaultAddress(tokenAMint, pool),
        deriveTokenVaultAddress(tokenBMint, pool),
      ]);

    const {
      tokenAAta: payerTokenA,
      tokenBAta: payerTokenB,
      instructions: preInstructions,
    } = await this.prepareTokenAccounts({
      payer,
      tokenAOwner: payer.address,
      tokenBOwner: payer.address,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    });

    if (tokenAMint === NATIVE_MINT) {
      const wrapSOLIx = wrapSOLInstruction(payer, payerTokenA, tokenAAmount);

      preInstructions.push(...wrapSOLIx);
    }

    if (tokenBMint === NATIVE_MINT) {
      const wrapSOLIx = wrapSOLInstruction(payer, payerTokenB, tokenBAmount);

      preInstructions.push(...wrapSOLIx);
    }

    const postInstructions: Instruction[] = [];
    if ([tokenAMint, tokenBMint].includes(NATIVE_MINT)) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(payer);
      postInstructions.push(closeWrappedSOLIx);
    }

    const tokenBadgeAccounts = await this.getTokenBadgeAccounts(
      tokenAMint,
      tokenBMint,
    );

    return {
      position,
      positionNftAccount,
      tokenAVault,
      tokenBVault,
      payerTokenA,
      payerTokenB,
      preInstructions,
      postInstructions,
      tokenBadgeAccounts,
    };
  }

  /**
   * Sets up token accounts and instructions for fee claim operations.
   * @private
   * @param {SetupFeeClaimAccountsParams} params - Parameters for setting up fee claim accounts.
   * @returns Token accounts and instructions for fee claiming.
   */
  private async setupFeeClaimAccounts(
    params: SetupFeeClaimAccountsParams,
  ): Promise<{
    tokenAAccount: Address;
    tokenBAccount: Address;
    preInstructions: Instruction[];
    postInstructions: Instruction[];
  }> {
    const {
      payer,
      owner,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
      receiver = owner.address,
      tempWSolAccount,
    } = params;

    const tokenAIsSOL = tokenAMint === NATIVE_MINT;
    const tokenBIsSOL = tokenBMint === NATIVE_MINT;
    const hasSolToken = tokenAIsSOL || tokenBIsSOL;

    const wSolOwner = tempWSolAccount?.address ?? receiver;

    const preInstructions: Instruction[] = [];
    const postInstructions: Instruction[] = [];
    let tokenAAccount: Address;
    let tokenBAccount: Address;

    const tokenAOwner = tokenAIsSOL ? wSolOwner : receiver;
    const tokenBOwner = tokenBIsSOL ? wSolOwner : receiver;

    const { tokenAAta, tokenBAta, instructions } =
      await this.prepareTokenAccounts({
        payer,
        tokenAOwner,
        tokenBOwner,
        tokenAMint,
        tokenBMint,
        tokenAProgram,
        tokenBProgram,
      });

    tokenAAccount = tokenAAta;
    tokenBAccount = tokenBAta;
    preInstructions.push(...instructions);

    if (hasSolToken && (tempWSolAccount || receiver === owner.address)) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(
        tempWSolAccount ?? owner,
        receiver,
      );
      postInstructions.push(closeWrappedSOLIx);
    }
    return {
      tokenAAccount,
      tokenBAccount,
      preInstructions,
      postInstructions,
    };
  }

  //// ANCHOR: GETTER/FETCHER FUNCTIONS //////

  /**
   * Fetches the Config state of the program.
   * @param config - Public key of the config account.
   * @returns Parsed ConfigState.
   */
  async fetchConfigState(config: Address): Promise<ConfigState> {
    const configState = await this.fetchAccount(
      config,
      CONFIG_DISCRIMINATOR,
      getConfigDecoder(),
    );
    if (!configState) {
      throw new Error(`Config account: ${config} not found`);
    }

    return configState;
  }

  /**
   * Fetches the Pool state.
   * @param pool - Public key of the pool.
   * @returns Parsed PoolState.
   */
  async fetchPoolState(pool: Address): Promise<PoolState> {
    const poolState = await this.fetchAccount(
      pool,
      POOL_DISCRIMINATOR,
      getPoolDecoder(),
    );
    if (!poolState) {
      throw new Error(`Pool account: ${pool} not found`);
    }

    return poolState;
  }

  /**
   * Fetches all Pool states by tokenAMint.
   * @param tokenAMint - Public key of the tokenA mint.
   * @returns Array of matched pool accounts and their state.
   */
  async fetchPoolStatesByTokenAMint(
    tokenAMint: Address,
  ): Promise<Array<{ publicKey: Address; account: PoolState }>> {
    const filters = offsetBasedFilter(tokenAMint, POOL_TOKEN_A_MINT_OFFSET);
    const pools = await this.fetchProgramAccounts(
      POOL_DISCRIMINATOR,
      getPoolDecoder(),
      filters,
    );
    return pools;
  }

  /**
   * Fetches all Pool states by tokenBMint.
   * @param tokenBMint - Public key of the tokenB mint.
   * @returns Array of matched pool accounts and their state.
   */
  async fetchPoolStatesByTokenBMint(
    tokenBMint: Address,
  ): Promise<Array<{ publicKey: Address; account: PoolState }>> {
    const filters = offsetBasedFilter(tokenBMint, POOL_TOKEN_B_MINT_OFFSET);
    const pools = await this.fetchProgramAccounts(
      POOL_DISCRIMINATOR,
      getPoolDecoder(),
      filters,
    );
    return pools;
  }

  /**
   * Fetches all Pool states that contain the given mint on either side of the pair
   * (tokenAMint or tokenBMint).
   * @param tokenMint - Public key of the token mint.
   * @returns Array of matched pool accounts and their state.
   */
  async fetchPoolStatesByTokenMint(
    tokenMint: Address,
  ): Promise<Array<{ publicKey: Address; account: PoolState }>> {
    const [poolsByTokenA, poolsByTokenB] = await Promise.all([
      this.fetchPoolStatesByTokenAMint(tokenMint),
      this.fetchPoolStatesByTokenBMint(tokenMint),
    ]);

    // a pool can never have the same mint on both sides
    const seen = new Set<Address>();
    return [...poolsByTokenA, ...poolsByTokenB].filter((pool) => {
      if (seen.has(pool.publicKey)) return false;
      seen.add(pool.publicKey);
      return true;
    });
  }

  async fetchPoolFees(pool: Address): Promise<DecodedPoolFees | null> {
    const poolState = await this.fetchAccount(
      pool,
      POOL_DISCRIMINATOR,
      getPoolDecoder(),
    );

    if (!poolState) {
      throw new Error(`Pool account: ${pool} not found`);
    }

    const data = poolState.poolFees.baseFee.baseFeeInfo.data;
    const baseFeeMode = getBaseFeeModeFromPodAlignedData(data);

    switch (baseFeeMode) {
      case BaseFeeMode.FeeTimeSchedulerLinear:
      case BaseFeeMode.FeeTimeSchedulerExponential: {
        const poolFees = decodePodAlignedFeeTimeScheduler(data);
        return poolFees;
      }
      case BaseFeeMode.RateLimiter: {
        const poolFees = decodePodAlignedFeeRateLimiter(data);
        return poolFees;
      }
      case BaseFeeMode.FeeMarketCapSchedulerLinear:
      case BaseFeeMode.FeeMarketCapSchedulerExponential: {
        const poolFees = decodePodAlignedFeeMarketCapScheduler(data);
        return poolFees;
      }
      default: {
        throw new Error(`Invalid base fee mode: ${baseFeeMode}`);
      }
    }
  }

  /**
   * Fetches the Position state.
   * @param position - Public key of the position.
   * @returns Parsed PositionState.
   */
  async fetchPositionState(position: Address): Promise<PositionState> {
    const positionState = await this.fetchAccount(
      position,
      POSITION_DISCRIMINATOR,
      getPositionDecoder(),
    );
    if (!positionState) {
      throw new Error(`Position account: ${position} not found`);
    }

    return positionState;
  }

  /**
   * Fetches multiple Config states.
   * @param configs - Array of public keys of config accounts.
   * @returns Array of parsed ConfigState.
   */
  async getMultipleConfigs(configs: Address[]): Promise<ConfigState[]> {
    const configStates = await this.fetchAccounts(
      configs,
      CONFIG_DISCRIMINATOR,
      getConfigDecoder(),
    );

    return configStates.map((configState, index) => {
      if (!configState) {
        throw new Error(`Config account: ${configs[index]} not found`);
      }
      return configState;
    });
  }

  /**
   * Fetches multiple Pool states.
   * @param pools - Array of public keys of pool accounts.
   * @returns Array of parsed PoolState.
   */
  async getMultiplePools(pools: Address[]): Promise<PoolState[]> {
    const poolStates = await this.fetchAccounts(
      pools,
      POOL_DISCRIMINATOR,
      getPoolDecoder(),
    );

    return poolStates.map((poolState, index) => {
      if (!poolState) {
        throw new Error(`Pool account: ${pools[index]} not found`);
      }
      return poolState;
    });
  }

  /**
   * Fetches multiple Position states.
   * @param positions - Array of public keys of position accounts.
   * @returns Array of parsed PositionState.
   */
  async getMultiplePositions(positions: Address[]): Promise<PositionState[]> {
    const positionStates = await this.fetchAccounts(
      positions,
      POSITION_DISCRIMINATOR,
      getPositionDecoder(),
    );

    return positionStates.map((positionState, index) => {
      if (!positionState) {
        throw new Error(`Position account: ${positions[index]} not found`);
      }
      return positionState;
    });
  }

  /**
   * Retrieves all config accounts.
   * @returns Array of config public keys and their states.
   */
  async getAllConfigs(): Promise<
    Array<{ publicKey: Address; account: ConfigState }>
  > {
    const configAccounts = await this.fetchProgramAccounts(
      CONFIG_DISCRIMINATOR,
      getConfigDecoder(),
    );

    return configAccounts;
  }

  /**
   * Retrieves static config accounts where vault and creator authority are default.
   * @returns Array of objects containing static config public keys and their states.
   */
  async getStaticConfigs(): Promise<
    Array<{ publicKey: Address; account: ConfigState }>
  > {
    const configAccounts = await this.fetchProgramAccounts(
      CONFIG_DISCRIMINATOR,
      getConfigDecoder(),
    );

    return configAccounts.filter(
      (config) =>
        config.account.configType === 0 &&
        config.account.vaultConfigKey === SYSTEM_PROGRAM_ADDRESS &&
        config.account.poolCreatorAuthority === SYSTEM_PROGRAM_ADDRESS,
    );
  }

  /**
   * Retrieves all pool accounts.
   * @returns Array of pool public keys and their states.
   */
  async getAllPools(): Promise<
    Array<{ publicKey: Address; account: PoolState }>
  > {
    const poolAccounts = await this.fetchProgramAccounts(
      POOL_DISCRIMINATOR,
      getPoolDecoder(),
    );

    return poolAccounts;
  }

  /**
   * Retrieves all position accounts.
   * @returns Array of position public keys and their states.
   */
  async getAllPositions(): Promise<
    Array<{
      publicKey: Address;
      account: PositionState;
    }>
  > {
    const poolAccounts = await this.fetchProgramAccounts(
      POSITION_DISCRIMINATOR,
      getPositionDecoder(),
    );

    return poolAccounts;
  }

  /**
   * Gets all positions a specific pool.
   * @param pool - Public key of the pool.
   * @returns List of user positions for the pool.
   */
  async getAllPositionsByPool(pool: Address): Promise<
    Array<{
      publicKey: Address;
      account: PositionState;
    }>
  > {
    return await this.fetchProgramAccounts(
      POSITION_DISCRIMINATOR,
      getPositionDecoder(),
      [positionByPoolFilter(pool)],
    );
  }

  /**
   * Gets all positions of a user for a specific pool.
   * @param pool - Public key of the pool.
   * @param user - Public key of the user.
   * @returns List of user positions for the pool.
   */
  async getUserPositionByPool(
    pool: Address,
    user: Address,
  ): Promise<
    Array<{
      positionNftAccount: Address;
      position: Address;
      positionState: PositionState;
    }>
  > {
    const allUserPositions = await this.getPositionsByUser(user);
    return allUserPositions.filter(
      (position) => position.positionState.pool === pool,
    );
  }

  /**
   * Gets all positions of a user across all pools.
   * @param user - Public key of the user.
   * @returns Array of user positions already sorted by liquidity
   */
  async getPositionsByUser(user: Address): Promise<
    Array<{
      positionNftAccount: Address;
      position: Address;
      positionState: PositionState;
    }>
  > {
    const userPositionAccounts = await getAllPositionNftAccountByOwner(
      this.rpc,
      user,
    );
    if (userPositionAccounts.length === 0) {
      return [];
    }

    const positionAddresses = await Promise.all(
      userPositionAccounts.map((account) =>
        derivePositionAddress(account.positionNft),
      ),
    );

    const positionStates = await this.fetchAccounts(
      positionAddresses,
      POSITION_DISCRIMINATOR,
      getPositionDecoder(),
    );
    const positionResult = userPositionAccounts.flatMap((account, index) => {
      const positionState = positionStates[index];
      if (!positionState) return [];

      return [
        {
          positionNftAccount: account.positionNftAccount,
          position: positionAddresses[index],
          positionState,
        },
      ];
    });

    // in-place sort
    positionResult.sort((a, b) => {
      const totalLiquidityA = positionLiquidity(a.positionState);

      const totalLiquidityB = positionLiquidity(b.positionState);

      return totalLiquidityB > totalLiquidityA
        ? 1
        : totalLiquidityB < totalLiquidityA
          ? -1
          : 0;
    });

    return positionResult;
  }

  /**
   * Gets all positions of a user in pools that contain the given token mint on either side of
   * the pair. Resolves the user's positions first and then filters by their pools' mints, so it
   * never scans the program's pool accounts.
   * @param user - Public key of the user.
   * @param tokenMint - Public key of the token mint.
   * @returns Array of user positions (sorted by liquidity, descending) with their pool and state.
   */
  async getPositionsByUserAndTokenMint(
    user: Address,
    tokenMint: Address,
  ): Promise<
    Array<{
      positionNftAccount: Address;
      position: Address;
      positionState: PositionState;
      pool: Address;
      poolState: PoolState;
    }>
  > {
    const userPositions = await this.getPositionsByUser(user);
    if (userPositions.length === 0) {
      return [];
    }

    const uniquePools: Address[] = [];
    const seenPools = new Set<Address>();
    for (const { positionState } of userPositions) {
      if (!seenPools.has(positionState.pool)) {
        seenPools.add(positionState.pool);
        uniquePools.push(positionState.pool);
      }
    }

    const poolStates = await this.fetchAccounts(
      uniquePools,
      POOL_DISCRIMINATOR,
      getPoolDecoder(),
    );

    const matchedPools = new Map<Address, PoolState>();
    uniquePools.forEach((pool, index) => {
      const poolState = poolStates[index];
      if (!poolState) return;
      if (
        poolState.tokenAMint === tokenMint ||
        poolState.tokenBMint === tokenMint
      ) {
        matchedPools.set(pool, poolState);
      }
    });

    // keeps getPositionsByUser's liquidity-descending order
    return userPositions.flatMap((userPosition) => {
      const poolState = matchedPools.get(userPosition.positionState.pool);
      if (!poolState) return [];

      return [
        {
          ...userPosition,
          pool: userPosition.positionState.pool,
          poolState,
        },
      ];
    });
  }

  /**
   * Gets positions in a pool where the wallet is the delegate on the position NFT.
   * @param pool - Public key of the pool.
   * @param delegate - Public key of the delegate.
   * @returns List of delegated positions for the pool.
   */
  async getDelegatePositionByPool(
    pool: Address,
    delegate: Address,
  ): Promise<
    Array<{
      positionNftAccount: Address;
      position: Address;
      positionState: PositionState;
    }>
  > {
    const positions = await this.getPositionsByDelegate(delegate);
    return positions.filter((position) => position.positionState.pool === pool);
  }

  /**
   * Gets all positions where the wallet is the delegate on the position NFT.
   * @param delegate - Public key of the delegate.
   * @returns Array of delegated positions already sorted by liquidity
   */
  async getPositionsByDelegate(delegate: Address): Promise<
    Array<{
      positionNftAccount: Address;
      position: Address;
      positionState: PositionState;
    }>
  > {
    const delegatedPositionAccounts = await getAllPositionNftAccountByDelegate(
      this.rpc,
      delegate,
    );
    if (delegatedPositionAccounts.length === 0) {
      return [];
    }

    const positionAddresses = await Promise.all(
      delegatedPositionAccounts.map((account) =>
        derivePositionAddress(account.positionNft),
      ),
    );

    const positionStates = await this.fetchAccounts(
      positionAddresses,
      POSITION_DISCRIMINATOR,
      getPositionDecoder(),
    );
    const positionResult = delegatedPositionAccounts.flatMap(
      (account, index) => {
        const positionState = positionStates[index];
        // Revoke clears the bitmask and leaves the SPL delegate in place.
        if (!positionState || positionState.delegatePermission === 0) {
          return [];
        }

        return [
          {
            positionNftAccount: account.positionNftAccount,
            position: positionAddresses[index],
            positionState,
          },
        ];
      },
    );

    positionResult.sort((a, b) => {
      const totalLiquidityA = positionLiquidity(a.positionState);

      const totalLiquidityB = positionLiquidity(b.positionState);

      return totalLiquidityB > totalLiquidityA
        ? 1
        : totalLiquidityB < totalLiquidityA
          ? -1
          : 0;
    });

    return positionResult;
  }

  /**
   * Gets delegated positions in pools that contain the given token mint on either side of the pair.
   * @param delegate - Public key of the delegate.
   * @param tokenMint - Public key of the token mint.
   * @returns Array of delegated positions (sorted by liquidity, descending) with their pool and state.
   */
  async getPositionsByDelegateAndTokenMint(
    delegate: Address,
    tokenMint: Address,
  ): Promise<
    Array<{
      positionNftAccount: Address;
      position: Address;
      positionState: PositionState;
      pool: Address;
      poolState: PoolState;
    }>
  > {
    const delegatedPositions = await this.getPositionsByDelegate(delegate);
    if (delegatedPositions.length === 0) {
      return [];
    }

    const uniquePools: Address[] = [];
    const seenPools = new Set<Address>();
    for (const { positionState } of delegatedPositions) {
      if (!seenPools.has(positionState.pool)) {
        seenPools.add(positionState.pool);
        uniquePools.push(positionState.pool);
      }
    }

    const poolStates = await this.fetchAccounts(
      uniquePools,
      POOL_DISCRIMINATOR,
      getPoolDecoder(),
    );

    const matchedPools = new Map<Address, PoolState>();
    uniquePools.forEach((pool, index) => {
      const poolState = poolStates[index];
      if (!poolState) return;
      if (
        poolState.tokenAMint === tokenMint ||
        poolState.tokenBMint === tokenMint
      ) {
        matchedPools.set(pool, poolState);
      }
    });

    return delegatedPositions.flatMap((delegatedPosition) => {
      const poolState = matchedPools.get(delegatedPosition.positionState.pool);
      if (!poolState) return [];

      return [
        {
          ...delegatedPosition,
          pool: delegatedPosition.positionState.pool,
          poolState,
        },
      ];
    });
  }

  /**
   * Retrieves all vesting accounts associated with a position.
   * @param position - Public key of the position.
   * @returns Array of vesting account public keys and their states.
   */
  async getAllVestingsByPosition(position: Address): Promise<
    Array<{
      publicKey: Address;
      account: VestingState;
    }>
  > {
    const vestings = await this.fetchProgramAccounts(
      VESTING_DISCRIMINATOR,
      getVestingDecoder(),
      [vestingByPositionFilter(position)],
    );

    return vestings;
  }

  /**
   * Checks if a position has any locked liquidity.
   * @param position - Position state.
   * @returns True if the position has locked liquidity, false otherwise.
   */
  isLockedPosition(position: PositionState): boolean {
    const totalLockedLiquidity =
      position.vestedLiquidity + position.permanentLockedLiquidity;

    return totalLockedLiquidity > 0n;
  }

  /**
   * Checks if a position is permanently locked.
   * @param positionState - Position state.
   * @returns True if the position is permanently locked, false otherwise.
   */
  isPermanentLockedPosition(positionState: PositionState): boolean {
    return positionState.permanentLockedLiquidity > 0n;
  }

  /**
   * Checks if a position can be unlocked based on its locking state and vesting schedules.
   *
   * This method evaluates whether a position is eligible for operations that require
   * unlocked liquidity, such as removing all liquidity or closing the position. It checks both
   * permanent locks and time-based vesting schedules.
   *
   * @private
   * @param {PositionState} positionState - The current state of the position
   * @param {Array<{account: Address; vestingState: VestingState}>} vestings - Array of vesting accounts and their states
   * @param {bigint} currentPoint - Current timestamp or slot number (depending on activation type of pool)
   *
   * @returns {Object} Result object containing unlock status and reason
   * @returns {boolean} result.canUnlock - Whether the position can be unlocked
   * @returns {string|undefined} result.reason - Reason why position cannot be unlocked (if applicable)
   */
  canUnlockPosition(
    positionState: PositionState,
    vestings: Array<{ account: Address; vestingState: VestingState }>,
    currentPoint: bigint,
  ): { canUnlock: boolean; reason?: string } {
    if (this.isPermanentLockedPosition(positionState)) {
      return {
        canUnlock: false,
        reason: "Position is permanently locked",
      };
    }

    // vestedLiquidity also counts the vesting accounts missing from `vestings`
    const releasableLiquidity = [
      positionState,
      ...vestings.map(({ vestingState }) => vestingState),
    ].reduce(
      (total, schedule) =>
        total + getAvailableVestingLiquidity(schedule, currentPoint),
      0n,
    );
    if (releasableLiquidity < positionState.vestedLiquidity) {
      return {
        canUnlock: false,
        reason: "Position has incomplete vesting schedule",
      };
    }

    return { canUnlock: true };
  }

  /**
   * Checks if a pool exists.
   * @param pool - Public key of the pool.
   * @returns True if the pool exists, false otherwise.
   */
  async isPoolExist(pool: Address): Promise<boolean> {
    const poolState = await this.fetchAccount(
      pool,
      POOL_DISCRIMINATOR,
      getPoolDecoder(),
    );
    return poolState !== null;
  }

  /**
   * Computes the liquidity delta based on the provided token amounts and sqrt price
   *
   * @param {LiquidityDeltaParams} params - The parameters for liquidity calculation
   * @returns {bigint} - The computed liquidity delta in Q64 value.
   */
  getLiquidityDelta(params: LiquidityDeltaParams): bigint {
    const {
      maxAmountTokenA,
      maxAmountTokenB,
      sqrtMaxPrice,
      sqrtMinPrice,
      sqrtPrice,
      collectFeeMode,
      tokenAAmount,
      tokenBAmount,
      liquidity,
      tokenAInfo,
      tokenBInfo,
    } = params;

    const actualAmountAIn = tokenAInfo
      ? calculateTransferFeeExcludedAmount(
          maxAmountTokenA,
          tokenAInfo.mint,
          tokenAInfo.currentEpoch,
        ).amount
      : maxAmountTokenA;

    const actualAmountBIn = tokenBInfo
      ? calculateTransferFeeExcludedAmount(
          maxAmountTokenB,
          tokenBInfo.mint,
          tokenBInfo.currentEpoch,
        ).amount
      : maxAmountTokenB;

    // At an edge of the price range a deposit takes only one of the tokens.
    if (collectFeeMode !== CollectFeeMode.Compounding) {
      if (sqrtPrice === sqrtMinPrice) {
        return getLiquidityDeltaFromAmountA(
          actualAmountAIn,
          sqrtPrice,
          sqrtMaxPrice,
          collectFeeMode,
        );
      }
      if (sqrtPrice === sqrtMaxPrice) {
        return getLiquidityDeltaFromAmountB(
          actualAmountBIn,
          sqrtMinPrice,
          sqrtPrice,
          collectFeeMode,
        );
      }
    }

    const liquidityDeltaFromAmountA = getLiquidityDeltaFromAmountA(
      actualAmountAIn,
      sqrtPrice,
      sqrtMaxPrice,
      collectFeeMode,
      tokenAAmount,
      liquidity,
    );

    const liquidityDeltaFromAmountB = getLiquidityDeltaFromAmountB(
      actualAmountBIn,
      sqrtMinPrice,
      sqrtPrice,
      collectFeeMode,
      tokenBAmount,
      liquidity,
    );

    return liquidityDeltaFromAmountA < liquidityDeltaFromAmountB
      ? liquidityDeltaFromAmountA
      : liquidityDeltaFromAmountB;
  }

  /**
   * Calculates swap quote based on input amount and pool state.
   * @param params - Swap parameters including input amount, pool state, slippage, etc.
   * @returns Swap quote including expected output amount, fee, and price impact.
   */
  getQuote(params: GetQuoteParams): {
    swapInAmount: bigint;
    consumedInAmount: bigint;
    swapOutAmount: bigint;
    minSwapOutAmount: bigint;
    totalFee: bigint;
    priceImpact: Decimal;
  } {
    const {
      inAmount,
      inputTokenMint,
      slippage,
      poolState,
      currentTime,
      currentSlot,
      inputTokenInfo,
      outputTokenInfo,
      tokenADecimal,
      tokenBDecimal,
      hasReferral = false,
    } = params;
    const { activationType } = poolState;

    const aToB = poolState.tokenAMint === inputTokenMint;

    // because for a DAMM v2 pool, the activation type can either be slot (0) or timestamp (1).
    // if it is slot, we use the currentSlot from blockchain slot.
    // if it is timestamp, we use the currentTime from blockTime.
    const currentPoint = activationType ? currentTime : currentSlot;

    const swapResult = swapQuoteExactInput(
      poolState,
      currentPoint,
      inAmount,
      slippage,
      aToB,
      hasReferral,
      tokenADecimal,
      tokenBDecimal,
      inputTokenInfo,
      outputTokenInfo,
    );

    return {
      swapInAmount: inAmount,
      consumedInAmount: swapResult.includedFeeInputAmount,
      swapOutAmount: swapResult.outputAmount,
      minSwapOutAmount: swapResult.minimumAmountOut,
      totalFee:
        swapResult.claimingFee +
        swapResult.compoundingFee +
        swapResult.protocolFee +
        swapResult.referralFee,
      priceImpact: swapResult.priceImpact,
    };
  }

  /**
   * Calculates the expected output amount or input amount for a swap depending on the swap mode.
   * @param params GetQuote2Params
   * @returns Quote2Result
   */
  getQuote2(params: GetQuote2Params): Quote2Result {
    const {
      inputTokenMint,
      slippage,
      poolState,
      currentPoint,
      inputTokenInfo,
      outputTokenInfo,
      hasReferral,
      tokenADecimal,
      tokenBDecimal,
      swapMode,
    } = params;

    const aToB = poolState.tokenAMint === inputTokenMint;

    switch (swapMode) {
      case SwapMode.ExactIn:
        if ("amountIn" in params) {
          return swapQuoteExactInput(
            poolState,
            currentPoint,
            params.amountIn,
            slippage,
            aToB,
            hasReferral,
            tokenADecimal,
            tokenBDecimal,
            inputTokenInfo,
            outputTokenInfo,
          );
        }
        throw new Error("amountIn is required for ExactIn swap mode");

      case SwapMode.ExactOut:
        if ("amountOut" in params) {
          return swapQuoteExactOutput(
            poolState,
            currentPoint,
            params.amountOut,
            slippage,
            aToB,
            hasReferral,
            tokenADecimal,
            tokenBDecimal,
            inputTokenInfo,
            outputTokenInfo,
          );
        }
        throw new Error("outAmount is required for ExactOut swap mode");

      case SwapMode.PartialFill:
        if ("amountIn" in params) {
          return swapQuotePartialInput(
            poolState,
            currentPoint,
            params.amountIn,
            slippage,
            aToB,
            hasReferral,
            tokenADecimal,
            tokenBDecimal,
            inputTokenInfo,
            outputTokenInfo,
          );
        }
        throw new Error("amountIn is required for PartialFill swap mode");

      default:
        throw new Error(`Unsupported swap mode: ${swapMode}`);
    }
  }

  /**
   * Calculates the deposit quote for liquidity pool.
   *
   * @param {GetDepositQuoteParams} params - The parameters for calculating the deposit quote.
   *
   * @returns {Promise<Object>} Deposit quote results
   * @returns {bigint} returns.actualInputAmount - The actual amount used as input (after deducting transfer fees).
   * @returns {bigint} returns.outputAmount - The calculated corresponding amount of the other token.
   * @returns {bigint} returns.liquidityDelta - The amount of liquidity that will be added to the pool.
   */
  getDepositQuote(params: GetDepositQuoteParams): DepositQuote {
    const {
      inAmount,
      isTokenA,
      inputTokenInfo,
      outputTokenInfo,
      minSqrtPrice,
      maxSqrtPrice,
      sqrtPrice,
      collectFeeMode,
      tokenAAmount,
      tokenBAmount,
      liquidity,
    } = params;

    if (isTokenA && sqrtPrice >= maxSqrtPrice) {
      throw new DepositTokenNotAcceptedError("B");
    }

    if (!isTokenA && sqrtPrice <= minSqrtPrice) {
      throw new DepositTokenNotAcceptedError("A");
    }

    const actualAmountIn = inputTokenInfo
      ? calculateTransferFeeExcludedAmount(
          inAmount,
          inputTokenInfo.mint,
          inputTokenInfo.currentEpoch,
        ).amount
      : inAmount;

    const { liquidityDelta, rawAmount } = isTokenA
      ? {
          liquidityDelta: getLiquidityDeltaFromAmountA(
            actualAmountIn,
            sqrtPrice,
            maxSqrtPrice,
            collectFeeMode,
            tokenAAmount,
            liquidity,
          ),
          rawAmount: (delta: bigint) =>
            getAmountBFromLiquidityDelta(
              minSqrtPrice,
              sqrtPrice,
              delta,
              Rounding.Up,
              collectFeeMode,
              tokenBAmount,
              liquidity,
            ),
        }
      : {
          liquidityDelta: getLiquidityDeltaFromAmountB(
            actualAmountIn,
            minSqrtPrice,
            sqrtPrice,
            collectFeeMode,
            tokenBAmount,
            liquidity,
          ),
          rawAmount: (delta: bigint) =>
            getAmountAFromLiquidityDelta(
              sqrtPrice,
              maxSqrtPrice,
              delta,
              Rounding.Up,
              collectFeeMode,
              tokenAAmount,
              liquidity,
            ),
        };

    const rawOutputAmount = rawAmount(liquidityDelta);
    const outputAmount = outputTokenInfo
      ? calculateTransferFeeIncludedAmount(
          rawOutputAmount,
          outputTokenInfo.mint,
          outputTokenInfo.currentEpoch,
        ).amount
      : rawOutputAmount;

    return {
      actualInputAmount: actualAmountIn,
      consumedInputAmount: inAmount,
      liquidityDelta,
      outputAmount,
    };
  }

  /**
   * Calculates the withdrawal quote for removing liquidity from a concentrated liquidity pool.
   *
   * @param {GetWithdrawQuoteParams} params - The parameters for calculating the withdraw quote
   *
   * @param {Object|null} params.tokenATokenInfo - must provide if token a is token2022
   * @param {Object|null} params.tokenBTokenInfo - must provide if token b is token2022
   *
   * @returns {Promise<Object>} Withdrawal quote results
   * @returns {bigint} returns.liquidityDelta - The amount of liquidity that will be removed from the pool
   * @returns {bigint} returns.outAmountA - The calculated amount of token A to be received (after deducting transfer fees)
   * @returns {bigint} returns.outAmountB - The calculated amount of token B to be received (after deducting transfer fees)
   */
  getWithdrawQuote(params: GetWithdrawQuoteParams): WithdrawQuote {
    const {
      liquidityDelta,
      sqrtPrice,
      maxSqrtPrice,
      minSqrtPrice,
      tokenATokenInfo,
      tokenBTokenInfo,
      collectFeeMode,
      tokenAAmount,
      tokenBAmount,
      liquidity,
    } = params;

    if (liquidityDelta === 0n) {
      throw new Error(
        "Cannot withdraw: liquidityDelta must be greater than zero.",
      );
    }

    if (sqrtPrice === 0n) {
      throw new Error("Cannot withdraw: sqrtPrice must be greater than zero.");
    }

    const amountA = getAmountAFromLiquidityDelta(
      sqrtPrice,
      maxSqrtPrice,
      liquidityDelta,
      Rounding.Down,
      collectFeeMode,
      tokenAAmount,
      liquidity,
    );
    const amountB = getAmountBFromLiquidityDelta(
      minSqrtPrice,
      sqrtPrice,
      liquidityDelta,
      Rounding.Down,
      collectFeeMode,
      tokenBAmount,
      liquidity,
    );

    if (amountA === 0n && amountB === 0n) {
      throw new AmountIsZeroError("Withdraw amounts are zero");
    }

    return {
      liquidityDelta,
      outAmountA: tokenATokenInfo
        ? calculateTransferFeeExcludedAmount(
            amountA,
            tokenATokenInfo.mint,
            tokenATokenInfo.currentEpoch,
          ).amount
        : amountA,
      outAmountB: tokenBTokenInfo
        ? calculateTransferFeeExcludedAmount(
            amountB,
            tokenBTokenInfo.mint,
            tokenBTokenInfo.currentEpoch,
          ).amount
        : amountB,
    };
  }

  /**
   * Calculates liquidity and corresponding token amounts for token A single-sided pool creation
   * Only supports initialization where initial price equals min sqrt price
   * @param params Parameters for single-sided pool creation
   * @returns Calculated liquidity delta
   */
  preparePoolCreationSingleSide(params: PreparePoolCreationSingleSide): bigint {
    const {
      tokenAAmount,
      initSqrtPrice,
      minSqrtPrice,
      maxSqrtPrice,
      tokenAInfo,
      collectFeeMode,
    } = params;

    if (collectFeeMode === CollectFeeMode.Compounding) {
      throw new InvalidCollectFeeModeError(
        "A compounding pool takes both tokens, use preparePoolCreationParams",
      );
    }

    if (initSqrtPrice !== minSqrtPrice) {
      throw new Error("Only support single side for base token.");
    }

    const actualAmountIn = tokenAInfo
      ? calculateTransferFeeExcludedAmount(
          tokenAAmount,
          tokenAInfo.mint,
          tokenAInfo.currentEpoch,
        ).amount
      : tokenAAmount;

    const liquidityDelta = getLiquidityDeltaFromAmountA(
      actualAmountIn,
      initSqrtPrice,
      maxSqrtPrice,
      collectFeeMode,
    );

    return liquidityDelta;
  }

  /**
   * Prepares parameters required for pool creation, including initial sqrt price and liquidity.
   * @private
   * @param {PreparePoolCreationParams} params - Initial token amounts for pool creation.
   * @returns init sqrt price and liquidity in Q64 format.
   */
  preparePoolCreationParams(
    params: PreparePoolCreationParams,
  ): PreparedPoolCreation {
    const {
      tokenAAmount,
      tokenBAmount,
      minSqrtPrice,
      maxSqrtPrice,
      tokenAInfo,
      tokenBInfo,
      collectFeeMode,
    } = params;

    if (tokenAAmount === 0n && tokenBAmount === 0n) {
      throw new Error("Invalid input amount");
    }

    let initSqrtPrice: bigint;
    if (collectFeeMode === CollectFeeMode.Compounding) {
      if (tokenAAmount === 0n || tokenBAmount === 0n) {
        throw new AmountIsZeroError("Amount cannot be zero");
      }
      // A compounding pool has no price range
      initSqrtPrice = getSqrtPriceFromAmountsForCompoundingLiquidity(
        tokenAAmount,
        tokenBAmount,
      );
    } else {
      initSqrtPrice = calculateInitSqrtPrice(
        tokenAAmount,
        tokenBAmount,
        minSqrtPrice,
        maxSqrtPrice,
      );
    }

    const liquidityDelta = this.getLiquidityDelta({
      maxAmountTokenA: tokenAAmount,
      maxAmountTokenB: tokenBAmount,
      sqrtPrice: initSqrtPrice,
      sqrtMinPrice: minSqrtPrice,
      sqrtMaxPrice: maxSqrtPrice,
      tokenAInfo,
      tokenBInfo,
      collectFeeMode,
    });

    return {
      initSqrtPrice,
      liquidityDelta,
    };
  }

  //// ANCHOR: MAIN ENDPOINT //////
  /**
   * Builds a transaction to create a permissionless pool.
   * @param params - Parameters for pool creation.
   * @returns Transaction builder.
   */
  async createPool(params: CreatePoolParams): TxBuilder {
    const {
      payer,
      creator,
      config,
      positionNft,
      tokenAMint,
      tokenBMint,
      initSqrtPrice,
      liquidityDelta,
      activationPoint,
      tokenAAmount,
      tokenBAmount,
      tokenAProgram,
      tokenBProgram,
      isLockLiquidity,
    } = params;

    validateCreatePoolParams({
      tokenAMint,
      tokenBMint,
      liquidityDelta,
      tokenAAmount,
      tokenBAmount,
    });

    const configState = await this.fetchConfigState(config);
    assertBaseFeeModeAllowedForNewPool(
      getBaseFeeModeFromPodAlignedData(configState.poolFees.baseFee.data),
    );

    const pool = await derivePoolAddress(config, tokenAMint, tokenBMint);
    const {
      position,
      positionNftAccount,
      tokenAVault,
      tokenBVault,
      payerTokenA,
      payerTokenB,
      preInstructions,
      postInstructions,
      tokenBadgeAccounts,
    } = await this.prepareCreatePoolParams({
      pool,
      tokenAMint,
      tokenBMint,
      tokenAAmount,
      tokenBAmount,
      payer,
      positionNft: positionNft.address,
      tokenAProgram,
      tokenBProgram,
    });

    const programAccounts = await this.programAccounts();

    if (isLockLiquidity) {
      const lockLiquidity =
        (configState.collectFeeMode as CollectFeeMode) ===
        CollectFeeMode.Compounding
          ? liquidityDelta - DEAD_LIQUIDITY
          : liquidityDelta;

      const permanentLockIx = getPermanentLockPositionInstruction({
        ...programAccounts,
        position,
        positionNftAccount,
        pool: pool,
        signer: creator,
        permanentLockLiquidity: lockLiquidity,
      });
      postInstructions.push(permanentLockIx);
    }

    const initializePoolInstruction = withRemainingAccounts(
      getInitializePoolInstruction({
        ...programAccounts,
        creator,
        positionNftAccount,
        positionNftMint: positionNft,
        payer,
        config,
        pool,
        position,
        tokenAMint,
        tokenBMint,
        tokenAVault,
        tokenBVault,
        payerTokenA,
        payerTokenB,
        token2022Program: TOKEN_2022_PROGRAM_ADDRESS,
        tokenAProgram,
        tokenBProgram,
        systemProgram: SYSTEM_PROGRAM_ADDRESS,
        params: {
          liquidity: liquidityDelta,
          sqrtPrice: initSqrtPrice,
          activationPoint: activationPoint,
        },
      }),
      tokenBadgeAccounts,
    );

    return {
      instructions: [
        ...preInstructions,
        initializePoolInstruction,
        ...postInstructions,
      ],
    };
  }

  /**
   * Builds a transaction to create a customizable pool.
   * @param params - Parameters for customizable pool creation.
   * @returns Transaction and related addresses.
   */
  async createCustomPool(params: InitializeCustomizeablePoolParams): Promise<{
    instructions: Instruction[];
    pool: Address;
    position: Address;
  }> {
    const {
      tokenAMint,
      tokenBMint,
      tokenAAmount,
      tokenBAmount,
      sqrtMinPrice,
      sqrtMaxPrice,
      liquidityDelta,
      initSqrtPrice,
      payer,
      creator,
      positionNft,
      poolFees,
      hasAlphaVault,
      collectFeeMode,
      activationPoint,
      activationType,
      tokenAProgram,
      tokenBProgram,
      isLockLiquidity,
    } = params;

    validateCustomizablePoolParams({
      collectFeeMode,
      activationType,
      sqrtMinPrice,
      sqrtMaxPrice,
      initSqrtPrice,
      liquidityDelta,
      tokenAAmount,
      tokenBAmount,
      tokenAMint,
      tokenBMint,
      poolFees,
    });

    const pool = await deriveCustomizablePoolAddress(tokenAMint, tokenBMint);
    const {
      position,
      positionNftAccount,
      tokenAVault,
      tokenBVault,
      payerTokenA,
      payerTokenB,
      preInstructions,
      postInstructions,
      tokenBadgeAccounts,
    } = await this.prepareCreatePoolParams({
      pool,
      tokenAMint,
      tokenBMint,
      // The program transfers at least 1 unit of each token.
      tokenAAmount:
        tokenAMint === NATIVE_MINT && tokenAAmount < 1n ? 1n : tokenAAmount,
      tokenBAmount:
        tokenBMint === NATIVE_MINT && tokenBAmount < 1n ? 1n : tokenBAmount,
      payer,
      positionNft: positionNft.address,
      tokenAProgram,
      tokenBProgram,
    });

    const programAccounts = await this.programAccounts();

    if (isLockLiquidity) {
      const lockLiquidity =
        (collectFeeMode as CollectFeeMode) === CollectFeeMode.Compounding
          ? liquidityDelta - DEAD_LIQUIDITY
          : liquidityDelta;

      const permanentLockIx = getPermanentLockPositionInstruction({
        ...programAccounts,
        position,
        positionNftAccount,
        pool: pool,
        signer: creator,
        permanentLockLiquidity: lockLiquidity,
      });
      postInstructions.push(permanentLockIx);
    }

    const initializeCustomizablePoolInstruction = withRemainingAccounts(
      getInitializeCustomizablePoolInstruction({
        ...programAccounts,
        creator,
        positionNftAccount,
        positionNftMint: positionNft,
        payer: payer,
        pool,
        position,
        tokenAMint,
        tokenBMint,
        tokenAVault,
        tokenBVault,
        payerTokenA,
        payerTokenB,
        token2022Program: TOKEN_2022_PROGRAM_ADDRESS,
        tokenAProgram,
        tokenBProgram,
        systemProgram: SYSTEM_PROGRAM_ADDRESS,
        params: {
          poolFees,
          sqrtMinPrice,
          sqrtMaxPrice,
          hasAlphaVault,
          liquidity: liquidityDelta,
          sqrtPrice: initSqrtPrice,
          activationType,
          collectFeeMode,
          activationPoint,
        },
      }),
      tokenBadgeAccounts,
    );

    return {
      instructions: [
        ...preInstructions,
        initializeCustomizablePoolInstruction,
        ...postInstructions,
      ],
      pool,
      position,
    };
  }

  /**
   * Builds a transaction to create a customizable pool with dynamic config.
   * @param params InitializeCustomizeablePoolWithDynamicConfigParams
   * @returns Transaction and related addresses.
   */
  async createCustomPoolWithDynamicConfig(
    params: InitializeCustomizeablePoolWithDynamicConfigParams,
  ): Promise<{
    instructions: Instruction[];
    pool: Address;
    position: Address;
  }> {
    const {
      tokenAMint,
      tokenBMint,
      tokenAAmount,
      tokenBAmount,
      sqrtMinPrice,
      sqrtMaxPrice,
      liquidityDelta,
      initSqrtPrice,
      payer,
      config,
      poolCreatorAuthority,
      creator,
      positionNft,
      poolFees,
      hasAlphaVault,
      collectFeeMode,
      activationPoint,
      activationType,
      tokenAProgram,
      tokenBProgram,
      isLockLiquidity,
    } = params;

    validateCustomizablePoolParams({
      collectFeeMode,
      activationType,
      sqrtMinPrice,
      sqrtMaxPrice,
      initSqrtPrice,
      liquidityDelta,
      tokenAAmount,
      tokenBAmount,
      tokenAMint,
      tokenBMint,
      poolFees,
    });

    const pool = await derivePoolAddress(config, tokenAMint, tokenBMint);
    const {
      position,
      positionNftAccount,
      tokenAVault,
      tokenBVault,
      payerTokenA,
      payerTokenB,
      preInstructions,
      postInstructions,
      tokenBadgeAccounts,
    } = await this.prepareCreatePoolParams({
      pool,
      tokenAMint,
      tokenBMint,
      tokenAAmount,
      tokenBAmount,
      payer,
      positionNft: positionNft.address,
      tokenAProgram,
      tokenBProgram,
    });

    const programAccounts = await this.programAccounts();

    if (isLockLiquidity) {
      const lockLiquidity =
        (collectFeeMode as CollectFeeMode) === CollectFeeMode.Compounding
          ? liquidityDelta - DEAD_LIQUIDITY
          : liquidityDelta;

      const permanentLockIx = getPermanentLockPositionInstruction({
        ...programAccounts,
        position,
        positionNftAccount,
        pool: pool,
        signer: creator,
        permanentLockLiquidity: lockLiquidity,
      });
      postInstructions.push(permanentLockIx);
    }

    const initializePoolWithDynamicConfigInstruction = withRemainingAccounts(
      getInitializePoolWithDynamicConfigInstruction({
        ...programAccounts,
        creator,
        positionNftAccount,
        positionNftMint: positionNft,
        payer: payer,
        pool,
        position,
        poolCreatorAuthority: poolCreatorAuthority,
        config: config,
        tokenAMint,
        tokenBMint,
        tokenAVault,
        tokenBVault,
        payerTokenA,
        payerTokenB,
        token2022Program: TOKEN_2022_PROGRAM_ADDRESS,
        tokenAProgram,
        tokenBProgram,
        systemProgram: SYSTEM_PROGRAM_ADDRESS,
        params: {
          poolFees,
          sqrtMinPrice,
          sqrtMaxPrice,
          hasAlphaVault,
          liquidity: liquidityDelta,
          sqrtPrice: initSqrtPrice,
          activationType,
          collectFeeMode,
          activationPoint,
        },
      }),
      tokenBadgeAccounts,
    );

    return {
      instructions: [
        ...preInstructions,
        initializePoolWithDynamicConfigInstruction,
        ...postInstructions,
      ],
      pool,
      position,
    };
  }

  /**
   * Builds a transaction to create a position.
   * @param {CreatePositionParams} params - Parameters for position creation.
   * @returns Transaction builder.
   */
  async createPosition(params: CreatePositionParams): TxBuilder {
    const { ix } = await this.buildCreatePositionInstruction(params);
    return { instructions: [ix] };
  }

  /**
   * Builds a transaction that assigns a delegate to a position and sets its
   * onchain permissions in a single transaction.
   *
   * This performs two actions:
   * 1. SPL-approves `delegate` on the position NFT account (so the program
   *    recognizes it as the position's delegate), and
   * 2. sets the on-chain delegate permission bitmask via the
   *    `updateDelegatePermission` instruction.
   *
   * Both are kept together so the approved delegate and the granted
   * permissions never drift out of sync. To revoke, pass an empty permission
   * set (`permission: 0`).
   *
   * @param {UpdateDelegatePermissionParams} params - Parameters for delegate permission update.
   * @returns Transaction builder.
   */
  async updateDelegatePermission(
    params: UpdateDelegatePermissionParams,
  ): TxBuilder {
    const { owner, position, positionNftAccount, delegate, permission } =
      params;

    const permissionMask = encodeDelegatePermissions(
      Object.values(PositionDelegatePermission).filter(
        (flag) => typeof flag === "number",
      ),
    );
    if (
      !Number.isInteger(permission) ||
      permission < 0 ||
      permission > permissionMask
    ) {
      throw new InvalidParametersError(
        `permission must be an integer from 0 to ${permissionMask}`,
      );
    }

    const updateDelegatePermissionIx = getUpdateDelegatePermissionInstruction({
      ...(await this.programAccounts()),
      position,
      positionNftAccount,
      owner,
      permission,
    });

    // Amount is 0 because the position NFT is non-fungible: the approve only
    // needs to register `delegate` as the NFT account's delegate, not move it.
    return {
      instructions: [
        getApproveInstruction(
          { source: positionNftAccount, delegate, owner, amount: 0 },
          { programAddress: TOKEN_2022_PROGRAM_ADDRESS },
        ),
        updateDelegatePermissionIx,
      ],
    };
  }

  /**
   * Builds a transaction to add liquidity to an existing position.
   * @param {AddLiquidityParams} params - Parameters for adding liquidity.
   * @returns Transaction builder.
   */
  async addLiquidity(params: AddLiquidityParams): TxBuilder {
    validateAddLiquidityParams(params.liquidityDelta);

    const {
      owner,
      pool,
      position,
      positionNftAccount,
      liquidityDelta,
      maxAmountTokenA,
      maxAmountTokenB,
      tokenAAmountThreshold,
      tokenBAmountThreshold,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram,
      tokenBProgram,
    } = params;

    const {
      tokenAAta: tokenAAccount,
      tokenBAta: tokenBAccount,
      instructions: preInstructions,
    } = await this.prepareTokenAccounts({
      payer: owner,
      tokenAOwner: owner.address,
      tokenBOwner: owner.address,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    });

    if (tokenAMint === NATIVE_MINT) {
      const wrapSOLIx = wrapSOLInstruction(
        owner,
        tokenAAccount,
        maxAmountTokenA,
      );

      preInstructions.push(...wrapSOLIx);
    }

    if (tokenBMint === NATIVE_MINT) {
      const wrapSOLIx = wrapSOLInstruction(
        owner,
        tokenBAccount,
        maxAmountTokenB,
      );

      preInstructions.push(...wrapSOLIx);
    }

    const postInstructions: Instruction[] = [];
    if ([tokenAMint, tokenBMint].includes(NATIVE_MINT)) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(owner);
      postInstructions.push(closeWrappedSOLIx);
    }

    const addLiquidityInstruction = await this.buildAddLiquidityInstruction({
      pool,
      position,
      positionNftAccount,
      owner,
      tokenAAccount,
      tokenBAccount,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram,
      tokenBProgram,
      liquidityDelta,
      tokenAAmountThreshold,
      tokenBAmountThreshold,
    });

    return {
      instructions: [
        ...preInstructions,
        addLiquidityInstruction,
        ...postInstructions,
      ],
    };
  }

  /**
   * Creates a new position and add liquidity to position it in a single transaction.
   * Handles both native SOL and other tokens, automatically wrapping/unwrapping SOL as needed.
   *
   * @param {CreatePositionAndAddLiquidity} params - Parameters for creating position and adding liquidity
   *
   * @returns {TxBuilder} A transaction that creates a position and adds liquidity
   *
   **/
  async createPositionAndAddLiquidity(
    params: CreatePositionAndAddLiquidity,
  ): TxBuilder {
    const {
      owner,
      pool,
      positionNft,
      liquidityDelta,
      maxAmountTokenA,
      maxAmountTokenB,
      tokenAAmountThreshold,
      tokenBAmountThreshold,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    } = params;

    const {
      tokenAAta: tokenAAccount,
      tokenBAta: tokenBAccount,
      instructions: preInstructions,
    } = await this.prepareTokenAccounts({
      payer: owner,
      tokenAOwner: owner.address,
      tokenBOwner: owner.address,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    });

    const [tokenAVault, tokenBVault] = await Promise.all([
      deriveTokenVaultAddress(tokenAMint, pool),
      deriveTokenVaultAddress(tokenBMint, pool),
    ]);

    if (tokenAMint === NATIVE_MINT) {
      const wrapSOLIx = wrapSOLInstruction(
        owner,
        tokenAAccount,
        maxAmountTokenA,
      );

      preInstructions.push(...wrapSOLIx);
    }

    if (tokenBMint === NATIVE_MINT) {
      const wrapSOLIx = wrapSOLInstruction(
        owner,
        tokenBAccount,
        maxAmountTokenB,
      );

      preInstructions.push(...wrapSOLIx);
    }

    const postInstructions: Instruction[] = [];
    if ([tokenAMint, tokenBMint].includes(NATIVE_MINT)) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(owner);
      postInstructions.push(closeWrappedSOLIx);
    }

    const {
      ix: createPositionIx,
      position,
      positionNftAccount,
    } = await this.buildCreatePositionInstruction({
      owner: owner.address,
      payer: owner,
      pool,
      positionNft,
    });

    const addLiquidityInstruction = await this.buildAddLiquidityInstruction({
      pool,
      position,
      positionNftAccount,
      owner,
      tokenAAccount,
      tokenBAccount,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram,
      tokenBProgram,
      liquidityDelta,
      tokenAAmountThreshold,
      tokenBAmountThreshold,
    });

    return {
      instructions: [
        createPositionIx,
        ...preInstructions,
        addLiquidityInstruction,
        ...postInstructions,
      ],
    };
  }

  /**
   * Builds a transaction to remove liquidity from a position.
   * @param {RemoveLiquidityParams} params - Parameters for removing liquidity.
   * @returns Transaction builder.
   */
  async removeLiquidity(params: RemoveLiquidityParams): TxBuilder {
    validateRemoveLiquidityParams(params.liquidityDelta);

    const {
      owner,
      pool,
      position,
      positionNftAccount,
      liquidityDelta,
      tokenAAmountThreshold,
      tokenBAmountThreshold,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram,
      tokenBProgram,
      vestings,
      receiver = owner.address,
    } = params;

    const {
      tokenAAta: tokenAAccount,
      tokenBAta: tokenBAccount,
      instructions: preInstructions,
    } = await this.prepareTokenAccounts({
      payer: owner,
      tokenAOwner: receiver,
      tokenBOwner: receiver,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    });

    const postInstructions: Instruction[] = [];
    if (
      receiver === owner.address &&
      [tokenAMint, tokenBMint].includes(NATIVE_MINT)
    ) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(owner);
      postInstructions.push(closeWrappedSOLIx);
    }

    if (vestings.length > 0) {
      const refreshVestingInstruction =
        await this.buildRefreshVestingInstruction({
          owner: await this.fetchPositionOwner(positionNftAccount),
          position,
          positionNftAccount,
          pool,
          vestingAccounts: vestings.map((item) => item.account),
        });
      preInstructions.push(refreshVestingInstruction);
    }

    const removeLiquidityInstruction = getRemoveLiquidityInstruction({
      ...(await this.programAccounts()),
      pool,
      position,
      positionNftAccount,
      signer: owner,
      tokenAAccount,
      tokenBAccount,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram,
      tokenBProgram,
      params: {
        liquidityDelta,
        tokenAAmountThreshold,
        tokenBAmountThreshold,
      },
    });

    return {
      instructions: [
        ...preInstructions,
        removeLiquidityInstruction,
        ...postInstructions,
      ],
    };
  }

  /**
   * Builds a transaction to remove liquidity from a position.
   * @param {RemoveLiquidityParams} params - Parameters for removing liquidity.
   * @returns Transaction builder.
   */
  async removeAllLiquidity(params: RemoveAllLiquidityParams): TxBuilder {
    const {
      owner,
      pool,
      position,
      positionNftAccount,
      tokenAAmountThreshold,
      tokenBAmountThreshold,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram,
      tokenBProgram,
      vestings,
      receiver = owner.address,
    } = params;

    const {
      tokenAAta: tokenAAccount,
      tokenBAta: tokenBAccount,
      instructions: preInstructions,
    } = await this.prepareTokenAccounts({
      payer: owner,
      tokenAOwner: receiver,
      tokenBOwner: receiver,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    });

    const postInstructions: Instruction[] = [];
    if (
      receiver === owner.address &&
      [tokenAMint, tokenBMint].includes(NATIVE_MINT)
    ) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(owner);
      postInstructions.push(closeWrappedSOLIx);
    }

    if (vestings.length > 0) {
      const refreshVestingInstruction =
        await this.buildRefreshVestingInstruction({
          owner: await this.fetchPositionOwner(positionNftAccount),
          position,
          positionNftAccount,
          pool,
          vestingAccounts: vestings.map((item) => item.account),
        });
      preInstructions.push(refreshVestingInstruction);
    }

    const { poolAuthority } = await this.programAccounts();
    const removeAllLiquidityInstruction =
      await this.buildRemoveAllLiquidityInstruction({
        poolAuthority,
        owner,
        pool,
        position,
        positionNftAccount,
        tokenAAccount,
        tokenBAccount,
        tokenAAmountThreshold,
        tokenBAmountThreshold,
        tokenAMint,
        tokenBMint,
        tokenAVault,
        tokenBVault,
        tokenAProgram,
        tokenBProgram,
      });

    return {
      instructions: [
        ...preInstructions,
        removeAllLiquidityInstruction,
        ...postInstructions,
      ],
    };
  }

  /**
   * Builds a transaction to perform a swap in the pool.
   * @param {SwapParams} params - Parameters for swapping tokens.
   * @returns Transaction builder.
   */
  async swap(params: SwapParams): TxBuilder {
    if (params.amountIn === 0n) {
      throw new AmountIsZeroError("amountIn must be greater than 0");
    }

    const {
      payer,
      pool,
      inputTokenMint,
      outputTokenMint,
      amountIn,
      minimumAmountOut,
      tokenAVault,
      tokenBVault,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
      referralTokenAccount,
      receiver,
    } = params;

    const [inputTokenProgram, outputTokenProgram] =
      inputTokenMint === tokenAMint
        ? [tokenAProgram, tokenBProgram]
        : [tokenBProgram, tokenAProgram];

    const {
      tokenAAta: inputTokenAccount,
      tokenBAta: outputTokenAccount,
      instructions: preInstructions,
    } = await this.prepareTokenAccounts({
      payer,
      tokenAOwner: (receiver ?? payer).address,
      tokenBOwner: (receiver ?? payer).address,
      tokenAMint: inputTokenMint,
      tokenBMint: outputTokenMint,
      tokenAProgram: inputTokenProgram,
      tokenBProgram: outputTokenProgram,
    });

    if (inputTokenMint === NATIVE_MINT) {
      const wrapSOLIx = wrapSOLInstruction(
        receiver ?? payer,
        inputTokenAccount,
        amountIn,
      );

      preInstructions.push(...wrapSOLIx);
    }

    const postInstructions: Instruction[] = [];
    if ([tokenAMint, tokenBMint].includes(NATIVE_MINT)) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(receiver ?? payer);
      postInstructions.push(closeWrappedSOLIx);
    }

    const swapInstruction = getSwapInstruction({
      ...(await this.programAccounts()),
      pool,
      payer: receiver ?? payer,
      inputTokenAccount,
      outputTokenAccount,
      tokenAVault,
      tokenBVault,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
      referralTokenAccount: referralTokenAccount ?? undefined,
      params: {
        amountIn,
        minimumAmountOut,
      },
    });

    return {
      instructions: [...preInstructions, swapInstruction, ...postInstructions],
    };
  }

  /**
   * Builds a transaction to perform a swap in the pool.
   * @param params Swap2Params
   * @returns Transaction builder.
   */
  async swap2(params: Swap2Params): TxBuilder {
    const amount = "amountIn" in params ? params.amountIn : params.amountOut;
    if (amount === 0n) {
      throw new AmountIsZeroError("swap amount must be greater than 0");
    }

    const {
      payer,
      pool,
      inputTokenMint,
      outputTokenMint,
      tokenAVault,
      tokenBVault,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
      referralTokenAccount,
      swapMode,
      receiver,
    } = params;

    const [inputTokenProgram, outputTokenProgram] =
      inputTokenMint === tokenAMint
        ? [tokenAProgram, tokenBProgram]
        : [tokenBProgram, tokenAProgram];

    const {
      tokenAAta: inputTokenAccount,
      tokenBAta: outputTokenAccount,
      instructions: preInstructions,
    } = await this.prepareTokenAccounts({
      payer,
      tokenAOwner: (receiver ?? payer).address,
      tokenBOwner: (receiver ?? payer).address,
      tokenAMint: inputTokenMint,
      tokenBMint: outputTokenMint,
      tokenAProgram: inputTokenProgram,
      tokenBProgram: outputTokenProgram,
    });

    let amount0: bigint;
    let amount1: bigint;

    if (swapMode === SwapMode.ExactOut) {
      amount0 = params.amountOut;
      amount1 = params.maximumAmountIn;
    } else {
      amount0 = params.amountIn;
      amount1 = params.minimumAmountOut;
    }

    if (inputTokenMint === NATIVE_MINT) {
      const amount =
        swapMode === SwapMode.ExactIn || swapMode === SwapMode.PartialFill
          ? amount0
          : amount1;
      const wrapSOLIx = wrapSOLInstruction(
        receiver ?? payer,
        inputTokenAccount,
        amount,
      );

      preInstructions.push(...wrapSOLIx);
    }

    const postInstructions: Instruction[] = [];
    if ([tokenAMint, tokenBMint].includes(NATIVE_MINT)) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(receiver ?? payer);
      postInstructions.push(closeWrappedSOLIx);
    }

    const swap2Instruction = getSwap2Instruction({
      ...(await this.programAccounts()),
      pool,
      payer: receiver ?? payer,
      inputTokenAccount,
      outputTokenAccount,
      tokenAVault,
      tokenBVault,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
      referralTokenAccount: referralTokenAccount ?? undefined,
      params: {
        amount0,
        amount1,
        swapMode,
      },
    });

    return {
      instructions: [...preInstructions, swap2Instruction, ...postInstructions],
    };
  }

  /**
   * Builds a transaction to lock a position with vesting schedule.
   * @param {LockPositionParams} params - Locking parameters.
   * @returns Transaction builder.
   */
  async lockPosition(params: LockPositionParams): TxBuilder {
    validateLockPositionParams({
      numberOfPeriod: params.numberOfPeriod,
      periodFrequency: params.periodFrequency,
      cliffUnlockLiquidity: params.cliffUnlockLiquidity,
      liquidityPerPeriod: params.liquidityPerPeriod,
      cliffPoint: params.cliffPoint,
    });

    const {
      owner,
      pool,
      payer,
      position,
      positionNftAccount,
      cliffPoint,
      periodFrequency,
      cliffUnlockLiquidity,
      liquidityPerPeriod,
      numberOfPeriod,
      vestingAccount,
      innerPosition,
    } = params;

    if (innerPosition) {
      return {
        instructions: [
          getLockInnerPositionInstruction({
            ...(await this.programAccounts()),
            pool,
            position,
            positionNftAccount,
            signer: owner,
            params: {
              cliffPoint,
              periodFrequency,
              cliffUnlockLiquidity,
              liquidityPerPeriod,
              numberOfPeriod,
            },
          }),
        ],
      };
    } else {
      return {
        instructions: [
          getLockPositionInstruction({
            ...(await this.programAccounts()),
            position,
            positionNftAccount,
            vesting: vestingAccount,
            pool: pool,
            signer: owner,
            payer: payer,
            systemProgram: SYSTEM_PROGRAM_ADDRESS,
            params: {
              cliffPoint,
              periodFrequency,
              cliffUnlockLiquidity,
              liquidityPerPeriod,
              numberOfPeriod,
            },
          }),
        ],
      };
    }
  }

  /**
   * Builds a transaction to permanently lock a position.
   * @param {PermanentLockParams} params - Parameters for permanent locking.
   * @returns Transaction builder.
   */
  async permanentLockPosition(params: PermanentLockParams): TxBuilder {
    const { owner, position, positionNftAccount, pool, unlockedLiquidity } =
      params;

    return {
      instructions: [
        getPermanentLockPositionInstruction({
          ...(await this.programAccounts()),
          position,
          positionNftAccount,
          pool: pool,
          signer: owner,
          permanentLockLiquidity: unlockedLiquidity,
        }),
      ],
    };
  }

  /**
   * Builds a transaction to refresh vesting status of a position.
   * @param {RefreshVestingParams} params - Refresh vesting parameters.
   * @returns Transaction builder.
   */
  async refreshVesting(params: RefreshVestingParams): TxBuilder {
    const instruction = await this.buildRefreshVestingInstruction(params);

    return { instructions: [instruction] };
  }

  /**
   * Builds a transaction to close a position.
   * @param params ClosePositionParams
   * @returns Transaction builder.
   */
  async closePosition(params: ClosePositionParams): TxBuilder {
    const { owner, pool, position, positionNftMint, positionNftAccount } =
      params;

    const { poolAuthority } = await this.programAccounts();
    const instruction = await this.buildClosePositionInstruction({
      owner,
      poolAuthority,
      pool,
      position,
      positionNftMint,
      positionNftAccount,
    });

    return { instructions: [instruction] };
  }

  /**
   * Builds a transaction to remove all liquidity from a position and close it.
   * This combines several operations in a single transaction:
   * 1. Claims any accumulated fees
   * 2. Removes all liquidity
   * 3. Claims pending rewards from initialized reward slots
   * 4. Closes the position
   *
   * @param {RemoveAllLiquidityAndClosePositionParams} params - Combined parameters
   * @returns {TxBuilder} Transaction builder with all required instructions
   * @throws {Error} If the position is locked or cannot be closed
   */
  async removeAllLiquidityAndClosePosition(
    params: RemoveAllLiquidityAndClosePositionParams,
  ): TxBuilder {
    const {
      owner,
      position,
      positionNftAccount,
      positionState,
      poolState,
      tokenAAmountThreshold,
      tokenBAmountThreshold,
      vestings,
      currentPoint,
      isSkipReward,
    } = params;

    const { pool } = positionState;
    const { tokenAMint, tokenBMint } = poolState;

    const { canUnlock, reason } = this.canUnlockPosition(
      positionState,
      vestings,
      currentPoint,
    );

    if (!canUnlock) {
      throw new Error(`Cannot remove liquidity: ${reason}`);
    }

    const tokenAProgram = getTokenProgram(poolState.tokenAFlag);
    const tokenBProgram = getTokenProgram(poolState.tokenBFlag);

    const {
      tokenAAta: tokenAAccount,
      tokenBAta: tokenBAccount,
      instructions: preInstructions,
    } = await this.prepareTokenAccounts({
      payer: owner,
      tokenAOwner: owner.address,
      tokenBOwner: owner.address,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    });

    const claimedRewardMints = poolState.rewardInfos
      .filter((_, rewardIndex) =>
        this.hasClaimableReward(poolState, positionState, rewardIndex),
      )
      .map((rewardInfo) => rewardInfo.mint);

    const postInstructions: Instruction[] = [];
    if ([tokenAMint, tokenBMint, ...claimedRewardMints].includes(NATIVE_MINT)) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(owner);
      postInstructions.push(closeWrappedSOLIx);
    }

    // 1. refresh vesting if vesting account provided
    if (vestings.length > 0) {
      const refreshVestingInstruction =
        await this.buildRefreshVestingInstruction({
          owner: owner.address,
          position,
          positionNftAccount,
          pool,
          vestingAccounts: vestings.map((item) => item.account),
        });

      preInstructions.push(refreshVestingInstruction);
    }

    // 2. claim fee, remove liquidity and close position
    const liquidatePositionInstructions =
      await this.buildLiquidatePositionInstruction({
        owner,
        position,
        positionNftAccount,
        positionState,
        poolState,
        tokenAAccount,
        tokenBAccount,
        tokenAAmountThreshold,
        tokenBAmountThreshold,
        isSkipReward,
      });

    return {
      instructions: [
        ...preInstructions,
        ...liquidatePositionInstructions,
        ...postInstructions,
      ],
    };
  }

  /**
   * Builds a transaction to merge liquidity from one position into another.
   * This process:
   * 1. Claims fees from the source position
   * 2. Removes all liquidity from the source position
   * 3. Claims pending rewards of the source position from initialized reward slots
   * 4. Closes the source position
   * 5. Adds the removed liquidity to the target position
   *
   * @param {MergePositionParams} params - Parameters for merging positions
   * @returns {TxBuilder} Transaction builder with all required instructions
   * @throws {Error} If either position is locked or incompatible
   */
  async mergePosition(params: MergePositionParams): TxBuilder {
    const {
      owner,
      positionA,
      positionB,
      positionBState,
      poolState,
      positionBNftAccount,
      positionANftAccount,
      tokenAAmountAddLiquidityThreshold,
      tokenBAmountAddLiquidityThreshold,
      tokenAAmountRemoveLiquidityThreshold,
      tokenBAmountRemoveLiquidityThreshold,
      positionBVestings,
      currentPoint,
      isSkipReward,
      tokenAInfo,
      tokenBInfo,
    } = params;

    const { canUnlock, reason } = this.canUnlockPosition(
      positionBState,
      positionBVestings,
      currentPoint,
    );

    if (!canUnlock) {
      throw new Error(`Cannot remove liquidity: ${reason}`);
    }

    const pool = positionBState.pool;
    const { tokenAMint, tokenBMint, tokenAVault, tokenBVault } = poolState;

    const tokenAProgram = getTokenProgram(poolState.tokenAFlag);
    const tokenBProgram = getTokenProgram(poolState.tokenBFlag);

    const {
      tokenAAta: tokenAAccount,
      tokenBAta: tokenBAccount,
      instructions: preInstructions,
    } = await this.prepareTokenAccounts({
      payer: owner,
      tokenAOwner: owner.address,
      tokenBOwner: owner.address,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    });

    const positionBLiquidityDelta = positionLiquidity(positionBState);

    // 1. refresh vesting position B if vesting account provided
    if (positionBVestings.length > 0) {
      const refreshVestingInstruction =
        await this.buildRefreshVestingInstruction({
          owner: owner.address,
          position: positionB,
          positionNftAccount: positionBNftAccount,
          pool,
          vestingAccounts: positionBVestings.map((item) => item.account),
        });
      preInstructions.push(refreshVestingInstruction);
    }

    // recalculate liquidity delta
    const collectFeeMode = poolState.collectFeeMode as CollectFeeMode;

    const tokenAWithdrawAmount = getAmountAFromLiquidityDelta(
      poolState.sqrtPrice,
      poolState.sqrtMaxPrice,
      positionBLiquidityDelta,
      Rounding.Down,
      collectFeeMode,
      poolState.tokenAAmount,
      poolState.liquidity,
    );

    const tokenBWithdrawAmount = getAmountBFromLiquidityDelta(
      poolState.sqrtMinPrice,
      poolState.sqrtPrice,
      positionBLiquidityDelta,
      Rounding.Down,
      collectFeeMode,
      poolState.tokenBAmount,
      poolState.liquidity,
    );

    const tokenAReceivedAmount = tokenAInfo
      ? calculateTransferFeeExcludedAmount(
          tokenAWithdrawAmount,
          tokenAInfo.mint,
          tokenAInfo.currentEpoch,
        ).amount
      : tokenAWithdrawAmount;

    const tokenBReceivedAmount = tokenBInfo
      ? calculateTransferFeeExcludedAmount(
          tokenBWithdrawAmount,
          tokenBInfo.mint,
          tokenBInfo.currentEpoch,
        ).amount
      : tokenBWithdrawAmount;

    const newLiquidityDelta = this.getLiquidityDelta({
      maxAmountTokenA: tokenAReceivedAmount,
      maxAmountTokenB: tokenBReceivedAmount,
      sqrtMaxPrice: poolState.sqrtMaxPrice,
      sqrtMinPrice: poolState.sqrtMinPrice,
      sqrtPrice: poolState.sqrtPrice,
      collectFeeMode,
      tokenAInfo,
      tokenBInfo,
      tokenAAmount: poolState.tokenAAmount - tokenAWithdrawAmount,
      tokenBAmount: poolState.tokenBAmount - tokenBWithdrawAmount,
      liquidity: poolState.liquidity - positionBLiquidityDelta,
    });

    // 2. claim fee, remove liquidity, claim rewards and close position
    const liquidatePositionInstructions =
      await this.buildLiquidatePositionInstruction({
        owner,
        position: positionB,
        positionNftAccount: positionBNftAccount,
        positionState: positionBState,
        poolState,
        tokenAAccount,
        tokenBAccount,
        tokenAAmountThreshold: tokenAAmountRemoveLiquidityThreshold,
        tokenBAmountThreshold: tokenBAmountRemoveLiquidityThreshold,
        isSkipReward,
      });

    // 3. add liquidity from position B to positon A
    const addLiquidityInstruction = await this.buildAddLiquidityInstruction({
      pool,
      position: positionA,
      positionNftAccount: positionANftAccount,
      owner,
      tokenAAccount,
      tokenBAccount,
      tokenAMint,
      tokenBMint,
      tokenAVault,
      tokenBVault,
      tokenAProgram,
      tokenBProgram,
      liquidityDelta: newLiquidityDelta,
      tokenAAmountThreshold: tokenAAmountAddLiquidityThreshold,
      tokenBAmountThreshold: tokenBAmountAddLiquidityThreshold,
    });

    const instructions = [
      ...preInstructions,
      ...liquidatePositionInstructions,
      ...(positionBLiquidityDelta > 0n ? [addLiquidityInstruction] : []),
    ];

    const claimedRewardMints = poolState.rewardInfos
      .filter((_, rewardIndex) =>
        this.hasClaimableReward(poolState, positionBState, rewardIndex),
      )
      .map((rewardInfo) => rewardInfo.mint);

    if ([tokenAMint, tokenBMint, ...claimedRewardMints].includes(NATIVE_MINT)) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(owner);
      instructions.push(closeWrappedSOLIx);
    }

    return { instructions };
  }

  /**
   * Builds a transaction to initialize a reward for a pool.
   * @param params InitializeRewardParams
   * @returns Transaction builder.
   */
  async initializeReward(params: InitializeRewardParams): TxBuilder {
    validateRewardIndex(params.rewardIndex);
    validateRewardDuration(params.rewardDuration);
    validateNotNativeMintToken2022(params.rewardMint);

    const {
      rewardIndex,
      rewardDuration,
      funder,
      pool,
      creator,
      payer,
      rewardMint,
      rewardMintProgram,
    } = params;

    const [rewardVault, operator] = await Promise.all([
      deriveRewardVaultAddress(pool, rewardIndex),
      deriveOperatorAddress(creator.address),
    ]);
    const remainingAccounts: AccountMeta[] = [];

    const [[tokenBadge], operatorInfo] = await Promise.all([
      this.findTokenBadges([rewardMint]),
      fetchEncodedAccount(this.rpc, operator),
    ]);

    remainingAccounts.push({
      address: tokenBadge ?? CP_AMM_PROGRAM_ADDRESS,
      role: AccountRole.READONLY,
    });

    if (operatorInfo.exists) {
      remainingAccounts.push({
        address: operator,
        role: AccountRole.READONLY,
      });
    }

    return {
      instructions: [
        withRemainingAccounts(
          getInitializeRewardInstruction({
            ...(await this.programAccounts()),
            pool,
            rewardVault,
            rewardMint,
            signer: creator,
            payer,
            tokenProgram: rewardMintProgram,
            systemProgram: SYSTEM_PROGRAM_ADDRESS,
            rewardIndex,
            rewardDuration,
            funder,
          }),
          remainingAccounts,
        ),
      ],
    };
  }

  /**
   * Builds a transaction to initialize and fund a reward for a pool.
   * @param params InitializeAndFundReward
   * @returns Transaction builder.
   */
  async initializeAndFundReward(params: InitializeAndFundReward): TxBuilder {
    const {
      rewardIndex,
      rewardDuration,
      pool,
      creator,
      payer,
      rewardMint,
      carryForward,
      amount,
      rewardMintProgram,
    } = params;

    const rewardVault = await deriveRewardVaultAddress(pool, rewardIndex);

    const { instructions: initializeRewardInstructions } =
      await this.initializeReward({
        rewardIndex,
        rewardDuration,
        funder: payer.address,
        pool,
        creator,
        payer,
        rewardMint,
        rewardMintProgram,
      });

    // fund reward
    const { instructions: fundRewardInstructions } = await this.fundReward({
      rewardIndex,
      carryForward,
      pool,
      funder: payer,
      amount,
      rewardMint,
      rewardVault,
      rewardMintProgram,
    });

    return {
      instructions: [
        ...initializeRewardInstructions,
        ...fundRewardInstructions,
      ],
    };
  }

  private async getOperatorRemainingAccounts(
    signer: TransactionSigner,
  ): Promise<AccountMeta[]> {
    const operator = await deriveOperatorAddress(signer.address);
    const operatorInfo = await fetchEncodedAccount(this.rpc, operator);

    return operatorInfo.exists
      ? [{ address: operator, role: AccountRole.READONLY }]
      : [];
  }

  /**
   * Builds a transaction to update reward duration.
   * @param {UpdateRewardDurationParams} params - Parameters including pool and new duration.
   * @returns Transaction builder.
   */
  async updateRewardDuration(params: UpdateRewardDurationParams): TxBuilder {
    validateRewardIndex(params.rewardIndex);
    validateRewardDuration(params.newDuration);

    const { pool, signer, rewardIndex, newDuration } = params;
    return {
      instructions: [
        withRemainingAccounts(
          getUpdateRewardDurationInstruction({
            ...(await this.programAccounts()),
            pool,
            signer,
            rewardIndex,
            newDuration,
          }),
          await this.getOperatorRemainingAccounts(signer),
        ),
      ],
    };
  }

  /**
   * Builds a transaction to update reward funder address.
   * @param {UpdateRewardFunderParams} params - Parameters including pool and new funder address.
   * @returns Transaction builder.
   */
  async updateRewardFunder(params: UpdateRewardFunderParams): TxBuilder {
    validateRewardIndex(params.rewardIndex);

    const { pool, signer, rewardIndex, newFunder } = params;
    return {
      instructions: [
        withRemainingAccounts(
          getUpdateRewardFunderInstruction({
            ...(await this.programAccounts()),
            pool,
            signer,
            rewardIndex,
            newFunder,
          }),
          await this.getOperatorRemainingAccounts(signer),
        ),
      ],
    };
  }

  /**
   * Builds a transaction to fund rewards in a pool.
   * @param {FundRewardParams} params - Funding parameters.
   * @returns Transaction builder.
   */
  async fundReward(params: FundRewardParams): TxBuilder {
    validateRewardIndex(params.rewardIndex);
    if (params.amount === 0n) {
      throw new AmountIsZeroError("fund reward amount must be greater than 0");
    }

    const {
      funder,
      rewardIndex,
      pool,
      carryForward,
      amount,
      rewardMint,
      rewardVault,
      rewardMintProgram,
    } = params;

    const preInstructions: Instruction[] = [];
    const postInstructions: Instruction[] = [];

    const { ataPubkey: funderTokenAccount, ix: createFunderTokenAccountIx } =
      await getOrCreateATAInstruction(
        rewardMint,
        funder.address,
        funder,
        rewardMintProgram,
      );

    preInstructions.push(createFunderTokenAccountIx);

    if (rewardMint === NATIVE_MINT && amount !== 0n) {
      const wrapSOLIx = wrapSOLInstruction(funder, funderTokenAccount, amount);

      preInstructions.push(...wrapSOLIx);

      const closeWrappedSOLIx = await unwrapSOLInstruction(funder);
      postInstructions.push(closeWrappedSOLIx);
    }

    const fundRewardInstruction = getFundRewardInstruction({
      ...(await this.programAccounts()),
      pool,
      rewardVault,
      rewardMint: rewardMint,
      funderTokenAccount,
      funder: funder,
      tokenProgram: rewardMintProgram,
      rewardIndex,
      amount,
      carryForward,
    });

    return {
      instructions: [
        ...preInstructions,
        fundRewardInstruction,
        ...postInstructions,
      ],
    };
  }

  /**
   * Builds a transaction to withdraw ineligible rewards from a pool.
   * @param {WithdrawIneligibleRewardParams} params - Parameters for withdrawal.
   * @returns Transaction builder.
   */
  async withdrawIneligibleReward(
    params: WithdrawIneligibleRewardParams,
  ): TxBuilder {
    validateRewardIndex(params.rewardIndex);

    const { rewardIndex, pool, funder } = params;
    const poolState = await this.fetchPoolState(pool);

    const rewardInfo = poolState.rewardInfos[rewardIndex];
    const { mint, vault, rewardTokenFlag } = rewardInfo;
    const tokenProgram = getTokenProgram(rewardTokenFlag);

    const preInstructions: Instruction[] = [];
    const postInstructions: Instruction[] = [];
    const { ataPubkey: funderTokenAccount, ix: createFunderTokenAccountIx } =
      await getOrCreateATAInstruction(
        mint,
        funder.address,
        funder,
        tokenProgram,
      );
    preInstructions.push(createFunderTokenAccountIx);

    if (mint === NATIVE_MINT) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(funder);
      postInstructions.push(closeWrappedSOLIx);
    }

    const withdrawIneligibleRewardInstruction =
      getWithdrawIneligibleRewardInstruction({
        ...(await this.programAccounts()),
        pool,
        rewardVault: vault,
        rewardMint: mint,
        funderTokenAccount,
        funder: funder,
        tokenProgram,
        rewardIndex,
      });

    return {
      instructions: [
        ...preInstructions,
        withdrawIneligibleRewardInstruction,
        ...postInstructions,
      ],
    };
  }

  /**
   * Builds a transaction to withdraw dead liquidity rewards from a pool.
   * @param {WithdrawDeadLiquidityRewardParams} params - Parameters for withdrawal.
   * @returns Transaction builder.
   */
  async withdrawDeadLiquidityReward(
    params: WithdrawDeadLiquidityRewardParams,
  ): TxBuilder {
    validateRewardIndex(params.rewardIndex);

    const { rewardIndex, pool, funder } = params;
    const poolState = await this.fetchPoolState(pool);

    const rewardInfo = poolState.rewardInfos[rewardIndex];
    const { mint, vault, rewardTokenFlag } = rewardInfo;
    const tokenProgram = getTokenProgram(rewardTokenFlag);

    const preInstructions: Instruction[] = [];
    const postInstructions: Instruction[] = [];
    const { ataPubkey: funderTokenAccount, ix: createFunderTokenAccountIx } =
      await getOrCreateATAInstruction(
        mint,
        funder.address,
        funder,
        tokenProgram,
      );
    preInstructions.push(createFunderTokenAccountIx);

    if (mint === NATIVE_MINT) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(funder);
      postInstructions.push(closeWrappedSOLIx);
    }

    const withdrawDeadLiquidityRewardInstruction =
      getWithdrawDeadLiquidityRewardInstruction({
        ...(await this.programAccounts()),
        pool,
        rewardVault: vault,
        rewardMint: mint,
        funderTokenAccount,
        funder: funder,
        tokenProgram,
        rewardIndex,
      });

    return {
      instructions: [
        ...preInstructions,
        withdrawDeadLiquidityRewardInstruction,
        ...postInstructions,
      ],
    };
  }

  /**
   * Builds a transaction to claim position fee rewards.
   * @param {ClaimPositionFeeParams} params - Parameters for claiming position fee.
   * @returns Transaction builder.
   */
  async claimPositionFee(params: ClaimPositionFeeParams): TxBuilder {
    const {
      receiver,
      tempWSolAccount,
      feePayer,
      owner,
      pool,
      position,
      positionNftAccount,
      tokenAVault,
      tokenBVault,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    } = params;

    const payer = feePayer ?? owner;
    const { tokenAAccount, tokenBAccount, preInstructions, postInstructions } =
      await this.setupFeeClaimAccounts({
        payer,
        owner,
        tokenAMint,
        tokenBMint,
        tokenAProgram,
        tokenBProgram,
        receiver,
        tempWSolAccount,
      });
    const { poolAuthority } = await this.programAccounts();
    const claimPositionFeeInstruction =
      await this.buildClaimPositionFeeInstruction({
        owner,
        poolAuthority,
        pool,
        position,
        positionNftAccount,
        tokenAAccount,
        tokenBAccount,
        tokenAVault,
        tokenBVault,
        tokenAMint,
        tokenBMint,
        tokenAProgram,
        tokenBProgram,
      });

    return {
      instructions: [
        ...preInstructions,
        claimPositionFeeInstruction,
        ...postInstructions,
      ],
    };
  }

  /**
   * Builds a transaction to claim position fee rewards.
   * @param {ClaimPositionFeeParams2} params - Parameters for claiming position fee.
   * @returns Transaction builder.
   */
  async claimPositionFee2(params: ClaimPositionFeeParams2): TxBuilder {
    const {
      receiver,
      feePayer,
      owner,
      pool,
      position,
      positionNftAccount,
      tokenAVault,
      tokenBVault,
      tokenAMint,
      tokenBMint,
      tokenAProgram,
      tokenBProgram,
    } = params;

    const payer = feePayer ?? owner;

    const preInstructions: Instruction[] = [];
    const postInstructions: Instruction[] = [];
    const getReceivingAccount = async (
      mint: Address,
      tokenProgram: Address,
    ) => {
      if (mint !== NATIVE_MINT) {
        const { ataPubkey, ix } = await getOrCreateATAInstruction(
          mint,
          receiver,
          payer,
          tokenProgram,
        );
        preInstructions.push(ix);
        return ataPubkey;
      }
      const temporary = await getTemporaryWrappedSolAccount({
        rpc: this.rpc,
        payer,
        owner,
        seed: CLAIM_WSOL_SEED,
        destination: receiver,
      });
      preInstructions.push(...temporary.openInstructions);
      postInstructions.push(temporary.closeInstruction);
      return temporary.address;
    };
    const tokenAAccount = await getReceivingAccount(tokenAMint, tokenAProgram);
    const tokenBAccount = await getReceivingAccount(tokenBMint, tokenBProgram);

    const { poolAuthority } = await this.programAccounts();
    const claimPositionFeeInstruction =
      await this.buildClaimPositionFeeInstruction({
        owner,
        poolAuthority,
        pool,
        position,
        positionNftAccount,
        tokenAAccount,
        tokenBAccount,
        tokenAVault,
        tokenBVault,
        tokenAMint,
        tokenBMint,
        tokenAProgram,
        tokenBProgram,
      });

    return {
      instructions: [
        ...preInstructions,
        claimPositionFeeInstruction,
        ...postInstructions,
      ],
    };
  }

  /**
   * Builds a transaction to claim reward from a position.
   * @param {ClaimRewardParams} params - Parameters for claiming reward.
   * @returns Transaction builder.
   */
  async claimReward(params: ClaimRewardParams): TxBuilder {
    validateRewardIndex(params.rewardIndex);

    const {
      feePayer,
      user,
      position,
      positionNftAccount,
      rewardIndex,
      poolState,
      positionState,
      isSkipReward,
      receiver = user.address,
    } = params;

    const rewardInfo = poolState.rewardInfos[rewardIndex];
    const tokenProgram = getTokenProgram(rewardInfo.rewardTokenFlag);

    const preInstructions: Instruction[] = [];
    const postInstructions: Instruction[] = [];
    const { ataPubkey: userTokenAccount, ix: createUserTokenAccountIx } =
      await getOrCreateATAInstruction(
        rewardInfo.mint,
        receiver,
        feePayer ?? user,
        tokenProgram,
      );
    preInstructions.push(createUserTokenAccountIx);

    if (rewardInfo.mint === NATIVE_MINT && receiver === user.address) {
      const closeWrappedSOLIx = await unwrapSOLInstruction(user);
      postInstructions.push(closeWrappedSOLIx);
    }
    const skipReward = isSkipReward ? 1 : 0;
    const claimRewardInstruction = getClaimRewardInstruction({
      ...(await this.programAccounts()),
      pool: positionState.pool,
      positionNftAccount,
      rewardVault: rewardInfo.vault,
      rewardMint: rewardInfo.mint,
      position,
      userTokenAccount,
      signer: user,
      tokenProgram,
      rewardIndex,
      skipReward,
    });

    return {
      instructions: [
        ...preInstructions,
        claimRewardInstruction,
        ...postInstructions,
      ],
    };
  }

  /**
   * Builds a transaction to split a position into two positions.
   * @param params SplitPositionParams
   * @returns Transaction builder.
   */
  async splitPosition(params: SplitPositionParams): TxBuilder {
    const {
      firstPositionOwner,
      secondPositionOwner,
      pool,
      firstPosition,
      firstPositionNftAccount,
      secondPosition,
      secondPositionNftAccount,
      permanentLockedLiquidityPercentage,
      unlockedLiquidityPercentage,
      feeAPercentage,
      feeBPercentage,
      reward0Percentage,
      reward1Percentage,
      innerVestingLiquidityPercentage,
    } = params;

    validateSplitPositionParams({
      permanentLockedLiquidityPercentage,
      unlockedLiquidityPercentage,
      feeAPercentage,
      feeBPercentage,
      reward0Percentage,
      reward1Percentage,
      innerVestingLiquidityPercentage,
    });

    return {
      instructions: [
        getSplitPositionInstruction({
          ...(await this.programAccounts()),
          pool,
          firstPosition,
          firstPositionNftAccount,
          secondPosition,
          secondPositionNftAccount,
          firstOwner: firstPositionOwner,
          secondOwner: secondPositionOwner,
          params: {
            permanentLockedLiquidityPercentage,
            unlockedLiquidityPercentage,
            feeAPercentage,
            feeBPercentage,
            reward0Percentage,
            reward1Percentage,
            innerVestingLiquidityPercentage,
            padding: new Uint8Array(15),
          },
        }),
      ],
    };
  }

  /**
   * Builds a transaction to split a position into two positions.
   * @param params SplitPosition2Params
   * @returns Transaction builder.
   */
  async splitPosition2(params: SplitPosition2Params): TxBuilder {
    const {
      firstPositionOwner,
      secondPositionOwner,
      pool,
      firstPosition,
      firstPositionNftAccount,
      secondPosition,
      secondPositionNftAccount,
      numerator,
    } = params;

    validateSplitPosition2Params(numerator);

    return {
      instructions: [
        getSplitPosition2Instruction({
          ...(await this.programAccounts()),
          pool,
          firstPosition,
          firstPositionNftAccount,
          secondPosition,
          secondPositionNftAccount,
          firstOwner: firstPositionOwner,
          secondOwner: secondPositionOwner,
          numerator,
        }),
      ],
    };
  }
}
