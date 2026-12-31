use num_enum::{IntoPrimitive, TryFromPrimitive};

pub use crate::cp_amm::accounts::{Config, Pool, Position, TokenBadge, Vesting};
pub use crate::cp_amm::types::{
    BaseFeeInfo, BaseFeeStruct, DynamicFeeStruct, PoolFeesStruct, SwapResult2,
};

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, IntoPrimitive, TryFromPrimitive)]
pub enum CollectFeeMode {
    /// Fees are taken in the swap's output token.
    BothToken,
    /// Fees are taken in token B: from the output when swapping A for B, from
    /// the input otherwise.
    OnlyB,
    /// As `OnlyB`, and a part of the fee is added to the reserves. The pool
    /// has no price range and follows x * y = k.
    Compounding,
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, IntoPrimitive, TryFromPrimitive)]
pub enum PoolStatus {
    Enable,
    Disable,
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, IntoPrimitive, TryFromPrimitive)]
pub enum SwapMode {
    ExactIn,
    PartialFill,
    ExactOut,
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, IntoPrimitive, TryFromPrimitive)]
pub enum TradeDirection {
    AtoB,
    BtoA,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct FeeMode {
    pub fees_on_input: bool,
    pub fees_on_token_a: bool,
    pub has_referral: bool,
}

impl FeeMode {
    pub fn get_fee_mode(
        collect_fee_mode: CollectFeeMode,
        trade_direction: TradeDirection,
        has_referral: bool,
    ) -> FeeMode {
        let (fees_on_input, fees_on_token_a) = match (collect_fee_mode, trade_direction) {
            (CollectFeeMode::BothToken, TradeDirection::AtoB) => (false, false),
            (CollectFeeMode::BothToken, TradeDirection::BtoA) => (false, true),
            (CollectFeeMode::OnlyB, TradeDirection::AtoB) => (false, false),
            (CollectFeeMode::OnlyB, TradeDirection::BtoA) => (true, false),
            (CollectFeeMode::Compounding, TradeDirection::AtoB) => (false, false),
            (CollectFeeMode::Compounding, TradeDirection::BtoA) => (true, false),
        };

        FeeMode {
            fees_on_input,
            fees_on_token_a,
            has_referral,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SplitFees {
    pub claiming_fee: u64,
    pub compounding_fee: u64,
    pub protocol_fee: u64,
    pub referral_fee: u64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FeeOnAmountResult {
    pub amount: u64,
    pub claiming_fee: u64,
    pub compounding_fee: u64,
    pub protocol_fee: u64,
    pub referral_fee: u64,
}
