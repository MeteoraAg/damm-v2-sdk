# DAMM v2 CPI Example

An [Anchor](https://www.anchor-lang.com) program that calls DAMM v2. `declare_program!` generates the CPI code from the SDK's IDL, and the tests run against the DAMM v2 binary in [`tests/fixtures`](../../tests/fixtures).

| Instruction | Calls | Signs the CPI |
| --- | --- | --- |
| [`swap`](./src/instructions/swap.rs) | `swap2` | The user |
| [`create_position`](./src/instructions/create_position.rs) | `create_position` | The authority, who pays the rent, and the new NFT mint |
| [`add_liquidity`](./src/instructions/manage_liquidity.rs) | `add_liquidity` | The treasury PDA |
| [`claim_position_fee`](./src/instructions/manage_liquidity.rs) | `claim_position_fee` | The treasury PDA |
| [`remove_liquidity`](./src/instructions/manage_liquidity.rs) | `remove_liquidity` | The treasury PDA |
| [`close_position`](./src/instructions/close_position.rs) | `close_position` | The treasury PDA |
| [`withdraw`](./src/instructions/withdraw.rs) | `transfer_checked` of the token program | The treasury PDA |

The treasury is a PDA of the authority's address. It owns the position NFT and two token accounts. To fund it, send tokens to those accounts. Fees and removed liquidity come back to them, and `withdraw` sends them to the authority. It sends no memo, so the authority's token account must not require one.

## Build and Test

You need Rust and the [Solana CLI](https://solana.com/docs/intro/installation).

```bash
cd examples/cpi
cargo build-sbf
cargo test
```

## Use It in Your Program

1. Copy the instructions you need, and `src/idl/cp_amm.json` into an `idls` folder next to your `Cargo.toml`. In this example `idls/cp_amm.json` is a link to that file.
2. Set your own program ID in `declare_id!`.
3. Replace the authority check with the rule your program needs. Whoever passes it controls the position and the tokens.

Keep these properties when you change the code:

- `Program<'info, CpAmm>` pins the program that receives the signatures.
- DAMM v2 checks its own accounts, and it pays to any token account it is given. Your program has to check who owns the destination.
- The caller sets the amount limits. Quote off-chain with the SDK and pass the limit in. A limit calculated on-chain from the pool's current price moves with that price and protects nothing.
- Call `reload()` on a token account before you read its balance after a CPI.

The [CPI guide](https://docs.meteora.ag/developer-guides/damm-v2/rust-integration/cpi) covers the other instructions. This program is an example and has not been audited.
