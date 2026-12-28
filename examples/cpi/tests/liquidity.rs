mod common;

use common::*;
use cpi_example::{
    accounts,
    cp_amm::{
        accounts::Position as PositionState,
        types::{AddLiquidityParameters, RemoveLiquidityParameters},
    },
    instruction,
};
use solana_signer::Signer;

#[test]
fn adds_and_removes_liquidity() {
    let mut market = Market::new(BOTH_TOKENS);
    let user = market.funded_wallet(1_000 * TOKENS);
    let position = market.create_position(&user);
    let owner = user.pubkey();

    // The two instructions have the same accounts, except that adding has no pool authority.
    let shared = market.remove_liquidity_accounts(&owner, &position);
    let add = cpi_instruction(
        accounts::AddLiquidity {
            pool: shared.pool,
            position: shared.position,
            token_a_account: shared.token_a_account,
            token_b_account: shared.token_b_account,
            token_a_vault: shared.token_a_vault,
            token_b_vault: shared.token_b_vault,
            token_a_mint: shared.token_a_mint,
            token_b_mint: shared.token_b_mint,
            position_nft_account: shared.position_nft_account,
            signer: shared.signer,
            token_a_program: shared.token_a_program,
            token_b_program: shared.token_b_program,
            cp_amm_event_authority: shared.cp_amm_event_authority,
            cp_amm_program: shared.cp_amm_program,
        },
        instruction::AddLiquidity {
            params: AddLiquidityParameters {
                liquidity_delta: liquidity(900 * TOKENS),
                token_a_amount_threshold: 900 * TOKENS,
                token_b_amount_threshold: 900 * TOKENS,
            },
        },
    );
    market.send(add, &[&user]).unwrap();

    let added: PositionState = market.state(&position.address);
    assert_eq!(added.unlocked_liquidity, liquidity(900 * TOKENS));
    let balances = |market: &Market| {
        [market.token_a, market.token_b].map(|token| market.balance(&token, &owner))
    };
    let after_add = balances(&market);
    assert!(after_add.iter().all(|amount| *amount < 101 * TOKENS));

    let remove = cpi_instruction(
        market.remove_liquidity_accounts(&owner, &position),
        instruction::RemoveLiquidity {
            params: RemoveLiquidityParameters {
                liquidity_delta: liquidity(300 * TOKENS),
                token_a_amount_threshold: 290 * TOKENS,
                token_b_amount_threshold: 290 * TOKENS,
            },
        },
    );
    market.send(remove, &[&user]).unwrap();

    let removed: PositionState = market.state(&position.address);
    assert_eq!(removed.unlocked_liquidity, liquidity(600 * TOKENS));
    let after_remove = balances(&market);
    assert!(after_remove[0] >= after_add[0] + 290 * TOKENS);
    assert!(after_remove[1] >= after_add[1] + 290 * TOKENS);

    let remove_all = market.remove_all_liquidity(&owner, &position);
    market.send(remove_all, &[&user]).unwrap();

    let emptied: PositionState = market.state(&position.address);
    assert_eq!(emptied.unlocked_liquidity, 0);
    let after_all = balances(&market);
    assert!(after_all[0] >= after_remove[0] + 590 * TOKENS);
    assert!(after_all[1] >= after_remove[1] + 590 * TOKENS);
}
