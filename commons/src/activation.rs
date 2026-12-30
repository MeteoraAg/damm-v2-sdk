use anchor_lang::prelude::*;
use num_enum::{IntoPrimitive, TryFromPrimitive};

use crate::*;

#[repr(u8)]
#[derive(Copy, Clone, Debug, PartialEq, Eq, IntoPrimitive, TryFromPrimitive)]
pub enum ActivationType {
    Slot,
    Timestamp,
}

pub fn get_current_point(activation_type: u8, clock: &Clock) -> Result<u64> {
    let activation_type =
        ActivationType::try_from(activation_type).map_err(|_| PoolError::InvalidActivationType)?;
    match activation_type {
        ActivationType::Slot => Ok(clock.slot),
        ActivationType::Timestamp => Ok(clock.unix_timestamp as u64),
    }
}

/// How long before the activation point the whitelisted vault can swap.
pub fn get_activation_buffer(activation_type: u8) -> Result<u64> {
    let activation_type =
        ActivationType::try_from(activation_type).map_err(|_| PoolError::InvalidActivationType)?;
    match activation_type {
        ActivationType::Slot => Ok(SLOT_BUFFER),
        ActivationType::Timestamp => Ok(TIME_BUFFER),
    }
}
