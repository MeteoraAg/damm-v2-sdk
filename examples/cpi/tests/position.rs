mod common;

use anchor_spl::token_2022;
use common::*;
use cpi_example::{
    accounts,
    cp_amm::{self, accounts::Position as PositionState},
    instruction,
};
use solana_signer::Signer;

#[test]
fn splits_a_position_and_sets_its_delegate_permission() {
    let mut market = Market::new(BOTH_TOKENS);
    let owner = market.creator.insecure_clone();
    let second = market.create_position(&owner);
    let before: PositionState = market.state(&market.position.address);

    let split = cpi_instruction(
        accounts::SplitPosition2 {
            pool: market.pool,
            first_position: market.position.address,
            first_position_nft_account: market.position.nft_account,
            second_position: second.address,
            second_position_nft_account: second.nft_account,
            first_owner: owner.pubkey(),
            second_owner: owner.pubkey(),
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        // Half of the first position, out of 1,000,000,000.
        instruction::SplitPosition2 {
            numerator: 500_000_000,
        },
    );
    market.send(split, &[&owner]).unwrap();

    let first: PositionState = market.state(&market.position.address);
    let split_off: PositionState = market.state(&second.address);
    assert_eq!(split_off.unlocked_liquidity, before.unlocked_liquidity / 2);
    assert_eq!(first.unlocked_liquidity, before.unlocked_liquidity / 2);

    let update = cpi_instruction(
        accounts::UpdateDelegatePermission {
            position: second.address,
            position_nft_account: second.nft_account,
            owner: owner.pubkey(),
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        // AddLiquidity and ClaimPositionFee.
        instruction::UpdateDelegatePermission { permission: 0b1001 },
    );
    market.send(update, &[&owner]).unwrap();

    let split_off: PositionState = market.state(&second.address);
    assert_eq!(split_off.delegate_permission, 0b1001);
}

#[test]
fn creates_and_closes_a_position() {
    let mut market = Market::new(BOTH_TOKENS);
    let owner = market.wallet();
    let position = market.create_position(&owner);
    let state: PositionState = market.state(&position.address);
    assert_eq!(state.pool, market.pool);
    assert_eq!(state.nft_mint, position.nft_mint);
    assert_eq!(market.amount(&position.nft_account), 1);

    let lamports = market.svm.get_balance(&owner.pubkey()).unwrap();
    let close = cpi_instruction(
        accounts::ClosePosition {
            position_nft_mint: position.nft_mint,
            position_nft_account: position.nft_account,
            pool: market.pool,
            position: position.address,
            pool_authority: pool_authority(),
            rent_receiver: owner.pubkey(),
            owner: owner.pubkey(),
            token_program: token_2022::ID,
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        instruction::ClosePosition {},
    );
    market.send(close, &[&owner]).unwrap();

    for address in [position.address, position.nft_mint, position.nft_account] {
        assert!(!market.exists(&address));
    }
    assert!(market.svm.get_balance(&owner.pubkey()).unwrap() > lamports);
}
