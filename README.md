# DAMM v2 SDK

TypeScript SDK, Rust crate and Go module for the Meteora DAMM v2 program.

The function reference is in [docs.md](docs.md).

## Installation

```bash
pnpm add @meteora-ag/cp-amm-sdk @solana/kit
# or
npm install @meteora-ag/cp-amm-sdk @solana/kit
```

The SDK is built on [`@solana/kit`](https://github.com/anza-xyz/kit), a peer
dependency. Releases up to 1.6.0 are built on `@solana/web3.js` 1.x; the
changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Client

```typescript
import { createSolanaRpc } from "@solana/kit";
import { CpAmm } from "@meteora-ag/cp-amm-sdk";

const rpc = createSolanaRpc("https://api.mainnet-beta.solana.com");
const cpAmm = new CpAmm(rpc);
```

`CpAmm` builds the instructions of a transaction and reads pool, position, and
config accounts. Builders create a missing associated token account. For
native SOL they wrap the amount being deposited and close the signer's
wrapped-SOL account at the end.

A builder takes a `TransactionSigner` for each account that signs and an
`Address` for every other account, and returns `{ instructions }` with the
signers attached. Put the instructions in a transaction message, then sign
and send it:

```typescript
import {
  appendTransactionMessageInstructions,
  assertIsTransactionWithBlockhashLifetime,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  generateKeyPairSigner,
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

The examples below use this `send`.

## Swap

```typescript
import { getTokenProgram } from "@meteora-ag/cp-amm-sdk";

const poolState = await cpAmm.fetchPoolState(pool);
const currentSlot = await rpc.getSlot().send();
const currentTime = await rpc.getBlockTime(currentSlot).send();
if (currentTime === null) {
  throw new Error("Block time is unavailable");
}
const quote = cpAmm.getQuote({
  inAmount: 1_000_000n,
  inputTokenMint: poolState.tokenAMint,
  slippage: 50, // 0.5%
  poolState,
  currentTime,
  currentSlot,
  tokenADecimal: 6, // replace with the token A mint decimals
  tokenBDecimal: 9, // replace with the token B mint decimals
});

const { instructions } = await cpAmm.swap({
  payer: user,
  pool,
  inputTokenMint: poolState.tokenAMint,
  outputTokenMint: poolState.tokenBMint,
  amountIn: 1_000_000n,
  minimumAmountOut: quote.minSwapOutAmount,
  tokenAVault: poolState.tokenAVault,
  tokenBVault: poolState.tokenBVault,
  tokenAMint: poolState.tokenAMint,
  tokenBMint: poolState.tokenBMint,
  tokenAProgram: getTokenProgram(poolState.tokenAFlag),
  tokenBProgram: getTokenProgram(poolState.tokenBFlag),
  referralTokenAccount: null,
});
await send(instructions, user);
```

## Open a position and add liquidity

```typescript
const poolState = await cpAmm.fetchPoolState(pool);
const positionNft = await generateKeyPairSigner();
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
  owner: user,
  pool,
  positionNft,
  liquidityDelta: depositQuote.liquidityDelta,
  maxAmountTokenA: 1_000_000_000n,
  maxAmountTokenB: depositQuote.outputAmount,
  tokenAAmountThreshold: 1_000_000_000n,
  tokenBAmountThreshold: depositQuote.outputAmount,
  tokenAMint: poolState.tokenAMint,
  tokenBMint: poolState.tokenBMint,
  tokenAProgram: getTokenProgram(poolState.tokenAFlag),
  tokenBProgram: getTokenProgram(poolState.tokenBFlag),
});
await send(instructions, user);
```

## Claim fees

```typescript
const poolState = await cpAmm.fetchPoolState(pool);
const [position] = await cpAmm.getUserPositionByPool(pool, user.address);
const { instructions } = await cpAmm.claimPositionFee({
  owner: user,
  pool,
  position: position.position,
  positionNftAccount: position.positionNftAccount,
  tokenAVault: poolState.tokenAVault,
  tokenBVault: poolState.tokenBVault,
  tokenAMint: poolState.tokenAMint,
  tokenBMint: poolState.tokenBMint,
  tokenAProgram: getTokenProgram(poolState.tokenAFlag),
  tokenBProgram: getTokenProgram(poolState.tokenBFlag),
});
await send(instructions, user);
```

## Rust

`damm-v2-commons` in [commons/](commons) is for Rust integrators such as
aggregators. It is not on crates.io; depend on it from git:

```toml
[dependencies]
damm-v2-commons = { git = "https://github.com/MeteoraAg/damm-v2-sdk" }
```

It needs Anchor 1.2.1 or later and builds against the Solana 3 crates by
default. Anchor does not compile with its `solana-v3` and `solana-v4`
features both on, so a crate on `solana-v4` turns the default off:

```toml
[dependencies]
damm-v2-commons = { git = "https://github.com/MeteoraAg/damm-v2-sdk", default-features = false, features = ["solana-v4"] }
```

It provides the `declare_program!(cp_amm)` types and instruction structs,
PDAs and constants, `quote_exact_in`, `quote_partial_fill` and
`quote_exact_out`, Token-2022 transfer-fee helpers, and the initial price of
a new pool from its token amounts.

```rust
use damm_v2_commons::{anchor_lang::AccountDeserialize, *};

let pool = Pool::try_deserialize(&mut pool_account_data.as_slice())?;
let quote = quote_exact_in(QuoteExactInParams {
    pool: &pool,
    input_amount,
    a_to_b,
    has_referral: false,
    swapper: None,
    clock: &clock,
    input_mint_data: &input_mint_account_data,
    output_mint_data: &output_mint_account_data,
})?;
```

## Go

The Go SDK in [go/](go) has account readers, instruction builders, quotes and
helpers on top of [solana-go](https://github.com/gagliardetto/solana-go):

```bash
go get github.com/MeteoraAg/damm-v2-sdk/go@latest
```

Usage is in [go/README.md](go/README.md).

## CPI Example

[`examples/cpi`](./examples/cpi) is an Anchor program that calls each
user-facing DAMM v2 instruction by CPI, signed by the user's wallet.

## Program addresses

- Mainnet-beta: `cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG`
- Devnet: `cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG`

The IDL is exported as `CpAmmIdl`.

## Development

Node 22 and pnpm; Rust per `rust-toolchain.toml`. Tests run on LiteSVM.

```bash
pnpm install
pnpm lint
pnpm check-types
pnpm test
pnpm build
pnpm generate   # regenerates src/generated from the IDL

cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
```

## License

This SDK is released under the [MIT License](./LICENSE). The on-chain DAMM v2
program is not covered by this license.
