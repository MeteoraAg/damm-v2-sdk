use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::cp_amm::{
    self,
    accounts::{Pool, Position},
    program::CpAmm,
    types::RemoveLiquidityParameters,
};

#[derive(Accounts)]
pub struct RemoveLiquidity<'info> {
    /// CHECK: DAMM v2 checks the address.
    pub pool_authority: UncheckedAccount<'info>,

    #[account(mut)]
    pub pool: AccountLoader<'info, Pool>,

    #[account(mut)]
    pub position: AccountLoader<'info, Position>,

    #[account(mut)]
    pub token_a_account: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut)]
    pub token_b_account: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut)]
    pub token_a_vault: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut)]
    pub token_b_vault: Box<InterfaceAccount<'info, TokenAccount>>,

    pub token_a_mint: Box<InterfaceAccount<'info, Mint>>,

    pub token_b_mint: Box<InterfaceAccount<'info, Mint>>,

    pub position_nft_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub signer: Signer<'info>,

    pub token_a_program: Interface<'info, TokenInterface>,

    pub token_b_program: Interface<'info, TokenInterface>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

pub fn remove_liquidity(
    ctx: Context<RemoveLiquidity>,
    params: RemoveLiquidityParameters,
) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::remove_liquidity(
        CpiContext::new(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::RemoveLiquidity {
                pool_authority: accounts.pool_authority.to_account_info(),
                pool: accounts.pool.to_account_info(),
                position: accounts.position.to_account_info(),
                token_a_account: accounts.token_a_account.to_account_info(),
                token_b_account: accounts.token_b_account.to_account_info(),
                token_a_vault: accounts.token_a_vault.to_account_info(),
                token_b_vault: accounts.token_b_vault.to_account_info(),
                token_a_mint: accounts.token_a_mint.to_account_info(),
                token_b_mint: accounts.token_b_mint.to_account_info(),
                position_nft_account: accounts.position_nft_account.to_account_info(),
                signer: accounts.signer.to_account_info(),
                token_a_program: accounts.token_a_program.to_account_info(),
                token_b_program: accounts.token_b_program.to_account_info(),
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
        ),
        params,
    )
}
