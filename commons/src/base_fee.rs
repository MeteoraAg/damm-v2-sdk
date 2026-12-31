//! Base fee handlers ported from the program's `base_fee` module. The raw
//! `BaseFeeInfo` bytes are reinterpreted into the mode-specific pod layout,
//! exactly as on-chain.
use anchor_lang::prelude::*;
use num_enum::{IntoPrimitive, TryFromPrimitive};
use ruint::aliases::U256;

use crate::cp_amm::accounts::{
    PodAlignedFeeMarketCapScheduler, PodAlignedFeeRateLimiter, PodAlignedFeeTimeScheduler,
};
use crate::*;

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, IntoPrimitive, TryFromPrimitive)]
pub enum BaseFeeMode {
    /// `fee = cliff_fee_numerator - passed_period * reduction_factor`, with
    /// `passed_period = (current_point - activation_point) / period_frequency`.
    FeeTimeSchedulerLinear,
    /// `fee = cliff_fee_numerator * (1 - reduction_factor / 10_000) ^ passed_period`.
    FeeTimeSchedulerExponential,
    /// Deprecated. Existing pools charge `cliff_fee_numerator` as a flat base fee.
    RateLimiter,
    /// As `FeeTimeSchedulerLinear`, with `passed_period =
    /// (current_sqrt_price - init_sqrt_price) * 10_000 / init_sqrt_price / sqrt_price_step_bps`.
    FeeMarketCapSchedulerLinear,
    /// As `FeeTimeSchedulerExponential`, with the period of `FeeMarketCapSchedulerLinear`.
    FeeMarketCapSchedulerExponential,
}

pub trait BaseFeeHandler {
    fn get_current_base_fee_numerator(
        &self,
        current_point: u64,
        activation_point: u64,
        init_sqrt_price: u128,
        current_sqrt_price: u128,
    ) -> Result<u64>;
}

impl BaseFeeInfo {
    const BASE_FEE_MODE_OFFSET: usize = 8;

    pub fn get_base_fee_mode(&self) -> Result<BaseFeeMode> {
        BaseFeeMode::try_from(self.data[Self::BASE_FEE_MODE_OFFSET])
            .map_err(|_| PoolError::InvalidBaseFeeMode.into())
    }

    pub fn get_base_fee_handler(&self) -> Result<Box<dyn BaseFeeHandler>> {
        Ok(match self.get_base_fee_mode()? {
            BaseFeeMode::FeeTimeSchedulerLinear | BaseFeeMode::FeeTimeSchedulerExponential => {
                Box::new(bytemuck::pod_read_unaligned::<PodAlignedFeeTimeScheduler>(
                    &self.data,
                ))
            }
            BaseFeeMode::RateLimiter => Box::new(bytemuck::pod_read_unaligned::<
                PodAlignedFeeRateLimiter,
            >(&self.data)),
            BaseFeeMode::FeeMarketCapSchedulerLinear
            | BaseFeeMode::FeeMarketCapSchedulerExponential => {
                Box::new(bytemuck::pod_read_unaligned::<
                    PodAlignedFeeMarketCapScheduler,
                >(&self.data))
            }
        })
    }
}

impl BaseFeeHandler for PodAlignedFeeTimeScheduler {
    fn get_current_base_fee_numerator(
        &self,
        current_point: u64,
        activation_point: u64,
        _init_sqrt_price: u128,
        _current_sqrt_price: u128,
    ) -> Result<u64> {
        if self.period_frequency == 0 {
            return Ok(self.cliff_fee_numerator);
        }
        let number_of_period = self.number_of_period.into();
        // Before the activation point only the whitelisted vault can swap.
        let period = if current_point < activation_point {
            number_of_period
        } else {
            current_point
                .safe_sub(activation_point)?
                .safe_div(self.period_frequency)?
                .min(number_of_period)
        };

        match BaseFeeMode::try_from(self.base_fee_mode) {
            Ok(BaseFeeMode::FeeTimeSchedulerLinear) => {
                get_linear_fee(self.cliff_fee_numerator, self.reduction_factor, period)
            }
            Ok(BaseFeeMode::FeeTimeSchedulerExponential) => {
                get_exponential_fee(self.cliff_fee_numerator, self.reduction_factor, period)
            }
            _ => Err(PoolError::UndeterminedError.into()),
        }
    }
}

impl BaseFeeHandler for PodAlignedFeeRateLimiter {
    fn get_current_base_fee_numerator(
        &self,
        _current_point: u64,
        _activation_point: u64,
        _init_sqrt_price: u128,
        _current_sqrt_price: u128,
    ) -> Result<u64> {
        Ok(self.cliff_fee_numerator)
    }
}

impl BaseFeeHandler for PodAlignedFeeMarketCapScheduler {
    fn get_current_base_fee_numerator(
        &self,
        current_point: u64,
        activation_point: u64,
        init_sqrt_price: u128,
        current_sqrt_price: u128,
    ) -> Result<u64> {
        let number_of_period = self.number_of_period.into();
        let scheduler_expiration_point =
            activation_point.safe_add(self.scheduler_expiration_duration.into())?;

        // Expired, or before the activation point, when only the whitelisted vault can swap.
        let period =
            if current_point > scheduler_expiration_point || current_point < activation_point {
                number_of_period
            } else if current_sqrt_price <= init_sqrt_price {
                0
            } else {
                let init_sqrt_price = U256::from(init_sqrt_price);
                let passed_period = U256::from(current_sqrt_price)
                    .safe_sub(init_sqrt_price)?
                    .safe_mul(U256::from(MAX_BASIS_POINT))?
                    .safe_div(init_sqrt_price)?
                    .safe_div(U256::from(self.sqrt_price_step_bps))?;
                passed_period.saturating_to::<u64>().min(number_of_period)
            };

        match BaseFeeMode::try_from(self.base_fee_mode) {
            Ok(BaseFeeMode::FeeMarketCapSchedulerLinear) => {
                get_linear_fee(self.cliff_fee_numerator, self.reduction_factor, period)
            }
            Ok(BaseFeeMode::FeeMarketCapSchedulerExponential) => {
                get_exponential_fee(self.cliff_fee_numerator, self.reduction_factor, period)
            }
            _ => Err(PoolError::UndeterminedError.into()),
        }
    }
}

fn get_linear_fee(cliff_fee_numerator: u64, reduction_factor: u64, period: u64) -> Result<u64> {
    Ok(cliff_fee_numerator.safe_sub(reduction_factor.safe_mul(period)?)?)
}

fn get_exponential_fee(
    cliff_fee_numerator: u64,
    reduction_factor: u64,
    period: u64,
) -> Result<u64> {
    let period = u16::try_from(period).map_err(|_| PoolError::MathOverflow)?;
    get_fee_in_period(cliff_fee_numerator, reduction_factor, period)
}
