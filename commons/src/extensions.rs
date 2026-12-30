//! Methods from the program's state impls, attached to the `declare_program!`
//! generated account/types structs.
use anchor_lang::prelude::*;

use crate::*;

impl Pool {
    pub fn get_swap_result_from_exact_output(
        &self,
        amount_out: u64,
        fee_mode: &FeeMode,
        trade_direction: TradeDirection,
        current_point: u64,
    ) -> Result<SwapResult2> {
        let mut actual_protocol_fee = 0;
        let mut actual_compounding_fee = 0;
        let mut actual_claiming_fee = 0;
        let mut actual_referral_fee = 0;

        let liquidity_handler = self.get_liquidity_handler()?;

        let max_fee_numerator = get_max_fee_numerator(self.fee_version)?;

        let trading_fee_numerator = self.pool_fees.get_total_trading_fee_numerator(
            current_point,
            self.activation_point,
            max_fee_numerator,
            self.sqrt_price,
        )?;

        let included_fee_amount_out = if fee_mode.fees_on_input {
            amount_out
        } else {
            let (included_fee_amount_out, fee_amount) =
                PoolFeesStruct::get_included_fee_amount(trading_fee_numerator, amount_out)?;

            let SplitFees {
                compounding_fee,
                claiming_fee,
                protocol_fee,
                referral_fee,
            } = self
                .pool_fees
                .split_fees(fee_amount, fee_mode.has_referral)?;

            actual_protocol_fee = protocol_fee;
            actual_claiming_fee = claiming_fee;
            actual_compounding_fee = compounding_fee;
            actual_referral_fee = referral_fee;

            included_fee_amount_out
        };

        let SwapAmountFromOutput {
            input_amount,
            next_sqrt_price,
        } = match trade_direction {
            TradeDirection::AtoB => {
                liquidity_handler.calculate_a_to_b_from_amount_out(included_fee_amount_out)
            }
            TradeDirection::BtoA => {
                liquidity_handler.calculate_b_to_a_from_amount_out(included_fee_amount_out)
            }
        }?;

        let included_fee_input_amount = if fee_mode.fees_on_input {
            let (included_fee_input_amount, fee_amount) =
                PoolFeesStruct::get_included_fee_amount(trading_fee_numerator, input_amount)?;

            let SplitFees {
                claiming_fee,
                compounding_fee,
                protocol_fee,
                referral_fee,
            } = self
                .pool_fees
                .split_fees(fee_amount, fee_mode.has_referral)?;

            actual_protocol_fee = protocol_fee;
            actual_claiming_fee = claiming_fee;
            actual_compounding_fee = compounding_fee;
            actual_referral_fee = referral_fee;

            included_fee_input_amount
        } else {
            input_amount
        };

        Ok(SwapResult2 {
            amount_left: 0,
            included_fee_input_amount,
            excluded_fee_input_amount: input_amount,
            output_amount: amount_out,
            next_sqrt_price,
            claiming_fee: actual_claiming_fee,
            compounding_fee: actual_compounding_fee,
            protocol_fee: actual_protocol_fee,
            referral_fee: actual_referral_fee,
        })
    }

