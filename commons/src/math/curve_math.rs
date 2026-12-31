use anchor_lang::prelude::*;
use ruint::aliases::U256;

use crate::*;

/// Gets the delta amount_a for given liquidity and price range
///
/// # Formula
///
/// * `Δa = L * (1 / √P_lower - 1 / √P_upper)`
/// * i.e. `L * (√P_upper - √P_lower) / (√P_upper * √P_lower)`
pub fn get_delta_amount_a_unsigned_unchecked(
    lower_sqrt_price: u128,
    upper_sqrt_price: u128,
    liquidity: u128,
    round: Rounding,
) -> Result<U256> {
    let numerator_1 = U256::from(liquidity);
    let numerator_2 = U256::from(upper_sqrt_price.safe_sub(lower_sqrt_price)?);

    let denominator = U256::from(lower_sqrt_price).safe_mul(U256::from(upper_sqrt_price))?;

    let result = mul_div_u256(numerator_1, numerator_2, denominator, round)
        .ok_or(PoolError::MathOverflow)?;
    Ok(result)
}

pub fn get_delta_amount_a_unsigned(
    lower_sqrt_price: u128,
    upper_sqrt_price: u128,
    liquidity: u128,
    round: Rounding,
) -> Result<u64> {
    let result = get_delta_amount_a_unsigned_unchecked(
        lower_sqrt_price,
        upper_sqrt_price,
        liquidity,
        round,
    )?;
    require!(result <= U256::from(u64::MAX), PoolError::MathOverflow);
    Ok(result.try_into().map_err(|_| PoolError::TypeCastFailed)?)
}

/// Gets the delta amount_b for given liquidity and price range
///
/// # Formula
///
/// * `Δb = L * (√P_upper - √P_lower)`
pub fn get_delta_amount_b_unsigned_unchecked(
    lower_sqrt_price: u128,
    upper_sqrt_price: u128,
    liquidity: u128,
    round: Rounding,
) -> Result<U256> {
    let liquidity = U256::from(liquidity);
    let delta_sqrt_price = U256::from(upper_sqrt_price.safe_sub(lower_sqrt_price)?);
    let prod = liquidity.safe_mul(delta_sqrt_price)?;

    match round {
        Rounding::Up => {
            let denominator = U256::from(1).safe_shl(128)?;
            let result = prod.div_ceil(denominator);
            Ok(result)
        }
        Rounding::Down => {
            let (result, _) = prod.overflowing_shr(128);
            Ok(result)
        }
    }
}

pub fn get_delta_amount_b_unsigned(
    lower_sqrt_price: u128,
    upper_sqrt_price: u128,
    liquidity: u128,
    round: Rounding,
) -> Result<u64> {
    let result = get_delta_amount_b_unsigned_unchecked(
        lower_sqrt_price,
        upper_sqrt_price,
        liquidity,
        round,
    )?;
    require!(result <= U256::from(u64::MAX), PoolError::MathOverflow);
    Ok(result.try_into().map_err(|_| PoolError::TypeCastFailed)?)
}

/// Gets the next sqrt price given an input amount of token_a or token_b
/// Fails if the price or the liquidity is 0, or if the next price overflows Q64.64
pub fn get_next_sqrt_price_from_input(
    sqrt_price: u128,
    liquidity: u128,
    amount_in: u64,
    a_for_b: bool,
) -> Result<u128> {
    require!(
        sqrt_price > 0 && liquidity > 0,
        PoolError::InsufficientLiquidity
    );

    if amount_in == 0 {
        return Ok(sqrt_price);
    }

    // round to make sure that we don't pass the target price
    if a_for_b {
        get_next_sqrt_price_from_amount_in_a_rounding_up(sqrt_price, liquidity, amount_in)
    } else {
        get_next_sqrt_price_from_amount_in_b_rounding_down(sqrt_price, liquidity, amount_in)
    }
}

/// Gets the next sqrt price given an output amount of token_a or token_b
/// Fails if the price or the liquidity is 0, or if the next price overflows Q64.64
pub fn get_next_sqrt_price_from_output(
    sqrt_price: u128,
    liquidity: u128,
    amount_out: u64,
    a_for_b: bool,
) -> Result<u128> {
    require!(
        sqrt_price > 0 && liquidity > 0,
        PoolError::InsufficientLiquidity
    );

    if amount_out == 0 {
        return Ok(sqrt_price);
    }

    // round to make sure that we don't pass the target price
    if a_for_b {
        get_next_sqrt_price_from_amount_out_b_rounding_down(sqrt_price, liquidity, amount_out)
    } else {
        get_next_sqrt_price_from_amount_out_a_rounding_up(sqrt_price, liquidity, amount_out)
    }
}

