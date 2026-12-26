use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenAccount;

use crate::cp_amm::{
    self,
    accounts::{Pool, Position},
    program::CpAmm,
};

#[derive(Accounts)]
pub struct SplitPosition2<'info> {
    #[account(mut)]
    pub pool: AccountLoader<'info, Pool>,

    #[account(mut)]
    pub first_position: AccountLoader<'info, Position>,

    pub first_position_nft_account: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut)]
    pub second_position: AccountLoader<'info, Position>,

    pub second_position_nft_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub first_owner: Signer<'info>,

    pub second_owner: Signer<'info>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

pub fn split_position2(ctx: Context<SplitPosition2>, numerator: u32) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::split_position2(
        CpiContext::new(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::SplitPosition2 {
                pool: accounts.pool.to_account_info(),
                first_position: accounts.first_position.to_account_info(),
                first_position_nft_account: accounts.first_position_nft_account.to_account_info(),
                second_position: accounts.second_position.to_account_info(),
                second_position_nft_account: accounts.second_position_nft_account.to_account_info(),
                first_owner: accounts.first_owner.to_account_info(),
                second_owner: accounts.second_owner.to_account_info(),
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
        ),
        numerator,
    )
}
