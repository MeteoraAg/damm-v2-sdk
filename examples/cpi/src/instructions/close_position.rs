use anchor_lang::prelude::*;
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{Mint, TokenAccount};

use crate::cp_amm::{
    self,
    accounts::{Pool, Position},
    program::CpAmm,
};

#[derive(Accounts)]
pub struct ClosePosition<'info> {
    #[account(mut)]
    pub position_nft_mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(mut)]
    pub position_nft_account: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut)]
    pub pool: AccountLoader<'info, Pool>,

    #[account(mut)]
    pub position: AccountLoader<'info, Position>,

    /// CHECK: DAMM v2 checks the address.
    pub pool_authority: UncheckedAccount<'info>,

    /// CHECK: Any address. It receives the rent of the closed accounts.
    #[account(mut)]
    pub rent_receiver: UncheckedAccount<'info>,

    pub owner: Signer<'info>,

    pub token_program: Program<'info, Token2022>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

pub fn close_position(ctx: Context<ClosePosition>) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::close_position(CpiContext::new(
        accounts.cp_amm_program.key(),
        cp_amm::cpi::accounts::ClosePosition {
            position_nft_mint: accounts.position_nft_mint.to_account_info(),
            position_nft_account: accounts.position_nft_account.to_account_info(),
            pool: accounts.pool.to_account_info(),
            position: accounts.position.to_account_info(),
            pool_authority: accounts.pool_authority.to_account_info(),
            rent_receiver: accounts.rent_receiver.to_account_info(),
            owner: accounts.owner.to_account_info(),
            token_program: accounts.token_program.to_account_info(),
            event_authority: accounts.cp_amm_event_authority.to_account_info(),
            program: accounts.cp_amm_program.to_account_info(),
        },
    ))
}