    pub fn get_swap_result_from_partial_input(
        &self,
        amount_in: u64,
        fee_mode: &FeeMode,
        trade_direction: TradeDirection,
        current_point: u64,
    ) -> Result<SwapResult2> {
        let mut actual_protocol_fee = 0;
        let mut actual_claiming_fee = 0;
        let mut actual_compounding_fee = 0;
        let mut actual_referral_fee = 0;

        let liquidity_handler = self.get_liquidity_handler()?;

        let max_fee_numerator = get_max_fee_numerator(self.fee_version)?;

        let trading_fee_numerator = self.pool_fees.get_total_trading_fee_numerator(
            current_point,
            self.activation_point,
            max_fee_numerator,
            self.sqrt_price,
        )?;

        let mut actual_amount_in = if fee_mode.fees_on_input {
            let FeeOnAmountResult {
                amount,
                claiming_fee,
                compounding_fee,
                protocol_fee,
                referral_fee,
            } = self.pool_fees.get_fee_on_amount(
                amount_in,
                trading_fee_numerator,
                fee_mode.has_referral,
            )?;

            actual_protocol_fee = protocol_fee;
            actual_claiming_fee = claiming_fee;
            actual_compounding_fee = compounding_fee;
            actual_referral_fee = referral_fee;

            amount
        } else {
            amount_in
        };

        let SwapAmountFromInput {
            amount_left,
            output_amount,
            next_sqrt_price,
        } = match trade_direction {
            TradeDirection::AtoB => {
                liquidity_handler.calculate_a_to_b_from_partial_amount_in(actual_amount_in)
            }
            TradeDirection::BtoA => {
                liquidity_handler.calculate_b_to_a_from_partial_amount_in(actual_amount_in)
            }
        }?;

        let included_fee_input_amount = if amount_left > 0 {
            actual_amount_in = actual_amount_in.safe_sub(amount_left)?;

            if fee_mode.fees_on_input {
                let (included_fee_amount_in, fee_amount) = PoolFeesStruct::get_included_fee_amount(
                    trading_fee_numerator,
                    actual_amount_in,
                )?;

                let SplitFees {
                    claiming_fee,
                    compounding_fee,
                    protocol_fee,
                    referral_fee,
                } = self
                    .pool_fees
                    .split_fees(fee_amount, fee_mode.has_referral)?;

                actual_protocol_fee = protocol_fee;
                actual_claiming_fee = claiming_fee;
                actual_compounding_fee = compounding_fee;
                actual_referral_fee = referral_fee;

                included_fee_amount_in
            } else {
                actual_amount_in
            }
        } else {
            amount_in
        };

        let actual_amount_out = if fee_mode.fees_on_input {
            output_amount
        } else {
            let FeeOnAmountResult {
                amount,
                claiming_fee,
                compounding_fee,
                protocol_fee,
                referral_fee,
            } = self.pool_fees.get_fee_on_amount(
                output_amount,
                trading_fee_numerator,
                fee_mode.has_referral,
            )?;

            actual_protocol_fee = protocol_fee;
            actual_claiming_fee = claiming_fee;
            actual_compounding_fee = compounding_fee;
            actual_referral_fee = referral_fee;

            amount
        };

        Ok(SwapResult2 {
            included_fee_input_amount,
            excluded_fee_input_amount: actual_amount_in,
            amount_left,
            output_amount: actual_amount_out,
            next_sqrt_price,
            claiming_fee: actual_claiming_fee,
            compounding_fee: actual_compounding_fee,
            protocol_fee: actual_protocol_fee,
            referral_fee: actual_referral_fee,
        })
    }

    pub fn get_swap_result_from_exact_input(
        &self,
        amount_in: u64,
        fee_mode: &FeeMode,
        trade_direction: TradeDirection,
        current_point: u64,
    ) -> Result<SwapResult2> {
        let mut actual_protocol_fee = 0;
        let mut actual_claiming_fee = 0;
        let mut actual_compounding_fee = 0;
        let mut actual_referral_fee = 0;

        let liquidity_handler = self.get_liquidity_handler()?;

        let max_fee_numerator = get_max_fee_numerator(self.fee_version)?;

        let trading_fee_numerator = self.pool_fees.get_total_trading_fee_numerator(
            current_point,
            self.activation_point,
            max_fee_numerator,
            self.sqrt_price,
        )?;

        let actual_amount_in = if fee_mode.fees_on_input {
            let FeeOnAmountResult {
                amount,
                claiming_fee,
                compounding_fee,
                protocol_fee,
                referral_fee,
            } = self.pool_fees.get_fee_on_amount(
                amount_in,
                trading_fee_numerator,
                fee_mode.has_referral,
            )?;

            actual_claiming_fee = claiming_fee;
            actual_compounding_fee = compounding_fee;
            actual_protocol_fee = protocol_fee;
            actual_referral_fee = referral_fee;

            amount
        } else {
            amount_in
        };

        let SwapAmountFromInput {
            output_amount,
            next_sqrt_price,
            amount_left,
        } = match trade_direction {
            TradeDirection::AtoB => {
                liquidity_handler.calculate_a_to_b_from_amount_in(actual_amount_in)
            }
            TradeDirection::BtoA => {
                liquidity_handler.calculate_b_to_a_from_amount_in(actual_amount_in)
            }
        }?;

        let actual_amount_out = if fee_mode.fees_on_input {
            output_amount
        } else {
            let FeeOnAmountResult {
                amount,
                claiming_fee,
                compounding_fee,
                protocol_fee,
                referral_fee,
            } = self.pool_fees.get_fee_on_amount(
                output_amount,
                trading_fee_numerator,
                fee_mode.has_referral,
            )?;

            actual_claiming_fee = claiming_fee;
            actual_compounding_fee = compounding_fee;
            actual_protocol_fee = protocol_fee;
            actual_referral_fee = referral_fee;

            amount
        };

        Ok(SwapResult2 {
            amount_left,
            included_fee_input_amount: amount_in,
            excluded_fee_input_amount: actual_amount_in,
            output_amount: actual_amount_out,
            next_sqrt_price,
            claiming_fee: actual_claiming_fee,
            compounding_fee: actual_compounding_fee,
            protocol_fee: actual_protocol_fee,
            referral_fee: actual_referral_fee,
        })
    }

