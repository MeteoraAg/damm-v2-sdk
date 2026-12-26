use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::cp_amm::{self, accounts::Pool, program::CpAmm};

#[derive(Accounts)]
pub struct WithdrawDeadLiquidityReward<'info> {
    /// CHECK: DAMM v2 checks the address.
    pub pool_authority: UncheckedAccount<'info>,

    #[account(mut)]
    pub pool: AccountLoader<'info, Pool>,

    #[account(mut)]
    pub reward_vault: Box<InterfaceAccount<'info, TokenAccount>>,

    pub reward_mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(mut)]
    pub funder_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub funder: Signer<'info>,

    pub token_program: Interface<'info, TokenInterface>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

pub fn withdraw_dead_liquidity_reward(
    ctx: Context<WithdrawDeadLiquidityReward>,
    reward_index: u8,
) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::withdraw_dead_liquidity_reward(
        CpiContext::new(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::WithdrawDeadLiquidityReward {
                pool_authority: accounts.pool_authority.to_account_info(),
                pool: accounts.pool.to_account_info(),
                reward_vault: accounts.reward_vault.to_account_info(),
                reward_mint: accounts.reward_mint.to_account_info(),
                funder_token_account: accounts.funder_token_account.to_account_info(),
                funder: accounts.funder.to_account_info(),
                token_program: accounts.token_program.to_account_info(),
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
        ),
        reward_index,
    )
}
