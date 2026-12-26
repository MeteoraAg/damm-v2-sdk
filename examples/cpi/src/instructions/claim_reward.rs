use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::cp_amm::{
    self,
    accounts::{Pool, Position},
    program::CpAmm,
};

#[derive(Accounts)]
pub struct ClaimReward<'info> {
    /// CHECK: DAMM v2 checks the address.
    pub pool_authority: UncheckedAccount<'info>,

    #[account(mut)]
    pub pool: AccountLoader<'info, Pool>,

    #[account(mut)]
    pub position: AccountLoader<'info, Position>,

    #[account(mut)]
    pub reward_vault: Box<InterfaceAccount<'info, TokenAccount>>,

    pub reward_mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(mut)]
    pub user_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub position_nft_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub signer: Signer<'info>,

    pub token_program: Interface<'info, TokenInterface>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

pub fn claim_reward(ctx: Context<ClaimReward>, reward_index: u8, skip_reward: u8) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::claim_reward(
        CpiContext::new(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::ClaimReward {
                pool_authority: accounts.pool_authority.to_account_info(),
                pool: accounts.pool.to_account_info(),
                position: accounts.position.to_account_info(),
                reward_vault: accounts.reward_vault.to_account_info(),
                reward_mint: accounts.reward_mint.to_account_info(),
                user_token_account: accounts.user_token_account.to_account_info(),
                position_nft_account: accounts.position_nft_account.to_account_info(),
                signer: accounts.signer.to_account_info(),
                token_program: accounts.token_program.to_account_info(),
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
        ),
        reward_index,
        skip_reward,
    )
}
