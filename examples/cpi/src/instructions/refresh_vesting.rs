use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenAccount;

use crate::cp_amm::{
    self,
    accounts::{Pool, Position},
    program::CpAmm,
};

#[derive(Accounts)]
pub struct RefreshVesting<'info> {
    pub pool: AccountLoader<'info, Pool>,

    #[account(mut)]
    pub position: AccountLoader<'info, Position>,

    pub position_nft_account: Box<InterfaceAccount<'info, TokenAccount>>,

    /// CHECK: DAMM v2 checks that it owns the position NFT account. It receives the rent of
    /// the vesting accounts that are closed.
    #[account(mut)]
    pub owner: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

/// Remaining accounts: the position's vesting accounts from `lock_position`, writable.
pub fn refresh_vesting<'info>(ctx: Context<'info, RefreshVesting<'info>>) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::refresh_vesting(
        CpiContext::new(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::RefreshVesting {
                pool: accounts.pool.to_account_info(),
                position: accounts.position.to_account_info(),
                position_nft_account: accounts.position_nft_account.to_account_info(),
                owner: accounts.owner.to_account_info(),
            },
        )
        .with_remaining_accounts(ctx.remaining_accounts.to_vec()),
    )
}
