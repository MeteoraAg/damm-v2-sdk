use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenAccount;

use crate::cp_amm::{
    self,
    accounts::{Pool, Position},
    program::CpAmm,
    types::VestingParameters,
};

#[derive(Accounts)]
pub struct LockInnerPosition<'info> {
    pub pool: AccountLoader<'info, Pool>,

    #[account(mut)]
    pub position: AccountLoader<'info, Position>,

    pub position_nft_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub signer: Signer<'info>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

pub fn lock_inner_position(
    ctx: Context<LockInnerPosition>,
    params: VestingParameters,
) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::lock_inner_position(
        CpiContext::new(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::LockInnerPosition {
                pool: accounts.pool.to_account_info(),
                position: accounts.position.to_account_info(),
                position_nft_account: accounts.position_nft_account.to_account_info(),
                signer: accounts.signer.to_account_info(),
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
        ),
        params,
    )
}
