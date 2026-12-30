//! Off-chain swap quotes: a pure port of the program's `swap2` over the pool
//! account. [`quote_exact_in`], [`quote_partial_fill`] and [`quote_exact_out`]
//! match its three swap modes for the same inputs, including base and dynamic
//! fee, collect-fee mode, referral, and token-2022 transfer fees. They do not
//! mutate the pool; fetch it again before quoting another swap.
use anchor_lang::prelude::*;

use crate::*;

#[derive(Debug, Clone, Copy)]
pub struct QuoteExactInParams<'a> {
    pub pool: &'a Pool,
    /// Input amount before the input mint's transfer fee.
    pub input_amount: u64,
    pub a_to_b: bool,
    pub has_referral: bool,
    /// The swapping wallet, used only for the pre-activation whitelist.
    /// `None` is conservative and does not bypass activation.
    pub swapper: Option<Pubkey>,
    pub clock: &'a Clock,
    /// Raw input mint account data, legacy SPL or Token-2022.
    pub input_mint_data: &'a [u8],
    /// Raw output mint account data, legacy SPL or Token-2022.
    pub output_mint_data: &'a [u8],
}

#[derive(Debug, Clone, Copy)]
pub struct QuoteExactOutParams<'a> {
    pub pool: &'a Pool,
    /// Output amount the user receives, after the output mint's transfer fee.
    pub output_amount: u64,
    pub a_to_b: bool,
    pub has_referral: bool,
    /// The swapping wallet, used only for the pre-activation whitelist.
    /// `None` is conservative and does not bypass activation.
    pub swapper: Option<Pubkey>,
    pub clock: &'a Clock,
    /// Raw input mint account data, legacy SPL or Token-2022.
    pub input_mint_data: &'a [u8],
    /// Raw output mint account data, legacy SPL or Token-2022.
    pub output_mint_data: &'a [u8],
}

/// The amounts of the program's `EvtSwap2`, under the same names.
#[derive(Debug, Clone, Copy)]
pub struct QuoteResult {
    /// The pool-side amounts and fees. `next_sqrt_price` is the pool price
    /// after the swap.
    pub swap_result: SwapResult2,
    /// What the user pays. The program compares it against the maximum input
    /// of an exact-out swap.
    pub included_transfer_fee_amount_in: u64,
    /// Output the pool sends, before the output mint's transfer fee.
    pub included_transfer_fee_amount_out: u64,
    /// What the user receives. The program compares it against the minimum
    /// output of an exact-in or partial-fill swap.
    pub excluded_transfer_fee_amount_out: u64,
}

struct SwapContext {
    fee_mode: FeeMode,
    trade_direction: TradeDirection,
    current_point: u64,
}

fn validate_swap(
    pool: &Pool,
    a_to_b: bool,
    has_referral: bool,
    swapper: Option<&Pubkey>,
    clock: &Clock,
) -> Result<SwapContext> {
    let current_point = get_current_point(pool.activation_type, clock)?;
    require!(
        pool.can_swap(swapper, current_point)?,
        PoolError::PoolDisabled
    );

    let trade_direction = if a_to_b {
        TradeDirection::AtoB
    } else {
        TradeDirection::BtoA
    };
    let collect_fee_mode = pool.get_collect_fee_mode()?;
    Ok(SwapContext {
        fee_mode: FeeMode::get_fee_mode(collect_fee_mode, trade_direction, has_referral),
        trade_direction,
        current_point,
    })
}

