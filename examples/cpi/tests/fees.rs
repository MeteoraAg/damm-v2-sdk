mod common;

use common::*;
use cpi_example::{accounts, instruction};
use solana_signer::Signer;

#[test]
fn claims_position_fees() {
    let mut market = Market::new(BOTH_TOKENS);
    market.trade();
    let owner = market.creator.insecure_clone();
    let before =
        [market.token_a, market.token_b].map(|token| market.balance(&token, &owner.pubkey()));

    let shared = market.remove_liquidity_accounts(&owner.pubkey(), &market.position);
    let claim = cpi_instruction(
        accounts::ClaimPositionFee {
            pool_authority: shared.pool_authority,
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
        instruction::ClaimPositionFee {},
    );
    market.send(claim, &[&owner]).unwrap();

    assert!(market.balance(&market.token_a, &owner.pubkey()) > before[0]);
    assert!(market.balance(&market.token_b, &owner.pubkey()) > before[1]);
}
