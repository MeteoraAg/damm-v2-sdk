mod common;

use anchor_lang::prelude::*;
use anchor_spl::token::spl_token;
use common::*;
use cpi_example::{
    accounts,
    cp_amm::{self, accounts::Pool},
    instruction,
};
use solana_keypair::Keypair;
use solana_signer::Signer;

const DAY: u64 = 24 * 60 * 60;
const AMOUNT: u64 = 1_000 * TOKENS;

struct Reward {
    market: Market,
    token: Token,
    vault: Pubkey,
    funder: Keypair,
}

impl Reward {
    /// Reward index 0 of the market's pool. The creator initializes it and then makes another
    /// wallet, which holds twice `AMOUNT`, its funder.
    fn new(collect_fee_mode: u8) -> Self {
        let mut market = Market::new(collect_fee_mode);
        let token = market.create_mint(spl_token::ID);
        let funder = market.wallet();
        market.fund(&token, &funder.pubkey(), 2 * AMOUNT);
        let vault = cp_amm_pda(&[b"reward_vault", market.pool.as_ref(), &[0]]);
        let creator = market.creator.insecure_clone();

        let initialize = cpi_instruction(
            accounts::InitializeReward {
                pool_authority: pool_authority(),
                pool: market.pool,
                reward_vault: vault,
                reward_mint: token.mint,
                signer: creator.pubkey(),
                payer: creator.pubkey(),
                token_program: token.program,
                system_program: System::id(),
                cp_amm_event_authority: event_authority(),
                cp_amm_program: cp_amm::ID,
            },
            instruction::InitializeReward {
                reward_index: 0,
                reward_duration: DAY,
                funder: creator.pubkey(),
            },
        );
        market.send(initialize, &[&creator]).unwrap();

        let update_funder = cpi_instruction(
            accounts::UpdateRewardFunder {
                pool: market.pool,
                signer: creator.pubkey(),
                cp_amm_event_authority: event_authority(),
                cp_amm_program: cp_amm::ID,
            },
            instruction::UpdateRewardFunder {
                reward_index: 0,
                new_funder: funder.pubkey(),
            },
        );
        market.send(update_funder, &[&creator]).unwrap();

        Self {
            market,
            token,
            vault,
            funder,
        }
    }

    fn fund(&mut self) {
        let fund = cpi_instruction(
            accounts::FundReward {
                pool: self.market.pool,
                reward_vault: self.vault,
                reward_mint: self.token.mint,
                funder_token_account: self.token.account(&self.funder.pubkey()),
                funder: self.funder.pubkey(),
                token_program: self.token.program,
                cp_amm_event_authority: event_authority(),
                cp_amm_program: cp_amm::ID,
            },
            instruction::FundReward {
                reward_index: 0,
                amount: AMOUNT,
                carry_forward: false,
            },
        );
        self.market.send(fund, &[&self.funder]).unwrap();
    }

    /// Removes the pool's only position's liquidity.
    fn remove_all_liquidity(&mut self) {
        let creator = self.market.creator.insecure_clone();
        let remove = self
            .market
            .remove_all_liquidity(&creator.pubkey(), &self.market.position);
        self.market.send(remove, &[&creator]).unwrap();
    }

    fn funder_balance(&self) -> u64 {
        self.market.balance(&self.token, &self.funder.pubkey())
    }
}

#[test]
fn funds_claims_and_withdraws_the_ineligible_reward() {
    let mut reward = Reward::new(BOTH_TOKENS);
    let creator = reward.market.creator.insecure_clone();

    // The test clock starts at 0, and the duration can change only after the last funding ended.
    reward.market.warp(1);
    let update_duration = cpi_instruction(
        accounts::UpdateRewardDuration {
            pool: reward.market.pool,
            signer: creator.pubkey(),
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        instruction::UpdateRewardDuration {
            reward_index: 0,
            new_duration: 2 * DAY,
        },
    );
    reward.market.send(update_duration, &[&creator]).unwrap();
    let pool: Pool = reward.market.state(&reward.market.pool);
    assert_eq!(pool.reward_infos[0].reward_duration, 2 * DAY);
    assert_eq!(pool.reward_infos[0].funder, reward.funder.pubkey());

    // Funds two days.
    reward.fund();
    assert_eq!(reward.market.amount(&reward.vault), AMOUNT);
    assert_eq!(reward.funder_balance(), AMOUNT);

    reward.market.warp(DAY);
    reward.market.fund(&reward.token, &creator.pubkey(), 0);
    let claim = cpi_instruction(
        accounts::ClaimReward {
            pool_authority: pool_authority(),
            pool: reward.market.pool,
            position: reward.market.position.address,
            reward_vault: reward.vault,
            reward_mint: reward.token.mint,
            user_token_account: reward.token.account(&creator.pubkey()),
            position_nft_account: reward.market.position.nft_account,
            signer: creator.pubkey(),
            token_program: reward.token.program,
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        instruction::ClaimReward {
            reward_index: 0,
            skip_reward: 0,
        },
    );
    reward.market.send(claim, &[&creator]).unwrap();
    let claimed = reward.market.balance(&reward.token, &creator.pubkey());
    assert!(claimed > AMOUNT * 49 / 100 && claimed <= AMOUNT / 2);

    // Nothing is eligible for the reward emitted from here on.
    reward.remove_all_liquidity();
    reward.market.warp(DAY + 1);
    let withdraw = cpi_instruction(
        accounts::WithdrawIneligibleReward {
            pool_authority: pool_authority(),
            pool: reward.market.pool,
            reward_vault: reward.vault,
            reward_mint: reward.token.mint,
            funder_token_account: reward.token.account(&reward.funder.pubkey()),
            funder: reward.funder.pubkey(),
            token_program: reward.token.program,
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        instruction::WithdrawIneligibleReward { reward_index: 0 },
    );
    reward.market.send(withdraw, &[&reward.funder]).unwrap();
    assert!(reward.funder_balance() > AMOUNT + AMOUNT * 49 / 100);
}

#[test]
fn withdraws_the_dead_liquidity_reward() {
    let mut reward = Reward::new(COMPOUNDING);
    reward.fund();
    // Only the pool's dead liquidity stays.
    reward.remove_all_liquidity();
    reward.market.warp(DAY + 1);

    let withdraw = cpi_instruction(
        accounts::WithdrawDeadLiquidityReward {
            pool_authority: pool_authority(),
            pool: reward.market.pool,
            reward_vault: reward.vault,
            reward_mint: reward.token.mint,
            funder_token_account: reward.token.account(&reward.funder.pubkey()),
            funder: reward.funder.pubkey(),
            token_program: reward.token.program,
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        instruction::WithdrawDeadLiquidityReward { reward_index: 0 },
    );
    reward.market.send(withdraw, &[&reward.funder]).unwrap();

    assert!(reward.funder_balance() > AMOUNT);
    assert_eq!(
        reward.market.amount(&reward.vault),
        2 * AMOUNT - reward.funder_balance()
    );
}
