# Meteora Constant Product AMM SDK (DAMM V2 SDK)

A TypeScript SDK for interacting with the DAMM V2 on Meteora

## Overview

This SDK provides a set of tools and methods to interact with the [Meteora DAMM-V2](https://docs.meteora.ag/developer-guides/damm-v2). It simplifies common operations like creating pools, managing positions, adding/removing liquidity, swapping tokens, and claiming rewards.

For detailed technical documentation, please refer to [docs.md](./docs.md).

## Installation

```bash
pnpm install @meteora-ag/cp-amm-sdk
# or
yarn add @meteora-ag/cp-amm-sdk
```

### Initialization

```typescript
import { createSolanaRpc } from "@solana/kit";
import { CpAmm } from "@meteora-ag/cp-amm-sdk";

// Initialize an RPC connection to the Solana network
const rpc = createSolanaRpc("https://api.mainnet-beta.solana.com");

// Create a new instance of the CpAmm SDK
const cpAmm = new CpAmm(rpc);
```

### Test

```
pnpm install
pnpm test
```

## Rust

`damm-v2-commons` in [commons/](./commons) is for Rust integrators such as aggregators. It is not on crates.io; depend on it from git:

```toml
[dependencies]
damm-v2-commons = { git = "https://github.com/MeteoraAg/damm-v2-sdk" }
```

It needs Anchor 1.2.1 or later and builds against the Solana 3 crates by default. Anchor does not compile with its `solana-v3` and `solana-v4` features both on, so a crate on `solana-v4` turns the default off:

```toml
[dependencies]
damm-v2-commons = { git = "https://github.com/MeteoraAg/damm-v2-sdk", default-features = false, features = ["solana-v4"] }
```

It provides the `declare_program!(cp_amm)` types and instruction structs, PDAs and constants, `quote_exact_in`, `quote_partial_fill` and `quote_exact_out`, Token-2022 transfer-fee helpers, and the initial price of a new pool from its token amounts.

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

## CPI Example

[`examples/cpi`](./examples/cpi) is an Anchor program that calls each user-facing DAMM v2 instruction by CPI, signed by the user's wallet.

## Deployments

- Mainnet-beta: cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG
- Devnet: cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG

## Faucets

https://faucet.raccoons.dev/

## License

This SDK is released under the [MIT License](./LICENSE).

The on-chain DAMM v2 program is licensed separately and is not covered by this MIT license.
