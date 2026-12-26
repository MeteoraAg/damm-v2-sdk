use anchor_lang::prelude::*;
use anchor_spl::token_2022::Token2022;

use crate::cp_amm::{self, accounts::Pool, program::CpAmm};

#[derive(Accounts)]
pub struct CreatePosition<'info> {
    /// CHECK: Any address. It receives the position NFT and owns the position.
    pub owner: UncheckedAccount<'info>,

    #[account(mut)]
    pub position_nft_mint: Signer<'info>,

    /// CHECK: DAMM v2 creates it at its PDA.
    #[account(mut)]
    pub position_nft_account: UncheckedAccount<'info>,

    #[account(mut)]
    pub pool: AccountLoader<'info, Pool>,

    /// CHECK: DAMM v2 creates it at its PDA.
    #[account(mut)]
    pub position: UncheckedAccount<'info>,

    /// CHECK: DAMM v2 checks the address.
    pub pool_authority: UncheckedAccount<'info>,

    #[account(mut)]
    pub payer: Signer<'info>,

    pub token_program: Program<'info, Token2022>,

    pub system_program: Program<'info, System>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

pub fn create_position(ctx: Context<CreatePosition>) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::create_position(CpiContext::new(
        accounts.cp_amm_program.key(),
        cp_amm::cpi::accounts::CreatePosition {
            owner: accounts.owner.to_account_info(),
            position_nft_mint: accounts.position_nft_mint.to_account_info(),
            position_nft_account: accounts.position_nft_account.to_account_info(),
            pool: accounts.pool.to_account_info(),
            position: accounts.position.to_account_info(),
            pool_authority: accounts.pool_authority.to_account_info(),
            payer: accounts.payer.to_account_info(),
            token_program: accounts.token_program.to_account_info(),
            system_program: accounts.system_program.to_account_info(),
            event_authority: accounts.cp_amm_event_authority.to_account_info(),
            program: accounts.cp_amm_program.to_account_info(),
        },
    ))
}
