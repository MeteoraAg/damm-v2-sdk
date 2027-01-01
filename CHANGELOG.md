# Changelog

All notable changes to this project will be documented in this file.

## commons [0.1.0] - [PR #133](https://github.com/MeteoraAg/damm-v2-sdk/pull/133)

### Added

- Added `damm-v2-commons` crate for DAMM v2 release 0.2.6. It is not published to crates.io, depend on it from git. It replaces the `rust-sdk` crate of the DAMM v2 program repository.
- Added `declare_program!(cp_amm)` types and instruction structs, generated from the same IDL as the TypeScript SDK.
- Added `quote_exact_in()`, `quote_partial_fill()` and `quote_exact_out()` to quote the three modes of a swap. They cover the base fee schedules, dynamic fee, collect fee mode, referral, activation and Token-2022 transfer fee.
- Added `calculate_concentrated_initial_sqrt_price()` and `calculate_compounding_initial_sqrt_price_and_liquidity()` to get the initial price of a pool from its token amounts.
- Added Token-2022 transfer fee helpers.
- Added PDA helpers, program constants and `PoolError`.

## damm_v2_sdk [2.0.3]

### Changed

- `preparePoolCreationParams` returns the square root of `tokenBAmount / tokenAAmount` as `initSqrtPrice` for a compounding pool, whatever `minSqrtPrice` and `maxSqrtPrice` are. A range other than the full one gave another price before.
- `preparePoolCreationSingleSide` throws for a compounding pool, which always takes both tokens.
- The members of `ActivationPoint` are in the program's order, `Slot = 0` and `Timestamp = 1`. Their values were swapped before. `ActivationPoint` is deprecated, use `ActivationType`.
- `deriveClaimFeeOperatorAddress` is deprecated, because the program no longer has this account.

### Fixed

- `getQuote`, `getQuote2` and the exact input and partial fill quote functions throw `AmountIsZeroError` when the input after the transfer fee is `0`, and a partial fill also when the pool consumes none of the input. They returned a quote for a swap that fails.
- `calculateTransferFeeIncludedAmount`, `getAmountAFromLiquidityDelta`, `getAmountBFromLiquidityDelta` and the exact output quote throw `MathOverflowError` when a token amount does not fit in a u64. So do `getDepositQuote`, `getWithdrawQuote` and `mergePosition`, which use them.
- `getWithdrawQuote` throws `AmountIsZeroError` when the withdrawal gives neither token.
- `lockPosition` refuses `numberOfPeriod: 0` without a `cliffPoint`. `validateLockPositionParams` takes an optional `cliffPoint` for the same check.
- `updateDelegatePermission` throws for a `permission` outside the `PositionDelegatePermission` flags.
- `getFeeNumeratorOnExponentialFeeScheduler` throws for a `reductionFactor` over `10000`, so `validatePoolFees` refuses such a base fee.
- `getDynamicFeeParams` throws `InvalidDynamicFeeParametersError` when `maxPriceChangeBps` is too small. It threw `RangeError: Division by zero` or returned parameters that the program refuses.

## damm_v2_sdk [2.0.2]

### Added

- `removeLiquidity`, `removeAllLiquidity` and `claimReward` take an optional `receiver`. A delegate with only a `ToOwner` permission sets it to the position owner, whose token accounts the program requires. The transaction failed before.

### Changed

- `claimPositionFee` with a `receiver` in a SOL pool no longer requires `tempWSolAccount`. Without it, the receiver gets wrapped SOL, which a delegate with only the `ClaimPositionFeeToOwner` permission needs.
- `getAvailableVestingLiquidity` also takes a position state, for its inner vesting.

### Fixed

