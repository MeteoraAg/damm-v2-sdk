use anchor_lang::prelude::*;
use anchor_spl::token_2022::Token2022;

use crate::{
    cp_amm::{
        self,
        accounts::{Pool, Position},
        program::CpAmm,
    },
    TREASURY_SEED,
};

#[derive(Accounts)]
pub struct ClosePosition<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(seeds = [TREASURY_SEED, authority.key().as_ref()], bump)]
    pub treasury: SystemAccount<'info>,

    #[account(mut)]
    pub pool: AccountLoader<'info, Pool>,

    #[account(mut)]
    pub position: AccountLoader<'info, Position>,

    /// CHECK: DAMM v2 checks that it is the position's NFT mint.
    #[account(mut)]
    pub position_nft_mint: UncheckedAccount<'info>,

    /// CHECK: DAMM v2 checks that it holds the position's NFT and that the treasury owns it.
    #[account(mut)]
    pub position_nft_account: UncheckedAccount<'info>,

    /// CHECK: DAMM v2 checks the address.
    pub pool_authority: UncheckedAccount<'info>,

    pub token_2022_program: Program<'info, Token2022>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,
    pub cp_amm_program: Program<'info, CpAmm>,
}

pub fn close_position(ctx: Context<ClosePosition>) -> Result<()> {
    let accounts = ctx.accounts;
    let authority = accounts.authority.key();
    let treasury_seeds: &[&[u8]] = &[TREASURY_SEED, authority.as_ref(), &[ctx.bumps.treasury]];

    cp_amm::cpi::close_position(CpiContext::new_with_signer(
        accounts.cp_amm_program.key(),
        cp_amm::cpi::accounts::ClosePosition {
            position_nft_mint: accounts.position_nft_mint.to_account_info(),
            position_nft_account: accounts.position_nft_account.to_account_info(),
            pool: accounts.pool.to_account_info(),
            position: accounts.position.to_account_info(),
            pool_authority: accounts.pool_authority.to_account_info(),
            rent_receiver: accounts.authority.to_account_info(),
            owner: accounts.treasury.to_account_info(),
            token_program: accounts.token_2022_program.to_account_info(),
            event_authority: accounts.cp_amm_event_authority.to_account_info(),
            program: accounts.cp_amm_program.to_account_info(),
        },
        &[treasury_seeds],
    ))
}
