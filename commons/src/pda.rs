//! PDA derivations matching the program's seeds.
use anchor_lang::solana_program::pubkey::Pubkey;
use std::cmp::{max, min};

use crate::constants::*;
use crate::cp_amm;

pub fn derive_event_authority() -> Pubkey {
    Pubkey::find_program_address(&[EVENT_AUTHORITY_PREFIX], &cp_amm::ID).0
}

pub fn derive_config(index: u64) -> Pubkey {
    Pubkey::find_program_address(&[CONFIG_PREFIX, index.to_le_bytes().as_ref()], &cp_amm::ID).0
}

/// Config pool: `["pool", config, max(mintA,mintB), min(mintA,mintB)]`
pub fn derive_pool(config: Pubkey, token_a_mint: Pubkey, token_b_mint: Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[
            POOL_PREFIX,
            config.as_ref(),
            max(token_a_mint, token_b_mint).as_ref(),
            min(token_a_mint, token_b_mint).as_ref(),
        ],
        &cp_amm::ID,
    )
    .0
}

/// Customizable pool: `["cpool", max(mintA,mintB), min(mintA,mintB)]`
pub fn derive_customizable_pool(token_a_mint: Pubkey, token_b_mint: Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[
            CUSTOMIZABLE_POOL_PREFIX,
            max(token_a_mint, token_b_mint).as_ref(),
            min(token_a_mint, token_b_mint).as_ref(),
        ],
        &cp_amm::ID,
    )
    .0
}

pub fn derive_token_vault(mint: Pubkey, pool: Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[TOKEN_VAULT_PREFIX, mint.as_ref(), pool.as_ref()],
        &cp_amm::ID,
    )
    .0
}

pub fn derive_position(nft_mint: Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[POSITION_PREFIX, nft_mint.as_ref()], &cp_amm::ID).0
}

pub fn derive_position_nft_account(nft_mint: Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[POSITION_NFT_ACCOUNT_PREFIX, nft_mint.as_ref()],
        &cp_amm::ID,
    )
    .0
}

pub fn derive_token_badge(token_mint: Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[TOKEN_BADGE_PREFIX, token_mint.as_ref()], &cp_amm::ID).0
}

/// Reward vault PDA. `reward_index` is `u8` on-chain (`to_le_bytes()` = 1 byte)
pub fn derive_reward_vault(pool: Pubkey, reward_index: u8) -> Pubkey {
    Pubkey::find_program_address(
        &[REWARD_VAULT_PREFIX, pool.as_ref(), &[reward_index]],
        &cp_amm::ID,
    )
    .0
}
