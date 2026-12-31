//! Quote-vs-execution parity: set up a pool in LiteSVM with the real program
//! binary, quote each swap mode, execute `swap2`, and assert the quote matches
//! what the program did.

use crate::common::*;
use anchor_lang::solana_program::pubkey::Pubkey;
use damm_v2_commons::cp_amm::types;
use damm_v2_commons::*;
use solana_signer::Signer;

#[test]
fn quotes_match_onchain_swaps_with_a_time_scheduler() {
    for collect_fee_mode in COLLECT_FEE_MODES {
        for activation_type in [ActivationType::Slot, ActivationType::Timestamp] {
            for base_fee in [
                time_scheduler(BaseFeeMode::FeeTimeSchedulerLinear, 4 * ONE_PERCENT),
                time_scheduler(BaseFeeMode::FeeTimeSchedulerExponential, 1_000),
            ] {
                let mut market = create_funded_market();
                let pool = initialize_customizable_pool(
                    &mut market,
                    types::InitializeCustomizablePoolParameters {
                        activation_type: activation_type.into(),
                        ..pool_parameters(collect_fee_mode, base_fee)
                    },
                );
                assert_quotes_match_over_time(&mut market, pool);
            }
        }
    }
}

#[test]
fn quotes_match_onchain_swaps_with_a_market_cap_scheduler() {
    for collect_fee_mode in COLLECT_FEE_MODES {
        for base_fee in [
            market_cap_scheduler(BaseFeeMode::FeeMarketCapSchedulerLinear, 4_000_000),
            market_cap_scheduler(BaseFeeMode::FeeMarketCapSchedulerExponential, 100),
        ] {
            let mut market = create_funded_market();
            let pool = initialize_customizable_pool(
                &mut market,
                pool_parameters(collect_fee_mode, base_fee),
            );
            assert_quotes_match_over_time(&mut market, pool);
        }
    }
}

#[test]
fn quotes_match_onchain_swaps_with_a_dynamic_fee() {
    for collect_fee_mode in COLLECT_FEE_MODES {
        let mut market = create_funded_market();
        let mut params = pool_parameters(collect_fee_mode, fixed_fee(ONE_PERCENT));
        params.pool_fees.dynamic_fee = Some(types::DynamicFeeParameters {
            bin_step: BIN_STEP_BPS_DEFAULT,
            bin_step_u128: u128::from_le_bytes(BIN_STEP_U128_DEFAULT_LE_BYTES),
            filter_period: 10,
            decay_period: 120,
            reduction_factor: 5_000,
            max_volatility_accumulator: 14_460_000,
            variable_fee_control: 956,
        });
        let pool = initialize_customizable_pool(&mut market, params);

        assert_quotes_match_over_time(&mut market, pool);

        let dynamic_fee = load_pool(&market, pool).pool_fees.dynamic_fee;
        assert!(dynamic_fee.get_variable_fee().unwrap() > 0);
    }
}

#[test]
fn quotes_match_onchain_swaps_of_an_existing_rate_limiter_pool() {
    for collect_fee_mode in COLLECT_FEE_MODES {
        let mut market = create_funded_market();
        let base_fee = time_scheduler(BaseFeeMode::FeeTimeSchedulerLinear, 4 * ONE_PERCENT);
        let pool =
            initialize_customizable_pool(&mut market, pool_parameters(collect_fee_mode, base_fee));
        let mut state = load_pool(&market, pool);
        state.pool_fees.base_fee.base_fee_info.data[8] = BaseFeeMode::RateLimiter.into();
        store_pool(&mut market, pool, &state);

        assert_quotes_match_over_time(&mut market, pool);
    }
}

#[test]
fn quotes_match_onchain_swaps_at_the_max_fee_of_each_version() {
    for (fee_version, max_fee_numerator) in [(0, MAX_FEE_NUMERATOR_V0), (1, MAX_FEE_NUMERATOR_V1)] {
        let mut market = create_funded_market();
        let pool = initialize_customizable_pool(
            &mut market,
            pool_parameters(CollectFeeMode::OnlyB, fixed_fee(MAX_FEE_NUMERATOR_V1)),
        );
        let mut state = load_pool(&market, pool);
        state.fee_version = fee_version;
        store_pool(&mut market, pool, &state);

        let quote = assert_quote_matches_execution(
            &mut market,
            pool,
            SwapMode::ExactIn,
            1_000_000_000,
            false,
        );
        let fee = quote.swap_result.included_fee_input_amount
            - quote.swap_result.excluded_fee_input_amount;
        assert_eq!(fee, max_fee_numerator);
    }
}

#[test]
fn quotes_match_onchain_swaps_with_a_transfer_fee() {
    for collect_fee_mode in COLLECT_FEE_MODES {
        let mut market = create_funded_market_with_transfer_fee_a();
        let pool = initialize_customizable_pool(
            &mut market,
            pool_parameters(collect_fee_mode, fixed_fee(ONE_PERCENT)),
        );
        for swap_mode in SWAP_MODES {
            let sell = assert_quote_matches_execution(&mut market, pool, swap_mode, 50_000, true);
            assert!(
                sell.included_transfer_fee_amount_in > sell.swap_result.included_fee_input_amount
            );

            let buy = assert_quote_matches_execution(&mut market, pool, swap_mode, 30_000, false);
            assert!(buy.excluded_transfer_fee_amount_out < buy.included_transfer_fee_amount_out);
        }
    }
}

