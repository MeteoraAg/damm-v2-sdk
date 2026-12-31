use anchor_lang::prelude::*;

use crate::*;

/// Constant product, so it has no price range. The swap amounts leave
/// `next_sqrt_price` at 0, see [`Pool::get_next_sqrt_price`].
pub struct CompoundingLiquidity {
    pub token_a_amount: u64,
    pub token_b_amount: u64,
    pub liquidity: u128,
}

impl LiquidityHandler for CompoundingLiquidity {
    fn calculate_a_to_b_from_amount_in(&self, amount_in: u64) -> Result<SwapAmountFromInput> {
        // a * b = (a + amount_in) * (b - output_amount)
        // => output_amount = b - a * b / (a + amount_in) = b * amount_in / (a + amount_in)
        let output_amount = safe_mul_div_cast_u64(
            self.token_b_amount,
            amount_in,
            self.token_a_amount.safe_add(amount_in)?,
            Rounding::Down,
        )?;

        Ok(SwapAmountFromInput {
            amount_left: 0,
            output_amount,
            next_sqrt_price: 0,
        })
    }

    fn calculate_b_to_a_from_amount_in(&self, amount_in: u64) -> Result<SwapAmountFromInput> {
        // a * b = (b + amount_in) * (a - output_amount)
        // => output_amount = a - a * b / (b + amount_in) = a * amount_in / (b + amount_in)
        let output_amount = safe_mul_div_cast_u64(
            self.token_a_amount,
            amount_in,
            self.token_b_amount.safe_add(amount_in)?,
            Rounding::Down,
        )?;

        Ok(SwapAmountFromInput {
            amount_left: 0,
            output_amount,
            next_sqrt_price: 0,
        })
    }

    fn calculate_a_to_b_from_partial_amount_in(
        &self,
        amount_in: u64,
    ) -> Result<SwapAmountFromInput> {
        self.calculate_a_to_b_from_amount_in(amount_in)
    }

    fn calculate_b_to_a_from_partial_amount_in(
        &self,
        amount_in: u64,
    ) -> Result<SwapAmountFromInput> {
        self.calculate_b_to_a_from_amount_in(amount_in)
    }

    fn calculate_a_to_b_from_amount_out(&self, amount_out: u64) -> Result<SwapAmountFromOutput> {
        // a * b = (a + amount_in) * (b - amount_out)
        // => amount_in = a * b / (b - amount_out) - a = a * amount_out / (b - amount_out)
        let input_amount = safe_mul_div_cast_u64(
            self.token_a_amount,
            amount_out,
            self.token_b_amount.safe_sub(amount_out)?,
            Rounding::Up,
        )?;
        Ok(SwapAmountFromOutput {
            input_amount,
            next_sqrt_price: 0,
        })
    }

    fn calculate_b_to_a_from_amount_out(&self, amount_out: u64) -> Result<SwapAmountFromOutput> {
        // a * b = (b + amount_in) * (a - amount_out)
        // => amount_in = a * b / (a - amount_out) - b = b * amount_out / (a - amount_out)
        let input_amount = safe_mul_div_cast_u64(
            self.token_b_amount,
            amount_out,
            self.token_a_amount.safe_sub(amount_out)?,
            Rounding::Up,
        )?;
        Ok(SwapAmountFromOutput {
            input_amount,
            next_sqrt_price: 0,
        })
    }
}
