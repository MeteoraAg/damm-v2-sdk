use anchor_lang::prelude::*;
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::cp_amm::{
    self, accounts::Config, program::CpAmm, types::InitializeCustomizablePoolParameters,
};

#[derive(Accounts)]
pub struct InitializePoolWithDynamicConfig<'info> {
    /// CHECK: Any address. It becomes the pool's creator and owns the first position.
    pub creator: UncheckedAccount<'info>,

    #[account(mut)]
    pub position_nft_mint: Signer<'info>,

    /// CHECK: DAMM v2 creates it at its PDA.
    #[account(mut)]
    pub position_nft_account: UncheckedAccount<'info>,

    #[account(mut)]
    pub payer: Signer<'info>,

    pub pool_creator_authority: Signer<'info>,

    pub config: AccountLoader<'info, Config>,

    /// CHECK: DAMM v2 checks the address.
    pub pool_authority: UncheckedAccount<'info>,

    /// CHECK: DAMM v2 creates it at its PDA.
    #[account(mut)]
    pub pool: UncheckedAccount<'info>,

    /// CHECK: DAMM v2 creates it at its PDA.
    #[account(mut)]
    pub position: UncheckedAccount<'info>,

    pub token_a_mint: Box<InterfaceAccount<'info, Mint>>,

    pub token_b_mint: Box<InterfaceAccount<'info, Mint>>,

    /// CHECK: DAMM v2 creates it at its PDA.
    #[account(mut)]
    pub token_a_vault: UncheckedAccount<'info>,

    /// CHECK: DAMM v2 creates it at its PDA.
    #[account(mut)]
    pub token_b_vault: UncheckedAccount<'info>,

    #[account(mut)]
    pub payer_token_a: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut)]
    pub payer_token_b: Box<InterfaceAccount<'info, TokenAccount>>,

    pub token_a_program: Interface<'info, TokenInterface>,

    pub token_b_program: Interface<'info, TokenInterface>,

    pub token_2022_program: Program<'info, Token2022>,

    pub system_program: Program<'info, System>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

/// Remaining accounts: the token badges of token A and token B, in that order, for mints that
/// need one. If only token B needs one, pass any account before it.
pub fn initialize_pool_with_dynamic_config<'info>(
    ctx: Context<'info, InitializePoolWithDynamicConfig<'info>>,
    params: InitializeCustomizablePoolParameters,
) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::initialize_pool_with_dynamic_config(
        CpiContext::new(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::InitializePoolWithDynamicConfig {
                creator: accounts.creator.to_account_info(),
                position_nft_mint: accounts.position_nft_mint.to_account_info(),
                position_nft_account: accounts.position_nft_account.to_account_info(),
                payer: accounts.payer.to_account_info(),
                pool_creator_authority: accounts.pool_creator_authority.to_account_info(),
                config: accounts.config.to_account_info(),
                pool_authority: accounts.pool_authority.to_account_info(),
                pool: accounts.pool.to_account_info(),
                position: accounts.position.to_account_info(),
                token_a_mint: accounts.token_a_mint.to_account_info(),
                token_b_mint: accounts.token_b_mint.to_account_info(),
                token_a_vault: accounts.token_a_vault.to_account_info(),
                token_b_vault: accounts.token_b_vault.to_account_info(),
                payer_token_a: accounts.payer_token_a.to_account_info(),
                payer_token_b: accounts.payer_token_b.to_account_info(),
                token_a_program: accounts.token_a_program.to_account_info(),
                token_b_program: accounts.token_b_program.to_account_info(),
                token_2022_program: accounts.token_2022_program.to_account_info(),
                system_program: accounts.system_program.to_account_info(),
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
        )
        .with_remaining_accounts(ctx.remaining_accounts.to_vec()),
        params,
    )
}
