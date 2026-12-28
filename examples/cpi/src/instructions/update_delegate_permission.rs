use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenAccount;

use crate::cp_amm::{self, accounts::Position, program::CpAmm};

#[derive(Accounts)]
pub struct UpdateDelegatePermission<'info> {
    #[account(mut)]
    pub position: AccountLoader<'info, Position>,

    pub position_nft_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub owner: Signer<'info>,

    /// CHECK: DAMM v2 checks the address.
    pub cp_amm_event_authority: UncheckedAccount<'info>,

    pub cp_amm_program: Program<'info, CpAmm>,
}

pub fn update_delegate_permission(
    ctx: Context<UpdateDelegatePermission>,
    permission: u32,
) -> Result<()> {
    let accounts = ctx.accounts;

    cp_amm::cpi::update_delegate_permission(
        CpiContext::new(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::UpdateDelegatePermission {
                position: accounts.position.to_account_info(),
                position_nft_account: accounts.position_nft_account.to_account_info(),
                owner: accounts.owner.to_account_info(),
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
        ),
        permission,
    )
}
