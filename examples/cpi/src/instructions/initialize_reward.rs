use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenInterface};

use crate::cp_amm::{self, accounts::Pool, program::CpAmm};

#[derive(Accounts)]
pub struct InitializeReward<'info> {
    /// CHECK: DAMM v2 checks the address.
    pub pool_authority: UncheckedAccount<'info>,

    #[account(mut)]
    pub pool: AccountLoader<'info, Pool>,

    /// CHECK: DAMM v2 creates it at its PDA.
    #[account(mut)]
    pub reward_vault: UncheckedAccount<'info>,

    pub reward_mint: Box<InterfaceAccount<'info, Mint>>,

    pub signer: Signer<'info>,

    #[account(mut)]
    pub payer: Signer<'info>,

    pub token_program: Interface<'info, TokenInterface>,

    pub system_program: Program<'info, System>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

/// Remaining accounts: the token badge of the reward mint, if the mint needs one.
pub fn initialize_reward<'info>(
    ctx: Context<'info, InitializeReward<'info>>,
    reward_index: u8,
    reward_duration: u64,
    funder: Pubkey,
) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::initialize_reward(
        CpiContext::new(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::InitializeReward {
                pool_authority: accounts.pool_authority.to_account_info(),
                pool: accounts.pool.to_account_info(),
                reward_vault: accounts.reward_vault.to_account_info(),
                reward_mint: accounts.reward_mint.to_account_info(),
                signer: accounts.signer.to_account_info(),
                payer: accounts.payer.to_account_info(),
                token_program: accounts.token_program.to_account_info(),
                system_program: accounts.system_program.to_account_info(),
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
        )
        .with_remaining_accounts(ctx.remaining_accounts.to_vec()),
        reward_index,
        reward_duration,
        funder,
    )
}
