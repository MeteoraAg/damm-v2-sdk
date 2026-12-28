use anchor_lang::prelude::*;

pub mod instructions;

use cp_amm::types::{
    AddLiquidityParameters, InitializeCustomizablePoolParameters, InitializePoolParameters,
    RemoveLiquidityParameters, SwapParameters2, VestingParameters,
};
use instructions::*;

declare_id!("CpiExampLe111111111111111111111111111111111");

declare_program!(cp_amm);

#[program]
pub mod cpi_example {
    use super::*;

    // Pools
    /// Creates a pool from a static config, with its first position.
    pub fn initialize_pool<'info>(
        ctx: Context<'info, InitializePool<'info>>,
        params: InitializePoolParameters,
    ) -> Result<()> {
        instructions::initialize_pool(ctx, params)
    }

    /// Creates a pool from a dynamic config, signed by the config's pool creator authority.
    pub fn initialize_pool_with_dynamic_config<'info>(
        ctx: Context<'info, InitializePoolWithDynamicConfig<'info>>,
        params: InitializeCustomizablePoolParameters,
    ) -> Result<()> {
        instructions::initialize_pool_with_dynamic_config(ctx, params)
    }

    /// Creates a pool with its own fees and price range, without a config.
    pub fn initialize_customizable_pool<'info>(
        ctx: Context<'info, InitializeCustomizablePool<'info>>,
        params: InitializeCustomizablePoolParameters,
    ) -> Result<()> {
        instructions::initialize_customizable_pool(ctx, params)
    }

    // Swaps
    /// Swaps in the given swap mode and returns the amount the output account received.
    pub fn swap2(ctx: Context<Swap2>, params: SwapParameters2) -> Result<u64> {
        instructions::swap2(ctx, params)
    }

    // Positions
    /// Creates an empty position.
    pub fn create_position(ctx: Context<CreatePosition>) -> Result<()> {
        instructions::create_position(ctx)
    }

    /// Moves a share of one position into another.
    pub fn split_position2(ctx: Context<SplitPosition2>, numerator: u32) -> Result<()> {
        instructions::split_position2(ctx, numerator)
    }

    /// Sets what the delegate of the position NFT may do.
    pub fn update_delegate_permission(
        ctx: Context<UpdateDelegatePermission>,
        permission: u32,
    ) -> Result<()> {
        instructions::update_delegate_permission(ctx, permission)
    }

    /// Closes an empty position and returns its rent.
    pub fn close_position(ctx: Context<ClosePosition>) -> Result<()> {
        instructions::close_position(ctx)
    }

    // Liquidity
    /// Adds liquidity to a position.
    pub fn add_liquidity(ctx: Context<AddLiquidity>, params: AddLiquidityParameters) -> Result<()> {
        instructions::add_liquidity(ctx, params)
    }

    /// Removes part of a position's liquidity.
    pub fn remove_liquidity(
        ctx: Context<RemoveLiquidity>,
        params: RemoveLiquidityParameters,
    ) -> Result<()> {
        instructions::remove_liquidity(ctx, params)
    }

    /// Removes all of a position's unlocked liquidity.
    pub fn remove_all_liquidity(
        ctx: Context<RemoveAllLiquidity>,
        token_a_amount_threshold: u64,
        token_b_amount_threshold: u64,
    ) -> Result<()> {
        instructions::remove_all_liquidity(ctx, token_a_amount_threshold, token_b_amount_threshold)
    }

    // Fees
    /// Claims a position's trading fees.
    pub fn claim_position_fee(ctx: Context<ClaimPositionFee>) -> Result<()> {
        instructions::claim_position_fee(ctx)
    }

    // Rewards
    /// Adds a reward to a pool. The pool creator can sign for reward index 0.
    pub fn initialize_reward<'info>(
        ctx: Context<'info, InitializeReward<'info>>,
        reward_index: u8,
        reward_duration: u64,
        funder: Pubkey,
    ) -> Result<()> {
        instructions::initialize_reward(ctx, reward_index, reward_duration, funder)
    }

    /// Changes who funds a reward. The pool creator can sign for reward index 0.
    pub fn update_reward_funder(
        ctx: Context<UpdateRewardFunder>,
        reward_index: u8,
        new_funder: Pubkey,
    ) -> Result<()> {
        instructions::update_reward_funder(ctx, reward_index, new_funder)
    }

    /// Changes how long later funding lasts. The pool creator can sign for reward index 0.
    pub fn update_reward_duration(
        ctx: Context<UpdateRewardDuration>,
        reward_index: u8,
        new_duration: u64,
    ) -> Result<()> {
        instructions::update_reward_duration(ctx, reward_index, new_duration)
    }

    /// Funds a reward.
    pub fn fund_reward(
        ctx: Context<FundReward>,
        reward_index: u8,
        amount: u64,
        carry_forward: bool,
    ) -> Result<()> {
        instructions::fund_reward(ctx, reward_index, amount, carry_forward)
    }

    /// Claims a position's reward.
    pub fn claim_reward(
        ctx: Context<ClaimReward>,
        reward_index: u8,
        skip_reward: u8,
    ) -> Result<()> {
        instructions::claim_reward(ctx, reward_index, skip_reward)
    }

    /// Returns to the funder what was emitted while the pool had no liquidity.
    pub fn withdraw_ineligible_reward(
        ctx: Context<WithdrawIneligibleReward>,
        reward_index: u8,
    ) -> Result<()> {
        instructions::withdraw_ineligible_reward(ctx, reward_index)
    }

    /// Returns to the funder the reward of a compounding pool's dead liquidity.
    pub fn withdraw_dead_liquidity_reward(
        ctx: Context<WithdrawDeadLiquidityReward>,
        reward_index: u8,
    ) -> Result<()> {
        instructions::withdraw_dead_liquidity_reward(ctx, reward_index)
    }

    // Locks
    /// Locks liquidity on a vesting schedule kept in a new vesting account.
    pub fn lock_position(ctx: Context<LockPosition>, params: VestingParameters) -> Result<()> {
        instructions::lock_position(ctx, params)
    }

    /// Locks liquidity on a vesting schedule kept in the position.
    pub fn lock_inner_position(
        ctx: Context<LockInnerPosition>,
        params: VestingParameters,
    ) -> Result<()> {
        instructions::lock_inner_position(ctx, params)
    }

    /// Unlocks the liquidity that has vested.
    pub fn refresh_vesting<'info>(ctx: Context<'info, RefreshVesting<'info>>) -> Result<()> {
        instructions::refresh_vesting(ctx)
    }

    /// Locks liquidity forever. The position still earns fees and rewards.
    pub fn permanent_lock_position(
        ctx: Context<PermanentLockPosition>,
        permanent_lock_liquidity: u128,
    ) -> Result<()> {
        instructions::permanent_lock_position(ctx, permanent_lock_liquidity)
    }
}
