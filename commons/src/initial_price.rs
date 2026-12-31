use ruint::aliases::U256;

use crate::*;

/// The price at which a concentrated pool takes both amounts, `None` if there
/// is none.
///
/// # Formula
///
/// With `a = L * (1 / s - 1 / pb)` and `b = L * (s - pa)`, where `pa` and `pb`
/// are the minimum and maximum sqrt price:
///
/// * `s² + s * (b / a / pb - pa) - b / a = 0`
/// * `s = (pa - b / a / pb + √((b / a / pb - pa)² + 4 * b / a)) / 2`
pub fn calculate_concentrated_initial_sqrt_price(
    token_a_amount: u64,
    token_b_amount: u64,
    min_sqrt_price: u128,
    max_sqrt_price: u128,
) -> Option<u128> {
    if token_a_amount == 0 || token_b_amount == 0 {
        return None;
    }

    let a = U256::from(token_a_amount);
    let b = U256::from(token_b_amount).checked_shl(128)?;
    let pa = U256::from(min_sqrt_price);
    let pb = U256::from(max_sqrt_price);

    let four = U256::from(4);
    let two = U256::from(2);

    let s = if b / a > pa * pb {
        let delta = b / a / pb - pa;
        let sqrt_value = sqrt_u256(delta * delta + four * b / a)?;
        (sqrt_value - delta) / two
    } else {
        let delta = pa - b / a / pb;
        let sqrt_value = sqrt_u256(delta * delta + four * b / a)?;
        (sqrt_value + delta) / two
    };
    u128::try_from(s).ok()
}

/// The price and liquidity of a compounding pool that takes both amounts,
/// `None` if the price is out of range.
pub fn calculate_compounding_initial_sqrt_price_and_liquidity(
    token_a_amount: u64,
    token_b_amount: u64,
) -> Option<(u128, u128)> {
    if token_a_amount == 0 || token_b_amount == 0 {
        return None;
    }

    // a = L / s and b = L * s. The liquidity uses the price rounded down.
    let sqrt_price_1 = sqrt_u256(
        U256::from(token_b_amount)
            .checked_shl(128)?
            .div_ceil(U256::from(token_a_amount)),
    )?;
    let sqrt_price_1 = u128::try_from(sqrt_price_1).ok()?;
    if !(MIN_SQRT_PRICE..=MAX_SQRT_PRICE).contains(&sqrt_price_1) {
        return None;
    }

    let sqrt_price_2 = sqrt_u256(
        U256::from(token_b_amount)
            .checked_shl(128)?
            .checked_div(U256::from(token_a_amount))?,
    )?;
    let sqrt_price_2 = u128::try_from(sqrt_price_2).ok()?;
    let liquidity = sqrt_price_2.checked_mul(u128::from(token_a_amount))?;

    Some((sqrt_price_1, liquidity))
}
