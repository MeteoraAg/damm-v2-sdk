mod common;

use anchor_lang::{
    prelude::*, solana_program::instruction::Instruction, InstructionData, ToAccountMetas,
};
use anchor_spl::token_2022;
use common::*;
use cpi_example::{
    accounts,
    cp_amm::{
        self,
        accounts::Pool,
        client,
        constants::POOL_PREFIX,
        types::{DynamicConfigParameters, InitializePoolParameters, StaticConfigParameters},
    },
    instruction,
};
use solana_keypair::Keypair;
use solana_signer::Signer;

/// The admin of the DAMM v2 test binary, `bossj3JvwiNK7pvjr149DqdtJxf2gdygbcmEPTkb2F1`.
const ADMIN: [u8; 64] = [
    230, 207, 238, 109, 95, 154, 47, 93, 183, 250, 147, 189, 87, 15, 117, 184, 44, 91, 94, 231,
    126, 140, 238, 134, 29, 58, 8, 182, 88, 22, 113, 234, 8, 234, 192, 109, 87, 125, 190, 55, 129,
    173, 227, 8, 104, 201, 104, 13, 31, 178, 74, 80, 54, 14, 77, 78, 226, 57, 47, 122, 166, 165,
    57, 144,
];

/// Makes the admin an operator that can create configs.
fn create_operator(market: &mut Market) -> (Keypair, Pubkey) {
    let admin = Keypair::try_from(&ADMIN[..]).unwrap();
    market.svm.airdrop(&admin.pubkey(), 1_000_000_000).unwrap();
    let operator = cp_amm_pda(&[b"operator", admin.pubkey().as_ref()]);
    let create_operator = Instruction {
        program_id: cp_amm::ID,
        accounts: client::accounts::CreateOperatorAccount {
            operator,
            whitelisted_address: admin.pubkey(),
            signer: admin.pubkey(),
            payer: admin.pubkey(),
            system_program: System::id(),
        }
        .to_account_metas(None),
        // CreateConfigKey.
        data: client::args::CreateOperatorAccount { permission: 1 }.data(),
    };
    market.send(create_operator, &[&admin]).unwrap();
    (admin, operator)
}

/// Points the market at the config's pool for its mints, with a new first position.
fn config_pool(market: &mut Market, config: Pubkey) -> Keypair {
    let (mint_a, mint_b) = (market.token_a.mint, market.token_b.mint);
    market.pool = cp_amm_pda(&[
        POOL_PREFIX,
        config.as_ref(),
        mint_a.max(mint_b).as_ref(),
        mint_a.min(mint_b).as_ref(),
    ]);
    let nft_mint = Keypair::new();
    market.position = Position::new(nft_mint.pubkey());
    nft_mint
}

fn assert_created(market: &Market) {
    let creator = market.creator.pubkey();
    let pool: Pool = market.state(&market.pool);
    assert_eq!(pool.creator, creator);
    assert_eq!(pool.liquidity, liquidity(100_000 * TOKENS));
    assert_eq!(market.amount(&market.position.nft_account), 1);
    for token in [market.token_a, market.token_b] {
        let deposited = 1_000_000 * TOKENS - market.balance(&token, &creator);
        assert!(deposited > 0);
        assert_eq!(market.amount(&market.vault(&token)), deposited);
    }
}

#[test]
fn creates_a_customizable_pool() {
    let market = Market::new(BOTH_TOKENS);

    assert_created(&market);
}