- `canUnlockPosition` checks the permanent lock, the inner vesting and every vesting account of the position, also when `vestings` leaves one out. It returned `canUnlock: true` without `vestings` before. `removeAllLiquidityAndClosePosition` and `mergePosition` use the same check, so they throw where the transaction failed before.
- `mergePosition` adds the liquidity that the inner vesting of the source position has released to the target position. It sent the tokens of that liquidity to the owner's wallet before.
- `createPool`, `createCustomPool` and `createCustomPoolWithDynamicConfig` unwrap the payer's wrapped SOL at the end when a token of the pool is SOL, as the other builders do. They left the account open before. Wrapped SOL that the payer already held is unwrapped too. Remove your own unwrap instruction if you append one to theirs, because it would close an account that is already closed.
- `claimPositionFee2` sends only the claimed fee to the receiver in a SOL pool, through a temporary wrapped SOL account. It also sent the wrapped SOL that the owner already held before.
- `fundReward` and `initializeAndFundReward` unwrap the funder's wrapped SOL at the end when the reward is SOL. They left the account open before, so the same note about your own unwrap instruction applies.
- `createCustomPool` accepts a `tokenAAmount` of `0n` when token A is SOL. The transaction failed before.
- `getLiquidityDelta` uses only token A at the minimum price of the range and only token B at the maximum price. It threw `RangeError: Division by zero` before, and so did `mergePosition`.
- `removeAllLiquidityAndClosePosition` and `mergePosition` accept a position without liquidity, and a position that has already claimed the whole of a finished SOL reward in a pool without SOL. The transaction failed before.
- `removeLiquidity` and `removeAllLiquidity` accept `vestings` when a delegate signs. The transaction failed before.
- `getPositionsByDelegate`, `getPositionsByDelegateAndTokenMint` and `getDelegatePositionByPool` look up the position NFTs with `getTokenAccountsByDelegate`. They used `getProgramAccounts` on the Token 2022 program before, which many RPCs refuse. The RPC has to support `getTokenAccountsByDelegate`.
- `getMaxAmountWithSlippage`, `getAmountWithSlippage` and the `slippage` of `getQuote` and `getQuote2` apply the full rate, also for a fraction of a basis point, and round the result down. A rate of `0.5` in `getMaxAmountWithSlippage` allowed 0.49% before.
- `bpsToFeeNumerator` is exact for a fraction of a basis point. It returned `409999n` for `4.1` before.
- `preparePoolCreationParams` keeps the initial price inside a narrow price range for very uneven amounts, and uses only one of the tokens when the price is the minimum or the maximum. The price could be above the maximum before, or the function threw `RangeError: Division by zero`.

## damm_v2_sdk [2.0.1]

### Changed

- Added `exports`, `homepage`, `bugs`, `keywords`, and `publishConfig.access` to `package.json`.
- The README links to the published `docs.md`.

### Removed

- Removed the unused `chain` dependency. The SDK does not import it.
- The published package no longer includes source maps.

### Fixed

- The published package includes `docs.md` and `CHANGELOG.md`.

## damm_v2_sdk [2.0.0]

### Changed

- **Breaking:** The SDK is built on `@solana/kit`, which is a peer dependency. Every function that took or returned a type of `@solana/web3.js`, `@coral-xyz/anchor`, `@solana/spl-token` or `bn.js` has a new signature.
- `new CpAmm(rpc)` takes a Kit RPC in place of a `Connection`. Reads use the default commitment of the RPC.
- The builders return `{ instructions }`, the Kit instructions of one transaction, in place of a `Transaction`. `createCustomPool` and `createCustomPoolWithDynamicConfig` return `{ instructions, pool, position }`. The caller sets the fee payer and the lifetime, signs and sends.
- A builder parameter whose account signs is a `TransactionSigner`, which the builder attaches to its instructions. Every other key is an `Address`. The `creator` of the pool-creation builders is a `TransactionSigner` when `isLockLiquidity` is `true`.
- Keys are an `Address` in place of a `PublicKey`, 64-bit and wider integers are a `bigint` in place of a `BN`, and byte arrays are a `ReadonlyUint8Array` in place of a `Buffer` or a `number[]`.
- Number arguments for values the program stores as integers, such as a percentage, a fee in basis points, a period count or a duration, have to be integers. A fractional value throws a `RangeError` in the functions that compute with it, where earlier releases accepted it.
- The account and parameter types are the generated ones, under the same names.
- The `derive*` functions are async.
- The quote functions take a mint as the `Account<Mint>` of `@solana-program/token-2022`, in place of the `Mint` of `@solana/spl-token`.
- `getOrCreateATAInstruction` and `unwrapSOLInstruction` no longer take `allowOwnerOffCurve`, and `getOrCreateATAInstruction` requires `payer`. `getTokenDecimals` no longer takes `tokenProgram`.
- Renamed `CP_AMM_PROGRAM_ID` to `CP_AMM_PROGRAM_ADDRESS` and `ACCESS_REGISTRY_PROGRAM_ID` to `ACCESS_REGISTRY_PROGRAM_ADDRESS`.

