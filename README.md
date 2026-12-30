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