fn initialize_narrow_pool(market: &mut Market, collect_fee_mode: CollectFeeMode) -> Pubkey {
    initialize_customizable_pool(
        market,
        types::InitializeCustomizablePoolParameters {
            sqrt_min_price: SQRT_PRICE_ONE / 10 * 9,
            sqrt_max_price: SQRT_PRICE_ONE / 10 * 11,
            ..pool_parameters(collect_fee_mode, fixed_fee(ONE_PERCENT))
        },
    )
}

#[test]
fn quote_partial_fill_stops_at_the_end_of_the_price_range() {
    for collect_fee_mode in [CollectFeeMode::BothToken, CollectFeeMode::OnlyB] {
        for a_to_b in [true, false] {
            let mut market = create_funded_market_with_transfer_fee_a();
            let pool = initialize_narrow_pool(&mut market, collect_fee_mode);
            let state = load_pool(&market, pool);

            let quote = assert_quote_matches_execution(
                &mut market,
                pool,
                SwapMode::PartialFill,
                RESERVE,
                a_to_b,
            );

            assert!(quote.swap_result.amount_left > 0);
            assert!(quote.included_transfer_fee_amount_in < RESERVE);
            let range_end = if a_to_b {
                state.sqrt_min_price
            } else {
                state.sqrt_max_price
            };
            assert_eq!(quote.swap_result.next_sqrt_price, range_end);
        }
    }
}

#[test]
fn quotes_fail_past_the_price_range_with_the_program_error() {
    let mut market = create_funded_market();
    let pool = initialize_narrow_pool(&mut market, CollectFeeMode::BothToken);

    for swap_mode in [SwapMode::ExactIn, SwapMode::ExactOut] {
        for amount in [RESERVE / 7, RESERVE] {
            for a_to_b in [true, false] {
                let anchor_lang::error::Error::AnchorError(err) =
                    quote(&market, pool, swap_mode, amount, a_to_b, false).unwrap_err()
                else {
                    panic!("expected a program error");
                };
                let logs =
                    execute_swap_expect_failure(&mut market, pool, swap_mode, amount, a_to_b);
                assert!(
                    logs.iter().any(|log| log.contains(&err.error_name)),
                    "expected {}, got {logs:#?}",
                    err.error_name
                );
            }
        }
    }
}

fn assert_pool_disabled(market: &mut Market, pool: Pubkey) {
    let err = quote(market, pool, SwapMode::ExactIn, 1_000, true, false).unwrap_err();
    assert_eq!(err, PoolError::PoolDisabled.into());
    let logs = execute_swap_expect_failure(market, pool, SwapMode::ExactIn, 1_000, true);
    assert!(
        logs.iter().any(|log| log.contains("PoolDisabled")),
        "expected PoolDisabled, got {logs:#?}"
    );
}

#[test]
fn quotes_respect_the_activation_point_and_the_whitelisted_vault() {
    for activation_type in [ActivationType::Slot, ActivationType::Timestamp] {
        let mut market = create_funded_market();
        let pool = initialize_customizable_pool(
            &mut market,
            types::InitializeCustomizablePoolParameters {
                activation_type: activation_type.into(),
                ..pool_parameters(CollectFeeMode::BothToken, fixed_fee(ONE_PERCENT))
            },
        );
        let buffer = get_activation_buffer(activation_type.into()).unwrap();
        let mut open = load_pool(&market, pool);
        open.activation_point += buffer + 1;
        let mut whitelisted = open;
        whitelisted.whitelisted_vault = market.swapper.pubkey();

        store_pool(&mut market, pool, &whitelisted);
        assert_pool_disabled(&mut market, pool);

        advance_clock(&mut market.svm, buffer);
        assert_quote_matches_execution(&mut market, pool, SwapMode::ExactIn, 1_000, true);
        store_pool(&mut market, pool, &open);
        assert_pool_disabled(&mut market, pool);

        advance_clock(&mut market.svm, 1);
        assert_quote_matches_execution(&mut market, pool, SwapMode::ExactIn, 1_000, true);
    }
}

#[test]
fn quotes_fail_for_a_disabled_pool() {
    let mut market = create_funded_market();
    let pool = initialize_customizable_pool(
        &mut market,
        pool_parameters(CollectFeeMode::BothToken, fixed_fee(ONE_PERCENT)),
    );
    let mut state = load_pool(&market, pool);
    state.pool_status = PoolStatus::Disable.into();
    store_pool(&mut market, pool, &state);

    for swap_mode in SWAP_MODES {
        let err = quote(&market, pool, swap_mode, 1_000, true, false).unwrap_err();
        assert_eq!(err, PoolError::PoolDisabled.into());
    }
}

#[test]
fn quotes_fail_without_an_amount_or_liquidity() {
    let mut market = create_funded_market();
    let pool = initialize_customizable_pool(
        &mut market,
        pool_parameters(CollectFeeMode::BothToken, fixed_fee(ONE_PERCENT)),
    );
    for swap_mode in SWAP_MODES {
        let err = quote(&market, pool, swap_mode, 0, true, false).unwrap_err();
        assert_eq!(err, PoolError::AmountIsZero.into());
    }

    let mut state = load_pool(&market, pool);
    state.liquidity = 0;
    store_pool(&mut market, pool, &state);
    for swap_mode in SWAP_MODES {
        for a_to_b in [true, false] {
            assert!(quote(&market, pool, swap_mode, 1_000, a_to_b, false).is_err());
        }
    }
}