### Added

- Added a client generated from the IDL with Codama, exported next to `CpAmm`. For each instruction of the program it has a builder and a parser (`get<Name>Instruction`, `parse<Name>Instruction`), for each account a decoder and fetchers (`decode<Name>`, `fetch<Name>`, `fetchAll<Name>`), and for each event a decoder (`get<Name>EventDecoder`), with the program's errors as `CP_AMM_ERROR__<NAME>`.
- Added the constant `NATIVE_MINT`, the function `deriveEventAuthority` and the types `CpAmmRpc` and `PoolCreator`.

### Fixed

- `claimPositionFee` throws `tempWSolAccount is required when receiver is set and a token is native SOL` when that account is left out. It failed with a `TypeError` before.
- `claimPositionFee` with `tempWSolAccount` and no `receiver` claims a native SOL fee into the temporary account's wrapped SOL account and unwraps it to the owner. The transaction failed before: the fee went to the owner's wrapped SOL account, and the temporary account's did not exist to close.

### Removed

- Removed `getSimulationComputeUnits`, `getEstimatedComputeUnitUsageWithBuffer`, `getEstimatedComputeUnitIxWithBuffer`, `MAX_CU_BUFFER` and `MIN_CU_BUFFER`.
- Removed `cpAmmCoder`, the `AmmProgram` type and the `_program` property of `CpAmm`. `CpAmm` has `rpc`.
- Removed the dependencies `@solana/web3.js`, `@coral-xyz/anchor`, `@solana/spl-token`, `bn.js` and `invariant`.

## damm_v2_sdk [1.6.0]

### Changed

- Synced the IDL and program fixture to cp_amm 0.2.6. Tests run on LiteSVM, because solana-bankrun cannot run the 0.2.6 program.
- Existing `BaseFeeMode.RateLimiter` pools charge `cliffFeeNumerator` as a flat base fee. Fee quotes for those pools no longer apply the rate-limiter fee increment.
- **Breaking:** Removed the rate-limiter helpers `isZeroRateLimiter`, `isNonZeroRateLimiter`, `isRateLimiterApplied`, `getMaxIndex`, `getFeeNumeratorFromIncludedFeeAmount`, `getFeeNumeratorFromExcludedFeeAmount`, `getExcludedFeeAmountFromIncludedFeeAmount`, `getCheckedAmounts`, `getRateLimiterMinBaseFeeNumerator`, `getRateLimiterMaxBaseFeeNumerator`, `getRateLimiterParams`, `convertToRateLimiterSecondFactor`, and `parseRateLimiterSecondFactor`, and the constants `MAX_RATE_LIMITER_DURATION_IN_SECONDS` and `MAX_RATE_LIMITER_DURATION_IN_SLOTS`.
- **Breaking:** `validateFeeRateLimiter` takes `(cliffFeeNumerator, feeVersion)` and only checks that `cliffFeeNumerator` is within the valid fee range. Removed `validateFeeRateLimiterBaseFeeIsStatic`.
- **Breaking:** `BaseFeeHandler.getCurrentBaseFeeNumerator(currentPoint, activationPoint, initSqrtPrice, currentSqrtPrice)` replaces `getBaseFeeNumeratorFromIncludedFeeAmount` and `getBaseFeeNumeratorFromExcludedFeeAmount`, and `getTotalTradingFeeNumerator(poolFees, currentPoint, activationPoint, maxFeeNumerator, sqrtPrice)` replaces `getTotalTradingFeeFromIncludedFeeAmount` and `getTotalTradingFeeFromExcludedFeeAmount`. The trading fee no longer depends on the swap amount or direction.
- **Breaking:** Removed `LiquidityHandler.getReservesAmount`, `getReservesAmountForCompoundingLiquidity`, and `getReservesAmountForConcentratedLiquidity`. cp_amm 0.2.6 removed its matching `get_reserves_amount`, which it used only to upgrade pools from layout version 0.
- **Breaking:** Removed `poolState` from `SwapParams` and `Swap2Params`. `swap` and `swap2` no longer fetch the pool or add the instructions sysvar for rate-limiter pools.
- `createPool`, `createCustomPool`, `createCustomPoolWithDynamicConfig`, `initializeReward`, and `initializeAndFundReward` pass each mint's access-registry token badge when one exists, else its legacy cp-amm token badge. Pool creation passes no token badge accounts when neither mint has a badge.

