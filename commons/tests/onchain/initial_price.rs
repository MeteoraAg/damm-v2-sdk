//! Initial price parity: create a pool at the calculated price and assert the
//! program takes the token amounts the price was calculated from.

use crate::common::*;
use damm_v2_commons::cp_amm::types;
use damm_v2_commons::*;

const AMOUNTS: [(u64, u64); 5] = [
    (RESERVE, RESERVE),
    (RESERVE, 3 * RESERVE),
    (RESERVE, 1_000_003),
    (1_000_003, RESERVE),
    (123_456_789, 987_654_321),
];

/// The pool rounds each deposit up, and the liquidity was rounded down.
fn assert_takes_amounts(
    params: types::InitializeCustomizablePoolParameters,
    token_a_amount: u64,
    token_b_amount: u64,
) {
    let mut market = create_funded_market();
    let pool = initialize_customizable_pool(&mut market, params);
    for (mint, amount) in [
        (market.token_a_mint, token_a_amount),
        (market.token_b_mint, token_b_amount),
    ] {
        let deposit = token_amount(&market.svm, &derive_token_vault(mint, pool));
        assert!(
            deposit <= amount && amount - deposit <= amount / 100_000 + 1,
            "deposited {deposit} of {amount}"
        );
    }
}

#[test]
fn concentrated_initial_price_takes_both_amounts() {
    for (token_a_amount, token_b_amount) in AMOUNTS {
        let sqrt_price = calculate_concentrated_initial_sqrt_price(
            token_a_amount,
            token_b_amount,
            MIN_SQRT_PRICE,
            MAX_SQRT_PRICE,
        )
        .unwrap();
        // Over the full range, a = L / √P and b = L * √P up to the price bounds.
        let liquidity = u128::from(token_a_amount) * (sqrt_price - 1);
        assert_takes_amounts(
            types::InitializeCustomizablePoolParameters {
                sqrt_price,
                liquidity,
                ..pool_parameters(CollectFeeMode::BothToken, fixed_fee(ONE_PERCENT))
            },
            token_a_amount,
            token_b_amount,
        );
    }
}

#[test]
fn compounding_initial_price_takes_both_amounts() {
    for (token_a_amount, token_b_amount) in AMOUNTS {
        let (sqrt_price, liquidity) =
            calculate_compounding_initial_sqrt_price_and_liquidity(token_a_amount, token_b_amount)
                .unwrap();
        assert_takes_amounts(
            types::InitializeCustomizablePoolParameters {
                sqrt_price,
                liquidity,
                ..pool_parameters(CollectFeeMode::Compounding, fixed_fee(ONE_PERCENT))
            },
            token_a_amount,
            token_b_amount,
        );
    }
}

#[test]
fn no_initial_price_without_both_tokens() {
    for (token_a_amount, token_b_amount) in [(0, 1), (1, 0)] {
        assert!(calculate_concentrated_initial_sqrt_price(
            token_a_amount,
            token_b_amount,
            MIN_SQRT_PRICE,
            MAX_SQRT_PRICE,
        )
        .is_none());
        assert!(calculate_compounding_initial_sqrt_price_and_liquidity(
            token_a_amount,
            token_b_amount
        )
        .is_none());
    }
}
