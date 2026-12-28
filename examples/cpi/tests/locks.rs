mod common;

use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::{prelude::*, solana_program::system_program};
use common::*;
use cpi_example::{
    accounts,
    cp_amm::{self, accounts::Position as PositionState, types::VestingParameters},
    instruction,
};
use solana_keypair::Keypair;
use solana_signer::Signer;

/// Locks half of the market's position over two periods of 100 seconds.
fn vesting_parameters(market: &Market) -> VestingParameters {
    let position: PositionState = market.state(&market.position.address);
    VestingParameters {
        cliff_point: None,
        period_frequency: 100,
        cliff_unlock_liquidity: 0,
        liquidity_per_period: position.unlocked_liquidity / 4,
        number_of_period: 2,
    }
}

fn refresh_vesting(market: &Market) -> Instruction {
    cpi_instruction(
        accounts::RefreshVesting {
            pool: market.pool,
            position: market.position.address,
            position_nft_account: market.position.nft_account,
            owner: market.creator.pubkey(),
            cp_amm_program: cp_amm::ID,
        },
        instruction::RefreshVesting {},
    )
}

#[test]
fn locks_liquidity_in_a_vesting_account_and_refreshes_it() {
    let mut market = Market::new(BOTH_TOKENS);
    let owner = market.creator.insecure_clone();
    let before: PositionState = market.state(&market.position.address);
    let params = vesting_parameters(&market);
    let locked = 2 * params.liquidity_per_period;
    let vesting = Keypair::new();

    let lock = cpi_instruction(
        accounts::LockPosition {
            pool: market.pool,
            position: market.position.address,
            vesting: vesting.pubkey(),
            position_nft_account: market.position.nft_account,
            signer: owner.pubkey(),
            payer: owner.pubkey(),
            system_program: system_program::ID,
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        instruction::LockPosition { params },
    );
    market.send(lock, &[&owner, &vesting]).unwrap();
    let position: PositionState = market.state(&market.position.address);
    assert_eq!(position.vested_liquidity, locked);
    assert!(market.exists(&vesting.pubkey()));

    market.warp(200);
    let lamports = market.svm.get_balance(&owner.pubkey()).unwrap();
    let mut refresh = refresh_vesting(&market);
    // The vesting account is a remaining account.
    refresh
        .accounts
        .push(AccountMeta::new(vesting.pubkey(), false));
    market.send(refresh, &[&owner]).unwrap();

    let position: PositionState = market.state(&market.position.address);
    assert_eq!(position.vested_liquidity, 0);
    assert_eq!(position.unlocked_liquidity, before.unlocked_liquidity);
    assert!(!market.exists(&vesting.pubkey()));
    assert!(market.svm.get_balance(&owner.pubkey()).unwrap() > lamports);
}

#[test]
fn locks_liquidity_in_the_position_and_refreshes_it() {
    let mut market = Market::new(BOTH_TOKENS);
    let owner = market.creator.insecure_clone();
    let before: PositionState = market.state(&market.position.address);
    let params = vesting_parameters(&market);
    let locked = 2 * params.liquidity_per_period;

    let lock = cpi_instruction(
        accounts::LockInnerPosition {
            pool: market.pool,
            position: market.position.address,
            position_nft_account: market.position.nft_account,
            signer: owner.pubkey(),
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        instruction::LockInnerPosition { params },
    );
    market.send(lock, &[&owner]).unwrap();
    let position: PositionState = market.state(&market.position.address);
    assert_eq!(position.vested_liquidity, locked);

    market.warp(100);
    let refresh = refresh_vesting(&market);
    market.send(refresh, &[&owner]).unwrap();

    let position: PositionState = market.state(&market.position.address);
    assert_eq!(position.vested_liquidity, locked / 2);
    assert_eq!(
        position.unlocked_liquidity,
        before.unlocked_liquidity - locked / 2
    );
}

#[test]
fn locks_liquidity_forever() {
    let mut market = Market::new(BOTH_TOKENS);
    let owner = market.creator.insecure_clone();
    let before: PositionState = market.state(&market.position.address);
    let amount = before.unlocked_liquidity / 2;

    let lock = cpi_instruction(
        accounts::PermanentLockPosition {
            pool: market.pool,
            position: market.position.address,
            position_nft_account: market.position.nft_account,
            signer: owner.pubkey(),
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        instruction::PermanentLockPosition {
            permanent_lock_liquidity: amount,
        },
    );
    market.send(lock, &[&owner]).unwrap();

    let position: PositionState = market.state(&market.position.address);
    assert_eq!(position.permanent_locked_liquidity, amount);
    assert_eq!(
        position.unlocked_liquidity,
        before.unlocked_liquidity - amount
    );
}