### Added

- `ACCESS_REGISTRY_PROGRAM_ID` and `deriveAccessRegistryTokenBadgeAddress` for access-registry token badges.

### Fixed

- `updateRewardDuration` and `updateRewardFunder` pass the signer's operator account when it exists, so operators can update rewards the pool creator cannot edit (`rewardIndex` = 1).

## damm_v2_sdk [1.5.1]

### Changed

- **Breaking:** `updateDelegatePermission` takes `position` and `positionNftAccount` instead of `positionNft`. Pass the token account that currently holds the position NFT. The SDK no longer derives the position NFT account PDA, which failed with `ConstraintRaw` after the NFT was transferred out of that account.

### Added

- `getPositionsByDelegate`, `getDelegatePositionByPool`, and `getPositionsByDelegateAndTokenMint` fetch positions where the wallet is the position NFT delegate. A position whose `delegatePermission` is 0 is omitted, because revoke clears the bitmask and leaves the SPL delegate in place.

## damm_v2_sdk [1.5.0]

### Changed

- Synced the IDL and bankrun program fixture to cp_amm 0.2.5.
- `CollectFeeMode.Compounding` accepts `compoundingFeeBps = 0`. The trading fee stays claimable and is not compounded into the reserve.

### Added

- `getDeadLiquidityReward` quotes the compounding dead-liquidity reward.

### Fixed

- `getUnClaimLpFee`, `getRewardInfo`, and `getUserRewardPending` wrap fee and reward accumulators the same way the program does, and clamp a pending fee or reward at `u64::MAX`.
- Reward quotes keep the checkpoint delta when pool liquidity is zero. `getUnClaimLpFee` includes that reward accrual, and an optional `currentTime` projects emissions up to the reward end. A reward step whose time and rate do not fit in a u128 throws `MathOverflowError`. `getRewardInfo` returns the emission in raw tokens when pool liquidity is zero.
- `getAvailableVestingLiquidity` subtracts liquidity already released when `periodFrequency` or `liquidityPerPeriod` is zero.

## damm_v2_sdk [1.4.10]

### Fixed

- `getLiquidityDelta`, `preparePoolCreationParams`, and `preparePoolCreationSingleSide` net Token-2022 deposits with `calculateTransferFeeExcludedAmount`. `mergePosition` nets the withdraw and the redeposit when `tokenAInfo` / `tokenBInfo` are passed.

## damm_v2_sdk [1.4.9]

### Added

- Added display-only Token-2022 ScaledUiAmount helpers: `getScaledUiAmountMultiplier` and `TokenScale` (`fromMints`, `fromMultipliers`, `scalePrice` / `unscalePrice`, `scaleAmount` / `unscaleAmount`). Create, swap, deposit, and withdraw math stay on raw amounts and per-raw sqrt prices. An invalid multiplier (not finite or ≤ 0) throws `InvalidScaledUiAmountMultiplierError`.

## damm_v2_sdk [1.4.8]

### Changed

- Synced the IDL and bankrun program fixture to cp_amm 0.2.4.
- `ConfigState.permission` is a u128 bitmask. Use `isConfigPermissionAllow` with `ConfigPermission.CreatePoolWithoutMintValidation` (bit 0) to detect configs that skip permissionless mint and token-badge checks. Token-2022 wrapped SOL is still rejected.