    /// The program's swap access check at `current_point`. The whitelisted
    /// vault can swap from a buffer before the activation point.
    pub fn can_swap(&self, swapper: Option<&Pubkey>, current_point: u64) -> Result<bool> {
        if self.pool_status != u8::from(PoolStatus::Enable) {
            return Ok(false);
        }
        let is_whitelisted = swapper.is_some_and(|swapper| self.whitelisted_vault.eq(swapper));
        let swap_point = if is_whitelisted {
            self.activation_point
                .saturating_sub(get_activation_buffer(self.activation_type)?)
        } else {
            self.activation_point
        };
        Ok(current_point >= swap_point)
    }

    pub fn get_collect_fee_mode(&self) -> Result<CollectFeeMode> {
        CollectFeeMode::try_from(self.collect_fee_mode)
            .map_err(|_| PoolError::TypeCastFailed.into())
    }

    pub fn get_liquidity_handler(&self) -> Result<Box<dyn LiquidityHandler>> {
        if self.get_collect_fee_mode()? == CollectFeeMode::Compounding {
            Ok(Box::new(CompoundingLiquidity {
                token_a_amount: self.token_a_amount,
                token_b_amount: self.token_b_amount,
                liquidity: self.liquidity,
            }))
        } else {
            Ok(Box::new(ConcentratedLiquidity {
                sqrt_max_price: self.sqrt_max_price,
                sqrt_min_price: self.sqrt_min_price,
                liquidity: self.liquidity,
                sqrt_price: self.sqrt_price,
            }))
        }
    }

    /// The pool price after a swap. A compounding pool takes it from the
    /// reserves the swap leaves.
    pub fn get_next_sqrt_price(
        &self,
        swap_result: &SwapResult2,
        fee_mode: &FeeMode,
        trade_direction: TradeDirection,
    ) -> Result<u128> {
        if self.get_collect_fee_mode()? != CollectFeeMode::Compounding {
            return Ok(swap_result.next_sqrt_price);
        }

        let included_fee_output_amount = if fee_mode.fees_on_input {
            swap_result.output_amount
        } else {
            swap_result
                .output_amount
                .safe_add(swap_result.claiming_fee)?
                .safe_add(swap_result.compounding_fee)?
                .safe_add(swap_result.protocol_fee)?
                .safe_add(swap_result.referral_fee)?
        };

        let (token_a_amount, token_b_amount) = match trade_direction {
            TradeDirection::AtoB => (
                self.token_a_amount
                    .safe_add(swap_result.excluded_fee_input_amount)?,
                self.token_b_amount.safe_sub(included_fee_output_amount)?,
            ),
            TradeDirection::BtoA => (
                self.token_a_amount.safe_sub(included_fee_output_amount)?,
                self.token_b_amount
                    .safe_add(swap_result.excluded_fee_input_amount)?,
            ),
        };

        // Compounding fees are always in token B.
        get_sqrt_price_from_amounts(
            token_a_amount,
            token_b_amount.safe_add(swap_result.compounding_fee)?,
        )
    }
}

impl PoolFeesStruct {
    fn get_total_fee_numerator(
        &self,
        base_fee_numerator: u64,
        max_fee_numerator: u64,
    ) -> Result<u64> {
        let dynamic_fee = self.dynamic_fee.get_variable_fee()?;
        let total_fee_numerator = dynamic_fee.safe_add(base_fee_numerator.into())?;
        let total_fee_numerator: u64 = total_fee_numerator
            .try_into()
            .map_err(|_| PoolError::TypeCastFailed)?;

        if total_fee_numerator > max_fee_numerator {
            Ok(max_fee_numerator)
        } else {
            Ok(total_fee_numerator)
        }
    }