/// Gets the next sqrt price √P' given a delta of token_a
///
/// Always round up because
/// 1. In the exact output case, token_a supply decreases leading to price increase.
///    Move price up so that exact output is met.
/// 2. In the exact input case, token_a supply increases leading to price decrease.
///    Do not round down to minimize price impact. We only need to meet input
///    change and not guarantee exact output.
///
/// # Formula
///
/// * `√P' = √P * L / (L + Δa * √P)`
///
/// # Proof
///
/// For constant L,
///
///  L = a * √P
///  a' = a + Δa
///  a' * √P' = a * √P
///  (a + Δa) * √P' = a * √P
///  √P' = (a * √P) / (a + Δa)
///  a = L/√P
///  √P' = √P * L / (L + Δa * √P)
pub fn get_next_sqrt_price_from_amount_in_a_rounding_up(
    sqrt_price: u128,
    liquidity: u128,
    amount: u64,
) -> Result<u128> {
    let sqrt_price = U256::from(sqrt_price);
    let liquidity = U256::from(liquidity);

    let product = U256::from(amount).safe_mul(sqrt_price)?;
    let denominator = liquidity.safe_add(product)?;
    let result = mul_div_u256(liquidity, sqrt_price, denominator, Rounding::Up)
        .ok_or(PoolError::MathOverflow)?;
    Ok(result.try_into().map_err(|_| PoolError::TypeCastFailed)?)
}

/// `√P' = √P * L / (L - Δa * √P)`
pub fn get_next_sqrt_price_from_amount_out_a_rounding_up(
    sqrt_price: u128,
    liquidity: u128,
    amount: u64,
) -> Result<u128> {
    let sqrt_price = U256::from(sqrt_price);
    let liquidity = U256::from(liquidity);

    let product = U256::from(amount).safe_mul(sqrt_price)?;
    let denominator = liquidity.safe_sub(product)?;
    let result = mul_div_u256(liquidity, sqrt_price, denominator, Rounding::Up)
        .ok_or(PoolError::MathOverflow)?;
    Ok(result.try_into().map_err(|_| PoolError::TypeCastFailed)?)
}

/// Gets the next sqrt price given a delta of token_b
///
/// Always round down because
/// 1. In the exact output case, token_b supply decreases leading to price decrease.
///    Move price down by rounding down so that exact output of token_a is met.
/// 2. In the exact input case, token_b supply increases leading to price increase.
///    Do not round up to minimize price impact. We only need to meet input
///    change and not guarantee exact output for token_a.
///
/// # Formula
///
/// * `√P' = √P + Δb / L`
pub fn get_next_sqrt_price_from_amount_in_b_rounding_down(
    sqrt_price: u128,
    liquidity: u128,
    amount: u64,
) -> Result<u128> {
    let quotient = U256::from(amount)
        .safe_shl(128)?
        .safe_div(U256::from(liquidity))?;

    let result = U256::from(sqrt_price).safe_add(quotient)?;
    Ok(result.try_into().map_err(|_| PoolError::TypeCastFailed)?)
}

/// `√P' = √P - Δb / L`
pub fn get_next_sqrt_price_from_amount_out_b_rounding_down(
    sqrt_price: u128,
    liquidity: u128,
    amount: u64,
) -> Result<u128> {
    let quotient = U256::from(amount)
        .safe_shl(128)?
        .div_ceil(U256::from(liquidity));

    let result = U256::from(sqrt_price).safe_sub(quotient)?;
    Ok(result.try_into().map_err(|_| PoolError::TypeCastFailed)?)
}

/// The price of a constant-product pool, `√(b / a)` rounded down.
pub fn get_sqrt_price_from_amounts(token_a_amount: u64, token_b_amount: u64) -> Result<u128> {
    let token_b_amount = U256::from(token_b_amount).safe_shl(128)?;
    let price = token_b_amount.safe_div(U256::from(token_a_amount))?;
    let sqrt_price = sqrt_u256(price).ok_or(PoolError::MathOverflow)?;
    Ok(sqrt_price
        .try_into()
        .map_err(|_| PoolError::TypeCastFailed)?)
}