### Added

- Added `ConfigPermission` enum and `isConfigPermissionAllow` helper to read the config permission bitmask.
- `createPool`, `createCustomPool`, `createCustomPoolWithDynamicConfig`, and `initializeReward` reject Token-2022 wrapped SOL (`NATIVE_MINT_2022`) before sending a transaction.

## damm_v2_sdk [1.4.7]

### Fixed

- Fixed `mergePosition` and `removeAllLiquidityAndClosePosition` failing on-chain with `PositionIsNotEmpty` when the pool has an initialized reward slot. `remove_all_liquidity` updates the position's reward checkpoints inside the transaction, which can leave pending rewards even when the fetched position showed none, and `close_position` requires all pending rewards to be zero. Both endpoints now claim rewards from every initialized reward slot (creating the owner's reward token account idempotently) between removing liquidity and closing the position, and unwrap wSOL when a reward mint is native SOL.
- Fixed `mergePosition` failing on compounding pools with an "insufficient funds" token transfer error in the final `addLiquidity` instruction. The re-deposit liquidity delta was computed against the pre-removal pool state, but on-chain the add executes after the removal and prices the delta (rounded up) against the post-removal reserves and liquidity, which could require more tokens than the removal returned (rounded down). The delta is now computed against the post-removal pool state.

### Added

- Added optional `isSkipReward` to `MergePositionParams` and `RemoveAllLiquidityAndClosePositionParams`, forwarded to the embedded `claimReward` instructions for pools with frozen reward vaults (skipping forfeits those rewards).

### Changed

- `mergePosition` and `removeAllLiquidityAndClosePosition` omit the reward claim (and reward token account creation) for a reward slot when the campaign is fully settled through `rewardDurationEnd` and the position has no pending rewards with an up-to-date reward checkpoint, since such a slot can never accrue again inside the transaction.

## damm_v2_sdk [1.4.6]

### Changed

- Synced the IDL and bankrun program fixture to cp_amm 0.2.3.
- **Breaking:** `getBaseFeeParams` no longer takes `tokenBDecimal` or `activationType`. Those arguments were only used to encode RateLimiter params, which this helper now rejects.

### Deprecated

- Deprecated `BaseFeeMode.RateLimiter` for new configs and new pools. `getBaseFeeParams`, `validatePoolFees`, `createCustomPool`, `createCustomPoolWithDynamicConfig`, and `createPool` reject RateLimiter. Existing RateLimiter pools still quote and swap. `getRateLimiterParams` and the rate-limiter encode/decode helpers remain for those pools.

## damm_v2_sdk [1.4.5]

### Added

- Added `getPositionsByUserAndTokenMint` endpoint to fetch a user's positions in pools that contain a given token mint on either side of the pair. Resolves the user's positions first and filters by their pools' mints, so it never scans the program's pool accounts.
- Added `fetchPoolStatesByTokenBMint` endpoint, the tokenB-side counterpart of `fetchPoolStatesByTokenAMint`.
- Added `fetchPoolStatesByTokenMint` endpoint to fetch pools containing a mint on either side of the pair (both memcmp scans in parallel, deduplicated).
- Added `POOL_TOKEN_A_MINT_OFFSET` and `POOL_TOKEN_B_MINT_OFFSET` constants for the Pool account memcmp filters, verified against the program in tests.

## damm_v2_sdk [1.4.4]

### Added

- Added `updateDelegatePermission` endpoint to grant or revoke delegate permissions on a position. It SPL-approves the delegate on the position NFT account and sets the on-chain delegate permission bitmask in a single transaction.
- Added `withdrawDeadLiquidityReward` endpoint to withdraw the reward share attributable to a compounding pool's permanent dead liquidity. Only valid for `CollectFeeMode.Compounding` pools.
- Added `PositionDelegatePermission` enum and `encodeDelegatePermissions` helper to build the delegate permission bitmask.
- Added `UpdateDelegatePermissionParams` and `WithdrawDeadLiquidityRewardParams` types.

### Changed

