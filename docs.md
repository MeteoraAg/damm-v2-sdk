# Dynamic DAMM-V2 SDK: Function Documentation

## Table of Contents

- [Client](#client)
  - [CpAmm](#cpamm)
  - [Sending a Transaction](#sending-a-transaction)
  - [Generated Client](#generated-client)

- [Core Functions](#core-functions)
  - [createPool](#createpool)
  - [createCustomPool](#createcustompool)
  - [createCustomPoolWithDynamicConfig](#createcustompoolwithdynamicconfig)
  - [createPosition](#createposition)
  - [updateDelegatePermission](#updatedelegatepermission)
  - [getLiquidityDelta](#getliquiditydelta)
  - [getQuote](#getquote)
  - [getQuote2](#getquote2)
  - [getDepositQuote](#getdepositquote)
  - [getWithdrawQuote](#getwithdrawquote)
  - [swap](#swap)
  - [swap2](#swap2)
  - [addLiquidity](#addliquidity)
  - [createPositionAndAddLiquidity](#createpositionandaddliquidity)
  - [removeLiquidity](#removeliquidity)
  - [removeAllLiquidity](#removeallliquidity)
  - [removeAllLiquidityAndClosePosition](#removeallliquidityandcloseposition)
  - [mergePosition](#mergeposition)
  - [lockPosition](#lockposition)
  - [permanentLockPosition](#permanentlockposition)
  - [refreshVesting](#refreshvesting)
  - [claimPositionFee](#claimpositionfee)
  - [claimPositionFee2](#claimpositionfee2)
  - [initializeReward](#initializereward)
  - [initializeAndFundReward](#initializeandfundreward)
  - [updateRewardDuration](#updaterewardduration)
  - [updateRewardFunder](#updaterewardfunder)
  - [fundReward](#fundreward)
  - [claimReward](#claimreward)
  - [withdrawIneligibleReward](#withdrawineligiblereward)
  - [withdrawDeadLiquidityReward](#withdrawdeadliquidityreward)
  - [closePosition](#closeposition)
  - [splitPosition](#splitposition)
  - [splitPosition2](#splitposition2)

- [State Functions](#state-functions)
  - [fetchConfigState](#fetchconfigstate)
  - [fetchPoolState](#fetchpoolstate)
  - [fetchPoolStatesByTokenAMint](#fetchpoolstatesbytokenamint)
  - [fetchPoolStatesByTokenBMint](#fetchpoolstatesbytokenbmint)
  - [fetchPoolStatesByTokenMint](#fetchpoolstatesbytokenmint)
  - [fetchPoolFees](#fetchpoolfees)
  - [fetchPositionState](#fetchpositionstate)
  - [getMultipleConfigs](#getmultipleconfigs)
  - [getMultiplePools](#getmultiplepools)
  - [getMultiplePositions](#getmultiplepositions)
  - [getAllConfigs](#getallconfigs)
  - [getStaticConfigs](#getstaticconfigs)
  - [getAllPools](#getallpools)
  - [getAllPositions](#getallpositions)
  - [getAllPositionsByPool](#getallpositionsbypool)
  - [getUserPositionByPool](#getuserpositionbypool)
  - [getPositionsByUser](#getpositionsbyuser)
  - [getPositionsByUserAndTokenMint](#getpositionsbyuserandtokenmint)
  - [getDelegatePositionByPool](#getdelegatepositionbypool)
  - [getPositionsByDelegate](#getpositionsbydelegate)
  - [getPositionsByDelegateAndTokenMint](#getpositionsbydelegateandtokenmint)
  - [getAllVestingsByPosition](#getallvestingsbyposition)
  - [isLockedPosition](#islockedposition)
  - [isPermanentLockedPosition](#ispermanentlockedposition)
  - [canUnlockPosition](#canunlockposition)
  - [isPoolExist](#ispoolexist)

- [Helper Functions](#helper-functions)
  - [preparePoolCreationParams](#preparepoolcreationparams)
  - [preparePoolCreationSingleSide](#preparepoolcreationsingleside)
  - [isVestingComplete](#isvestingcomplete)
  - [getTotalLockedLiquidity](#gettotallockedliquidity)
  - [getAvailableVestingLiquidity](#getavailablevestingliquidity)
  - [getMaxAmountWithSlippage](#getmaxamountwithslippage)
  - [getAmountWithSlippage](#getamountwithslippage)
  - [getPriceImpact](#getpriceimpact)
  - [getPriceFromSqrtPrice](#getpricefromsqrtprice)
  - [getSqrtPriceFromPrice](#getsqrtpricefromprice)
  - [getScaledUiAmountMultiplier](#getscaleduiamountmultiplier)
  - [TokenScale](#tokenscale)
  - [getUnClaimLpFee](#getunclaimlpfee)
  - [getDynamicFeeNumerator](#getdynamicfeenumerator)
  - [bpsToFeeNumerator](#bpstofeenumerator)
  - [feeNumeratorToBps](#feenumeratortobps)
  - [getBaseFeeParams](#getbasefeeparams)
  - [getDynamicFeeParams](#getdynamicfeeparams)
  - [encodeFeeTimeSchedulerParams](#encodefeetimeschedulerparams)
  - [encodeFeeMarketCapSchedulerParams](#encodefeemarketcapschedulerparams)
  - [encodeFeeRateLimiterParams](#encodefeeratelimiterparams)
  - [decodeFeeTimeSchedulerParams](#decodefeetimeschedulerparams)
  - [decodeFeeMarketCapSchedulerParams](#decodefeemarketcapschedulerparams)
  - [decodeFeeRateLimiterParams](#decodefeeratelimiterparams)
  - [decodePodAlignedFeeTimeScheduler](#decodepodalignedfeetimescheduler)
  - [decodePodAlignedFeeMarketCapScheduler](#decodepodalignedfeemarketcapscheduler)
  - [decodePodAlignedFeeRateLimiter](#decodepodalignedfeeratelimiter)

---

## Client

### CpAmm

Entry point. Holds the RPC and has a method for each function of Core Functions and State Functions.

**Function**

```typescript
new CpAmm(rpc);
```

**Parameters**

```typescript
rpc: CpAmmRpc; // A Kit RPC with getAccountInfo, getBlockTime, getMultipleAccounts, getProgramAccounts, getSlot and getTokenAccountsByOwner, such as createSolanaRpc(url)
```

**Returns**

```typescript
class CpAmm {
  readonly rpc: CpAmmRpc;
}
```

**Example**

```typescript
import { createSolanaRpc } from "@solana/kit";
import { CpAmm } from "@meteora-ag/cp-amm-sdk";

const rpc = createSolanaRpc("https://api.mainnet-beta.solana.com");
const cpAmm = new CpAmm(rpc);
```

**Notes**

- Builders return `{ instructions, ... }`. `instructions` are the Kit
  instructions of one transaction, in order, without a fee payer or a
  lifetime; see [Sending a Transaction](#sending-a-transaction).
- A builder parameter is a `TransactionSigner` when its account signs and an
  `Address` otherwise. The signers are attached to the instructions, so
  `signTransactionMessageWithSigners` signs with each of them. For a key that
  signs somewhere else, pass `createNoopSigner(address)`.
- The builders create a missing associated token account, funded by the
  `payer` or `feePayer` a builder takes, and by its signer otherwise. For
  native SOL they also wrap the amount being deposited from the signer's
  lamports and close the signer's wrapped-SOL account at the end, so that
  signer signs.
- Builders and State Functions read at the default commitment of `rpc`, which
  is `confirmed` for `createSolanaRpc`.
- Operator and admin instructions are not wrapped. Build them with the
  instruction builders of the [Generated Client](#generated-client).

---

### Sending a Transaction

The SDK builds instructions and leaves the transaction to the caller. This
helper puts them in a transaction message, signs with the fee payer and with
every signer the instructions carry, and sends it. The examples in this
document use it as `send`, for instance `await send(instructions, payer)` with
the `instructions` of `cpAmm.createPosition`.

```typescript
import {
  appendTransactionMessageInstructions,
  assertIsTransactionWithBlockhashLifetime,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";

const rpcSubscriptions = createSolanaRpcSubscriptions(
  "wss://api.mainnet-beta.solana.com",
);
const sendAndConfirm = sendAndConfirmTransactionFactory({
  rpc,
  rpcSubscriptions,
});

async function send(instructions: Instruction[], feePayer: TransactionSigner) {
  const { value: latestBlockhash } = await rpc.getLatestBlockhash().send();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const transaction = await signTransactionMessageWithSigners(message);
  assertIsTransactionWithBlockhashLifetime(transaction);
  await sendAndConfirm(transaction, { commitment: "confirmed" });
}
```

The transaction version is the caller's choice: the builders return the same
instructions for every version, and the helper above sends them as version 0.
A version 1 transaction has no default limits. Its compute unit limit and its
loaded accounts data size limit are zero until the message sets them, and it
fails with `MaxLoadedAccountsDataSizeExceeded` when they are left out. This
variant of the helper takes both from a simulation. It uses the imports and
`sendAndConfirm` of the helper above.

```typescript
import {
  estimateResourceLimitsFactory,
  setTransactionMessageComputeUnitLimit,
  setTransactionMessageLoadedAccountsDataSizeLimit,
} from "@solana/kit";

const estimateResourceLimits = estimateResourceLimitsFactory({ rpc });

async function send(instructions: Instruction[], feePayer: TransactionSigner) {
  const { value: latestBlockhash } = await rpc.getLatestBlockhash().send();
  const message = pipe(
    createTransactionMessage({ version: 1 }),
    (m) => setTransactionMessageFeePayerSigner(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const { computeUnitLimit, loadedAccountsDataSizeLimit } =
    await estimateResourceLimits(message);
  const transaction = await signTransactionMessageWithSigners(
    pipe(
      message,
      (m) =>
        setTransactionMessageComputeUnitLimit(
          Math.min(Math.ceil(computeUnitLimit * 1.2), 1_400_000),
          m,
        ),
      (m) =>
        setTransactionMessageLoadedAccountsDataSizeLimit(
          Math.ceil(loadedAccountsDataSizeLimit / 32_768) * 32_768,
          m,
        ),
    ),
  );
  assertIsTransactionWithBlockhashLifetime(transaction);
  await sendAndConfirm(transaction, { commitment: "confirmed" });
}
```

**Notes**

- Any signer can be the fee payer. It need not be a signer of the
  instructions.
- The builders add no compute budget instructions.
- The version 1 helper sets the compute unit limit 20% over what the
  simulation used, up to the maximum of 1,400,000, because an instruction such
  as a swap can cost more by the time it lands. It rounds the loaded accounts
  data size up to the next 32 KiB, which leaves room for an account that is
  created or grows after the simulation.
- On version 1 the limits and the priority fee are fields of the message, and
  compute budget instructions do nothing. The priority fee is a total in
  lamports, set with `setTransactionMessagePriorityFeeLamports`. On version 0
  it is a price per compute unit, set with
  `setTransactionMessageComputeUnitPrice`.
- A version 1 transaction holds up to 4,096 bytes and 64 accounts, and cannot
  use address lookup tables.
- A wallet that does not support version 1 rejects the signing request.
  `getTransaction` returns a version 1 transaction only when
  `maxSupportedTransactionVersion` is `1`.

---

### Generated Client

The SDK exports a client generated from the IDL with
[Codama](https://github.com/codama-idl/codama). It covers every instruction,
account and event of the program, including what `CpAmm` does not wrap.

| Export                                                                          | For each                      | Example                                                        |
| ------------------------------------------------------------------------------- | ----------------------------- | -------------------------------------------------------------- |
| `get<Name>Instruction(input, config?)`                                          | Instruction                   | `getUpdateRewardDurationInstruction`                           |
| `get<Name>InstructionAsync(input, config?)`                                     | Instruction with PDA accounts | `getCreatePositionInstructionAsync`                            |
| `parse<Name>Instruction(instruction)`                                           | Instruction                   | `parseSwapInstruction`                                         |
| `fetch<Name>`, `fetchMaybe<Name>`, `fetchAll<Name>`, `fetchAllMaybe<Name>`      | Account                       | `fetchAllPool(rpc, addresses)`                                 |
| `decode<Name>`, `get<Name>Decoder()`, `get<Name>Size()`, `<NAME>_DISCRIMINATOR` | Account                       | `decodePool(encodedAccount)`                                   |
| `get<Name>EventDecoder()`, `<NAME>_EVENT_DISCRIMINATOR`                         | Event                         | `getEvtSwap2EventDecoder()`                                    |
| `CP_AMM_ERROR__<NAME>`, `getCpAmmErrorMessage(code)`, `isCpAmmError(...)`       | Error                         | `CP_AMM_ERROR__EXCEEDED_SLIPPAGE`                              |
| `identifyCpAmmInstruction`, `identifyCpAmmAccount`, `identifyCpAmmEvent`        | Program                       | `identifyCpAmmInstruction(instruction)`                        |
| `cpAmmProgram()`                                                                | Program                       | A plugin for a Kit client built with `createClient().use(...)` |

**Example**

```typescript
const instruction = getUpdateRewardDurationInstruction({
  pool,
  signer,
  eventAuthority: await deriveEventAuthority(),
  program: CP_AMM_PROGRAM_ADDRESS,
  rewardIndex: 0,
  newDuration: 86_400n,
});

const pools = await fetchAllPool(rpc, [poolA, poolB]);

if (
  identifyCpAmmInstruction(instruction) ===
  CpAmmInstruction.UpdateRewardDuration
) {
  const { accounts, data } = parseUpdateRewardDurationInstruction(instruction);
}
```

**Notes**

- An instruction builder is synchronous and reads nothing, so it takes every
  account. `eventAuthority` is `deriveEventAuthority()` and `program` is
  `CP_AMM_PROGRAM_ADDRESS`. The `Async` variant derives the accounts that are
  PDAs of the program, such as `position` and `positionNftAccount`, and leaves
  them out of its input.
- `poolAuthority` defaults to the pool authority of `CP_AMM_PROGRAM_ADDRESS`.
- Remaining accounts are not part of an input. Append them to the
  instruction's `accounts`.
- An option inside a parameter struct takes `null` for none in `CpAmm` and a
  Kit `Option` or `null` in the generated builders.
- The generated `fetch` and `decode` functions do not check the account's
  owner or its discriminator.
- `fetchAll<Name>` and `fetchAllMaybe<Name>` send one `getMultipleAccounts`
  request, which takes at most 100 addresses. `getMultipleConfigs`,
  `getMultiplePools` and `getMultiplePositions` of `CpAmm` read any number of
  addresses in batches.
- The `identify` and `parse` functions do not check an instruction's
  `programAddress`; check it before parsing. An optional account that was left
  out holds the program address, and a parser returns `undefined` for it only
  when that is `CP_AMM_PROGRAM_ADDRESS`. For another deployment, compare the
  account's address with `instruction.programAddress`.
- A `parse<Name>Instruction` function does not check the instruction's
  discriminator. Identify the instruction first, as in the example, or call
  `parseCpAmmInstruction`, which does both.
- An `emit_cpi!` event is the data of an inner instruction: 8 bytes of Anchor's
  event tag, then the event's discriminator and fields. Decode it with
  `get<Name>EventDecoder().decode(data, 8)`.

---

## Core Functions

### createPool

Creates a new standard pool according to a predefined configuration.

**Function**

```typescript
async createPool(params: CreatePoolParams): TxBuilder
```

**Parameters**

```typescript
type CreatePoolParams = PoolCreator & {
  payer: TransactionSigner; // The wallet paying for the transaction
  config: Address; // The configuration account for the pool
  positionNft: TransactionSigner; // The mint for the initial position NFT
  tokenAMint: Address; // The mint address for token A
  tokenBMint: Address; // The mint address for token B
  activationPoint: bigint | null; // The slot or timestamp for activation
  tokenAAmount: bigint; // Initial amount of token A to deposit
  tokenBAmount: bigint; // Initial amount of token B to deposit
  initSqrtPrice: bigint; // Initial sqrt price in Q64 format
  liquidityDelta: bigint; // Initial liquidity delta in Q64 format
  tokenAProgram: Address; // Token program for token A
  tokenBProgram: Address; // Token program for token B
};

// The creator signs the permanent lock that `isLockLiquidity` adds to the transaction.
type PoolCreator =
  | { creator: Address; isLockLiquidity?: false } // The creator of the pool
  | { creator: TransactionSigner; isLockLiquidity?: boolean }; // true if you wanna permanent lock position after pool created.
```

**Returns**

`{ instructions }`. Signers: `payer`, `positionNft`, and `creator` when `isLockLiquidity` is `true`.

**Example**

```typescript
// First, fetch the config and prepare pool creation parameters
const configState = await cpAmm.fetchConfigState(configAddress);
const initPrice = "10"; // 1 base token = 10 quote token
const initSqrtPrice = getSqrtPriceFromPrice(
  initPrice,
  tokenADecimal,
  tokenBDecimal,
);

// Use preparePoolCreationParams to compute initial liquidity
const { liquidityDelta } = cpAmm.preparePoolCreationParams({
  tokenAAmount: 5_000_000_000n, // 5 tokenA with 9 decimals
  tokenBAmount: 50_000_000_000n, // 50 tokenB with 9 decimals
  minSqrtPrice: configState.sqrtMinPrice,
  maxSqrtPrice: configState.sqrtMaxPrice,
  collectFeeMode: configState.collectFeeMode,
});

const { instructions } = await cpAmm.createPool({
  payer: wallet,
  creator: wallet.address,
  config: configAddress,
  positionNft: positionNftMint,
  tokenAMint,
  tokenBMint,
  activationPoint: null,
  tokenAAmount: 5_000_000_000n,
  tokenBAmount: 50_000_000_000n,
  initSqrtPrice,
  liquidityDelta,
  tokenAProgram,
  tokenBProgram,
});
```

**Notes**

- At least one token amount must be greater than zero
- Native SOL is wrapped before the pool is created. The payer's wrapped SOL account is closed after, which also unwraps any wrapped SOL it already held
- Token-2022 wrapped SOL (`NATIVE_MINT_2022`) is not supported. Use SPL wrapped SOL (`NATIVE_MINT`)
- The `config` parameter should be a valid configuration account
- Private configs may set `ConfigPermission.CreatePoolWithoutMintValidation` to skip both the permissionless Token-2022 extension check and the token-badge check. Token-2022 wrapped SOL is still rejected
- For each mint, the SDK passes its access-registry token badge when one exists, else its legacy cp-amm token badge
- Pool creation automatically creates an initial position
- Use `preparePoolCreationParams` to calculate proper `initSqrtPrice` and `liquidityDelta`

---

### createCustomPool

Creates a customizable pool with specific fee parameters and activation conditions.

**Function**

```typescript
async createCustomPool(params: InitializeCustomizeablePoolParams): Promise<{
  instructions: Instruction[];
  pool: Address;
  position: Address;
}>
```

**Parameters**

```typescript
type InitializeCustomizeablePoolParams = PoolCreator & {
  payer: TransactionSigner; // The wallet paying for the transaction
  positionNft: TransactionSigner; // The mint for the initial position NFT
  tokenAMint: Address; // The mint address for token A
  tokenBMint: Address; // The mint address for token B
  tokenAAmount: bigint; // Initial amount of token A to deposit
  tokenBAmount: bigint; // Initial amount of token B to deposit
  sqrtMinPrice: bigint; // Minimum sqrt price
  sqrtMaxPrice: bigint; // Maximum sqrt price
  initSqrtPrice: bigint; // Initial sqrt price in Q64 format
  liquidityDelta: bigint; // Initial liquidity in Q64 format
  poolFees: PoolFeesParams; // Fee configuration
  hasAlphaVault: boolean; // Whether the pool has an alpha vault
  collectFeeMode: number; // How fees are collected (0: BothToken, 1: OnlyB, 2: Compounding)
  activationPoint: bigint | null; // The slot or timestamp for activation (null for immediate)
  activationType: number; // 0: slot, 1: timestamp
  tokenAProgram: Address; // Token program for token A
  tokenBProgram: Address; // Token program for token B
};

// The creator signs the permanent lock that `isLockLiquidity` adds to the transaction.
type PoolCreator =
  | { creator: Address; isLockLiquidity?: false } // The creator of the pool
  | { creator: TransactionSigner; isLockLiquidity?: boolean }; // true if you wanna permanent lock position after pool created.

interface PoolFeesParams {
  baseFee: BaseFee; // Base fee configuration (encoded via getBaseFeeParams)
  compoundingFeeBps: number; // Compounding fee in basis points (only for Compounding collect fee mode)
  padding: number; // Padding for future use
  dynamicFee: DynamicFee | null; // Optional dynamic fee configuration (via getDynamicFeeParams), null to disable
}

// Base Fee Mode Types:
// 0 = Fee Time Scheduler Linear
// 1 = Fee Time Scheduler Exponential
// 2 = Rate Limiter (deprecated, existing pools charge cliffFeeNumerator as a flat base fee)
// 3 = Fee Market Cap Scheduler Linear
// 4 = Fee Market Cap Scheduler Exponential

// For Fee Time Scheduler (baseFeeMode 0 or 1):
interface FeeTimeSchedulerBaseFee {
  cliffFeeNumerator: bigint; // Starting fee numerator (e.g., 500000000 = 50%)
  baseFeeMode: number; // 0 = Linear, 1 = Exponential
  numberOfPeriod: number; // Number of fee reduction periods
  periodFrequency: bigint; // Time between periods (slots or seconds)
  reductionFactor: bigint; // Fee reduction per period
}

// For Rate Limiter (baseFeeMode 2):
interface RateLimiterBaseFee {
  cliffFeeNumerator: bigint; // Base fee numerator (e.g., 10000000 = 1%)
  baseFeeMode: number; // 2 = Rate Limiter
  feeIncrementBps: number; // Fee increment in basis points per reference amount
  maxLimiterDuration: number; // Maximum duration for rate limiter
  maxFeeBps: number; // Maximum fee cap in basis points
  referenceAmount: bigint; // Reference amount for fee calculation
}

// For Fee Market Cap Scheduler (baseFeeMode 3 or 4):
interface FeeMarketCapSchedulerBaseFee {
  cliffFeeNumerator: bigint; // Starting fee numerator (e.g., 500000000 = 50%)
  baseFeeMode: number; // 3 = Linear, 4 = Exponential
  numberOfPeriod: number; // Number of fee reduction periods
  sqrtPriceStepBps: number; // Sqrt price step in bps to advance one period
  schedulerExpirationDuration: number; // Duration after which scheduler expires
  reductionFactor: bigint; // Fee reduction per period
}
```

**Returns**

An object containing:

- `instructions`: The instructions to sign and send
- `pool`: The address of the created pool
- `position`: The address of the initial position

Signers: `payer`, `positionNft`, and `creator` when `isLockLiquidity` is `true`.

**Example**

```typescript
// First, prepare the pool creation parameters
const { initSqrtPrice, liquidityDelta } = cpAmm.preparePoolCreationParams({
  tokenAAmount: 5_000_000_000n,
  tokenBAmount: 20_000_000n,
  minSqrtPrice: MIN_SQRT_PRICE,
  maxSqrtPrice: MAX_SQRT_PRICE,
  collectFeeMode: CollectFeeMode.BothToken,
});

const baseFeeParams = getBaseFeeParams({
  baseFeeMode: BaseFeeMode.FeeTimeSchedulerExponential,
  feeTimeSchedulerParam: {
    startingFeeBps: 5000,
    endingFeeBps: 25,
    numberOfPeriod: 50,
    totalDuration: 300,
  },
});
const dynamicFeeParams = getDynamicFeeParams(25); // max dynamic fee is 20% of 0.25%
const poolFees: PoolFeesParams = {
  baseFee: baseFeeParams,
  compoundingFeeBps: 0,
  padding: 0,
  dynamicFee: dynamicFeeParams,
};

const { instructions, pool, position } = await cpAmm.createCustomPool({
  payer: wallet,
  creator: wallet.address,
  positionNft: positionNftMint,
  tokenAMint: usdcMint,
  tokenBMint: btcMint,
  tokenAAmount: 5_000_000_000n,
  tokenBAmount: 20_000_000n,
  sqrtMinPrice: MIN_SQRT_PRICE,
  sqrtMaxPrice: MAX_SQRT_PRICE,
  initSqrtPrice: initSqrtPrice,
  liquidityDelta: liquidityDelta,
  poolFees,
  hasAlphaVault: false,
  collectFeeMode: 0, // 0: BothToken, 1: OnlyB, 2: Compounding
  activationPoint: null, // null activates the pool immediately
  activationType: 1, // 0: slot, 1: timestamp
  tokenAProgram,
  tokenBProgram,
});
```

**Notes**

- Use this function instead of `createPool` when you need custom fee structures
- Native SOL is wrapped before the pool is created. The payer's wrapped SOL account is closed after, which also unwraps any wrapped SOL it already held
- Use `preparePoolCreationParams` to calculate proper `initSqrtPrice` and `liquidityDelta`
- Token-2022 wrapped SOL (`NATIVE_MINT_2022`) is not supported. Use SPL wrapped SOL (`NATIVE_MINT`)
- For each mint, the SDK passes its access-registry token badge when one exists, else its legacy cp-amm token badge

---

### createCustomPoolWithDynamicConfig

Creates a customizable pool with dynamic configuration, allowing for specific fee parameters with specified pool creator authority

**Function**

```typescript
async createCustomPoolWithDynamicConfig(params: InitializeCustomizeablePoolWithDynamicConfigParams): Promise<{
  instructions: Instruction[];
  pool: Address;
  position: Address;
}>
```

**Parameters**

```typescript
type InitializeCustomizeablePoolWithDynamicConfigParams = PoolCreator & {
  payer: TransactionSigner; // The wallet paying for the transaction
  positionNft: TransactionSigner; // The mint for the initial position NFT
  tokenAMint: Address; // The mint address for token A
  tokenBMint: Address; // The mint address for token B
  tokenAAmount: bigint; // Initial amount of token A to deposit
  tokenBAmount: bigint; // Initial amount of token B to deposit
  sqrtMinPrice: bigint; // Minimum sqrt price
  sqrtMaxPrice: bigint; // Maximum sqrt price
  initSqrtPrice: bigint; // Initial sqrt price in Q64 format
  liquidityDelta: bigint; // Initial liquidity in Q64 format
  poolFees: PoolFeesParams; // Fee configuration
  hasAlphaVault: boolean; // Whether the pool has an alpha vault
  collectFeeMode: number; // How fees are collected (0: BothToken, 1: OnlyB, 2: Compounding)
  activationPoint: bigint | null; // The slot or timestamp for activation (null for immediate)
  activationType: number; // 0: slot, 1: timestamp
  tokenAProgram: Address; // Token program for token A
  tokenBProgram: Address; // Token program for token B
  config: Address; // dynamic config account
  poolCreatorAuthority: TransactionSigner; // Authority allowed to create pools with this config
};

// The creator signs the permanent lock that `isLockLiquidity` adds to the transaction.
type PoolCreator =
  | { creator: Address; isLockLiquidity?: false } // The creator of the pool
  | { creator: TransactionSigner; isLockLiquidity?: boolean }; // true if you wanna permanent lock position after pool created.
```

**Returns**

An object containing:

- `instructions`: The instructions to sign and send
- `pool`: The address of the created pool
- `position`: The address of the initial position

Signers: `payer`, `positionNft`, `poolCreatorAuthority`, and `creator` when `isLockLiquidity` is `true`.

**Example**

```typescript
// First, prepare the pool creation parameters
const tokenAAmount = 5_000_000_000n;
const tokenBAmount = 20_000_000n;
const sqrtPrice = getSqrtPriceFromPrice("172", tokenADecimal, tokenBDecimal);
const sqrtMinPrice = getSqrtPriceFromPrice("4", tokenADecimal, tokenBDecimal);
const sqrtMaxPrice = getSqrtPriceFromPrice("400", tokenADecimal, tokenBDecimal);
const liquidityDelta = cpAmm.getLiquidityDelta({
  maxAmountTokenA: tokenAAmount,
  maxAmountTokenB: tokenBAmount,
  sqrtMaxPrice,
  sqrtMinPrice,
  sqrtPrice,
  collectFeeMode: CollectFeeMode.BothToken,
});

const baseFeeParams = getBaseFeeParams({
  baseFeeMode: BaseFeeMode.FeeTimeSchedulerExponential,
  feeTimeSchedulerParam: {
    startingFeeBps: 5000,
    endingFeeBps: 25,
    numberOfPeriod: 50,
    totalDuration: 300,
  },
});
const dynamicFeeParams = getDynamicFeeParams(25); // max dynamic fee is 20% of 0.25%
const poolFees: PoolFeesParams = {
  baseFee: baseFeeParams,
  compoundingFeeBps: 0,
  padding: 0,
  dynamicFee: dynamicFeeParams,
};

const { instructions, pool, position } =
  await cpAmm.createCustomPoolWithDynamicConfig({
    payer: wallet,
    creator: wallet.address,
    config: dynamicConfigAddress,
    poolCreatorAuthority: poolCreatorAuth,
    positionNft: positionNftMint,
    tokenAMint: usdcMint,
    tokenBMint: btcMint,
    tokenAAmount,
    tokenBAmount,
    sqrtMinPrice,
    sqrtMaxPrice,
    initSqrtPrice: sqrtPrice,
    liquidityDelta,
    poolFees,
    hasAlphaVault: false,
    collectFeeMode: 0, // 0: BothToken, 1: OnlyB, 2: Compounding
    activationPoint: null,
    activationType: 1, // 0: slot, 1: timestamp
    tokenAProgram: TOKEN_PROGRAM_ADDRESS,
    tokenBProgram: TOKEN_PROGRAM_ADDRESS,
  });
```

**Notes**

- Native SOL is wrapped before the pool is created. The payer's wrapped SOL account is closed after, which also unwraps any wrapped SOL it already held
- Token-2022 wrapped SOL (`NATIVE_MINT_2022`) is not supported. Use SPL wrapped SOL (`NATIVE_MINT`)
- Private configs may set `ConfigPermission.CreatePoolWithoutMintValidation` to skip token-badge mint checks. Token-2022 wrapped SOL is still rejected
- For each mint, the SDK passes its access-registry token badge when one exists, else its legacy cp-amm token badge

---

### createPosition

Creates a new position in an existing pool.

**Function**

```typescript
async createPosition(params: CreatePositionParams): TxBuilder
```

**Parameters**

```typescript
interface CreatePositionParams {
  owner: Address; // The owner of the position
  payer: TransactionSigner; // The wallet paying for the transaction
  pool: Address; // The pool to create a position in
  positionNft: TransactionSigner; // The mint for the position NFT
}
```

**Returns**

`{ instructions }`. Signers: `payer`, `positionNft`.

**Example**

```typescript
const { instructions } = await cpAmm.createPosition({
  owner: wallet.address,
  payer: wallet,
  pool: poolAddress,
  positionNft: positionNftMint,
});

await send(instructions, wallet);
```

**Notes**

- The `positionNft` should be a new mint that doesn't already have a position
- Creating a position doesn't automatically add liquidity
- After creating a position, use `addLiquidity` to provide tokens

---

### updateDelegatePermission

Grants or revokes a delegate's permissions on a position. The delegate can then perform the permitted actions (add/remove liquidity, claim fees, claim rewards, lock) on the owner's behalf.

**Function**

```typescript
async updateDelegatePermission(params: UpdateDelegatePermissionParams): TxBuilder
```

**Parameters**

```typescript
interface UpdateDelegatePermissionParams {
  owner: TransactionSigner; // Current owner of positionNftAccount
  position: Address; // The position account
  positionNftAccount: Address; // Token account that currently holds the position NFT
  delegate: Address; // The delegate to grant/revoke permissions for
  permission: number; // The permission bitmask (build with encodeDelegatePermissions)
}

enum PositionDelegatePermission {
  AddLiquidity = 0,
  RemoveLiquidity = 1,
  RemoveLiquidityToOwner = 2,
  ClaimPositionFee = 3,
  ClaimPositionFeeToOwner = 4,
  ClaimReward = 5,
  ClaimRewardToOwner = 6,
  LockPosition = 7,
}
```

**Returns**

`{ instructions }`. Signer: `owner`.

**Example**

```typescript
import {
  encodeDelegatePermissions,
  PositionDelegatePermission,
} from "@meteora-ag/cp-amm-sdk";

// Grant the delegate add/remove liquidity and claim reward permissions
const { instructions } = await cpAmm.updateDelegatePermission({
  owner: wallet,
  position,
  positionNftAccount,
  delegate: delegateAddress,
  permission: encodeDelegatePermissions([
    PositionDelegatePermission.AddLiquidity,
    PositionDelegatePermission.RemoveLiquidity,
    PositionDelegatePermission.ClaimReward,
  ]),
});

// Revoke all permissions by passing an empty permission set
const { instructions: revokeInstructions } =
  await cpAmm.updateDelegatePermission({
    owner: wallet,
    position,
    positionNftAccount,
    delegate: delegateAddress,
    permission: encodeDelegatePermissions([]),
  });
```

**Notes**

- Only the position owner can call this function.
- `positionNftAccount` is the token account that currently holds the position NFT.
- The transaction SPL-approves the `delegate` on that token account and sets the on-chain permission bitmask, so both are kept in sync.
- Build the `permission` bitmask with `encodeDelegatePermissions`, which OR-combines the `PositionDelegatePermission` flags.
- The `*ToOwner` variants restrict the delegate to sending the withdrawn tokens/fees/rewards to the owner's associated token accounts rather than the delegate's.
- Pass an empty permission set to revoke the delegate.
- Throws `InvalidParametersError` if `permission` is not an integer from `0` to the mask of all `PositionDelegatePermission` flags.

---

### getLiquidityDelta

Calculates the liquidity delta based on the provided token amounts and price ranges.

**Function**

```typescript
getLiquidityDelta(params: LiquidityDeltaParams): bigint
```

**Parameters**

```typescript
interface LiquidityDeltaParams {
  maxAmountTokenA: bigint; // Maximum amount of token A to use
  maxAmountTokenB: bigint; // Maximum amount of token B to use
  sqrtMaxPrice: bigint; // Maximum sqrt price for the range
  sqrtMinPrice: bigint; // Minimum sqrt price for the range
  sqrtPrice: bigint; // Current sqrt price
  collectFeeMode: CollectFeeMode; // How fees are collected (BothToken, OnlyB, or Compounding)
  tokenAInfo?: { mint: Account<Mint>; currentEpoch: bigint }; // Token info for Token2022 transfer fee calculations
  tokenBInfo?: { mint: Account<Mint>; currentEpoch: bigint }; // Token info for Token2022 transfer fee calculations
  tokenAAmount?: bigint; // tokenA reserves for when the pool has already been created
  tokenBAmount?: bigint; // tokenB reserves for when the pool has already been created
  liquidity?: bigint; // used for when the pool has already been created
}
```

**Returns**

A bigint representing the liquidity delta in Q64 format.

### getQuote

Calculates the expected output amount for a swap, including fees and slippage protection.

**Function**

```typescript
getQuote(params: GetQuoteParams): {
  swapInAmount: bigint;
  consumedInAmount: bigint;
  swapOutAmount: bigint;
  minSwapOutAmount: bigint;
  totalFee: bigint;
  priceImpact: Decimal;
}
```

**Parameters**

```typescript
interface GetQuoteParams {
  inAmount: bigint; // The amount of input token to swap
  inputTokenMint: Address; // The mint of the input token
  slippage: number; // Slippage tolerance in basis points (e.g., 50 for 0.5%)
  poolState: PoolState; // The state of the pool
  currentTime: bigint; // Current timestamp (for time-based fees)
  currentSlot: bigint; // Current slot (for slot-based fees)
  inputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  }; // Token info for Token2022 transfer fee calculations
  outputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  }; // Token info for Token2022 transfer fee calculations
  tokenADecimal: number; // The decimals of token A
  tokenBDecimal: number; // The decimals of token B
  hasReferral?: boolean; // Whether the swap has a referral token account
}
```

**Returns**

An object containing:

- `swapInAmount`: The original input amount
- `consumedInAmount`: The actual input amount used (after transfer fees)
- `swapOutAmount`: The expected output amount, before the output mint's Token-2022 transfer fee
- `minSwapOutAmount`: The minimum output amount accounting for slippage
- `totalFee`: The total fee to be paid
- `priceImpact`: The price impact of the swap as a percentage

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const currentSlot = await rpc.getSlot().send();
const blockTime = await rpc.getBlockTime(currentSlot).send();
// `inputTokenInfo.mint` / `outputTokenInfo.mint` expect the decoded `Mint` account from @solana-program/token-2022
const usdcMintInfo = await fetchMint(rpc, usdcMint);
const btcMintInfo = await fetchMint(rpc, btcMint);
const quote = cpAmm.getQuote({
  inAmount: 100_000_000n, // 100 USDC
  inputTokenMint: usdcMint,
  slippage: 50, // 0.5% slippage, in basis points
  poolState,
  currentTime: blockTime,
  currentSlot,
  inputTokenInfo: {
    mint: usdcMintInfo,
    currentEpoch: currentEpoch,
  },
  outputTokenInfo: {
    mint: btcMintInfo,
    currentEpoch: currentEpoch,
  },
  tokenADecimal: 6,
  tokenBDecimal: 9,
  hasReferral: false,
});

console.log(`Expected output: ${quote.swapOutAmount.toString()}`);
console.log(`Minimum output: ${quote.minSwapOutAmount.toString()}`);
console.log(`Fee: ${quote.totalFee.toString()}`);
console.log(`Price impact: ${quote.priceImpact.toFixed(2)}%`);
```

**Notes**

- Always check the price impact before executing a swap
- The `slippage` parameter protects users from price movements
- Use the `minSwapOutAmount` as the `minimumAmountOut` parameter for `swap`
- For Token2022 tokens with transfer fees, provide the token info parameters
- Throws `AmountIsZeroError` if the input amount after the transfer fee is `0`

---

### getQuote2

Calculates the expected output amount or input amount for a swap depending on the swap mode. There are 3 swap modes: ExactIn, ExactOut, PartialFill.

**Function**

```typescript
getQuote2(params: GetQuote2Params): {
  includedFeeInputAmount: bigint;
  excludedFeeInputAmount: bigint;
  amountLeft: bigint;
  outputAmount: bigint;
  nextSqrtPrice: bigint;
  claimingFee: bigint;
  compoundingFee: bigint;
  protocolFee: bigint;
  referralFee: bigint;
  priceImpact: Decimal;
  minimumAmountOut?: bigint;
  maximumAmountIn?: bigint;
}
```

**Parameters**

```typescript
type GetQuote2Params = {
  inputTokenMint: Address; // The mint of the input token
  slippage: number; // Slippage tolerance in basis points (e.g., 50 for 0.5%)
  currentPoint: bigint; // Current point depending on the activation type
  poolState: PoolState; // The state of the pool
  inputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  }; // Token info for Token2022 transfer fee calculations
  outputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  }; // Token info for Token2022 transfer fee calculations
  tokenADecimal: number; // The decimals of token A
  tokenBDecimal: number; // The decimals of token B
  hasReferral: boolean; // Whether the swap has a referral token account
} & (
  | {
      swapMode: SwapMode.ExactIn; // The swap mode
      amountIn: bigint; // The amount of input token to swap (for ExactIn and PartialFill modes)
    }
  | {
      swapMode: SwapMode.PartialFill; // The swap mode
      amountIn: bigint; // The amount of input token to swap (for ExactIn and PartialFill modes)
    }
  | {
      swapMode: SwapMode.ExactOut; // The swap mode
      amountOut: bigint; // The amount of output token to swap (for ExactOut mode)
    }
);
```

**Returns**

An object containing:

- `includedFeeInputAmount`: The input amount including the trading fee, without the input mint's Token-2022 transfer fee
- `excludedFeeInputAmount`: The input amount excluding fees
- `amountLeft`: The remaining amount after the swap (if any)
- `outputAmount`: The expected output amount, before the output mint's Token-2022 transfer fee
- `nextSqrtPrice`: The next sqrt price after the swap
- `claimingFee`: The portion of the trading fee claimable by LPs
- `compoundingFee`: The portion of the trading fee compounded back into pool liquidity (only for `Compounding` collect fee mode)
- `protocolFee`: The protocol fee charged for the swap
- `referralFee`: The referral fee charged for the swap
- `priceImpact`: The price impact of the swap
- `minimumAmountOut` (optional): The minimum output amount guaranteed (for ExactIn and PartialFill modes)
- `maximumAmountIn` (optional): The maximum input amount allowed (for ExactOut mode)

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const currentPoint = await getCurrentPoint(rpc, poolState.activationType);
const quote = cpAmm.getQuote2({
  inputTokenMint: poolState.tokenBMint,
  slippage: 50, // 0.5%, in basis points
  currentPoint,
  poolState,
  tokenADecimal: 6,
  tokenBDecimal: 9,
  hasReferral: false,
  swapMode: SwapMode.PartialFill,
  amountIn: 1_000_000_000n,
});
```

**Notes**

- Always check the price impact before executing a swap
- The `slippage` parameter protects users from price movements
- For Token2022 tokens with transfer fees, provide the token info parameters
- `ExactIn` and `PartialFill` throw `AmountIsZeroError` if the input amount after the transfer fee is `0`, and `PartialFill` also if the pool consumes none of it
- `ExactOut` throws `MathOverflowError` if the input or output amount does not fit in a u64

---

### getDepositQuote

Calculates the deposit quote for adding liquidity to a pool based on a single token input.

**Function**

```typescript
getDepositQuote(params: GetDepositQuoteParams): DepositQuote
```

**Parameters**

```typescript
interface GetDepositQuoteParams {
  inAmount: bigint; // The amount of input token
  isTokenA: boolean; // Whether the input token is token A
  minSqrtPrice: bigint; // Minimum sqrt price
  maxSqrtPrice: bigint; // Maximum sqrt price
  sqrtPrice: bigint; // Current sqrt price
  inputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  }; // Token info for Token2022 transfer fee calculations
  outputTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  }; // Token info for Token2022 transfer fee calculations
  collectFeeMode: CollectFeeMode; // How fees are collected (BothToken, OnlyB, or Compounding)
  tokenAAmount: bigint; // Current token A amount in the pool (required for Compounding mode)
  tokenBAmount: bigint; // Current token B amount in the pool (required for Compounding mode)
  liquidity: bigint; // Current liquidity of the pool (required for Compounding mode)
}
```

**Returns**

An object containing:

- `actualInputAmount`: The actual input amount (after transfer fees)
- `consumedInputAmount`: The input amount passed in. The program can take less.
- `liquidityDelta`: The amount of liquidity that will be added
- `outputAmount`: The calculated amount of the other token to be paired

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);

const depositQuote = cpAmm.getDepositQuote({
  inAmount: 1_000_000_000n, // 1,000 USDC
  isTokenA: true, // USDC is token A
  minSqrtPrice: poolState.sqrtMinPrice,
  maxSqrtPrice: poolState.sqrtMaxPrice,
  sqrtPrice: poolState.sqrtPrice,
  collectFeeMode: poolState.collectFeeMode,
  tokenAAmount: poolState.tokenAAmount,
  tokenBAmount: poolState.tokenBAmount,
  liquidity: poolState.liquidity,
});

console.log(`Liquidity delta: ${depositQuote.liquidityDelta.toString()}`);
console.log(`Required token B: ${depositQuote.outputAmount.toString()}`);
```

**Notes**

- Use this to calculate how much of token B is needed when adding token A (or vice versa)
- Particularly useful for single-sided liquidity provision
- The function handles Token2022 transfer fees if token info is provided
- Throws `MathOverflowError` if the other token amount does not fit in a u64

---

### getWithdrawQuote

Calculates the withdrawal quote for removing liquidity from a pool.

**Function**

```typescript
getWithdrawQuote(params: GetWithdrawQuoteParams): WithdrawQuote
```

**Parameters**

```typescript
interface GetWithdrawQuoteParams {
  liquidityDelta: bigint; // The amount of liquidity to withdraw
  sqrtPrice: bigint; // Current sqrt price
  maxSqrtPrice: bigint; // Maximum sqrt price
  minSqrtPrice: bigint; // Minimum sqrt price
  tokenATokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  }; // Token info for Token2022 transfer fee calculations
  tokenBTokenInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  }; // Token info for Token2022 transfer fee calculations
  collectFeeMode: CollectFeeMode; // How fees are collected (BothToken, OnlyB, or Compounding)
  tokenAAmount: bigint; // Current token A amount in the pool (required for Compounding mode)
  tokenBAmount: bigint; // Current token B amount in the pool (required for Compounding mode)
  liquidity: bigint; // Current liquidity of the pool (required for Compounding mode)
}
```

**Returns**

An object containing:

- `liquidityDelta`: The amount of liquidity being removed
- `outAmountA`: The calculated amount of token A to receive
- `outAmountB`: The calculated amount of token B to receive

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const positionState = await cpAmm.fetchPositionState(positionAddress);

// Calculate quote for removing half the liquidity
const liquidityToRemove = positionState.unlockedLiquidity / 2n;

const withdrawQuote = cpAmm.getWithdrawQuote({
  liquidityDelta: liquidityToRemove,
  sqrtPrice: poolState.sqrtPrice,
  minSqrtPrice: poolState.sqrtMinPrice,
  maxSqrtPrice: poolState.sqrtMaxPrice,
  collectFeeMode: poolState.collectFeeMode,
  tokenAAmount: poolState.tokenAAmount,
  tokenBAmount: poolState.tokenBAmount,
  liquidity: poolState.liquidity,
});

console.log(`Expected token A: ${withdrawQuote.outAmountA.toString()}`);
console.log(`Expected token B: ${withdrawQuote.outAmountB.toString()}`);
```

**Notes**

- Use this to estimate the tokens you'll receive when removing liquidity
- The function handles Token2022 transfer fees if token info is provided
- The calculation accounts for the current price relative to the pool's price range
- Throws `AmountIsZeroError` if both token amounts before the transfer fee are `0`, and `MathOverflowError` if one does not fit in a u64

---

### swap

Executes a token swap in the pool.

**Function**

```typescript
async swap(params: SwapParams): TxBuilder
```

**Parameters**

```typescript
interface SwapParams {
  payer: TransactionSigner; // The wallet paying for the transaction
  pool: Address; // Address of the pool to swap in
  inputTokenMint: Address; // Mint of the input token
  outputTokenMint: Address; // Mint of the output token
  amountIn: bigint; // Amount of input token to swap
  minimumAmountOut: bigint; // Minimum amount of output token (slippage protection)
  tokenAVault: Address; // Pool's token A vault
  tokenBVault: Address; // Pool's token B vault
  tokenAMint: Address; // Pool's token A mint
  tokenBMint: Address; // Pool's token B mint
  tokenAProgram: Address; // Token program for token A
  tokenBProgram: Address; // Token program for token B
  referralTokenAccount: Address | null; // Referral account for fees, null if none
  receiver?: TransactionSigner; // Optional wallet that pays the input tokens and receives the output tokens instead of payer
}
```

**Returns**

`{ instructions }`. Signers: `payer`, and `receiver` when it is passed.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const currentSlot = await rpc.getSlot().send();
const blockTime = await rpc.getBlockTime(currentSlot).send();
// Get quote first
const quote = cpAmm.getQuote({
  inAmount: 100_000_000n, // 100 USDC
  inputTokenMint: poolState.tokenAMint,
  slippage: 50, // 0.5%, in basis points
  poolState,
  currentTime: blockTime,
  currentSlot,
  tokenADecimal: 6,
  tokenBDecimal: 9,
});

// Execute swap
const { instructions } = await cpAmm.swap({
  payer: wallet,
  pool: poolAddress,
  inputTokenMint: poolState.tokenAMint,
  outputTokenMint: poolState.tokenBMint,
  amountIn: 100_000_000n,
  minimumAmountOut: quote.minSwapOutAmount,
  tokenAVault: poolState.tokenAVault,
  tokenBVault: poolState.tokenBVault,
  tokenAMint: poolState.tokenAMint,
  tokenBMint: poolState.tokenBMint,
  tokenAProgram: TOKEN_PROGRAM_ADDRESS,
  tokenBProgram: TOKEN_PROGRAM_ADDRESS,
  referralTokenAccount: null,
});
```

**Notes**

- Get a quote first using `getQuote` to determine the `minimumAmountOut`
- The SDK handles wrapping/unwrapping of SOL automatically
- Token accounts are created automatically if they don't exist
- The transaction will fail if the output amount would be less than `minimumAmountOut`
- Optional referral tokenAccount will receive a portion of fees if the pool is configured for referrals

---

### swap2

Executes a token swap in the pool depending on the swap mode. There are 3 swap modes: ExactIn, ExactOut, PartialFill.

**Function**

```typescript
async swap2(params: Swap2Params): TxBuilder
```

**Parameters**

```typescript
interface Swap2Params {
  payer: TransactionSigner; // The wallet paying for the transaction
  pool: Address; // Address of the pool to swap in
  inputTokenMint: Address; // Mint of the input token
  outputTokenMint: Address; // Mint of the output token
  tokenAMint: Address; // Pool's token A mint
  tokenBMint: Address; // Pool's token B mint
  tokenAVault: Address; // Pool's token A vault
  tokenBVault: Address; // Pool's token B vault
  tokenAProgram: Address; // Token program for token A
  tokenBProgram: Address; // Token program for token B
  referralTokenAccount: Address | null; // Referral account for fees, null if none
  receiver?: TransactionSigner; // Optional wallet that pays the input tokens and receives the output tokens instead of payer
  // Union type: provide one of the following swap mode configurations:
  // ExactIn: { swapMode: SwapMode.ExactIn, amountIn: bigint, minimumAmountOut: bigint }
  // ExactOut: { swapMode: SwapMode.ExactOut, amountOut: bigint, maximumAmountIn: bigint }
  // PartialFill: { swapMode: SwapMode.PartialFill, amountIn: bigint, minimumAmountOut: bigint }
}
```

**Returns**

`{ instructions }`. Signers: `payer`, and `receiver` when it is passed.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const inputTokenMint = poolState.tokenAMint;
const currentPoint = await getCurrentPoint(rpc, poolState.activationType);
// Get quote first
const quote = cpAmm.getQuote2({
  inputTokenMint,
  slippage: 50, // 0.5%, in basis points
  currentPoint,
  poolState,
  tokenADecimal: 6,
  tokenBDecimal: 9,
  hasReferral: false,
  swapMode: SwapMode.PartialFill,
  amountIn: 1_000_000_000n,
});

// Execute swap
const { instructions } = await cpAmm.swap2({
  payer: wallet,
  pool: poolAddress,
  inputTokenMint,
  outputTokenMint: poolState.tokenBMint,
  tokenAVault: poolState.tokenAVault,
  tokenBVault: poolState.tokenBVault,
  tokenAMint: poolState.tokenAMint,
  tokenBMint: poolState.tokenBMint,
  tokenAProgram: TOKEN_PROGRAM_ADDRESS,
  tokenBProgram: TOKEN_PROGRAM_ADDRESS,
  referralTokenAccount: null,
  swapMode: SwapMode.PartialFill,
  amountIn: 1_000_000_000n,
  minimumAmountOut: quote.minimumAmountOut!,
});
```

**Notes**

- Get a quote first using `getQuote2` to determine the `minimumAmountOut` or `maximumAmountIn` depending on the swap mode
- The SDK handles wrapping/unwrapping of SOL automatically
- Token accounts are created automatically if they don't exist
- The transaction will fail if the output amount would be less than `minimumAmountOut` or the input amount would be greater than `maximumAmountIn` depending on the swap mode
- Optional referral tokenAccount will receive a portion of fees if the pool is configured for referrals

---

### addLiquidity

Adds liquidity to an existing position.

**Function**

```typescript
async addLiquidity(params: AddLiquidityParams): TxBuilder
```

**Parameters**

```typescript
interface AddLiquidityParams {
  owner: TransactionSigner; // The owner of the position
  pool: Address; // The pool address
  position: Address; // The position address
  positionNftAccount: Address; // The token account that holds the position NFT
  liquidityDelta: bigint; // The amount of liquidity to add in Q64 format
  maxAmountTokenA: bigint; // Maximum amount of token A to use
  maxAmountTokenB: bigint; // Maximum amount of token B to use
  tokenAAmountThreshold: bigint; // Maximum acceptable token A amount (slippage protection)
  tokenBAmountThreshold: bigint; // Maximum acceptable token B amount (slippage protection)
  tokenAMint: Address; // The mint of token A
  tokenBMint: Address; // The mint of token B
  tokenAVault: Address; // The pool's token A vault
  tokenBVault: Address; // The pool's token B vault
  tokenAProgram: Address; // Token program for token A
  tokenBProgram: Address; // Token program for token B
}
```

**Returns**

`{ instructions }`. Signer: `owner`.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const positionState = await cpAmm.fetchPositionState(positionAddress);

// Get deposit quote
const depositQuote = cpAmm.getDepositQuote({
  inAmount: 1_000_000_000n, // 1,000 USDC
  isTokenA: true,
  minSqrtPrice: poolState.sqrtMinPrice,
  maxSqrtPrice: poolState.sqrtMaxPrice,
  sqrtPrice: poolState.sqrtPrice,
  collectFeeMode: poolState.collectFeeMode,
  tokenAAmount: poolState.tokenAAmount,
  tokenBAmount: poolState.tokenBAmount,
  liquidity: poolState.liquidity,
});

// Add liquidity
const { instructions } = await cpAmm.addLiquidity({
  owner: wallet,
  pool: poolAddress,
  position: positionAddress,
  positionNftAccount: positionNftAccount,
  liquidityDelta: depositQuote.liquidityDelta,
  maxAmountTokenA: 1_000_000_000n,
  maxAmountTokenB: depositQuote.outputAmount,
  tokenAAmountThreshold: 1_000_000_000n,
  tokenBAmountThreshold: depositQuote.outputAmount,
  tokenAMint: poolState.tokenAMint,
  tokenBMint: poolState.tokenBMint,
  tokenAVault: poolState.tokenAVault,
  tokenBVault: poolState.tokenBVault,
  tokenAProgram,
  tokenBProgram,
});
```

**Notes**

- Calculate the liquidity delta first using `getDepositQuote`
- The SDK handles wrapping/unwrapping of SOL automatically
- Token accounts are created automatically if they don't exist
- Set appropriate thresholds to protect against slippage

---

### createPositionAndAddLiquidity

Creates a new position and adds liquidity in a single transaction. Handles both native SOL and other tokens, automatically wrapping/unwrapping SOL as needed.

**Function**

```typescript
async createPositionAndAddLiquidity(params: CreatePositionAndAddLiquidity): TxBuilder
```

**Parameters**

```typescript
interface CreatePositionAndAddLiquidity {
  owner: TransactionSigner; // The owner of the position
  pool: Address; // The pool to create a position in
  positionNft: TransactionSigner; // The mint for the position NFT
  liquidityDelta: bigint; // The amount of liquidity to add
  maxAmountTokenA: bigint; // Maximum token A amount to deposit
  maxAmountTokenB: bigint; // Maximum token B amount to deposit
  tokenAAmountThreshold: bigint; // Maximum token A amount (slippage protection)
  tokenBAmountThreshold: bigint; // Maximum token B amount (slippage protection)
  tokenAMint: Address; // Pool's token A mint
  tokenBMint: Address; // Pool's token B mint
  tokenAProgram: Address; // Token program for token A
  tokenBProgram: Address; // Token program for token B
}
```

**Returns**

`{ instructions }`. Signers: `owner`, `positionNft`.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const positionNftMint = await generateKeyPairSigner();

const depositQuote = cpAmm.getDepositQuote({
  inAmount: 1_000_000_000n,
  isTokenA: true,
  minSqrtPrice: poolState.sqrtMinPrice,
  maxSqrtPrice: poolState.sqrtMaxPrice,
  sqrtPrice: poolState.sqrtPrice,
  collectFeeMode: poolState.collectFeeMode,
  tokenAAmount: poolState.tokenAAmount,
  tokenBAmount: poolState.tokenBAmount,
  liquidity: poolState.liquidity,
});

const { instructions } = await cpAmm.createPositionAndAddLiquidity({
  owner: wallet,
  pool: poolAddress,
  positionNft: positionNftMint,
  liquidityDelta: depositQuote.liquidityDelta,
  maxAmountTokenA: 1_000_000_000n,
  maxAmountTokenB: depositQuote.outputAmount,
  tokenAAmountThreshold: 1_000_000_000n,
  tokenBAmountThreshold: depositQuote.outputAmount,
  tokenAMint: poolState.tokenAMint,
  tokenBMint: poolState.tokenBMint,
  tokenAProgram: TOKEN_PROGRAM_ADDRESS,
  tokenBProgram: TOKEN_PROGRAM_ADDRESS,
});
```

**Notes**

- Combines `createPosition` and `addLiquidity` into a single transaction for convenience
- The SDK handles wrapping/unwrapping of SOL automatically
- Token accounts are created automatically if they don't exist

---

### removeLiquidity

Removes a specific amount of liquidity from an existing position.

**Function**

```typescript
async removeLiquidity(params: RemoveLiquidityParams): TxBuilder
```

**Parameters**

```typescript
interface RemoveLiquidityParams {
  owner: TransactionSigner; // The owner of the position
  pool: Address; // The pool address
  position: Address; // The position address
  positionNftAccount: Address; // The position NFT account
  liquidityDelta: bigint; // The amount of liquidity to remove in Q64 format
  tokenAAmountThreshold: bigint; // Minimum acceptable token A amount (slippage protection)
  tokenBAmountThreshold: bigint; // Minimum acceptable token B amount (slippage protection)
  tokenAMint: Address; // The mint of token A
  tokenBMint: Address; // The mint of token B
  tokenAVault: Address; // The pool's token A vault
  tokenBVault: Address; // The pool's token B vault
  tokenAProgram: Address; // Token program for token A
  tokenBProgram: Address; // Token program for token B
  vestings: Array<{ account: Address; vestingState: VestingState }>; // Vesting accounts to refresh
  currentPoint: bigint; // Current timestamp or slot number for vesting calculations
  receiver?: Address; // Wallet that receives the tokens. Default is owner
}
```

**Returns**

`{ instructions }`. Signer: `owner`.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const positionState = await cpAmm.fetchPositionState(positionAddress);

// Get withdraw quote for half of the liquidity
const liquidityToRemove = positionState.unlockedLiquidity / 2n;
const withdrawQuote = cpAmm.getWithdrawQuote({
  liquidityDelta: liquidityToRemove,
  sqrtPrice: poolState.sqrtPrice,
  minSqrtPrice: poolState.sqrtMinPrice,
  maxSqrtPrice: poolState.sqrtMaxPrice,
  collectFeeMode: poolState.collectFeeMode,
  tokenAAmount: poolState.tokenAAmount,
  tokenBAmount: poolState.tokenBAmount,
  liquidity: poolState.liquidity,
});

const { instructions } = await cpAmm.removeLiquidity({
  owner: wallet,
  pool: poolAddress,
  position: positionAddress,
  positionNftAccount: positionNftAccount,
  liquidityDelta: liquidityToRemove,
  tokenAAmountThreshold: 0n,
  tokenBAmountThreshold: 0n,
  tokenAMint: poolState.tokenAMint,
  tokenBMint: poolState.tokenBMint,
  tokenAVault: poolState.tokenAVault,
  tokenBVault: poolState.tokenBVault,
  tokenAProgram,
  tokenBProgram,
  vestings,
  currentPoint,
});
```

**Notes**

- You can only remove unlocked liquidity
- The SDK handles wrapping/unwrapping of SOL automatically
- Token accounts are created automatically if they don't exist
- Set appropriate thresholds to protect against slippage
- Removing all liquidity doesn't close the position
- A delegate with only the `RemoveLiquidityToOwner` permission has to set `receiver` to the position owner. SOL stays wrapped for a `receiver` other than `owner`

---

### removeAllLiquidity

Removes all available liquidity from a position.

**Function**

```typescript
async removeAllLiquidity(params: RemoveAllLiquidityParams): TxBuilder
```

**Parameters**

```typescript
interface RemoveAllLiquidityParams {
  owner: TransactionSigner; // The owner of the position
  pool: Address; // The pool address
  position: Address; // The position address
  positionNftAccount: Address; // The token account that holds the position NFT
  tokenAAmountThreshold: bigint; // Minimum acceptable token A amount (slippage protection)
  tokenBAmountThreshold: bigint; // Minimum acceptable token B amount (slippage protection)
  tokenAMint: Address; // The mint of token A
  tokenBMint: Address; // The mint of token B
  tokenAVault: Address; // The pool's token A vault
  tokenBVault: Address; // The pool's token B vault
  tokenAProgram: Address; // Token program for token A
  tokenBProgram: Address; // Token program for token B
  vestings: Array<{ account: Address; vestingState: VestingState }>; // Vesting accounts to refresh if position has vesting lock
  currentPoint: bigint; // Current timestamp or slot number for vesting calculations
  receiver?: Address; // Wallet that receives the tokens. Default is owner
}
```

**Returns**

`{ instructions }`. Signer: `owner`.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const positionState = await cpAmm.fetchPositionState(positionAddress);

const { instructions } = await cpAmm.removeAllLiquidity({
  owner: wallet,
  pool: poolAddress,
  position: positionAddress,
  positionNftAccount: positionNftAccount,
  tokenAAmountThreshold: 0n,
  tokenBAmountThreshold: 0n,
  tokenAMint: poolState.tokenAMint,
  tokenBMint: poolState.tokenBMint,
  tokenAVault: poolState.tokenAVault,
  tokenBVault: poolState.tokenBVault,
  tokenAProgram,
  tokenBProgram,
  vestings,
  currentPoint,
});
```

**Notes**

- This removes all unlocked liquidity in one transaction
- The position remains open after removing all liquidity
- You can't remove locked liquidity (use `refreshVesting` first if needed)
- The SDK handles wrapping/unwrapping of SOL automatically
- A delegate with only the `RemoveLiquidityToOwner` permission has to set `receiver` to the position owner. SOL stays wrapped for a `receiver` other than `owner`

---

### removeAllLiquidityAndClosePosition

Removes all liquidity from a position and closes it in a single transaction.

**Function**

```typescript
async removeAllLiquidityAndClosePosition(params: RemoveAllLiquidityAndClosePositionParams): TxBuilder
```

**Parameters**

```typescript
interface RemoveAllLiquidityAndClosePositionParams {
  owner: TransactionSigner; // The owner of the position
  position: Address; // The position address
  positionNftAccount: Address; // The position NFT account
  positionState: PositionState; // The current position state
  poolState: PoolState; // The current pool state
  tokenAAmountThreshold: bigint; // Minimum acceptable token A amount (slippage protection)
  tokenBAmountThreshold: bigint; // Minimum acceptable token B amount (slippage protection)
  currentPoint: bigint; // Current timestamp or slot number for vesting calculations
  vestings: Array<{ account: Address; vestingState: VestingState }>; // Vesting accounts
  isSkipReward?: boolean; // Skip transferring rewards when a reward vault is frozen (forfeits those rewards)
}
```

**Returns**

`{ instructions }`. Signer: `owner`.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const positionState = await cpAmm.fetchPositionState(positionAddress);

// Check if position is locked
if (cpAmm.isLockedPosition(positionState)) {
  console.error("Cannot close a locked position");
  return;
}

// Build transaction to remove all liquidity and close position
const { instructions } = await cpAmm.removeAllLiquidityAndClosePosition({
  owner: wallet,
  position: positionAddress,
  positionNftAccount: positionNftAccount,
  positionState: positionState,
  poolState: poolState,
  tokenAAmountThreshold: 0n,
  tokenBAmountThreshold: 0n,
  currentPoint,
  vestings,
});
```

**Notes**

- This combines multiple operations in a single transaction:
  1. Claims any accumulated fees
  2. Removes all liquidity
  3. Claims pending rewards from initialized reward slots
  4. Closes the position and returns the rent
- The position must be completely unlocked
- The function throws if the position is permanently locked or still vesting, or if `vestings` leaves out a vesting account of the position
- This is more gas-efficient than doing these operations separately
- If there are vesting schedules, they must be refreshed before closing the position

---

### mergePosition

Merges liquidity from one position into another in a single transaction.

**Function**

```typescript
async mergePosition(params: MergePositionParams): TxBuilder
```

**Parameters**

```typescript
interface MergePositionParams {
  owner: TransactionSigner; // The owner of both positions
  positionA: Address; // Target position to merge into
  positionB: Address; // Source position to merge from
  positionBState: PositionState; // State of the source position
  poolState: PoolState; // State of the pool
  positionANftAccount: Address; // The token account that holds the target position NFT
  positionBNftAccount: Address; // The token account that holds the source position NFT
  tokenAAmountAddLiquidityThreshold: bigint; // Maximum token A amount for add liquidity
  tokenBAmountAddLiquidityThreshold: bigint; // Maximum token B amount for add liquidity
  tokenAAmountRemoveLiquidityThreshold: bigint; // Minimum token A amount for remove liquidity
  tokenBAmountRemoveLiquidityThreshold: bigint; // Minimum token B amount for remove liquidity
  currentPoint: bigint; // Current timestamp or slot number for vesting calculations
  positionBVestings: Array<{ account: Address; vestingState: VestingState }>; // Vesting accounts for position B
  isSkipReward?: boolean; // Skip transferring rewards when a reward vault is frozen (forfeits those rewards)
  tokenAInfo?: { mint: Account<Mint>; currentEpoch: bigint }; // Token info for Token2022 transfer fee calculations
  tokenBInfo?: { mint: Account<Mint>; currentEpoch: bigint }; // Token info for Token2022 transfer fee calculations
}
```

**Returns**

`{ instructions }`. Signer: `owner`.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const positionAState = await cpAmm.fetchPositionState(positionAAddress); // Target position
const positionBState = await cpAmm.fetchPositionState(positionBAddress); // Source position to merge from

// Check if position is locked
if (cpAmm.isLockedPosition(positionBState)) {
  console.error("Cannot merge a locked position");
  return;
}

// Build transaction to merge positions
const { instructions } = await cpAmm.mergePosition({
  owner: wallet,
  positionA: positionAAddress,
  positionB: positionBAddress,
  positionBState: positionBState,
  poolState: poolState,
  positionANftAccount: positionANftAccount,
  positionBNftAccount: positionBNftAccount,
  tokenAAmountAddLiquidityThreshold: U64_MAX,
  tokenBAmountAddLiquidityThreshold: U64_MAX,
  tokenAAmountRemoveLiquidityThreshold: 0n,
  tokenBAmountRemoveLiquidityThreshold: 0n,
  currentPoint,
  positionBVestings,
});
```

**Notes**

- This function combines multiple operations:
  1. Claims any accumulated fees from the source position
  2. Removes all liquidity from the source position
  3. Claims pending rewards of the source position from initialized reward slots
  4. Closes the source position
  5. Adds the removed liquidity to the target position
- Both positions must be owned by the same wallet
- The source position must be completely unlocked. The function throws if it is permanently locked or still vesting, or if `positionBVestings` leaves out one of its vesting accounts
- This is more gas-efficient than performing these operations separately
- Set appropriate thresholds to protect against slippage for both add and remove operations

---

### lockPosition

Builds a transaction to lock a position with vesting schedule.

**Function**

```typescript
async lockPosition(params: LockPositionParams): TxBuilder
```

**Parameters**

```typescript
type LockPositionParams = {
  owner: TransactionSigner; // The owner of the position
  pool: Address; // The pool address
  payer: TransactionSigner; // The wallet paying for the transaction
  position: Address; // The position address
  positionNftAccount: Address; // The position NFT account
  cliffPoint: bigint | null; // The cliff point (slot or timestamp)
  periodFrequency: bigint; // How often liquidity unlocks
  cliffUnlockLiquidity: bigint; // Amount to unlock at cliff
  liquidityPerPeriod: bigint; // Amount to unlock per period
  numberOfPeriod: number; // Number of vesting periods
} & (
  | {
      vestingAccount: TransactionSigner; // The vesting account to create (required for when innerPosition is not provided or false)
      innerPosition?: false;
    }
  | {
      vestingAccount?: never;
      innerPosition: true; // Whether the position is an inner position (required to be true for when vestingAccount is not provided)
    }
);
```

**Returns**

`{ instructions }`. Signers: `owner` and, unless `innerPosition` is `true`, `payer` and `vestingAccount`.

**Example**

With vesting account:

```typescript
const vestingAccount = await generateKeyPairSigner();

const { instructions } = await cpAmm.lockPosition({
  owner: wallet,
  pool: poolAddress,
  payer: wallet,
  vestingAccount,
  position: positionAddress,
  positionNftAccount: positionNftAccount,
  cliffPoint: BigInt(Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60), // 7 days cliff (timestamp pool)
  periodFrequency: BigInt(24 * 60 * 60), // 1 day periods
  cliffUnlockLiquidity: 0n, // No initial unlock
  liquidityPerPeriod: positionState.unlockedLiquidity / 30n, // Unlock over 30 days
  numberOfPeriod: 30, // 30 periods
});
```

Without vesting account:

```typescript
const { instructions } = await cpAmm.lockPosition({
  owner: wallet,
  pool: poolAddress,
  payer: wallet,
  position: positionAddress,
  positionNftAccount: positionNftAccount,
  cliffPoint: BigInt(Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60), // 7 days cliff (timestamp pool)
  periodFrequency: BigInt(24 * 60 * 60), // 1 day periods
  cliffUnlockLiquidity: 0n, // No initial unlock
  liquidityPerPeriod: positionState.unlockedLiquidity / 30n, // Unlock over 30 days
  numberOfPeriod: 30, // 30 periods
  innerPosition: true,
});
```

**Notes**

- Locking positions is useful for creating various incentive mechanisms
- The vesting schedule controls how quickly liquidity unlocks over time
- Locked liquidity cannot be withdrawn until it becomes unlocked
- The vesting account is a new account that must be created, unless `innerPosition` is `true`
- The function only locks currently unlocked liquidity
- Throws `InvalidVestingInfoError` if `numberOfPeriod` is `0` and `cliffPoint` is `null`

---

### permanentLockPosition

Permanently locks a portion of liquidity in a position.

**Function**

```typescript
async permanentLockPosition(params: PermanentLockParams): TxBuilder
```

**Parameters**

```typescript
interface PermanentLockParams {
  owner: TransactionSigner; // The owner of the position
  position: Address; // The position address
  positionNftAccount: Address; // The position NFT account
  pool: Address; // The pool address
  unlockedLiquidity: bigint; // Amount of liquidity to permanently lock
}
```

**Returns**

`{ instructions }`. Signer: `owner`.

**Example**

```typescript
const positionState = await cpAmm.fetchPositionState(positionAddress);

// Permanently lock half of the unlocked liquidity
const liquidityToLock = positionState.unlockedLiquidity / 2n;

const { instructions } = await cpAmm.permanentLockPosition({
  owner: wallet,
  position: positionAddress,
  positionNftAccount: positionNftAccount,
  pool: poolAddress,
  unlockedLiquidity: liquidityToLock,
});
```

**Notes**

- Permanently locked liquidity can never be withdrawn
- This is useful for deep liquidity protocols or governance mechanisms
- Once liquidity is permanently locked, this action cannot be reversed
- The owner can still collect fees from permanently locked liquidity

---

### refreshVesting

Refreshes vesting status of a position to unlock available liquidity.

**Function**

```typescript
async refreshVesting(params: RefreshVestingParams): TxBuilder
```

**Parameters**

```typescript
interface RefreshVestingParams {
  owner: Address; // The owner of the position
  position: Address; // The position address
  positionNftAccount: Address; // The position NFT account
  pool: Address; // The pool address
  vestingAccounts: Address[]; // Array of vesting accounts to refresh
}
```

**Returns**

`{ instructions }`. No account signs.

**Example**

```typescript
// Get all vesting accounts for the position
const vestings = await cpAmm.getAllVestingsByPosition(positionAddress);

const { instructions } = await cpAmm.refreshVesting({
  owner: wallet.address,
  position: positionAddress,
  positionNftAccount: positionNftAccount,
  pool: poolAddress,
  vestingAccounts: vestings.map((v) => v.publicKey),
});
```

**Notes**

- Needed only before withdrawing liquidity that a vesting account has released but the position still counts as vested
- A position's inner vesting needs no refresh: removing, locking and splitting liquidity release it
- If all liquidity is unlocked, the vesting account is closed and its rent goes to the owner
- `removeLiquidity` and `removeAllLiquidity` add this instruction themselves when `vestings` is not empty

---

### claimPositionFee

Claims accumulated fees for a position.

**Function**

```typescript
async claimPositionFee(params: ClaimPositionFeeParams): TxBuilder
```

**Parameters**

```typescript
interface ClaimPositionFeeParams {
  owner: TransactionSigner; // The owner of the position
  pool: Address; // The pool address
  position: Address; // The position address
  positionNftAccount: Address; // The position NFT account
  tokenAVault: Address; // The pool's token A vault
  tokenBVault: Address; // The pool's token B vault
  tokenAMint: Address; // The mint of token A
  tokenBMint: Address; // The mint of token B
  tokenAProgram: Address; // Token program for token A
  tokenBProgram: Address; // Token program for token B
  receiver?: Address; // the wallet that will receive the fees (optional)
  feePayer?: TransactionSigner; // Specific fee payer for transaction. Default fee payer is position's owner
  tempWSolAccount?: TransactionSigner; // temporary wallet that unwraps SOL for the receiver. Without it, a receiver other than owner gets wrapped SOL
}
```

**Returns**

`{ instructions }`. Signers: `owner`, `feePayer` when it is passed, and `tempWSolAccount` when it is passed and a token is native SOL.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);

const { instructions } = await cpAmm.claimPositionFee({
  owner: wallet,
  pool: poolAddress,
  position: positionAddress,
  positionNftAccount: positionNftAccount,
  tokenAVault: poolState.tokenAVault,
  tokenBVault: poolState.tokenBVault,
  tokenAMint: poolState.tokenAMint,
  tokenBMint: poolState.tokenBMint,
  tokenAProgram,
  tokenBProgram,
});
```

**Notes**

- Fees are collected when trades occur in the pool
- The position owner or a delegate with a claim fee permission can claim fees
- Fees are earned in both token A and token B, or only in token B for `OnlyB` and `Compounding` pools, based on the amount of liquidity provided
- Fees accumulate over time and should be claimed periodically
- The SDK handles wrapping/unwrapping of SOL automatically
- A delegate with only the `ClaimPositionFeeToOwner` permission has to set `receiver` to the position owner and leave out `tempWSolAccount`

### claimPositionFee2

Claims accumulated fees for a position.

**Function**

```typescript
async claimPositionFee2(params: ClaimPositionFeeParams2): TxBuilder
```

**Parameters**

```typescript
interface ClaimPositionFeeParams2 {
  owner: TransactionSigner; // The owner of the position
  pool: Address; // The pool address
  position: Address; // The position address
  positionNftAccount: Address; // The position NFT account
  tokenAVault: Address; // The pool's token A vault
  tokenBVault: Address; // The pool's token B vault
  tokenAMint: Address; // The mint of token A
  tokenBMint: Address; // The mint of token B
  tokenAProgram: Address; // Token program for token A
  tokenBProgram: Address; // Token program for token B
  receiver: Address; //  The wallet that will receive the fees
  feePayer?: TransactionSigner; // Specific fee payer for transaction. Default fee payer is position's owner
}
```

**Returns**

`{ instructions }`. Signers: `owner`, and `feePayer` when it is passed.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);

const { instructions } = await cpAmm.claimPositionFee2({
  owner: wallet,
  pool: poolAddress,
  position: positionAddress,
  receiver: receiverAddress,
  positionNftAccount: positionNftAccount,
  tokenAVault: poolState.tokenAVault,
  tokenBVault: poolState.tokenBVault,
  tokenAMint: poolState.tokenAMint,
  tokenBMint: poolState.tokenBMint,
  tokenAProgram,
  tokenBProgram,
});
```

**Notes**

- Fees are collected when trades occur in the pool
- The position owner or a delegate with a claim fee permission can claim fees
- In a SOL pool, a delegate with only the `ClaimPositionFeeToOwner` permission has to use `claimPositionFee`
- Fees are sent to the receiver address. A SOL fee arrives as SOL through a temporary account, and the owner's own wrapped SOL stays where it is
- Fees are earned in both token A and token B, or only in token B for `OnlyB` and `Compounding` pools, based on the amount of liquidity provided
- The SDK handles wrapping/unwrapping of SOL automatically

---

### initializeReward

Initializes a reward for a pool.

**Function**

```typescript
async initializeReward(params: InitializeRewardParams): TxBuilder
```

**Parameters**

```typescript
interface InitializeRewardParams {
  rewardIndex: number; // 0: for the pool creator or operators, 1: for operators only
  rewardDuration: bigint; // Duration of the reward in seconds, from 1 day to 1 year
  pool: Address; // The pool address
  rewardMint: Address; // The reward mint address
  funder: Address; // The wallet allowed to fund the reward
  payer: TransactionSigner; // The payer address
  creator: TransactionSigner; // The creator address
  rewardMintProgram: Address; // The reward mint program address
}
```

**Returns**

`{ instructions }`. Signers: `creator`, `payer`.

**Example**

```typescript
const { instructions } = await cpAmm.initializeReward({
  rewardIndex: 0,
  rewardDuration: 604800n, // 7 days in seconds
  pool: poolAddress,
  rewardMint: rewardMintAddress,
  funder: wallet.address,
  payer: wallet,
  creator: wallet,
  rewardMintProgram: rewardMintProgramAddress,
});
```

**Notes**

- Only the pool creator or an operator with the `InitializeReward` permission can initialize a reward
- The funder is the account that will fund the reward
- The payer is the account that will pay for the initialize reward transaction
- The creator is the account that is the creator of the pool
- The reward mint program is the token program of the reward mint
- Pool creators can only initialize rewards for `rewardIndex` = 0. `rewardIndex` = 1 is a permissioned reward initialization for operators only.
- Token-2022 wrapped SOL (`NATIVE_MINT_2022`) is not supported as a reward mint. Use SPL wrapped SOL (`NATIVE_MINT`)
- The SDK passes the reward mint's access-registry token badge when one exists, else its legacy cp-amm token badge

---

### initializeAndFundReward

Initializes and funds a reward for a pool.

**Function**

```typescript
async initializeAndFundReward(params: InitializeAndFundReward): TxBuilder
```

**Parameters**

```typescript
interface InitializeAndFundReward {
  rewardIndex: number; // 0: for the pool creator or operators, 1: for operators only
  rewardDuration: bigint; // Duration of the reward
  pool: Address; // The pool address
  creator: TransactionSigner; // The creator address
  payer: TransactionSigner; // The payer address
  rewardMint: Address; // The reward mint address
  carryForward: boolean; // Whether to carry forward the reward
  amount: bigint; // The amount to fund
  rewardMintProgram: Address; // The reward mint program address
}
```

**Returns**

`{ instructions }`. Signers: `creator`, `payer`.

**Example**

```typescript
const { instructions } = await cpAmm.initializeAndFundReward({
  rewardIndex: 0,
  rewardDuration: 604800n, // 7 days in seconds
  pool: poolAddress,
  creator: wallet,
  payer: wallet,
  rewardMint: rewardMintAddress,
  carryForward: true,
  amount: 1000000000n,
  rewardMintProgram: rewardMintProgramAddress,
});
```

**Notes**

- Only the pool creator or an operator with the `InitializeReward` permission can initialize a reward
- The payer in this case is also the funder of the reward
- The payer is the account that will pay for the initialize reward transaction
- The reward mint program is the token program of the reward mint
- Pool creators can only initialize rewards for `rewardIndex` = 0. `rewardIndex` = 1 is a permissioned reward initialization for operators only.
- The carryForward parameter specifies whether to carry forward the reward
- With a SOL reward, the funder's wrapped SOL account is closed after, which also unwraps any wrapped SOL it already held
- Token-2022 wrapped SOL (`NATIVE_MINT_2022`) is not supported as a reward mint. Use SPL wrapped SOL (`NATIVE_MINT`)

---

### updateRewardDuration

Updates the duration of a reward.

**Function**

```typescript
async updateRewardDuration(params: UpdateRewardDurationParams): TxBuilder
```

**Parameters**

```typescript
interface UpdateRewardDurationParams {
  pool: Address; // The pool address
  signer: TransactionSigner; // The signer of the transaction
  rewardIndex: number; // Index of the reward to update
  newDuration: bigint; // New duration of the reward
}
```

**Returns**

`{ instructions }`. Signer: `signer`.

**Example**

```typescript
const { instructions } = await cpAmm.updateRewardDuration({
  pool: poolAddress,
  signer: wallet,
  rewardIndex: 0,
  newDuration: 604800n, // 7 days in seconds
});
```

**Notes**

- Only the pool creator or an operator can update the duration of a reward
- The new duration must differ from the current duration and the previous reward campaign must have ended
- The signer must be the pool creator or an operator, and only an operator can update `rewardIndex` = 1
- When the signer has an operator account, the SDK passes it, so an operator with the `UpdateRewardDuration` permission can update `rewardIndex` = 1

---

### updateRewardFunder

Updates the funder of a reward.

**Function**

```typescript
async updateRewardFunder(params: UpdateRewardFunderParams): TxBuilder
```

**Parameters**

```typescript
interface UpdateRewardFunderParams {
  pool: Address; // The pool address
  signer: TransactionSigner; // The signer of the transaction
  rewardIndex: number; // Index of the reward to update
  newFunder: Address; // The new funder of the reward
}
```

**Returns**

`{ instructions }`. Signer: `signer`.

**Example**

```typescript
const { instructions } = await cpAmm.updateRewardFunder({
  pool: poolAddress,
  signer: wallet,
  rewardIndex: 0,
  newFunder: newFunderAddress,
});
```

**Notes**

- Only the pool creator or an operator can update the funder of a reward
- The new funder must differ from the current funder
- The signer must be the pool creator or an operator, and only an operator can update `rewardIndex` = 1
- When the signer has an operator account, the SDK passes it, so an operator with the `UpdateRewardFunder` permission can update `rewardIndex` = 1

---

### fundReward

Funds a reward for a pool.

**Function**

```typescript
async fundReward(params: FundRewardParams): TxBuilder
```

**Parameters**

```typescript
interface FundRewardParams {
  funder: TransactionSigner; // The funder address
  rewardIndex: number; // Index of the reward to fund
  pool: Address; // The pool address
  carryForward: boolean; // Whether to carry forward the reward
  amount: bigint; // The amount to fund
  rewardMint: Address; // The reward token mint address
  rewardVault: Address; // The reward vault address
  rewardMintProgram: Address; // The reward mint's program id
}
```

**Returns**

`{ instructions }`. Signer: `funder`.

**Example**

```typescript
const { instructions } = await cpAmm.fundReward({
  funder: wallet,
  rewardIndex: 0,
  pool: poolAddress,
  carryForward: true,
  amount: 1000000000n,
  rewardMint: rewardMintAddress,
  rewardVault: rewardVaultAddress,
  rewardMintProgram: rewardMintProgramAddress,
});
```

**Notes**

- Only the reward's configured funder can fund rewards
- The rewardIndex parameter specifies which reward token to fund
- The carryForward parameter specifies whether to carry forward the reward
- The amount parameter specifies the amount to fund
- With a SOL reward, the funder's wrapped SOL account is closed after, which also unwraps any wrapped SOL it already held

---

### claimReward

Claims reward tokens from a position.

**Function**

```typescript
async claimReward(params: ClaimRewardParams): TxBuilder
```

**Parameters**

```typescript
interface ClaimRewardParams {
  user: TransactionSigner; // The user claiming rewards
  position: Address; // The position address
  poolState: PoolState; // The current pool state
  positionState: PositionState; // The current position state
  positionNftAccount: Address; // The position NFT account
  rewardIndex: number; // Index of the reward to claim
  isSkipReward: boolean; // Forfeit the pending reward when the reward vault is frozen
  feePayer?: TransactionSigner; // Specific fee payer for transaction. Default fee payer is user
  receiver?: Address; // Wallet that receives the reward. Default is user
}
```

**Returns**

`{ instructions }`. Signers: `user`, and `feePayer` when it is passed.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const positionState = await cpAmm.fetchPositionState(positionAddress);

// Claim reward at index 0
const { instructions } = await cpAmm.claimReward({
  user: wallet,
  position: positionAddress,
  poolState: poolState,
  positionState: positionState,
  positionNftAccount: positionNftAccount,
  rewardIndex: 0,
  isSkipReward: false,
  feePayer: wallet,
});
```

**Notes**

- Pools can have multiple reward tokens configured
- The rewardIndex parameter specifies which reward token to claim
- Rewards accrue based on the amount of liquidity provided and duration
- The position owner or a delegate with a claim reward permission can claim rewards
- A delegate with only the `ClaimRewardToOwner` permission has to set `receiver` to the position owner. SOL stays wrapped for a `receiver` other than `user`
- The SDK handles wrapping/unwrapping of SOL automatically

---

### withdrawIneligibleReward

Withdraws ineligible reward tokens from a pool.

**Function**

```typescript
async withdrawIneligibleReward(params: WithdrawIneligibleRewardParams): TxBuilder
```

**Parameters**

```typescript
interface WithdrawIneligibleRewardParams {
  rewardIndex: number; // Index of the reward to withdraw
  pool: Address; // The pool address
  funder: TransactionSigner; // The funder address to withdraw to
}
```

**Returns**

`{ instructions }`. Signer: `funder`.

**Example**

```typescript
const { instructions } = await cpAmm.withdrawIneligibleReward({
  rewardIndex: 0,
  pool: poolAddress,
  funder: wallet,
});
```

**Notes**

- Only the reward's configured funder can withdraw ineligible rewards, after the reward duration has ended
- The rewardIndex parameter specifies which reward token to withdraw
- The funder parameter specifies the address to withdraw to

---

### withdrawDeadLiquidityReward

Withdraws the reward share attributable to a compounding pool's permanent dead liquidity. Compounding pools always retain a fixed `DEAD_LIQUIDITY` amount that can never be removed, so the rewards that accrue to that share are returned to the funder via this endpoint.

**Function**

```typescript
async withdrawDeadLiquidityReward(params: WithdrawDeadLiquidityRewardParams): TxBuilder
```

**Parameters**

```typescript
interface WithdrawDeadLiquidityRewardParams {
  rewardIndex: number; // Index of the reward to withdraw
  pool: Address; // The pool address
  funder: TransactionSigner; // The funder address to withdraw to
}
```

**Returns**

`{ instructions }`. Signer: `funder`.

**Example**

```typescript
const { instructions } = await cpAmm.withdrawDeadLiquidityReward({
  rewardIndex: 0,
  pool: poolAddress,
  funder: wallet,
});
```

**Notes**

- Only valid for pools created with `CollectFeeMode.Compounding`; calling it on other pools fails with `InvalidCollectFeeMode`.
- The `funder` must be the reward's configured funder, and receives the recovered tokens.
- Can be called mid-campaign or after the campaign ends; it advances the reward's `deadLiquidityRewardCheckpoint` so the same accrued amount is not withdrawn twice.
- The SDK fetches the pool state internally to resolve the reward vault, mint and token program.

---

### closePosition

Closes a position with no liquidity.

**Function**

```typescript
async closePosition(params: ClosePositionParams): TxBuilder
```

**Parameters**

```typescript
interface ClosePositionParams {
  owner: TransactionSigner; // The owner of the position
  pool: Address; // The pool address
  position: Address; // The position address
  positionNftMint: Address; // The position NFT mint
  positionNftAccount: Address; // The position NFT account
}
```

**Returns**

`{ instructions }`. Signer: `owner`.

**Example**

```typescript
const positionState = await cpAmm.fetchPositionState(positionAddress);

// Check if position has no liquidity
if (
  positionState.unlockedLiquidity !== 0n ||
  positionState.vestedLiquidity !== 0n ||
  positionState.permanentLockedLiquidity !== 0n
) {
  console.error("Position still has liquidity");
  return;
}

const { instructions } = await cpAmm.closePosition({
  owner: wallet,
  pool: positionState.pool,
  position: positionAddress,
  positionNftMint: positionState.nftMint,
  positionNftAccount: positionNftAccount,
});
```

**Notes**

- Position must have zero liquidity and no unclaimed fees or rewards before closing
- Use `removeAllLiquidity` first if the position still has liquidity
- Closing a position returns the rent to the owner
- This function also burns the position NFT and closes its mint and token account
- For a full cleanup, use `removeAllLiquidityAndClosePosition` instead

---

### splitPosition

Splits a position into two positions.

**Function**

```typescript
async splitPosition(params: SplitPositionParams): TxBuilder
```

**Parameters**

```typescript
interface SplitPositionParams {
  firstPositionOwner: TransactionSigner; // The owner of the first position
  secondPositionOwner: TransactionSigner; // The owner of the second position
  pool: Address; // The pool address
  firstPosition: Address; // The first position address
  firstPositionNftAccount: Address; // The first position NFT account
  secondPosition: Address; // The second position address
  secondPositionNftAccount: Address; // The second position NFT account
  unlockedLiquidityPercentage: number; // The percentage of unlocked liquidity to split
  permanentLockedLiquidityPercentage: number; // The percentage of permanent locked liquidity to split
  feeAPercentage: number; // The percentage of fee A to split
  feeBPercentage: number; // The percentage of fee B to split
  reward0Percentage: number; // The percentage of reward 0 to split
  reward1Percentage: number; // The percentage of reward 1 to split
  innerVestingLiquidityPercentage: number; // The percentage of inner vesting liquidity to split
}
```

**Returns**

`{ instructions }`. Signers: `firstPositionOwner`, `secondPositionOwner`.

**Example**

```typescript
const firstPosition = await client.getUserPositionByPool(
  poolAddress,
  firstUser.address,
);

const secondPositionKP = await generateKeyPairSigner();

const { instructions: createSecondPositionInstructions } =
  await client.createPosition({
    owner: secondUser.address,
    payer: secondUser,
    pool: poolAddress,
    positionNft: secondPositionKP,
  });

await send(createSecondPositionInstructions, secondUser);
console.log("Second position created");

const secondPosition = await client.getUserPositionByPool(
  poolAddress,
  secondUser.address,
);

const { instructions } = await client.splitPosition({
  firstPositionOwner: firstUser,
  secondPositionOwner: secondUser,
  pool: poolAddress,
  firstPosition: firstPosition[0].position,
  firstPositionNftAccount: firstPosition[0].positionNftAccount,
  secondPosition: secondPosition[0].position,
  secondPositionNftAccount: secondPosition[0].positionNftAccount,
  unlockedLiquidityPercentage: 50,
  permanentLockedLiquidityPercentage: 0,
  feeAPercentage: 50,
  feeBPercentage: 50,
  reward0Percentage: 50,
  reward1Percentage: 50,
  innerVestingLiquidityPercentage: 50,
});
```

**Notes**

- The first position must already exist for that pool
- The second position can be a new empty position for that same pool

---

### splitPosition2

Splits a position into two positions via numerator.

**Function**

```typescript
async splitPosition2(params: SplitPosition2Params): TxBuilder
```

**Parameters**

```typescript
interface SplitPosition2Params {
  firstPositionOwner: TransactionSigner; // The owner of the first position
  secondPositionOwner: TransactionSigner; // The owner of the second position
  pool: Address; // The pool address
  firstPosition: Address; // The first position address
  firstPositionNftAccount: Address; // The first position NFT account
  secondPosition: Address; // The second position address
  secondPositionNftAccount: Address; // The second position NFT account
  numerator: number; // The share to move to the second position, out of SPLIT_POSITION_DENOMINATOR (1,000,000,000)
}
```

**Returns**

`{ instructions }`. Signers: `firstPositionOwner`, `secondPositionOwner`.

**Example**

```typescript
const firstPosition = await client.getUserPositionByPool(
  poolAddress,
  firstUser.address,
);

const secondPositionKP = await generateKeyPairSigner();

const { instructions: createSecondPositionInstructions } =
  await client.createPosition({
    owner: secondUser.address,
    payer: secondUser,
    pool: poolAddress,
    positionNft: secondPositionKP,
  });

await send(createSecondPositionInstructions, secondUser);
console.log("Second position created");

const secondPosition = await client.getUserPositionByPool(
  poolAddress,
  secondUser.address,
);

const { instructions } = await client.splitPosition2({
  firstPositionOwner: firstUser,
  secondPositionOwner: secondUser,
  pool: poolAddress,
  firstPosition: firstPosition[0].position,
  firstPositionNftAccount: firstPosition[0].positionNftAccount,
  secondPosition: secondPosition[0].position,
  secondPositionNftAccount: secondPosition[0].positionNftAccount,
  numerator: SPLIT_POSITION_DENOMINATOR / 2,
});
```

**Notes**

- The first position must already exist for that pool
- The second position can be a new empty position for that same pool

---

## State Functions

### fetchConfigState

Fetches the Config state of the program.

**Function**

```typescript
async fetchConfigState(config: Address): Promise<ConfigState>
```

**Parameters**

- `config`: Public key of the config account.

**Returns**

Parsed ConfigState.

**Example**

```typescript
const configState = await cpAmm.fetchConfigState(configAddress);
console.log(configState);
```

**Notes**

- Throws an error if the config account does not exist
- `configState.permission` is a bitmask. The only flag is `ConfigPermission.CreatePoolWithoutMintValidation` (bit 0). Check it with `isConfigPermissionAllow(configState.permission, ConfigPermission.CreatePoolWithoutMintValidation)`

---

### fetchPoolState

Fetches the Pool state.

**Function**

```typescript
async fetchPoolState(pool: Address): Promise<PoolState>
```

**Parameters**

- `pool`: Public key of the pool.

**Returns**

Parsed PoolState.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
console.log(`Current sqrt price (Q64): ${poolState.sqrtPrice.toString()}`);
console.log(`Liquidity: ${poolState.liquidity.toString()}`);
```

**Notes**

- Throws an error if the pool account does not exist
- Contains all essential information about the pool including prices, liquidity, and fees

---

### fetchPoolStatesByTokenAMint

Fetches all Pool states by tokenAMint.

**Function**

```typescript
async fetchPoolStatesByTokenAMint(tokenAMint: Address): Promise<Array<{ publicKey: Address; account: PoolState }>>
```

**Parameters**

- `tokenAMint`: Public key of the tokenA mint.

**Returns**

Array of matched pool accounts and their state.

**Example**

```typescript
const poolStates = await cpAmm.fetchPoolStatesByTokenAMint(tokenAMint);
console.log(`Found ${poolStates.length} pools`);
poolStates.forEach((pool, i) => {
  console.log(`Pool ${i}: ${pool.publicKey}`);
  console.log(
    `- Pool State: ${JSON.stringify(pool.account, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`,
  );
});
```

**Notes**

- Returns an empty array if no pools are found for the given tokenAMint
- Contains all essential information about the pool including pool address, prices, liquidity, and fees

---

### fetchPoolStatesByTokenBMint

Fetches all Pool states by tokenBMint.

**Function**

```typescript
async fetchPoolStatesByTokenBMint(tokenBMint: Address): Promise<Array<{ publicKey: Address; account: PoolState }>>
```

**Parameters**

- `tokenBMint`: Public key of the tokenB mint.

**Returns**

Array of matched pool accounts and their state.

**Example**

```typescript
const poolStates = await cpAmm.fetchPoolStatesByTokenBMint(tokenBMint);
console.log(`Found ${poolStates.length} pools`);
```

**Notes**

- Returns an empty array if no pools are found for the given tokenBMint
- Contains all essential information about the pool including pool address, prices, liquidity, and fees

---

### fetchPoolStatesByTokenMint

Fetches all Pool states that contain the given mint on either side of the pair (tokenAMint or tokenBMint).

**Function**

```typescript
async fetchPoolStatesByTokenMint(tokenMint: Address): Promise<Array<{ publicKey: Address; account: PoolState }>>
```

**Parameters**

- `tokenMint`: Public key of the token mint.

**Returns**

Array of matched pool accounts and their state, deduplicated across both sides.

**Example**

```typescript
const poolStates = await cpAmm.fetchPoolStatesByTokenMint(tokenMint);
console.log(`Found ${poolStates.length} pools containing the mint`);
```

**Notes**

- Runs two `getProgramAccounts` scans (one per pool side) in parallel
- Returns an empty array if no pools contain the given mint

---

### fetchPoolFees

Fetches and decodes the pool fee configuration for a given pool. Automatically determines the base fee mode and returns the decoded fee parameters.

**Function**

```typescript
async fetchPoolFees(pool: Address): Promise<DecodedPoolFees | null>
```

**Parameters**

- `pool`: Public key of the pool.

**Returns**

Decoded pool fees (`PodAlignedFeeTimeScheduler`, `PodAlignedFeeRateLimiter`, or `PodAlignedFeeMarketCapScheduler`) depending on the base fee mode, or throws if the pool is not found.

**Example**

```typescript
const decodedFees = await cpAmm.fetchPoolFees(poolAddress);
console.log(
  `Decoded fees: ${JSON.stringify(decodedFees, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`,
);
```

**Notes**

- Throws an error if the pool account does not exist
- Automatically determines the correct decoder based on `baseFeeMode`

---

### fetchPositionState

Fetches the Position state.

**Function**

```typescript
async fetchPositionState(position: Address): Promise<PositionState>
```

**Parameters**

- `position`: Public key of the position.

**Returns**

Parsed PositionState.

**Example**

```typescript
const positionState = await cpAmm.fetchPositionState(positionAddress);
console.log(
  `Unlocked Liquidity: ${positionState.unlockedLiquidity.toString()}`,
);
console.log(`Vested Liquidity: ${positionState.vestedLiquidity.toString()}`);
console.log(
  `Permanent Locked Liquidity: ${positionState.permanentLockedLiquidity.toString()}`,
);
```

**Notes**

- Throws an error if the position account does not exist
- Contains information about liquidity amounts, fee collection, and rewards

---

### getMultipleConfigs

Fetches multiple Config states in batches of 100 accounts per RPC call.

**Function**

```typescript
async getMultipleConfigs(configs: Address[]): Promise<ConfigState[]>
```

**Parameters**

- `configs`: Array of public keys of config accounts.

**Returns**

Array of parsed ConfigState.

**Example**

```typescript
const configStates = await cpAmm.getMultipleConfigs([
  configAddress1,
  configAddress2,
]);
configStates.forEach((config, i) => {
  console.log(`Config ${i}: activation type = ${config.activationType}`);
});
```

**Notes**

- Throws an error if any config account does not exist
- More efficient than calling `fetchConfigState` multiple times

---

### getMultiplePools

Fetches multiple Pool states in batches of 100 accounts per RPC call.

**Function**

```typescript
async getMultiplePools(pools: Address[]): Promise<PoolState[]>
```

**Parameters**

- `pools`: Array of public keys of pool accounts.

**Returns**

Array of parsed PoolState.

**Example**

```typescript
const poolStates = await cpAmm.getMultiplePools([poolAddress1, poolAddress2]);
poolStates.forEach((pool, i) => {
  console.log(`Pool ${i}: liquidity = ${pool.liquidity.toString()}`);
});
```

**Notes**

- Throws an error if any pool account does not exist
- More efficient than calling `fetchPoolState` multiple times

---

### getMultiplePositions

Fetches multiple Position states in batches of 100 accounts per RPC call.

**Function**

```typescript
async getMultiplePositions(positions: Address[]): Promise<PositionState[]>
```

**Parameters**

- `positions`: Array of public keys of position accounts.

**Returns**

Array of parsed PositionState.

**Example**

```typescript
const positionStates = await cpAmm.getMultiplePositions([
  positionAddress1,
  positionAddress2,
]);
positionStates.forEach((pos, i) => {
  console.log(
    `Position ${i}: unlocked liquidity = ${pos.unlockedLiquidity.toString()}`,
  );
});
```

**Notes**

- Throws an error if any position account does not exist
- More efficient than calling `fetchPositionState` multiple times

---

### getAllConfigs

Retrieves all config accounts.

**Function**

```typescript
async getAllConfigs(): Promise<Array<{ publicKey: Address; account: ConfigState }>>
```

**Returns**

Array of config public keys and their states.

**Example**

```typescript
const configs = await cpAmm.getAllConfigs();
console.log(`Found ${configs.length} configs`);
configs.forEach((config, i) => {
  console.log(`Config ${i}: ${config.publicKey}`);
});
```

---

### getStaticConfigs

Retrieves static config public keys where:

- `configType === 0` (static)
- `vaultConfigKey === 11111111111111111111111111111111`
- `poolCreatorAuthority === 11111111111111111111111111111111`

**Function**

```typescript
async getStaticConfigs(): Promise<Array<{ publicKey: Address; account: ConfigState }>>
```

**Returns**

Array of objects containing static config public keys and their states.

**Example**

```typescript
const staticConfigs = await cpAmm.getStaticConfigs();
console.log(`Found ${staticConfigs.length} static configs`);
staticConfigs.forEach((config, i) => {
  console.log(`Static config ${i}: ${config.publicKey}`);
  console.log(
    `- Config key state: ${JSON.stringify(config.account, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`,
  );
});
```

---

### getAllPools

Retrieves all pool accounts.

**Function**

```typescript
async getAllPools(): Promise<Array<{ publicKey: Address; account: PoolState }>>
```

**Returns**

Array of pool public keys and their states.

**Example**

```typescript
const pools = await cpAmm.getAllPools();
console.log(`Found ${pools.length} pools`);
pools.forEach((pool, i) => {
  console.log(`Pool ${i}: ${pool.publicKey}`);
  console.log(`- Token A: ${pool.account.tokenAMint}`);
  console.log(`- Token B: ${pool.account.tokenBMint}`);
});
```

---

### getAllPositions

Retrieves all position accounts.

**Function**

```typescript
async getAllPositions(): Promise<Array<{ publicKey: Address; account: PositionState }>>
```

**Returns**

Array of position public keys and their states.

**Example**

```typescript
const positions = await cpAmm.getAllPositions();
console.log(`Found ${positions.length} positions`);
```

---

### getAllPositionsByPool

Gets all positions for a specific pool.

**Function**

```typescript
async getAllPositionsByPool(pool: Address): Promise<Array<{ publicKey: Address; account: PositionState }>>
```

**Parameters**

- `pool`: Public key of the pool.

**Returns**

List of positions for the pool.

**Example**

```typescript
const poolPositions = await cpAmm.getAllPositionsByPool(poolAddress);
console.log(`Pool has ${poolPositions.length} positions`);
```

---

### getUserPositionByPool

Gets all positions of a user for a specific pool.

**Function**

```typescript
async getUserPositionByPool(pool: Address, user: Address): Promise<Array<{ positionNftAccount: Address; position: Address; positionState: PositionState }>>
```

**Parameters**

- `pool`: Public key of the pool.
- `user`: Public key of the user.

**Returns**

List of user positions for the pool.

**Example**

```typescript
const userPoolPositions = await cpAmm.getUserPositionByPool(
  poolAddress,
  wallet.address,
);
console.log(`User has ${userPoolPositions.length} positions in this pool`);
```

---

### getPositionsByUser

Gets all positions of a user across all pools.

**Function**

```typescript
async getPositionsByUser(user: Address): Promise<Array<{ positionNftAccount: Address; position: Address; positionState: PositionState }>>
```

**Parameters**

- `user`: Public key of the user.

**Returns**

Array of user positions already sorted by liquidity.

**Example**

```typescript
const userPositions = await cpAmm.getPositionsByUser(wallet.address);
console.log(`User has ${userPositions.length} total positions`);
```

**Notes**

- Positions are sorted by total liquidity in descending order
- Returns position NFT accounts, position addresses, and full position states

---

### getPositionsByUserAndTokenMint

Gets all positions of a user in pools that contain the given token mint on either side of the pair. Resolves the user's positions first and then filters by their pools' mints, so it never scans the program's pool accounts.

**Function**

```typescript
async getPositionsByUserAndTokenMint(user: Address, tokenMint: Address): Promise<Array<{ positionNftAccount: Address; position: Address; positionState: PositionState; pool: Address; poolState: PoolState }>>
```

**Parameters**

- `user`: Public key of the user.
- `tokenMint`: Public key of the token mint.

**Returns**

Array of user positions (sorted by total liquidity, descending) with the pool address and pool state attached.

**Example**

```typescript
const positions = await cpAmm.getPositionsByUserAndTokenMint(user, tokenMint);
positions.forEach(({ position, pool, poolState }) => {
  console.log(`Position ${position} in pool ${pool}`);
  console.log(`- Pair: ${poolState.tokenAMint} / ${poolState.tokenBMint}`);
});
```

**Notes**

- Returns an empty array if the user has no positions in pools containing the mint
- Preserves the liquidity-descending order of `getPositionsByUser`
- Cheaper than pool-side scans: only the user's token accounts and their positions' pools are fetched

---

### getDelegatePositionByPool

Gets positions in a pool where the wallet is the delegate on the position NFT.

**Function**

```typescript
async getDelegatePositionByPool(pool: Address, delegate: Address): Promise<Array<{ positionNftAccount: Address; position: Address; positionState: PositionState }>>
```

**Parameters**

- `pool`: Public key of the pool.
- `delegate`: Public key of the delegate.

**Returns**

List of delegated positions for the pool.

**Example**

```typescript
const delegatedPositions = await cpAmm.getDelegatePositionByPool(
  poolAddress,
  delegateAddress,
);
console.log(`Delegate has ${delegatedPositions.length} positions in this pool`);
```

**Notes**

- The RPC has to support `getTokenAccountsByDelegate`

---

### getPositionsByDelegate

Gets all positions where the wallet is the delegate on the position NFT.

**Function**

```typescript
async getPositionsByDelegate(delegate: Address): Promise<Array<{ positionNftAccount: Address; position: Address; positionState: PositionState }>>
```

**Parameters**

- `delegate`: Public key of the delegate.

**Returns**

Array of delegated positions already sorted by liquidity.

**Example**

```typescript
const positions = await cpAmm.getPositionsByDelegate(delegateAddress);
console.log(`Delegate has ${positions.length} total positions`);
```

**Notes**

- The RPC has to support `getTokenAccountsByDelegate`

---

### getPositionsByDelegateAndTokenMint

Gets delegated positions in pools that contain the given token mint on either side of the pair.

**Function**

```typescript
async getPositionsByDelegateAndTokenMint(delegate: Address, tokenMint: Address): Promise<Array<{ positionNftAccount: Address; position: Address; positionState: PositionState; pool: Address; poolState: PoolState }>>
```

**Parameters**

- `delegate`: Public key of the delegate.
- `tokenMint`: Public key of the token mint.

**Returns**

Array of delegated positions (sorted by liquidity, descending) with their pool and state.

**Example**

```typescript
const positions = await cpAmm.getPositionsByDelegateAndTokenMint(
  delegateAddress,
  tokenMint,
);
```

**Notes**

- The RPC has to support `getTokenAccountsByDelegate`

---

### getAllVestingsByPosition

Retrieves all vesting accounts associated with a position.

**Function**

```typescript
async getAllVestingsByPosition(position: Address): Promise<Array<{ publicKey: Address; account: VestingState }>>
```

**Parameters**

- `position`: Public key of the position.

**Returns**

Array of vesting account public keys and their states.

**Example**

```typescript
const vestings = await cpAmm.getAllVestingsByPosition(positionAddress);
console.log(`Position has ${vestings.length} vesting accounts`);
```

---

### isLockedPosition

Checks if a position has any locked liquidity.

**Function**

```typescript
isLockedPosition(position: PositionState): boolean
```

**Parameters**

- `position`: The position state.

**Returns**

Boolean indicating whether the position has locked liquidity.

**Example**

```typescript
const positionState = await cpAmm.fetchPositionState(positionAddress);
if (cpAmm.isLockedPosition(positionState)) {
  console.log("Position has locked liquidity");
} else {
  console.log("Position has no locked liquidity");
}
```

---

### isPermanentLockedPosition

Checks if a position is permanently locked.

**Function**

```typescript
isPermanentLockedPosition(positionState: PositionState): boolean
```

**Parameters**

- `positionState`: The position state.

**Returns**

Boolean indicating whether the position has permanent locked liquidity.

**Example**

```typescript
const positionState = await cpAmm.fetchPositionState(positionAddress);
if (cpAmm.isPermanentLockedPosition(positionState)) {
  console.log("Position is permanently locked");
} else {
  console.log("Position is not permanently locked");
}
```

---

### canUnlockPosition

Checks if a position can be unlocked based on its locking state and vesting schedules. Useful to determine eligibility before calling `removeAllLiquidity` or `closePosition`.

**Function**

```typescript
canUnlockPosition(
  positionState: PositionState,
  vestings: Array<{ account: Address; vestingState: VestingState }>,
  currentPoint: bigint,
): { canUnlock: boolean; reason?: string }
```

**Parameters**

- `positionState`: The current state of the position.
- `vestings`: Array of vesting accounts and their states (from `getAllVestingsByPosition`).
- `currentPoint`: Current timestamp or slot number (depending on pool activation type).

**Returns**

An object containing:

- `canUnlock`: Whether the position can be unlocked.
- `reason` (optional): Reason why the position cannot be unlocked.

**Example**

```typescript
const positionState = await cpAmm.fetchPositionState(positionAddress);
const vestings = await cpAmm.getAllVestingsByPosition(positionAddress);
const { activationType } = await cpAmm.fetchPoolState(positionState.pool);
const currentPoint = await getCurrentPoint(rpc, activationType);

const { canUnlock, reason } = cpAmm.canUnlockPosition(
  positionState,
  vestings.map((v) => ({ account: v.publicKey, vestingState: v.account })),
  currentPoint,
);

if (canUnlock) {
  console.log("Position can be unlocked");
} else {
  console.log(`Cannot unlock: ${reason}`);
}
```

**Notes**

- Returns `{ canUnlock: false, reason: "Position is permanently locked" }` if the position has permanently locked liquidity
- Returns `{ canUnlock: false, reason: "Position has incomplete vesting schedule" }` if the position is still vesting, or if `vestings` leaves out one of its vesting accounts
- Returns `{ canUnlock: true }` otherwise

---

### isPoolExist

Checks if a pool exists.

**Function**

```typescript
async isPoolExist(pool: Address): Promise<boolean>
```

**Parameters**

- `pool`: Public key of the pool.

**Returns**

Boolean indicating whether the pool exists.

**Example**

```typescript
const exists = await cpAmm.isPoolExist(poolAddress);
if (exists) {
  console.log("Pool exists");
} else {
  console.log("Pool does not exist");
}
```

---

## Helper Functions

### preparePoolCreationParams

Prepares parameters required for pool creation, including initial sqrt price and liquidity.

**Function**

```typescript
preparePoolCreationParams(params: PreparePoolCreationParams): PreparedPoolCreation
```

**Parameters**

```typescript
interface PreparePoolCreationParams {
  tokenAAmount: bigint; // Initial amount of token A to deposit
  tokenBAmount: bigint; // Initial amount of token B to deposit
  minSqrtPrice: bigint; // Minimum sqrt price
  maxSqrtPrice: bigint; // Maximum sqrt price
  tokenAInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  }; // Token info for Token2022 transfer fee calculations
  tokenBInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  }; // Token info for Token2022 transfer fee calculations
  collectFeeMode: CollectFeeMode; // How fees are collected (BothToken, OnlyB, or Compounding)
}
```

**Returns**

An object containing:

- `initSqrtPrice`: The initial sqrt price in Q64 format
- `liquidityDelta`: The initial liquidity in Q64 format

**Example**

```typescript
const { initSqrtPrice, liquidityDelta } = cpAmm.preparePoolCreationParams({
  tokenAAmount: 1_000_000_000n, // 1,000 USDC with 6 decimals
  tokenBAmount: 5_000_000_000n, // 5 SOL with 9 decimals
  minSqrtPrice: MIN_SQRT_PRICE,
  maxSqrtPrice: MAX_SQRT_PRICE,
  collectFeeMode: CollectFeeMode.BothToken,
});

console.log(`Initial sqrt price: ${initSqrtPrice.toString()}`);
console.log(`Initial liquidity: ${liquidityDelta.toString()}`);
```

**Notes**

- This function calculates the correct initial price and liquidity based on the token amounts
- Both token amounts must be greater than zero
- For `CollectFeeMode.Compounding` there is no price range: `initSqrtPrice` is the square root of `tokenBAmount / tokenAAmount`, whatever `minSqrtPrice` and `maxSqrtPrice` are
- The function handles Token2022 transfer fees if token info is provided

---

### preparePoolCreationSingleSide

Calculates liquidity delta for single-sided pool creation where only token A is provided. Only supports initialization where the initial price equals the minimum sqrt price.

**Function**

```typescript
preparePoolCreationSingleSide(params: PreparePoolCreationSingleSide): bigint
```

**Parameters**

```typescript
interface PreparePoolCreationSingleSide {
  tokenAAmount: bigint; // Amount of token A to deposit
  minSqrtPrice: bigint; // Minimum sqrt price
  maxSqrtPrice: bigint; // Maximum sqrt price
  initSqrtPrice: bigint; // Initial sqrt price (must equal minSqrtPrice)
  tokenAInfo?: {
    mint: Account<Mint>;
    currentEpoch: bigint;
  }; // Token info for Token2022 transfer fee calculations
  collectFeeMode: CollectFeeMode; // How fees are collected (BothToken, OnlyB, or Compounding)
}
```

**Returns**

A bigint representing the liquidity delta.

**Example**

```typescript
const initSqrtPrice = getSqrtPriceFromPrice(
  "100",
  tokenADecimal,
  tokenBDecimal,
);
const liquidityDelta = cpAmm.preparePoolCreationSingleSide({
  tokenAAmount: 10_000_000_000n,
  minSqrtPrice: initSqrtPrice,
  maxSqrtPrice: MAX_SQRT_PRICE,
  initSqrtPrice,
  collectFeeMode: CollectFeeMode.BothToken,
});

console.log(`Liquidity delta: ${liquidityDelta.toString()}`);
```

**Notes**

- Only supports single-sided deposits where `initSqrtPrice` equals `minSqrtPrice`
- Throws an error if `initSqrtPrice` does not equal `minSqrtPrice`
- Handles Token2022 transfer fees if token info is provided
- Throws `InvalidCollectFeeModeError` for `CollectFeeMode.Compounding`, because such a pool always takes both tokens

---

### isVestingComplete

Checks if a vesting schedule is ready for full release.

**Function**

```typescript
function isVestingComplete(
  vestingData: VestingState,
  currentPoint: bigint,
): boolean;
```

**Parameters**

- `vestingData`: The vesting account state data
- `currentPoint`: Current timestamp or slot number

**Returns**

Boolean indicating whether the vesting schedule is complete and all liquidity can be released.

**Example**

```typescript
const vestings = await cpAmm.getAllVestingsByPosition(positionAddress);
if (vestings.length > 0) {
  const isComplete = isVestingComplete(vestings[0].account, BigInt(Math.floor(Date.now() / 1000))); // timestamp pool
  if (isComplete) {
    console.log("Vesting schedule is complete, all liquidity can be released");
  } else {
    console.log("Vesting schedule is still active");
  }
}
```

**Notes**

- This function checks if the current point (timestamp or slot) has passed the end of the vesting schedule
- The end point is calculated as: cliffPoint + (periodFrequency \* numberOfPeriods)
- Returns true if currentPoint >= endPoint, false otherwise
- Useful to determine if a position can be fully unlocked

---

### getTotalLockedLiquidity

Gets the total amount of liquidity in the vesting schedule.

**Function**

```typescript
function getTotalLockedLiquidity(vestingData: VestingState): bigint;
```

**Parameters**

- `vestingData`: The vesting account state data

**Returns**

The total locked liquidity amount as a bigint.

**Example**

```typescript
const vestings = await cpAmm.getAllVestingsByPosition(positionAddress);
if (vestings.length > 0) {
  const totalLocked = getTotalLockedLiquidity(vestings[0].account);
  console.log(`Total locked liquidity: ${totalLocked.toString()}`);
}
```

**Notes**

- Calculates the sum of cliff unlock liquidity and periodic unlock liquidity
- Formula: cliffUnlockLiquidity + (liquidityPerPeriod \* numberOfPeriod)
- This is the total amount of liquidity that was initially locked in the vesting schedule
- Does not account for already released liquidity

---

### getAvailableVestingLiquidity

Calculates the available liquidity to withdraw based on vesting schedule.

**Function**

```typescript
function getAvailableVestingLiquidity(
  vestingData: Pick<VestingState, "innerVesting">,
  currentPoint: bigint,
): bigint;
```

**Parameters**

- `vestingData`: The vesting account state, or the position state for its inner vesting
- `currentPoint`: Current timestamp or slot number

**Returns**

The amount of liquidity available to withdraw as a bigint.

**Example**

```typescript
const vestings = await cpAmm.getAllVestingsByPosition(positionAddress);
if (vestings.length > 0) {
  const availableLiquidity = getAvailableVestingLiquidity(
    vestings[0].account,
    BigInt(Math.floor(Date.now() / 1000)), // timestamp pool
  );
  console.log(
    `Available liquidity to withdraw: ${availableLiquidity.toString()}`,
  );
}
```

### getMaxAmountWithSlippage

Calculates the maximum amount after applying a slippage rate.

**Function**

```typescript
function getMaxAmountWithSlippage(amount: bigint, rate: number): bigint;
```

**Parameters**

- `amount`: The base amount as a bigint
- `rate`: The slippage rate as a percentage (e.g., 0.5 for 0.5%)

**Returns**

The maximum amount after applying slippage as a bigint.

**Example**

```typescript
const tokenAmount = 1_000_000_000n; // 1,000 tokens
const slippageRate = 0.5; // 0.5% slippage allowance
const maxAmount = getMaxAmountWithSlippage(tokenAmount, slippageRate);
console.log(`Maximum amount with slippage: ${maxAmount.toString()}`);
```

**Notes**

- Used when you need to calculate the upper bound of an amount with slippage tolerance
- Formula: amount \* (100 + rate) / 100
- Common use case: Setting a maximum deposit amount when adding liquidity
- Slippage rate is expressed as a percentage and can have more than 2 decimal places. The result is rounded down

---

### getAmountWithSlippage

Calculates the minimum amount after applying a slippage rate.

**Function**

```typescript
function getAmountWithSlippage(
  amount: bigint,
  slippageBps: number,
  swapMode: SwapMode,
): bigint;
```

**Parameters**

- `amount`: The base amount as a bigint
- `slippageBps`: The slippage rate in basis points (e.g., 100 bps for 1%)
- `swapMode`: The swap mode (ExactIn, PartialFill, ExactOut)

**Returns**

The minimum amount after applying slippage as a bigint (for ExactIn/PartialFill) or maximum amount in (for ExactOut).

**Example**

```typescript
const expectedOutput = 1_000_000_000n; // 1,000 tokens
const slippageBps = 50; // 0.5% slippage allowance
const amountWithSlippage = getAmountWithSlippage(
  expectedOutput,
  slippageBps,
  SwapMode.ExactIn,
);
console.log(`Amount with slippage: ${amountWithSlippage.toString()}`);
```

**Notes**

- Used when you need to calculate the lower bound of an amount with slippage tolerance
- Formula: amount \* (10000 - slippageBps) / 10000 (for ExactIn/PartialFill) or amount \* (10000 + slippageBps) / 10000 (for ExactOut)
- Common use case: Setting a minimum output amount when swapping tokens
- Slippage is expressed in basis points (1% = 100); `getQuote` and `getQuote2` pass their `slippage` parameter here unchanged

---

### getPriceImpact

Calculates the price impact as a percentage.

**Function**

```typescript
function getPriceImpact(
  amountIn: bigint,
  amountOut: bigint,
  currentSqrtPrice: bigint,
  aToB: boolean,
  tokenADecimal: number,
  tokenBDecimal: number,
): Decimal;
```

**Parameters**

- `amountIn`: Input amount (in base units)
- `amountOut`: Output amount (in base units)
- `currentSqrtPrice`: Current pool sqrt price (spot price)
- `aToB`: Direction of swap: true for token A to token B, false for token B to token A
- `tokenADecimal`: Decimal places for token A
- `tokenBDecimal`: Decimal places for token B

**Returns**

The price impact as a percentage (e.g., 1.5 means 1.5%).

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const amountIn = 1_000_000_000n; // 1,000 tokens in
const amountOut = 990_000_000n; // 990 tokens out
const impact = getPriceImpact(
  amountIn,
  amountOut,
  poolState.sqrtPrice,
  true,
  6, // token A has 6 decimals
  9, // token B has 9 decimals
);
console.log(`Price impact: ${impact.toFixed(2)}%`);
```

**Notes**

- Used to express how much a transaction will affect the price
- Formula: abs(executionPrice - spotPrice) / spotPrice \* 100
- Higher price impact indicates a greater effect on the market price
- Common use case: Showing users the effect of their swap on the pool

---

## Price Conversion Utilities

### getPriceFromSqrtPrice

Converts a sqrt price in Q64 format to a human-readable price.

**Function**

```typescript
function getPriceFromSqrtPrice(
  sqrtPrice: bigint,
  tokenADecimal: number,
  tokenBDecimal: number,
): Decimal;
```

**Parameters**

- `sqrtPrice`: The sqrt price in Q64 format
- `tokenADecimal`: The number of decimals for token A
- `tokenBDecimal`: The number of decimals for token B

**Returns**

The price as a Decimal in human-readable format.

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const price = getPriceFromSqrtPrice(
  poolState.sqrtPrice,
  6, // USDC has 6 decimals
  9, // SOL has 9 decimals
);
console.log(`Current price: ${price} SOL per USDC`);
```

**Notes**

- Converts the internal sqrt price representation to a human-readable price
- Formula: (sqrtPrice / 2^64)^2 \* 10^(tokenADecimal - tokenBDecimal)
- The result represents the price of token A in terms of token B
- Useful for displaying current pool prices to users

---

### getSqrtPriceFromPrice

Converts a human-readable price to a sqrt price in Q64 format.

**Function**

```typescript
function getSqrtPriceFromPrice(
  price: string,
  tokenADecimal: number,
  tokenBDecimal: number,
): bigint;
```

**Parameters**

- `price`: The price as a string in human-readable format
- `tokenADecimal`: The number of decimals for token A
- `tokenBDecimal`: The number of decimals for token B

**Returns**

The sqrt price as a bigint in Q64 format.

**Example**

```typescript
const price = "0.05"; // 0.05 SOL per USDC
const sqrtPrice = getSqrtPriceFromPrice(
  price,
  6, // USDC has 6 decimals
  9, // SOL has 9 decimals
);
console.log(`Sqrt price in Q64 format: ${sqrtPrice.toString()}`);
```

**Notes**

- Converts a human-readable price to the internal sqrt price representation
- Formula: `sqrt(price / 10^(tokenADecimal - tokenBDecimal)) << 64`
- Useful when creating pools with a specific initial price
- Can be used to define the price boundaries of a concentrated liquidity pool
- `price` is quote-natural per base-natural. If the UI shows a ScaledUiAmount price, convert with `TokenScale.unscalePrice` first. Do not scale inside this helper.

---

### getScaledUiAmountMultiplier

Reads the effective Token-2022 ScaledUiAmount multiplier from an unpacked mint.

These helpers are **display-only**. The program transfers raw amounts and stores per-raw sqrt prices. Do not use them inside create, swap, deposit, or withdraw math.

**Function**

```typescript
function getScaledUiAmountMultiplier(
  mint: Account<Mint>,
  unixTimestamp: bigint,
): Decimal;
```

**Parameters**

- `mint`: Decoded mint whose extensions are searched for `ScaledUiAmountConfig`
- `unixTimestamp`: On-chain unix timestamp, used to resolve a scheduled multiplier switch

**Returns**

The effective multiplier, or `1` when the mint has no ScaledUiAmount extension.

**Throws**

`InvalidScaledUiAmountMultiplierError` if the effective multiplier is zero, negative, or not finite.

---

### TokenScale

The ScaledUiAmount multipliers of both mints of a pair, and the conversions that apply them.

An amount is scaled by the multiplier of the mint that the amount belongs to. A price is quote per base, so it is scaled by `quoteMultiplier / baseMultiplier`.

```typescript
class TokenScale {
  static default(): TokenScale;
  static fromMints(
    baseMint: Account<Mint>,
    quoteMint: Account<Mint>,
    unixTimestamp: bigint,
  ): TokenScale;
  static fromMultipliers(
    baseMultiplier: Decimal.Value,
    quoteMultiplier: Decimal.Value,
  ): TokenScale;

  scalePrice(price: Decimal): Decimal;
  unscalePrice(price: Decimal): Decimal;
  scalePriceString(price: string): string;
  unscalePriceString(price: string): string;
  scaleAmount(amount: bigint | Decimal, isBaseToken: boolean): Decimal;
  unscaleAmount(amount: bigint | Decimal, isBaseToken: boolean): Decimal;
}
```

**Example**

```typescript
const tokenScale = TokenScale.fromMints(baseMint, quoteMint, unixTimestamp);
const displayPrice = tokenScale.scalePrice(
  getPriceFromSqrtPrice(pool.sqrtPrice, tokenADecimal, tokenBDecimal),
);
const rawPrice = tokenScale.unscalePriceString(walletVisiblePrice);
const sqrtPrice = getSqrtPriceFromPrice(rawPrice, tokenADecimal, tokenBDecimal);
```

---

## Fee Calculation Utilities

### getUnClaimLpFee

Calculates unclaimed fees and rewards for a position.

**Function**

```typescript
function getUnClaimLpFee(
  poolState: PoolState,
  positionState: PositionState,
  currentTime?: bigint,
): {
  feeTokenA: bigint;
  feeTokenB: bigint;
  rewards: bigint[];
};
```

**Parameters**

- `poolState`: The current state of the pool
- `positionState`: The current state of the position
- `currentTime`: Unix timestamp in seconds used to project reward accrual. Omit it to use the stored reward accumulator.

**Returns**

An object containing:

- `feeTokenA`: Unclaimed fees in token A
- `feeTokenB`: Unclaimed fees in token B
- `rewards`: Array of unclaimed reward amounts for each reward token

**Example**

```typescript
const poolState = await cpAmm.fetchPoolState(poolAddress);
const positionState = await cpAmm.fetchPositionState(positionAddress);

const unclaimed = getUnClaimLpFee(poolState, positionState);
console.log(`Unclaimed token A fees: ${unclaimed.feeTokenA.toString()}`);
console.log(`Unclaimed token B fees: ${unclaimed.feeTokenB.toString()}`);
unclaimed.rewards.forEach((reward, i) => {
  console.log(`Unclaimed reward ${i}: ${reward.toString()}`);
});
```

### getDynamicFeeNumerator

Calculates a dynamic fee component based on market volatility

**Function**

```typescript
function getDynamicFeeNumerator(
  volatilityAccumulator: bigint,
  binStep: bigint,
  variableFeeControl: bigint,
): bigint;
```

**Parameters**

- `volatilityAccumulator`: Accumulated measure of market volatility over time
- `binStep`: The price bin step size used in the liquidity distribution system
- `variableFeeControl`: Control parameter that determines how much volatility affects fees

**Mathematical Formula**

```
squareVfaBin = (volatilityAccumulator × binStep)²
vFee = variableFeeControl × squareVfaBin
dynamicFee = (vFee + 99,999,999,999) ÷ 100,000,000,000
```

**Returns**

- `bigint`: The calculated dynamic fee numerator
- Returns `0` if `variableFeeControl` is zero (dynamic fees disabled)

### bpsToFeeNumerator

Converts basis points to fee numerator format.

**Mathematical Formula**

```
feeNumerator = (bps × FEE_DENOMINATOR) ÷ BASIS_POINT_MAX
```

### feeNumeratorToBps

Converts fee numerator back to basis points.

**Mathematical Formula**

```
bps = (feeNumerator × BASIS_POINT_MAX) ÷ FEE_DENOMINATOR
```

### getBaseFeeParams

Get and prepares the base fee parameters of the pool.

**Function**

```typescript
getBaseFeeParams(
  baseFeeParams: {
    baseFeeMode: BaseFeeMode;
    rateLimiterParam?: {
      baseFeeBps: number;
      feeIncrementBps: number;
      referenceAmount: number;
      maxLimiterDuration: number;
      maxFeeBps: number;
    };
    feeTimeSchedulerParam?: {
      startingFeeBps: number;
      endingFeeBps: number;
      numberOfPeriod: number;
      totalDuration: number;
    };
    feeMarketCapSchedulerParam?: {
      startingFeeBps: number;
      endingFeeBps: number;
      numberOfPeriod: number;
      priceMultiple: number;
      schedulerExpirationDuration: number;
    };
  },
): BaseFee
```

**Parameters**

```typescript
baseFeeParams: {
  baseFeeMode: BaseFeeMode; // base fee mode
  rateLimiterParam?: { // deprecated: BaseFeeMode.RateLimiter throws DeprecatedBaseFeeModeError
    baseFeeBps: number; // base fee in basis points
    feeIncrementBps: number; // fee increment in basis points
    referenceAmount: number; // reference amount (in terms of quote token)
    maxLimiterDuration: number; // max limiter duration in seconds
    maxFeeBps: number; // max fee in basis points
  };
  feeTimeSchedulerParam?: { // if you choose BaseFeeMode.FeeTimeSchedulerLinear or BaseFeeMode.FeeTimeSchedulerExponential mode
    startingFeeBps: number; // starting fee in basis points
    endingFeeBps: number; // ending fee in basis points
    numberOfPeriod: number; // number of periods
    totalDuration: number; // total duration in seconds, or in slots for slot-activated pools
  };
  feeMarketCapSchedulerParam?: { // if you choose BaseFeeMode.FeeMarketCapSchedulerLinear or BaseFeeMode.FeeMarketCapSchedulerExponential mode
    startingFeeBps: number; // starting fee in basis points
    endingFeeBps: number; // ending fee in basis points
    numberOfPeriod: number; // number of periods
    priceMultiple: number; // target spot-price multiple from the initial price (e.g. 1000 for 1000x). Must be > 1.
    schedulerExpirationDuration: number; // scheduler expiration duration in seconds, or in slots for slot-activated pools
  };
}
```

**Returns**

The base fee parameters in encoded Borsh format. (data: ReadonlyUint8Array)

**Example**

```typescript
const baseFee = getBaseFeeParams({
  baseFeeMode: BaseFeeMode.FeeMarketCapSchedulerLinear,
  feeMarketCapSchedulerParam: {
    startingFeeBps: 5000,
    endingFeeBps: 100,
    numberOfPeriod: 180,
    priceMultiple: 1000, // 1000x growth in spot price
    schedulerExpirationDuration: 2592000,
  },
});
```

**Notes**

- Returns the base fee parameters in encoded Borsh format. (data: ReadonlyUint8Array)

### getDynamicFeeParams

Calculates the parameters needed for dynamic fee. This function will always return dynamic fee parameters whose maximum dynamic fee is 20% of the feeBps that you input in.

**Key Features**

- Configures volatility-based fee parameters
- Sets maximum price change thresholds
- Calculates variable fee control parameters

**Throws**

`InvalidDynamicFeeParametersError` if `maxPriceChangeBps` is too small to give valid parameters.

---

## Fee Codec Functions

These functions are used to encode and decode base fee parameters. There are two serialization formats:

- **Borsh format (27 bytes)**: Used in `EvtInitializePool` events
- **PodAligned format (32 bytes)**: Used in `poolState` account data

### encodeFeeTimeSchedulerParams

Encodes Fee Time Scheduler parameters into Borsh format for pool creation.

**Function**

```typescript
encodeFeeTimeSchedulerParams(
  cliffFeeNumerator: bigint,
  numberOfPeriod: number,
  periodFrequency: bigint,
  reductionFactor: bigint,
  baseFeeMode: BaseFeeMode
): ReadonlyUint8Array
```

**Parameters**

- `cliffFeeNumerator`: Starting fee numerator (e.g., 500000000 = 50%)
- `numberOfPeriod`: Number of fee reduction periods
- `periodFrequency`: Time between periods (slots or seconds)
- `reductionFactor`: Fee reduction per period
- `baseFeeMode`: `BaseFeeMode.FeeTimeSchedulerLinear` (0) or `BaseFeeMode.FeeTimeSchedulerExponential` (1)

**Returns**

A `ReadonlyUint8Array` containing the Borsh-encoded fee parameters.

**Example**

```typescript
const encoded = encodeFeeTimeSchedulerParams(
  500000000n, // 50% starting fee
  100, // 100 periods
  6n, // 6 seconds between periods
  4900000n, // reduction factor
  BaseFeeMode.FeeTimeSchedulerLinear,
);
```

---

### encodeFeeMarketCapSchedulerParams

Encodes Fee Market Cap Scheduler parameters into Borsh format for pool creation.

**Function**

```typescript
encodeFeeMarketCapSchedulerParams(
  cliffFeeNumerator: bigint,
  numberOfPeriod: number,
  sqrtPriceStepBps: number,
  schedulerExpirationDuration: number,
  reductionFactor: bigint,
  baseFeeMode: BaseFeeMode
): ReadonlyUint8Array
```

**Parameters**

- `cliffFeeNumerator`: Starting fee numerator (e.g., 500000000 = 50%)
- `numberOfPeriod`: Number of fee reduction periods
- `sqrtPriceStepBps`: Sqrt price step in basis points to advance one period
- `schedulerExpirationDuration`: Duration after which scheduler expires (slots or seconds)
- `reductionFactor`: Fee reduction per period
- `baseFeeMode`: `BaseFeeMode.FeeMarketCapSchedulerLinear` (3) or `BaseFeeMode.FeeMarketCapSchedulerExponential` (4)

**Returns**

A `ReadonlyUint8Array` containing the Borsh-encoded fee parameters.

**Example**

```typescript
const encoded = encodeFeeMarketCapSchedulerParams(
  500000000n, // 50% starting fee
  100, // 100 periods
  100, // 1% sqrt price step
  86400, // 24 hours expiration
  4950000n, // reduction factor
  BaseFeeMode.FeeMarketCapSchedulerLinear,
);
```

---

### encodeFeeRateLimiterParams

Encodes Rate Limiter parameters into Borsh format. The program rejects them for new pools and configs with `DeprecatedBaseFeeMode`.

**Function**

```typescript
encodeFeeRateLimiterParams(
  cliffFeeNumerator: bigint,
  feeIncrementBps: number,
  maxLimiterDuration: number,
  maxFeeBps: number,
  referenceAmount: bigint
): ReadonlyUint8Array
```

**Parameters**

- `cliffFeeNumerator`: Base fee numerator (e.g., 10000000 = 1%)
- `feeIncrementBps`: Fee increment in basis points per reference amount
- `maxLimiterDuration`: Maximum duration for rate limiter (slots or seconds)
- `maxFeeBps`: Maximum fee cap in basis points
- `referenceAmount`: Reference amount for fee calculation (in lamports)

**Returns**

A `ReadonlyUint8Array` containing the Borsh-encoded fee parameters.

**Example**

```typescript
const encoded = encodeFeeRateLimiterParams(
  10000000n, // 1% base fee
  10, // 0.1% fee increment per reference amount
  10, // 10 slots/seconds max duration
  5000, // 50% max fee cap
  1000000000n, // 1 SOL reference amount
);
```

---

### decodeFeeTimeSchedulerParams

Decodes Borsh-encoded Fee Time Scheduler parameters (from `EvtInitializePool` events).

**Function**

```typescript
decodeFeeTimeSchedulerParams(data: ReadonlyUint8Array): BorshFeeTimeScheduler
```

**Parameters**

- `data`: A `ReadonlyUint8Array` containing Borsh-encoded fee data (27 bytes)

**Returns**

```typescript
interface BorshFeeTimeScheduler {
  cliffFeeNumerator: bigint;
  numberOfPeriod: number;
  periodFrequency: bigint;
  reductionFactor: bigint;
  baseFeeMode: number;
}
```

**Example**

```typescript
// Decode from EvtInitializePool event
const decoded = decodeFeeTimeSchedulerParams(eventData.poolFees.baseFee.data);
console.log(`Starting Fee: ${decoded.cliffFeeNumerator.toString()}`);
console.log(`Number of Periods: ${decoded.numberOfPeriod}`);
```

---

### decodeFeeMarketCapSchedulerParams

Decodes Borsh-encoded Fee Market Cap Scheduler parameters (from `EvtInitializePool` events).

**Function**

```typescript
decodeFeeMarketCapSchedulerParams(data: ReadonlyUint8Array): BorshFeeMarketCapScheduler
```

**Parameters**

- `data`: A `ReadonlyUint8Array` containing Borsh-encoded fee data (27 bytes)

**Returns**

```typescript
interface BorshFeeMarketCapScheduler {
  cliffFeeNumerator: bigint;
  numberOfPeriod: number;
  sqrtPriceStepBps: number;
  schedulerExpirationDuration: number;
  reductionFactor: bigint;
  baseFeeMode: number;
}
```

**Example**

```typescript
// Decode from EvtInitializePool event
const decoded = decodeFeeMarketCapSchedulerParams(eventData.poolFees.baseFee.data);
console.log(`Starting Fee: ${decoded.cliffFeeNumerator.toString()}`);
console.log(`Sqrt Price Step: ${decoded.sqrtPriceStepBps} bps`);
```

---

### decodeFeeRateLimiterParams

Decodes Borsh-encoded Rate Limiter parameters (from `EvtInitializePool` events).

**Function**

```typescript
decodeFeeRateLimiterParams(data: ReadonlyUint8Array): BorshFeeRateLimiter
```

**Parameters**

- `data`: A `ReadonlyUint8Array` containing Borsh-encoded fee data (27 bytes)

**Returns**

```typescript
interface BorshFeeRateLimiter {
  cliffFeeNumerator: bigint;
  feeIncrementBps: number;
  maxLimiterDuration: number;
  maxFeeBps: number;
  referenceAmount: bigint;
  baseFeeMode: number;
}
```

**Example**

```typescript
// Decode from EvtInitializePool event
const decoded = decodeFeeRateLimiterParams(eventData.poolFees.baseFee.data);
console.log(`Base Fee: ${decoded.cliffFeeNumerator.toString()}`);
console.log(`Max Fee: ${decoded.maxFeeBps} bps`);
```

---

### decodePodAlignedFeeTimeScheduler

Decodes PodAligned Fee Time Scheduler parameters (from `poolState` account data).

**Function**

```typescript
decodePodAlignedFeeTimeScheduler(data: ReadonlyUint8Array): PodAlignedFeeTimeScheduler
```

**Parameters**

- `data`: A `ReadonlyUint8Array` containing PodAligned fee data (32 bytes)

**Returns**

```typescript
interface PodAlignedFeeTimeScheduler {
  cliffFeeNumerator: bigint;
  baseFeeMode: number;
  padding: ReadonlyUint8Array;
  numberOfPeriod: number;
  periodFrequency: bigint;
  reductionFactor: bigint;
}
```

**Example**

```typescript
// Decode from poolState account
const poolState = await cpAmm.fetchPoolState(poolAddress);
const decoded = decodePodAlignedFeeTimeScheduler(
  poolState.poolFees.baseFee.baseFeeInfo.data,
);
console.log(`Current Fee Config: ${decoded.cliffFeeNumerator.toString()}`);
```

---

### decodePodAlignedFeeMarketCapScheduler

Decodes PodAligned Fee Market Cap Scheduler parameters (from `poolState` account data).

**Function**

```typescript
decodePodAlignedFeeMarketCapScheduler(data: ReadonlyUint8Array): PodAlignedFeeMarketCapScheduler
```

**Parameters**

- `data`: A `ReadonlyUint8Array` containing PodAligned fee data (32 bytes)

**Returns**

```typescript
interface PodAlignedFeeMarketCapScheduler {
  cliffFeeNumerator: bigint;
  baseFeeMode: number;
  padding: ReadonlyUint8Array;
  numberOfPeriod: number;
  sqrtPriceStepBps: number;
  schedulerExpirationDuration: number;
  reductionFactor: bigint;
}
```

**Example**

```typescript
// Decode from poolState account
const poolState = await cpAmm.fetchPoolState(poolAddress);
const decoded = decodePodAlignedFeeMarketCapScheduler(
  poolState.poolFees.baseFee.baseFeeInfo.data,
);
console.log(`Expiration Duration: ${decoded.schedulerExpirationDuration}`);
```

---

### decodePodAlignedFeeRateLimiter

Decodes PodAligned Rate Limiter parameters (from `poolState` account data).

**Function**

```typescript
decodePodAlignedFeeRateLimiter(data: ReadonlyUint8Array): PodAlignedFeeRateLimiter
```

**Parameters**

- `data`: A `ReadonlyUint8Array` containing PodAligned fee data (32 bytes)

**Returns**

```typescript
interface PodAlignedFeeRateLimiter {
  cliffFeeNumerator: bigint;
  baseFeeMode: number;
  padding: ReadonlyUint8Array;
  feeIncrementBps: number;
  maxLimiterDuration: number;
  maxFeeBps: number;
  referenceAmount: bigint;
}
```

**Example**

```typescript
// Decode from poolState account
const poolState = await cpAmm.fetchPoolState(poolAddress);
const decoded = decodePodAlignedFeeRateLimiter(
  poolState.poolFees.baseFee.baseFeeInfo.data,
);
console.log(`Reference Amount: ${decoded.referenceAmount.toString()}`);
```

---

## Decoding BaseFee Summary

When decoding `baseFee.data`, choose the decoder based on **data source** and **`baseFeeMode`**:

| Data Source               | Format     | Size     | baseFeeMode 0-1                    | baseFeeMode 2                    | baseFeeMode 3-4                         |
| ------------------------- | ---------- | -------- | ---------------------------------- | -------------------------------- | --------------------------------------- |
| `EvtInitializePool` event | Borsh      | 27 bytes | `decodeFeeTimeSchedulerParams`     | `decodeFeeRateLimiterParams`     | `decodeFeeMarketCapSchedulerParams`     |
| `poolState` account       | PodAligned | 32 bytes | `decodePodAlignedFeeTimeScheduler` | `decodePodAlignedFeeRateLimiter` | `decodePodAlignedFeeMarketCapScheduler` |