#[test]
fn creates_a_pool_from_a_static_config() {
    let mut market = Market::without_pool();
    let (admin, operator) = create_operator(&mut market);
    let config = cp_amm_pda(&[b"config", &0u64.to_le_bytes()]);
    let create_config = Instruction {
        program_id: cp_amm::ID,
        accounts: client::accounts::CreateConfig {
            config,
            operator,
            signer: admin.pubkey(),
            payer: admin.pubkey(),
            system_program: System::id(),
            event_authority: event_authority(),
            program: cp_amm::ID,
        }
        .to_account_metas(None),
        data: client::args::CreateConfig {
            index: 0,
            config_parameters: StaticConfigParameters {
                pool_fees: pool_fees(0),
                sqrt_min_price: u128::from_le_bytes(cp_amm::constants::MIN_SQRT_PRICE_LE_BYTES),
                sqrt_max_price: u128::from_le_bytes(cp_amm::constants::MAX_SQRT_PRICE_LE_BYTES),
                vault_config_key: Pubkey::default(),
                pool_creator_authority: Pubkey::default(),
                activation_type: 1,
                collect_fee_mode: BOTH_TOKENS,
                permission: 0,
            },
        }
        .data(),
    };
    market.send(create_config, &[&admin]).unwrap();

    let nft_mint = config_pool(&mut market, config);
    let creator = market.creator.insecure_clone();
    let initialize_pool = cpi_instruction(
        accounts::InitializePool {
            creator: creator.pubkey(),
            position_nft_mint: market.position.nft_mint,
            position_nft_account: market.position.nft_account,
            payer: creator.pubkey(),
            config,
            pool_authority: pool_authority(),
            pool: market.pool,
            position: market.position.address,
            token_a_mint: market.token_a.mint,
            token_b_mint: market.token_b.mint,
            token_a_vault: market.vault(&market.token_a),
            token_b_vault: market.vault(&market.token_b),
            payer_token_a: market.token_a.account(&creator.pubkey()),
            payer_token_b: market.token_b.account(&creator.pubkey()),
            token_a_program: market.token_a.program,
            token_b_program: market.token_b.program,
            token_2022_program: token_2022::ID,
            system_program: System::id(),
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        instruction::InitializePool {
            params: InitializePoolParameters {
                liquidity: liquidity(100_000 * TOKENS),
                sqrt_price: SQRT_PRICE_ONE,
                activation_point: None,
            },
        },
    );
    market
        .send(initialize_pool, &[&creator, &nft_mint])
        .unwrap();

    assert_created(&market);
}

#[test]
fn creates_a_pool_from_a_dynamic_config() {
    let mut market = Market::without_pool();
    let (admin, operator) = create_operator(&mut market);
    let pool_creator_authority = market.wallet();
    let config = cp_amm_pda(&[b"config", &1u64.to_le_bytes()]);
    let create_config = Instruction {
        program_id: cp_amm::ID,
        accounts: client::accounts::CreateDynamicConfig {
            config,
            operator,
            signer: admin.pubkey(),
            payer: admin.pubkey(),
            system_program: System::id(),
            event_authority: event_authority(),
            program: cp_amm::ID,
        }
        .to_account_metas(None),
        data: client::args::CreateDynamicConfig {
            index: 1,
            config_parameters: DynamicConfigParameters {
                pool_creator_authority: pool_creator_authority.pubkey(),
                permission: 0,
            },
        }
        .data(),
    };
    market.send(create_config, &[&admin]).unwrap();

    let nft_mint = config_pool(&mut market, config);
    let creator = market.creator.insecure_clone();
    let initialize_pool = cpi_instruction(
        accounts::InitializePoolWithDynamicConfig {
            creator: creator.pubkey(),
            position_nft_mint: market.position.nft_mint,
            position_nft_account: market.position.nft_account,
            payer: creator.pubkey(),
            pool_creator_authority: pool_creator_authority.pubkey(),
            config,
            pool_authority: pool_authority(),
            pool: market.pool,
            position: market.position.address,
            token_a_mint: market.token_a.mint,
            token_b_mint: market.token_b.mint,
            token_a_vault: market.vault(&market.token_a),
            token_b_vault: market.vault(&market.token_b),
            payer_token_a: market.token_a.account(&creator.pubkey()),
            payer_token_b: market.token_b.account(&creator.pubkey()),
            token_a_program: market.token_a.program,
            token_b_program: market.token_b.program,
            token_2022_program: token_2022::ID,
            system_program: System::id(),
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        },
        instruction::InitializePoolWithDynamicConfig {
            params: pool_parameters(BOTH_TOKENS),
        },
    );
    market
        .send(
            initialize_pool,
            &[&creator, &pool_creator_authority, &nft_mint],
        )
        .unwrap();

    assert_created(&market);
}