- Bumped the IDL and program fixture: the signer account on position instructions (`addLiquidity`, `removeLiquidity`, `removeAllLiquidity`, `claimPositionFee`, `claimReward`, `lockPosition`, `lockInnerPosition` and `permanentLockPosition`) was renamed from `owner` to `signer` so a delegate can sign. SDK parameter interfaces are unchanged.

## damm_v2_sdk [1.4.3]

### Changed

- Fixed `createPool`, `createCustomPool` and `createCustomPoolWithDynamicConfig` functions to use `collectFeeMode` to determine if liquidity delta should be subtracted by `DEAD_LIQUIDITY`.

## damm_v2_sdk [1.4.2]

### Changed

- **Breaking:** `getBaseFeeParams`'s `feeMarketCapSchedulerParam` and the underlying `getFeeMarketCapSchedulerParams` now take `priceMultiple` instead of `startingMarketCap` + `endingMarketCap`.

## damm_v2_sdk [1.4.1]

### Fixed

- Fixed `validateFeeRateLimiter` function to order.

## damm_v2_sdk [1.4.0]

### Changed

- Added new `getStaticConfigs` state function to return public keys and static config states.

## damm_v2_sdk [1.3.9] [PR #103](https://github.com/MeteoraAg/damm-v2-sdk/pull/103)

### Changed

- Changed `getStaticConfigs` state function to use `PublicKey.default` instead of a hardcoded public key.
- Changed `getBaseFeeParams` function to use `startingMarketCap` and `endingMarketCap` instead of `sqrtPriceStepBps`.

## damm_v2_sdk [1.3.8]

### Added

- Added new `getStaticConfigs` state function to fetch all static config public keys where vault and creator authority are default.

## damm_v2_sdk [1.3.7] [PR #101](https://github.com/MeteoraAg/damm-v2-sdk/pull/101)

### Added

- Added new `CollectFeeMode.Compounding` mode — a constant-product (x \* y = k) liquidity mode where a configurable percentage of trading fees are compounded back into pool liquidity (as token B), with the remaining fees available for claiming. Pools with compounding mode do not use price ranges.
- Added `LiquidityHandler` interface and two implementations: `CompoundingLiquidityHandler` and `ConcentratedLiquidityHandler`, with a `getLiquidityHandler` factory function that dispatches based on `collectFeeMode`.
- Added `compoundingFeeBps` field to `PoolFeesParams` for configuring the compounding fee split.
- Added `collectFeeMode` parameter to `getLiquidityDelta`, `getDepositQuote`, `getWithdrawQuote`, and `preparePoolCreationParams`.
- Added `tokenAAmount`, `tokenBAmount`, and `liquidity` parameters to `getDepositQuote` and `getWithdrawQuote` for compounding liquidity calculations.

### Changed

- Rewrote `swapQuote.ts` to use `LiquidityHandler` abstraction, supporting both concentrated and compounding liquidity modes.
- Fee structure: `tradingFee` split into `claimingFee` + `compoundingFee` in `SwapResult2`, `FeeOnAmountResult`, and `SplitFees` types.
- Renamed `PoolVersion` enum to `LayoutVersion`.
- `PoolFeesParams.padding` changed from `number[]` to `number`.
- `splitFees` and `getFeeOnAmount` no longer accept `hasPartner` parameter.
- `getQuote` `totalFee` now computed as `claimingFee + compoundingFee + protocolFee + referralFee`.
- `getQuote2` return type: `tradingFee` and `partnerFee` replaced with `claimingFee` and `compoundingFee`.
- `collectFeeMode` comment updated: `0: BothToken, 1: OnlyB, 2: Compounding`.
- Liquidity delta and amount functions (`getLiquidityDeltaFromAmountA`, `getLiquidityDeltaFromAmountB`, `getAmountAFromLiquidityDelta`, `getAmountBFromLiquidityDelta`) now accept `collectFeeMode` and dispatch to the appropriate handler.

### Removed

- Removed `claimPartnerFee` endpoint and `ClaimPartnerFeeParams` type.
- Removed `partnerFee` from fee result types (`FeeOnAmountResult`, `SplitFees`, `SwapResult2`).
- Removed `hasPartner` helper function.
- Removed `FEE_PADDING` constant.

