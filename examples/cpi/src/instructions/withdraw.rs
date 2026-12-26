use anchor_lang::prelude::*;
use anchor_spl::token_interface::{
    transfer_checked, Mint, TokenAccount, TokenInterface, TransferChecked,
};

use crate::TREASURY_SEED;

#[derive(Accounts)]
pub struct Withdraw<'info> {
    pub authority: Signer<'info>,

    #[account(seeds = [TREASURY_SEED, authority.key().as_ref()], bump)]
    pub treasury: SystemAccount<'info>,

    #[account(mut, token::mint = mint, token::authority = treasury)]
    pub treasury_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(mut, token::mint = mint, token::authority = authority)]
    pub authority_token_account: InterfaceAccount<'info, TokenAccount>,

    pub mint: InterfaceAccount<'info, Mint>,
    pub token_program: Interface<'info, TokenInterface>,
}

pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
    let accounts = ctx.accounts;
    let authority = accounts.authority.key();
    let treasury_seeds: &[&[u8]] = &[TREASURY_SEED, authority.as_ref(), &[ctx.bumps.treasury]];

    transfer_checked(
        CpiContext::new_with_signer(
            accounts.token_program.key(),
            TransferChecked {
                from: accounts.treasury_token_account.to_account_info(),
                mint: accounts.mint.to_account_info(),
                to: accounts.authority_token_account.to_account_info(),
                authority: accounts.treasury.to_account_info(),
            },
            &[treasury_seeds],
        ),
        amount,
        accounts.mint.decimals,
    )
}