/// Quote an exact-in swap. It fails when the input moves the price out of the
/// pool's range, use [`quote_partial_fill`] to stop there.
pub fn quote_exact_in(params: QuoteExactInParams<'_>) -> Result<QuoteResult> {
    let QuoteExactInParams {
        pool,
        input_amount,
        a_to_b,
        has_referral,
        swapper,
        clock,
        input_mint_data,
        output_mint_data,
    } = params;
    let SwapContext {
        fee_mode,
        trade_direction,
        current_point,
    } = validate_swap(pool, a_to_b, has_referral, swapper.as_ref(), clock)?;

    let excluded_transfer_fee_amount_in =
        calculate_transfer_fee_excluded_amount(input_mint_data, clock.epoch, input_amount)?.amount;
    require!(excluded_transfer_fee_amount_in > 0, PoolError::AmountIsZero);

    let mut swap_result = pool.get_swap_result_from_exact_input(
        excluded_transfer_fee_amount_in,
        &fee_mode,
        trade_direction,
        current_point,
    )?;
    swap_result.next_sqrt_price =
        pool.get_next_sqrt_price(&swap_result, &fee_mode, trade_direction)?;

    let excluded_transfer_fee_amount_out = calculate_transfer_fee_excluded_amount(
        output_mint_data,
        clock.epoch,
        swap_result.output_amount,
    )?
    .amount;

    Ok(QuoteResult {
        swap_result,
        included_transfer_fee_amount_in: input_amount,
        included_transfer_fee_amount_out: swap_result.output_amount,
        excluded_transfer_fee_amount_out,
    })
}

/// Quote a partial-fill swap: an exact-in swap that stops at the end of the
/// pool's price range and refunds the rest of the input.
pub fn quote_partial_fill(params: QuoteExactInParams<'_>) -> Result<QuoteResult> {
    let QuoteExactInParams {
        pool,
        input_amount,
        a_to_b,
        has_referral,
        swapper,
        clock,
        input_mint_data,
        output_mint_data,
    } = params;
    let SwapContext {
        fee_mode,
        trade_direction,
        current_point,
    } = validate_swap(pool, a_to_b, has_referral, swapper.as_ref(), clock)?;

    let excluded_transfer_fee_amount_in =
        calculate_transfer_fee_excluded_amount(input_mint_data, clock.epoch, input_amount)?.amount;
    require!(excluded_transfer_fee_amount_in > 0, PoolError::AmountIsZero);

    let mut swap_result = pool.get_swap_result_from_partial_input(
        excluded_transfer_fee_amount_in,
        &fee_mode,
        trade_direction,
        current_point,
    )?;
    require!(
        swap_result.included_fee_input_amount > 0,
        PoolError::AmountIsZero
    );
    swap_result.next_sqrt_price =
        pool.get_next_sqrt_price(&swap_result, &fee_mode, trade_direction)?;

    let excluded_transfer_fee_amount_out = calculate_transfer_fee_excluded_amount(
        output_mint_data,
        clock.epoch,
        swap_result.output_amount,
    )?
    .amount;
    let included_transfer_fee_amount_in = calculate_transfer_fee_included_amount(
        input_mint_data,
        clock.epoch,
        swap_result.included_fee_input_amount,
    )?
    .amount;

    Ok(QuoteResult {
        swap_result,
        included_transfer_fee_amount_in,
        included_transfer_fee_amount_out: swap_result.output_amount,
        excluded_transfer_fee_amount_out,
    })
}

/// Quote an exact-out swap. It fails when the pool cannot fill the output
/// within its price range.
pub fn quote_exact_out(params: QuoteExactOutParams<'_>) -> Result<QuoteResult> {
    let QuoteExactOutParams {
        pool,
        output_amount,
        a_to_b,
        has_referral,
        swapper,
        clock,
        input_mint_data,
        output_mint_data,
    } = params;
    let SwapContext {
        fee_mode,
        trade_direction,
        current_point,
    } = validate_swap(pool, a_to_b, has_referral, swapper.as_ref(), clock)?;

    let included_transfer_fee_amount_out =
        calculate_transfer_fee_included_amount(output_mint_data, clock.epoch, output_amount)?
            .amount;
    require!(
        included_transfer_fee_amount_out > 0,
        PoolError::AmountIsZero
    );

    let mut swap_result = pool.get_swap_result_from_exact_output(
        included_transfer_fee_amount_out,
        &fee_mode,
        trade_direction,
        current_point,
    )?;
    swap_result.next_sqrt_price =
        pool.get_next_sqrt_price(&swap_result, &fee_mode, trade_direction)?;

    let included_transfer_fee_amount_in = calculate_transfer_fee_included_amount(
        input_mint_data,
        clock.epoch,
        swap_result.included_fee_input_amount,
    )?
    .amount;

    Ok(QuoteResult {
        swap_result,
        included_transfer_fee_amount_in,
        included_transfer_fee_amount_out,
        excluded_transfer_fee_amount_out: output_amount,
    })
}