## damm_v2_sdk [1.3.6] [PR #100](https://github.com/MeteoraAg/damm-v2-sdk/pull/100)

### Fixed

- Added error message for `DepositTokenNotAcceptedError`

## damm_v2_sdk [1.3.5] [PR #99](https://github.com/MeteoraAg/damm-v2-sdk/pull/99)

### Fixed

- Added validation for `sqrtPrice` in `getDepositQuote` and `getWithdrawQuote` functions

## damm_v2_sdk [1.3.4] [PR #98](https://github.com/MeteoraAg/damm-v2-sdk/pull/98)

### Fixed

- Always `createAssociatedTokenAccountIdempotentInstruction` when creating transactions that require ATAs since the user may close their ATA after the transaction is crafted and before the transaction is executed.

## damm_v2_sdk [1.3.3] [PR #97](https://github.com/MeteoraAg/damm-v2-sdk/pull/97)

### Added

- Added `innerPosition` parameter to `lockPosition` function and made `vestingAccount` optional to allow locking inner position without vesting account
- Added `innerVestingLiquidityPercentage` parameter to `splitPosition` function to allow splitting inner position with vesting schedule

### Fixed

- Fixed vesting helper functions to fetch from `innerVesting` states

## damm_v2_sdk [1.3.2]

### Fixed

- Fixed `fundReward` function to include pre instructions

## damm_v2_sdk [1.3.1] [PR #96](https://github.com/MeteoraAg/damm-v2-sdk/pull/96)

### Changed

- Bumped IDL version to `0.1.7`
- Updated operator tests

## damm_v2_sdk [1.3.0] [PR #94](https://github.com/MeteoraAg/damm-v2-sdk/pull/94)

### Changed

- Fixed `initializeReward` function to parse in `remainingAccounts`

## damm_v2_sdk [1.2.10]

### Changed

- Fixed `fundReward` function to use params instead of `tokenProgram`

## damm_v2_sdk [1.2.8] [PR #93](https://github.com/MeteoraAg/damm-v2-sdk/pull/93)

### Added

- Optional `receiver` parameter to `swap` and `swap2` endpoints to allow specifying the receiver of the input and output tokens

## damm_v2_sdk [1.2.8]

### Changed

- Cleaned up unused parameters in `getBaseFeeHandler`, `getTotalTradingFeeFromIncludedFeeAmount` and `getTotalTradingFeeFromExcludedFeeAmount` functions
- Cleaned up unused parameters in `getQuote2` function
- Cleaned up unused parameters in `swapQuoteExactInput`, `swapQuoteExactOutput`, `swapQuotePartialInput` functions
- Created a type `DecodedPoolFees` to store the decoded pool fees from Pod Aligned format

## damm_v2_sdk [1.2.7] [PR #85](https://github.com/MeteoraAg/damm-v2-sdk/pull/85)

### Added

- Added `fetchPoolFees` state function to fetch and decode the pool fees from Pod Aligned format
- Added 2 new base fee modes: `FeeMarketCapSchedulerLinear` and `FeeMarketCapSchedulerExponential`
- Added encode and decode functions for Fee Time Scheduler, Fee Market Cap Scheduler and Fee Rate Limiter to encode and decode the base fee parameters between Borsh format and Pod Aligned formats

### Changed

- Added `feeMarketCapSchedulerParam` parameters to `getBaseFeeParams` function
- Changed `feeSchedulerParam` to `feeTimeSchedulerParam` in `getBaseFeeParams` function
- Improved validation for pool fee parameters
- Changed `getBaseFeeHandler` interface
- Bumped Pool Version from V0 (Max fee 50%) to V1 (Max fee 99%)

## damm_v2_sdk [1.2.6]

### Changed

- Moved `getCurrentPoint` in `if` statement to reduce unnecessary RPC calls

## damm_v2_sdk [1.2.5] [PR #84](https://github.com/MeteoraAg/damm-v2-sdk/pull/84)

### Added

- Added an `if` statement to check if the `baseFeeMode` is `RateLimiter` in `swap` and `swap2` endpoints

