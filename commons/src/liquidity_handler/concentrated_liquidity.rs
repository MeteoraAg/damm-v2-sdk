use anchor_lang::prelude::*;
use ruint::aliases::U256;

use crate::*;

pub struct ConcentratedLiquidity {
    pub sqrt_max_price: u128,
    pub sqrt_min_price: u128,
    pub sqrt_price: u128,
    pub liquidity: u128,
}

impl LiquidityHandler for ConcentratedLiquidity {
    fn calculate_a_to_b_from_amount_in(&self, amount_in: u64) -> Result<SwapAmountFromInput> {
        let next_sqrt_price =
            get_next_sqrt_price_from_input(self.sqrt_price, self.liquidity, amount_in, true)?;

        if next_sqrt_price < self.sqrt_min_price {
            return Err(PoolError::PriceRangeViolation.into());
        }

        let output_amount = get_delta_amount_b_unsigned(
            next_sqrt_price,
            self.sqrt_price,
            self.liquidity,
            Rounding::Down,
        )?;

        Ok(SwapAmountFromInput {
            output_amount,
            next_sqrt_price,
            amount_left: 0,
        })
    }

    fn calculate_b_to_a_from_amount_in(&self, amount_in: u64) -> Result<SwapAmountFromInput> {
        let next_sqrt_price =
            get_next_sqrt_price_from_input(self.sqrt_price, self.liquidity, amount_in, false)?;

        if next_sqrt_price > self.sqrt_max_price {
            return Err(PoolError::PriceRangeViolation.into());
        }
        let output_amount = get_delta_amount_a_unsigned(
            self.sqrt_price,
            next_sqrt_price,
            self.liquidity,
            Rounding::Down,
        )?;

        Ok(SwapAmountFromInput {
            output_amount,
            next_sqrt_price,
            amount_left: 0,
        })
    }

    fn calculate_a_to_b_from_partial_amount_in(
        &self,
        amount_in: u64,
    ) -> Result<SwapAmountFromInput> {
        let max_amount_in = get_delta_amount_a_unsigned_unchecked(
            self.sqrt_min_price,
            self.sqrt_price,
            self.liquidity,
            Rounding::Up,
        )?;

        let (consumed_in_amount, next_sqrt_price) = if U256::from(amount_in) >= max_amount_in {
            (
                max_amount_in
                    .try_into()
                    .map_err(|_| PoolError::TypeCastFailed)?,
                self.sqrt_min_price,
            )
        } else {
            let next_sqrt_price =
                get_next_sqrt_price_from_input(self.sqrt_price, self.liquidity, amount_in, true)?;
            (amount_in, next_sqrt_price)
        };

        let output_amount = get_delta_amount_b_unsigned(
            next_sqrt_price,
            self.sqrt_price,
            self.liquidity,
            Rounding::Down,
        )?;

        let amount_left = amount_in.safe_sub(consumed_in_amount)?;

        Ok(SwapAmountFromInput {
            output_amount,
            next_sqrt_price,
            amount_left,
        })
    }

    fn calculate_b_to_a_from_partial_amount_in(
        &self,
        amount_in: u64,
    ) -> Result<SwapAmountFromInput> {
        let max_amount_in = get_delta_amount_b_unsigned_unchecked(
            self.sqrt_price,
            self.sqrt_max_price,
            self.liquidity,
            Rounding::Up,
        )?;

        let (consumed_in_amount, next_sqrt_price) = if U256::from(amount_in) >= max_amount_in {
            (
                max_amount_in
                    .try_into()
                    .map_err(|_| PoolError::TypeCastFailed)?,
                self.sqrt_max_price,
            )
        } else {
            let next_sqrt_price =
                get_next_sqrt_price_from_input(self.sqrt_price, self.liquidity, amount_in, false)?;
            (amount_in, next_sqrt_price)
        };

        let output_amount = get_delta_amount_a_unsigned(
            self.sqrt_price,
            next_sqrt_price,
            self.liquidity,
            Rounding::Down,
        )?;

        let amount_left = amount_in.safe_sub(consumed_in_amount)?;

        Ok(SwapAmountFromInput {
            output_amount,
            next_sqrt_price,
            amount_left,
        })
    }

    fn calculate_a_to_b_from_amount_out(&self, amount_out: u64) -> Result<SwapAmountFromOutput> {
        let next_sqrt_price =
            get_next_sqrt_price_from_output(self.sqrt_price, self.liquidity, amount_out, true)?;

        if next_sqrt_price < self.sqrt_min_price {
            return Err(PoolError::PriceRangeViolation.into());
        }

        let in_amount = get_delta_amount_a_unsigned(
            next_sqrt_price,
            self.sqrt_price,
            self.liquidity,
            Rounding::Up,
        )?;

        Ok(SwapAmountFromOutput {
            input_amount: in_amount,
            next_sqrt_price,
        })
    }

    fn calculate_b_to_a_from_amount_out(&self, amount_out: u64) -> Result<SwapAmountFromOutput> {
        let next_sqrt_price =
            get_next_sqrt_price_from_output(self.sqrt_price, self.liquidity, amount_out, false)?;

        if next_sqrt_price > self.sqrt_max_price {
            return Err(PoolError::PriceRangeViolation.into());
        }

        let in_amount = get_delta_amount_b_unsigned(
            self.sqrt_price,
            next_sqrt_price,
            self.liquidity,
            Rounding::Up,
        )?;

        Ok(SwapAmountFromOutput {
            input_amount: in_amount,
            next_sqrt_price,
        })
    }
}
