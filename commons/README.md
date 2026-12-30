# damm-v2-commons

Off-chain math, quotes, account state, and PDA helpers for the DAMM v2 program. The crate is `publish = false`. Depend on it from git.

The `solana-v3` and `solana-v4` features select the Solana crates Anchor builds against, and `solana-v3` is the default. Anchor does not compile with both on, so a crate on Anchor's `solana-v4` feature depends on this one with `default-features = false, features = ["solana-v4"]`. The crate needs Anchor 1.2.1 or later.

`quote_exact_in`, `quote_partial_fill` and `quote_exact_out` follow the three modes of the on-chain `swap2`, trading and transfer fees included. They are snapshot calculations: each returns the next price, but does not apply the reserve, fee, reward and dynamic-fee writes of the swap. Fetch the pool again before quoting another swap. Pass `swapper` to honor the pre-activation whitelist; `None` is conservative and does not bypass activation. The result has the amounts of the `EvtSwap2` event under the same names: compare `excluded_transfer_fee_amount_out` with a minimum output, and `included_transfer_fee_amount_in` with a maximum input.

`calculate_concentrated_initial_sqrt_price` returns the initial price at which a new pool takes both token amounts. `calculate_compounding_initial_sqrt_price_and_liquidity` does the same for a compounding pool and also returns its liquidity.

`cp_amm::client::{accounts, args}` from `declare_program!` give each instruction's accounts and arguments. There is no RPC client and no higher-level instruction builder.

Pinned to DAMM v2 release 0.2.6. The LiteSVM tests load the binary under `tests/fixtures/` at the repository root.