## damm_v2_sdk [1.2.4] [PR #81](https://github.com/MeteoraAg/damm-v2-sdk/pull/81)

### Added

- Added `fetchPoolStatesByTokenAMint` endpoint to fetch all Pool states by tokenAMint

## damm_v2_sdk [1.2.3] [PR #80](https://github.com/MeteoraAg/damm-v2-sdk/pull/80)

### Added

- Added `initializeReward` endpoint to initialize a reward for a pool
- Added `initializeAndFundReward` endpoint to initialize and fund a reward for a pool

### Changed

- Changed `getUnclaimReward` helper function name to `getUnClaimLpFee`
- Included `funder`, `creator` and `rewardMintProgram` parameters to `InitializeRewardParams`
- Changed from `admin` to `signer` in `updateRewardDuration` and `updateRewardFunder` endpoints
- Included `rewardMint`, `rewardVault` and `rewardMintProgram` parameters to `fundReward` endpoint
- Changed from `skipReward` to `isSkipReward` in `withdrawIneligbleReward` endpoint

## damm_v2_sdk [1.2.2]

### Fixed

- Added `tokenProgram` parameter to `getTokenDecimals`

## damm_v2_sdk [1.2.1]

### Fixed

- Fixed rate limiter parameters in `getBaseFeeParams`

## damm_v2_sdk [1.2.0] [PR #79](https://github.com/MeteoraAg/damm-v2-sdk/pull/79)

### Changed

- Changed the IDL export type

## damm_v2_sdk [1.1.9] [PR #78](https://github.com/MeteoraAg/damm-v2-sdk/pull/78)

### Fixed

- Fixed fee scheduler validation for `getMinBaseFeeNumerator`
- Added checks for Alpha Vault fee in `getBaseFeeNumerator`

## damm_v2_sdk [1.1.8] [PR #77](https://github.com/MeteoraAg/damm-v2-sdk/pull/77)

### Added

- Added `poolState` to `SwapParams` and `Swap2Params` to allow passing in the pool state to atomically fetch the pool state

## damm_v2_sdk [1.1.7] [PR #76](https://github.com/MeteoraAg/damm-v2-sdk/pull/76)

### Changed

- Updated the order of liqudiity delta and sqrt prices in `getAmountAFromLiquidityDelta` and `getAmountBFromLiquidityDelta`

## damm_v2_sdk [1.1.6] [PR #74](https://github.com/MeteoraAg/damm-v2-sdk/pull/74)

### Added

- Add new `swap2` endpoint to allow swap with 3 different swap modes: ExactIn, ExactOut, PartialFill
- Add new `getQuote2` endpoint to allow getting swap quotes for different swap modes: ExactIn, ExactOut, PartialFill
- Add `rateLimiter` fee calculation in swap and get quote endpoints
- Added `SYSVAR_INSTRUCTIONS_PUBKEY` to remaining accounts if rate limiter is applied for `swap` and `swap2` endpoints

### Changed

- Updated `getBaseFeeParams` to include rate limiter parameters
- Refactored `getFeeSchedulerParams` to be compatible with different pool versions
- Added `getRateLimiterParams` to prepare rate limiter parameters
- Changed `getQuote` quote calculation with `getSwapResultFromExactInput`

## damm_v2_sdk [1.1.5] [PR #68](https://github.com/MeteoraAg/damm-v2-sdk/pull/68)

### Added

- Add new function `splitPosition2` to allow split position via numerator

## damm_v2_sdk [1.1.0] [PR #59](https://github.com/MeteoraAg/damm-v2-sdk/pull/59)

### Added

- Add new function `splitPosition` to allow split position which splits the position's unlocked liquidity, locked liquidity, fee and reward

### Changed

- `ClaimRewardParams` now has new field `skipReward` to allow skip reward transfer.
- Removed `protocolFeePercent`, `partnerFeePercent` and `referralFeePercent` from `PoolFeesParams` and replaced with `padding[]` field.

## damm_v2_sdk [1.0.9] [PR #54](https://github.com/MeteoraAg/damm-v2-sdk/pull/54)

### Added

- Add new function `claimPositionFee2` to allow claim position fee
