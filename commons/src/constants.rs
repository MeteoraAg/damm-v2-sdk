use anchor_lang::derive_program_address;
use anchor_lang::prelude::*;

use crate::PoolError;

pub use crate::cp_amm::constants::*;

pub const MIN_SQRT_PRICE: u128 = u128::from_le_bytes(MIN_SQRT_PRICE_LE_BYTES);
pub const MAX_SQRT_PRICE: u128 = u128::from_le_bytes(MAX_SQRT_PRICE_LE_BYTES);
pub const ONE_Q64: u128 = 1 << 64;
pub const SLOT_BUFFER: u64 = 18000; // 1 slot, approx 200ms => 1 hour
pub const TIME_BUFFER: u64 = 3600; // 1 hour

/// Seeds that the IDL does not list.
pub mod seeds {
    pub const CONFIG_PREFIX: &[u8] = b"config";
    pub const TOKEN_BADGE_PREFIX: &[u8] = b"token_badge";
    pub const REWARD_VAULT_PREFIX: &[u8] = b"reward_vault";
    pub const EVENT_AUTHORITY_PREFIX: &[u8] = b"__event_authority";
}
pub use seeds::*;

pub mod pool_authority {
    use super::*;

    const POOL_AUTHORITY_AND_BUMP: ([u8; 32], u8) = derive_program_address(
        &[POOL_AUTHORITY_PREFIX],
        &crate::cp_amm::ID_CONST.to_bytes(),
    );

    pub const ID: Pubkey = Pubkey::new_from_array(POOL_AUTHORITY_AND_BUMP.0);
    pub const BUMP: u8 = POOL_AUTHORITY_AND_BUMP.1;
}

pub fn get_max_fee_numerator(fee_version: u8) -> Result<u64> {
    match fee_version {
        0 => Ok(MAX_FEE_NUMERATOR_V0),
        1 => Ok(MAX_FEE_NUMERATOR_V1),
        _ => Err(PoolError::InvalidPoolVersion.into()),
    }
}
