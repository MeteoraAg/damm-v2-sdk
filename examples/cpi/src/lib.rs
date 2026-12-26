use anchor_lang::prelude::*;

pub mod instructions;

use instructions::*;

declare_id!("CpiExampLe111111111111111111111111111111111");

declare_program!(cp_amm);

/// The treasury is a PDA of this seed and its authority's address. It owns the position and the
/// tokens in its token accounts, and only its authority can use it.
#[constant]
pub const TREASURY_SEED: &[u8] = b"treasury";

#[program]
pub mod cpi_example {
    use super::*;

    /// Swaps an exact amount from the user's wallet and returns what the user received.
    pub fn swap(ctx: Context<Swap>, amount_in: u64, minimum_amount_out: u64) -> Result<u64> {
        instructions::swap(ctx, amount_in, minimum_amount_out)
    }

    /// Creates an empty position for the treasury.
    pub fn create_position(ctx: Context<CreatePosition>) -> Result<()> {
        instructions::create_position(ctx)
    }

    /// Adds liquidity to the position with the treasury's tokens.
    pub fn add_liquidity(
        ctx: Context<ManageLiquidity>,
        liquidity_delta: u128,
        maximum_amount_a: u64,
        maximum_amount_b: u64,
    ) -> Result<()> {
        instructions::add_liquidity(ctx, liquidity_delta, maximum_amount_a, maximum_amount_b)
    }

    /// Claims the position's fees into the treasury.
    pub fn claim_position_fee(ctx: Context<ManageLiquidity>) -> Result<()> {
        instructions::claim_position_fee(ctx)
    }

    /// Removes liquidity from the position into the treasury.
    pub fn remove_liquidity(
        ctx: Context<ManageLiquidity>,
        liquidity_delta: u128,
        minimum_amount_a: u64,
        minimum_amount_b: u64,
    ) -> Result<()> {
        instructions::remove_liquidity(ctx, liquidity_delta, minimum_amount_a, minimum_amount_b)
    }

    /// Closes the empty position and returns its rent to the authority.
    pub fn close_position(ctx: Context<ClosePosition>) -> Result<()> {
        instructions::close_position(ctx)
    }

    /// Sends the treasury's tokens to the authority.
    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        instructions::withdraw(ctx, amount)
    }
}
