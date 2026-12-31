mod compounding_liquidity;
mod concentrated_liquidity;

pub use compounding_liquidity::*;
pub use concentrated_liquidity::*;

use anchor_lang::prelude::*;

pub struct SwapAmountFromInput {
    pub output_amount: u64,
    pub next_sqrt_price: u128,
    pub amount_left: u64,
}

pub struct SwapAmountFromOutput {
    pub input_amount: u64,
    pub next_sqrt_price: u128,
}

pub trait LiquidityHandler {
    fn calculate_a_to_b_from_amount_in(&self, amount_in: u64) -> Result<SwapAmountFromInput>;

    fn calculate_b_to_a_from_amount_in(&self, amount_in: u64) -> Result<SwapAmountFromInput>;

    fn calculate_a_to_b_from_partial_amount_in(
        &self,
        amount_in: u64,
    ) -> Result<SwapAmountFromInput>;

    fn calculate_b_to_a_from_partial_amount_in(
        &self,
        amount_in: u64,
    ) -> Result<SwapAmountFromInput>;

    fn calculate_a_to_b_from_amount_out(&self, amount_out: u64) -> Result<SwapAmountFromOutput>;

    fn calculate_b_to_a_from_amount_out(&self, amount_out: u64) -> Result<SwapAmountFromOutput>;
}
