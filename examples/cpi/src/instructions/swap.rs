use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::cp_amm::{self, accounts::Pool, program::CpAmm, types::SwapParameters2};

/// `swap_mode` of `swap2`: spend `amount_0` in full and receive at least `amount_1`.
const EXACT_IN: u8 = 0;

#[derive(Accounts)]
pub struct Swap<'info> {
    pub user: Signer<'info>,

    #[account(mut, token::authority = user)]
    pub input_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut, token::authority = user)]
    pub output_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut)]
    pub pool: AccountLoader<'info, Pool>,

    /// CHECK: DAMM v2 checks the address.
    pub pool_authority: UncheckedAccount<'info>,

    /// CHECK: DAMM v2 checks that it belongs to the pool.
    #[account(mut)]
    pub token_a_vault: UncheckedAccount<'info>,

    /// CHECK: DAMM v2 checks that it belongs to the pool.
    #[account(mut)]
    pub token_b_vault: UncheckedAccount<'info>,

    pub token_a_mint: Box<InterfaceAccount<'info, Mint>>,
    pub token_b_mint: Box<InterfaceAccount<'info, Mint>>,
    pub token_a_program: Interface<'info, TokenInterface>,
    pub token_b_program: Interface<'info, TokenInterface>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,
    pub cp_amm_program: Program<'info, CpAmm>,
}

pub fn swap(ctx: Context<Swap>, amount_in: u64, minimum_amount_out: u64) -> Result<u64> {
    let accounts = ctx.accounts;
    let balance_before = accounts.output_token_account.amount;

    cp_amm::cpi::swap2(
        CpiContext::new(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::Swap2 {
                pool_authority: accounts.pool_authority.to_account_info(),
                pool: accounts.pool.to_account_info(),
                input_token_account: accounts.input_token_account.to_account_info(),
                output_token_account: accounts.output_token_account.to_account_info(),
                token_a_vault: accounts.token_a_vault.to_account_info(),
                token_b_vault: accounts.token_b_vault.to_account_info(),
                token_a_mint: accounts.token_a_mint.to_account_info(),
                token_b_mint: accounts.token_b_mint.to_account_info(),
                payer: accounts.user.to_account_info(),
                token_a_program: accounts.token_a_program.to_account_info(),
                token_b_program: accounts.token_b_program.to_account_info(),
                referral_token_account: None,
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
        ),
        SwapParameters2 {
            amount_0: amount_in,
            amount_1: minimum_amount_out,
            swap_mode: EXACT_IN,
        },
    )?;

    // The account still holds the balance from before the CPI.
    accounts.output_token_account.reload()?;
    Ok(accounts.output_token_account.amount - balance_before)
}
