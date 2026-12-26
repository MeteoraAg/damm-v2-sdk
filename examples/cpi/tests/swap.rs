mod common;

use anchor_lang::error::ErrorCode;
use common::*;
use cpi_example::cp_amm::{self, error::CpAmmError};
use solana_signer::Signer;

#[test]
fn swaps_and_returns_the_amount_received() {
    let mut market = Market::new(BOTH_TOKENS);
    let user = market.funded_wallet(100 * TOKENS);
    let (token_a, token_b) = (market.token_a, market.token_b);

    for (input, output) in [(token_a, token_b), (token_b, token_a)] {
        let input_before = market.balance(&input, &user.pubkey());
        let output_before = market.balance(&output, &user.pubkey());

        let swap = market.swap(&user.pubkey(), (&input, &output), 10 * TOKENS, 9 * TOKENS);
        let metadata = market.send(swap, &[&user]).unwrap();

        let received = market.balance(&output, &user.pubkey()) - output_before;
        assert!(received >= 9 * TOKENS);
        assert_eq!(
            market.balance(&input, &user.pubkey()),
            input_before - 10 * TOKENS
        );
        assert_eq!(metadata.return_data.data, received.to_le_bytes());
    }
}

#[test]
fn swap_fails_below_the_minimum_amount_out() {
    let mut market = Market::new(BOTH_TOKENS);
    let user = market.funded_wallet(100 * TOKENS);
    let (token_a, token_b) = (market.token_a, market.token_b);

    let swap = market.swap(
        &user.pubkey(),
        (&token_a, &token_b),
        10 * TOKENS,
        10 * TOKENS,
    );
    let failure = market.send(swap, &[&user]).unwrap_err();

    assert_custom_error(failure, CpAmmError::ExceededSlippage);
}

#[test]
fn swap_rejects_another_program_in_place_of_damm_v2() {
    let mut market = Market::new(BOTH_TOKENS);
    let user = market.funded_wallet(100 * TOKENS);
    let (token_a, token_b) = (market.token_a, market.token_b);

    let mut swap = market.swap(&user.pubkey(), (&token_a, &token_b), 10 * TOKENS, 0);
    replace_account(&mut swap, cp_amm::ID, cpi_example::ID);
    let failure = market.send(swap, &[&user]).unwrap_err();

    assert_custom_error(failure, ErrorCode::InvalidProgramId);
}
