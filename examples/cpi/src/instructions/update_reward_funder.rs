use anchor_lang::prelude::*;

use crate::cp_amm::{self, accounts::Pool, program::CpAmm};

#[derive(Accounts)]
pub struct UpdateRewardFunder<'info> {
    #[account(mut)]
    pub pool: AccountLoader<'info, Pool>,

    pub signer: Signer<'info>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

pub fn update_reward_funder(
    ctx: Context<UpdateRewardFunder>,
    reward_index: u8,
    new_funder: Pubkey,
) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::update_reward_funder(
        CpiContext::new(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::UpdateRewardFunder {
                pool: accounts.pool.to_account_info(),
                signer: accounts.signer.to_account_info(),
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
        ),
        reward_index,
        new_funder,
    )
}
