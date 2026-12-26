use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::{
    cp_amm::{
        self,
        accounts::{Pool, Position},
        program::CpAmm,
        types::{AddLiquidityParameters, RemoveLiquidityParameters},
    },
    TREASURY_SEED,
};

/// The accounts of `add_liquidity`, `claim_position_fee` and `remove_liquidity`.
#[derive(Accounts)]
pub struct ManageLiquidity<'info> {
    pub authority: Signer<'info>,

    #[account(seeds = [TREASURY_SEED, authority.key().as_ref()], bump)]
    pub treasury: SystemAccount<'info>,

    // DAMM v2 pays fees and liquidity to any account it is given, so the owner is checked here.
    #[account(mut, token::authority = treasury)]
    pub treasury_token_a: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut, token::authority = treasury)]
    pub treasury_token_b: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut)]
    pub pool: AccountLoader<'info, Pool>,

    #[account(mut)]
    pub position: AccountLoader<'info, Position>,

    /// CHECK: DAMM v2 checks that it holds the position's NFT and that the treasury owns it.
    pub position_nft_account: UncheckedAccount<'info>,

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

pub fn add_liquidity(
    ctx: Context<ManageLiquidity>,
    liquidity_delta: u128,
    maximum_amount_a: u64,
    maximum_amount_b: u64,
) -> Result<()> {
    let accounts = ctx.accounts;
    let authority = accounts.authority.key();
    let treasury_seeds: &[&[u8]] = &[TREASURY_SEED, authority.as_ref(), &[ctx.bumps.treasury]];

    cp_amm::cpi::add_liquidity(
        CpiContext::new_with_signer(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::AddLiquidity {
                pool: accounts.pool.to_account_info(),
                position: accounts.position.to_account_info(),
                token_a_account: accounts.treasury_token_a.to_account_info(),
                token_b_account: accounts.treasury_token_b.to_account_info(),
                token_a_vault: accounts.token_a_vault.to_account_info(),
                token_b_vault: accounts.token_b_vault.to_account_info(),
                token_a_mint: accounts.token_a_mint.to_account_info(),
                token_b_mint: accounts.token_b_mint.to_account_info(),
                position_nft_account: accounts.position_nft_account.to_account_info(),
                signer: accounts.treasury.to_account_info(),
                token_a_program: accounts.token_a_program.to_account_info(),
                token_b_program: accounts.token_b_program.to_account_info(),
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
            &[treasury_seeds],
        ),
        AddLiquidityParameters {
            liquidity_delta,
            token_a_amount_threshold: maximum_amount_a,
            token_b_amount_threshold: maximum_amount_b,
        },
    )
}

pub fn claim_position_fee(ctx: Context<ManageLiquidity>) -> Result<()> {
    let accounts = ctx.accounts;
    let authority = accounts.authority.key();
    let treasury_seeds: &[&[u8]] = &[TREASURY_SEED, authority.as_ref(), &[ctx.bumps.treasury]];

    cp_amm::cpi::claim_position_fee(CpiContext::new_with_signer(
        accounts.cp_amm_program.key(),
        cp_amm::cpi::accounts::ClaimPositionFee {
            pool_authority: accounts.pool_authority.to_account_info(),
            pool: accounts.pool.to_account_info(),
            position: accounts.position.to_account_info(),
            token_a_account: accounts.treasury_token_a.to_account_info(),
            token_b_account: accounts.treasury_token_b.to_account_info(),
            token_a_vault: accounts.token_a_vault.to_account_info(),
            token_b_vault: accounts.token_b_vault.to_account_info(),
            token_a_mint: accounts.token_a_mint.to_account_info(),
            token_b_mint: accounts.token_b_mint.to_account_info(),
            position_nft_account: accounts.position_nft_account.to_account_info(),
            signer: accounts.treasury.to_account_info(),
            token_a_program: accounts.token_a_program.to_account_info(),
            token_b_program: accounts.token_b_program.to_account_info(),
            event_authority: accounts.cp_amm_event_authority.to_account_info(),
            program: accounts.cp_amm_program.to_account_info(),
        },
        &[treasury_seeds],
    ))
}

pub fn remove_liquidity(
    ctx: Context<ManageLiquidity>,
    liquidity_delta: u128,
    minimum_amount_a: u64,
    minimum_amount_b: u64,
) -> Result<()> {
    let accounts = ctx.accounts;
    let authority = accounts.authority.key();
    let treasury_seeds: &[&[u8]] = &[TREASURY_SEED, authority.as_ref(), &[ctx.bumps.treasury]];

    cp_amm::cpi::remove_liquidity(
        CpiContext::new_with_signer(
            accounts.cp_amm_program.key(),
            cp_amm::cpi::accounts::RemoveLiquidity {
                pool_authority: accounts.pool_authority.to_account_info(),
                pool: accounts.pool.to_account_info(),
                position: accounts.position.to_account_info(),
                token_a_account: accounts.treasury_token_a.to_account_info(),
                token_b_account: accounts.treasury_token_b.to_account_info(),
                token_a_vault: accounts.token_a_vault.to_account_info(),
                token_b_vault: accounts.token_b_vault.to_account_info(),
                token_a_mint: accounts.token_a_mint.to_account_info(),
                token_b_mint: accounts.token_b_mint.to_account_info(),
                position_nft_account: accounts.position_nft_account.to_account_info(),
                signer: accounts.treasury.to_account_info(),
                token_a_program: accounts.token_a_program.to_account_info(),
                token_b_program: accounts.token_b_program.to_account_info(),
                event_authority: accounts.cp_amm_event_authority.to_account_info(),
                program: accounts.cp_amm_program.to_account_info(),
            },
            &[treasury_seeds],
        ),
        RemoveLiquidityParameters {
            liquidity_delta,
            token_a_amount_threshold: minimum_amount_a,
            token_b_amount_threshold: minimum_amount_b,
        },
    )
}
