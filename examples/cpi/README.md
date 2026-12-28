# DAMM v2 CPI Example

An [Anchor](https://www.anchor-lang.com) program with one instruction for each user-facing instruction of DAMM v2. Each has the same name and arguments, calls DAMM v2 by CPI, and the user's wallet signs. `declare_program!` generates the CPI code from the SDK's IDL, and the tests run against the DAMM v2 binary in [`tests/fixtures`](../../tests/fixtures).

| Area | Instruction | What it does |
| --- | --- | --- |
| Pools | [`initialize_pool`](./src/instructions/initialize_pool.rs) | Create a pool from a static config, with its first position |
| | [`initialize_pool_with_dynamic_config`](./src/instructions/initialize_pool_with_dynamic_config.rs) | Create a pool from a dynamic config |
| | [`initialize_customizable_pool`](./src/instructions/initialize_customizable_pool.rs) | Create a pool without a config |
| Swaps | [`swap2`](./src/instructions/swap2.rs) | Swap, and return the amount received |
| Positions | [`create_position`](./src/instructions/create_position.rs) | Create an empty position |
| | [`split_position2`](./src/instructions/split_position2.rs) | Move a share of a position into another |
| | [`update_delegate_permission`](./src/instructions/update_delegate_permission.rs) | Set what the delegate of a position may do |
| | [`close_position`](./src/instructions/close_position.rs) | Close an empty position |
| Liquidity | [`add_liquidity`](./src/instructions/add_liquidity.rs) | Add liquidity |
| | [`remove_liquidity`](./src/instructions/remove_liquidity.rs) | Remove part of the liquidity |
| | [`remove_all_liquidity`](./src/instructions/remove_all_liquidity.rs) | Remove all unlocked liquidity |
| Fees | [`claim_position_fee`](./src/instructions/claim_position_fee.rs) | Claim trading fees |
| Rewards | [`initialize_reward`](./src/instructions/initialize_reward.rs) | Add a reward to a pool |
| | [`update_reward_funder`](./src/instructions/update_reward_funder.rs) | Change who funds a reward |
| | [`update_reward_duration`](./src/instructions/update_reward_duration.rs) | Change how long later funding lasts |
| | [`fund_reward`](./src/instructions/fund_reward.rs) | Fund a reward |
| | [`claim_reward`](./src/instructions/claim_reward.rs) | Claim a position's reward |
| | [`withdraw_ineligible_reward`](./src/instructions/withdraw_ineligible_reward.rs) | Take back what was emitted while the pool had no liquidity |
| | [`withdraw_dead_liquidity_reward`](./src/instructions/withdraw_dead_liquidity_reward.rs) | Take back the reward of a compounding pool's dead liquidity |
| Locks | [`lock_position`](./src/instructions/lock_position.rs) | Lock liquidity on a schedule kept in a vesting account |
| | [`lock_inner_position`](./src/instructions/lock_inner_position.rs) | Lock liquidity on a schedule kept in the position |
| | [`refresh_vesting`](./src/instructions/refresh_vesting.rs) | Unlock what has vested |
| | [`permanent_lock_position`](./src/instructions/permanent_lock_position.rs) | Lock liquidity forever |

Instructions of the admin and operators are left out, and so are `swap` and `split_position`, which have newer versions. The pool creator signs the reward instructions for reward index 0.

## Build and Test

You need Rust and the [Solana CLI](https://solana.com/docs/intro/installation) 4.1 or later. `--arch v3` builds for SBPF version 3, the only version that mainnet accepts for new programs.

```bash
cd examples/cpi
cargo build-sbf --arch v3
cargo test
```

`idls/cp_amm.json` is a symbolic link. If Git checked it out as a text file, which it can do on Windows, replace it with a copy of `src/idl/cp_amm.json`.

## Use It in Your Program

1. Copy the files you need from `src/instructions`, and `src/idl/cp_amm.json` into an `idls` folder next to your `Cargo.toml`. In this example `idls/cp_amm.json` is a link to that file.
2. Add [`declare_program!(cp_amm);`](https://www.anchor-lang.com/docs/features/declare-program) to your `lib.rs` and the dependencies of [`Cargo.toml`](./Cargo.toml) to yours. The instruction files import `crate::cp_amm`, the module it generates from the IDL.
3. Set your own program ID in `declare_id!`.

Keep these properties when you change the code:

- `Program<'info, CpAmm>` pins the program that receives the signatures.
- The caller sets the amount limits. Quote off-chain with the SDK and pass the limit in. A limit calculated on-chain from the pool's current price moves with that price and protects nothing.
- Call `reload()` on a token account before you read its balance after a CPI.
- DAMM v2 pays fees and liquidity to any token account it is given. When a PDA of your program owns the position, sign with `CpiContext::new_with_signer` and its seeds, and check who owns the receiving token accounts.

The [CPI guide](https://docs.meteora.ag/developer-guides/damm-v2/rust-integration/cpi) explains how to call DAMM v2 from a program. This program is an example and has not been audited.