    pub fn get_total_trading_fee_numerator(
        &self,
        current_point: u64,
        activation_point: u64,
        max_fee_numerator: u64,
        sqrt_price: u128,
    ) -> Result<u64> {
        let base_fee_handler = self.base_fee.base_fee_info.get_base_fee_handler()?;

        let base_fee_numerator = base_fee_handler.get_current_base_fee_numerator(
            current_point,
            activation_point,
            self.init_sqrt_price,
            sqrt_price,
        )?;

        self.get_total_fee_numerator(base_fee_numerator, max_fee_numerator)
    }

    pub fn get_fee_on_amount(
        &self,
        amount: u64,
        trading_fee_numerator: u64,
        has_referral: bool,
    ) -> Result<FeeOnAmountResult> {
        let (amount, trading_fee) =
            PoolFeesStruct::get_excluded_fee_amount(trading_fee_numerator, amount)?;

        let SplitFees {
            claiming_fee,
            compounding_fee,
            protocol_fee,
            referral_fee,
        } = self.split_fees(trading_fee, has_referral)?;

        Ok(FeeOnAmountResult {
            amount,
            claiming_fee,
            compounding_fee,
            protocol_fee,
            referral_fee,
        })
    }

    pub fn get_excluded_fee_amount(
        trading_fee_numerator: u64,
        included_fee_amount: u64,
    ) -> Result<(u64, u64)> {
        let trading_fee: u64 = safe_mul_div_cast_u64(
            included_fee_amount,
            trading_fee_numerator,
            FEE_DENOMINATOR,
            Rounding::Up,
        )?;
        let excluded_fee_amount = included_fee_amount.safe_sub(trading_fee)?;
        Ok((excluded_fee_amount, trading_fee))
    }

    pub fn get_included_fee_amount(
        trading_fee_numerator: u64,
        excluded_fee_amount: u64,
    ) -> Result<(u64, u64)> {
        let included_fee_amount: u64 = safe_mul_div_cast_u64(
            excluded_fee_amount,
            FEE_DENOMINATOR,
            FEE_DENOMINATOR.safe_sub(trading_fee_numerator)?,
            Rounding::Up,
        )?;
        let fee_amount = included_fee_amount.safe_sub(excluded_fee_amount)?;
        Ok((included_fee_amount, fee_amount))
    }

    pub fn split_fees(&self, fee_amount: u64, has_referral: bool) -> Result<SplitFees> {
        let protocol_fee = safe_mul_div_cast_u64(
            fee_amount,
            self.protocol_fee_percent.into(),
            100,
            Rounding::Down,
        )?;

        let trading_fee: u64 = fee_amount.safe_sub(protocol_fee)?;

        let (compounding_fee, claiming_fee) = if self.compounding_fee_bps > 0 {
            let compounding_fee: u64 = safe_mul_div_cast_u64(
                trading_fee,
                self.compounding_fee_bps.into(),
                MAX_BASIS_POINT.into(),
                Rounding::Down,
            )?;
            let claiming_fee = trading_fee.safe_sub(compounding_fee)?;
            (compounding_fee, claiming_fee)
        } else {
            (0, trading_fee)
        };

        let referral_fee = if has_referral {
            safe_mul_div_cast_u64(
                protocol_fee,
                self.referral_fee_percent.into(),
                100,
                Rounding::Down,
            )?
        } else {
            0
        };

        let protocol_fee = protocol_fee.safe_sub(referral_fee)?;

        Ok(SplitFees {
            claiming_fee,
            compounding_fee,
            protocol_fee,
            referral_fee,
        })
    }
}

impl DynamicFeeStruct {
    pub fn is_dynamic_fee_enable(&self) -> bool {
        self.initialized != 0
    }

    pub fn get_variable_fee(&self) -> Result<u128> {
        if self.is_dynamic_fee_enable() {
            let square_vfa_bin: u128 = self
                .volatility_accumulator
                .safe_mul(self.bin_step.into())?
                .checked_pow(2)
                .ok_or(PoolError::TypeCastFailed)?;
            // Variable fee control, volatility accumulator, bin step are in basis point unit (10_000)
            // This is 1e20. Which > 1e9. Scale down it to 1e9 unit and ceiling the remaining.
            let v_fee = square_vfa_bin.safe_mul(self.variable_fee_control.into())?;

            let scaled_v_fee = v_fee.safe_add(99_999_999_999)?.safe_div(100_000_000_000)?;

            Ok(scaled_v_fee)
        } else {
            Ok(0)
        }
    }
}
