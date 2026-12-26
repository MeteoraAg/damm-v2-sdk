mod common;

use anchor_lang::{
    error::ErrorCode, prelude::*, solana_program::instruction::Instruction, InstructionData,
};
use anchor_spl::token_2022;
use common::*;
use cpi_example::{
    accounts,
    cp_amm::{self, error::CpAmmError},
    instruction, TREASURY_SEED,
};
use solana_keypair::Keypair;
use solana_signer::Signer;

struct Treasury {
    address: Pubkey,
    authority: Keypair,
    position: Position,
    market: Market,
}

impl Treasury {
    /// A treasury with an empty position and `amount` of each token.
    fn new(amount: u64) -> Self {
        let mut market = Market::new();
        let authority = market.funded_wallet(0);
        let (address, _) = Pubkey::find_program_address(
            &[TREASURY_SEED, authority.pubkey().as_ref()],
            &cpi_example::ID,
        );
        market.fund(&address, amount);

        let nft_mint = Keypair::new();
        let position = Position::new(nft_mint.pubkey());
        let create_position = Instruction {
            program_id: cpi_example::ID,
            accounts: accounts::CreatePosition {
                authority: authority.pubkey(),
                treasury: address,
                pool: market.pool,
                position_nft_mint: position.nft_mint,
                position_nft_account: position.nft_account,
                position: position.address,
                pool_authority: pool_authority(),
                token_2022_program: token_2022::ID,
                system_program: System::id(),
                cp_amm_event_authority: event_authority(),
                cp_amm_program: cp_amm::ID,
            }
            .to_account_metas(None),
            data: instruction::CreatePosition {}.data(),
        };
        market
            .send(create_position, &[&authority, &nft_mint])
            .unwrap();

        Self {
            address,
            authority,
            position,
            market,
        }
    }

    fn manage_liquidity(&self, args: impl InstructionData) -> Instruction {
        let (token_a, token_b) = (self.market.token_a, self.market.token_b);
        Instruction {
            program_id: cpi_example::ID,
            accounts: accounts::ManageLiquidity {
                authority: self.authority.pubkey(),
                treasury: self.address,
                treasury_token_a: token_a.account(&self.address),
                treasury_token_b: token_b.account(&self.address),
                pool: self.market.pool,
                position: self.position.address,
                position_nft_account: self.position.nft_account,
                pool_authority: pool_authority(),
                token_a_vault: token_a.pool_vault,
                token_b_vault: token_b.pool_vault,
                token_a_mint: token_a.mint,
                token_b_mint: token_b.mint,
                token_a_program: token_a.program,
                token_b_program: token_b.program,
                cp_amm_event_authority: event_authority(),
                cp_amm_program: cp_amm::ID,
            }
            .to_account_metas(None),
            data: args.data(),
        }
    }

    fn add_liquidity(&self, amount: u64, maximum_amount: u64) -> Instruction {
        self.manage_liquidity(instruction::AddLiquidity {
            liquidity_delta: liquidity(amount),
            maximum_amount_a: maximum_amount,
            maximum_amount_b: maximum_amount,
        })
    }

    fn remove_liquidity(&self, amount: u64, minimum_amount: u64) -> Instruction {
        self.manage_liquidity(instruction::RemoveLiquidity {
            liquidity_delta: liquidity(amount),
            minimum_amount_a: minimum_amount,
            minimum_amount_b: minimum_amount,
        })
    }

    fn claim_position_fee(&self) -> Instruction {
        self.manage_liquidity(instruction::ClaimPositionFee {})
    }

    fn close_position(&self) -> Instruction {
        Instruction {
            program_id: cpi_example::ID,
            accounts: accounts::ClosePosition {
                authority: self.authority.pubkey(),
                treasury: self.address,
                pool: self.market.pool,
                position: self.position.address,
                position_nft_mint: self.position.nft_mint,
                position_nft_account: self.position.nft_account,
                pool_authority: pool_authority(),
                token_2022_program: token_2022::ID,
                cp_amm_event_authority: event_authority(),
                cp_amm_program: cp_amm::ID,
            }
            .to_account_metas(None),
            data: instruction::ClosePosition {}.data(),
        }
    }

    fn withdraw(&self, token: &Token, amount: u64) -> Instruction {
        Instruction {
            program_id: cpi_example::ID,
            accounts: accounts::Withdraw {
                authority: self.authority.pubkey(),
                treasury: self.address,
                treasury_token_account: token.account(&self.address),
                authority_token_account: token.account(&self.authority.pubkey()),
                mint: token.mint,
                token_program: token.program,
            }
            .to_account_metas(None),
            data: instruction::Withdraw { amount }.data(),
        }
    }

    fn send(&mut self, instruction: Instruction) {
        self.market.send(instruction, &[&self.authority]).unwrap();
    }

    /// Swaps in both directions, so that the position earns fees in both tokens.
    fn earn_fees(&mut self) {
        let trader = self.market.funded_wallet(100 * TOKENS);
        let (token_a, token_b) = (self.market.token_a, self.market.token_b);
        for tokens in [(&token_a, &token_b), (&token_b, &token_a)] {
            let swap = self.market.swap(&trader.pubkey(), tokens, 50 * TOKENS, 0);
            self.market.send(swap, &[&trader]).unwrap();
        }
    }

    fn balances(&self) -> [u64; 2] {
        [self.market.token_a, self.market.token_b]
            .map(|token| self.market.balance(&token, &self.address))
    }
}

#[test]
fn manages_a_position_from_creation_to_close() {
    let mut treasury = Treasury::new(1_000 * TOKENS);

    treasury.send(treasury.add_liquidity(900 * TOKENS, 900 * TOKENS));
    let added = treasury.balances();
    assert!(added
        .iter()
        .all(|amount| (100 * TOKENS..101 * TOKENS).contains(amount)));

    treasury.earn_fees();
    treasury.send(treasury.claim_position_fee());
    let claimed = treasury.balances();
    assert!(claimed[0] > added[0] && claimed[1] > added[1]);

    treasury.send(treasury.remove_liquidity(900 * TOKENS, 890 * TOKENS));
    let removed = treasury.balances();
    assert!(removed[0] >= claimed[0] + 890 * TOKENS && removed[1] >= claimed[1] + 890 * TOKENS);

    let authority = treasury.authority.pubkey();
    let lamports = treasury.market.svm.get_balance(&authority).unwrap();
    treasury.send(treasury.close_position());
    assert!(treasury.market.svm.get_balance(&authority).unwrap() > lamports);

    for (token, amount) in [treasury.market.token_a, treasury.market.token_b]
        .into_iter()
        .zip(removed)
    {
        treasury.send(treasury.withdraw(&token, amount));
        assert_eq!(treasury.market.balance(&token, &authority), amount);
    }
    assert_eq!(treasury.balances(), [0, 0]);
}

#[test]
fn liquidity_changes_fail_outside_the_amount_limits() {
    let mut treasury = Treasury::new(1_000 * TOKENS);
    let add = treasury.add_liquidity(900 * TOKENS, 890 * TOKENS);
    let failure = treasury
        .market
        .send(add, &[&treasury.authority])
        .unwrap_err();
    assert_custom_error(failure, CpAmmError::ExceededSlippage);

    treasury.send(treasury.add_liquidity(900 * TOKENS, 900 * TOKENS));
    let remove = treasury.remove_liquidity(900 * TOKENS, 900 * TOKENS);
    let failure = treasury
        .market
        .send(remove, &[&treasury.authority])
        .unwrap_err();
    assert_custom_error(failure, CpAmmError::ExceededSlippage);
}

#[test]
fn only_the_authority_can_use_its_treasury() {
    let mut treasury = Treasury::new(1_000 * TOKENS);
    let intruder = treasury.market.funded_wallet(0);

    for mut instruction in [
        treasury.add_liquidity(900 * TOKENS, 900 * TOKENS),
        treasury.claim_position_fee(),
        treasury.close_position(),
        treasury.withdraw(&treasury.market.token_a, TOKENS),
    ] {
        replace_account(
            &mut instruction,
            treasury.authority.pubkey(),
            intruder.pubkey(),
        );
        let failure = treasury.market.send(instruction, &[&intruder]).unwrap_err();
        assert_custom_error(failure, ErrorCode::ConstraintSeeds);
    }
}

#[test]
fn fees_go_only_to_the_treasury() {
    let mut treasury = Treasury::new(1_000 * TOKENS);
    let other_wallet = treasury.market.funded_wallet(0).pubkey();
    let token_a = treasury.market.token_a;

    let mut claim = treasury.claim_position_fee();
    replace_account(
        &mut claim,
        token_a.account(&treasury.address),
        token_a.account(&other_wallet),
    );
    let failure = treasury
        .market
        .send(claim, &[&treasury.authority])
        .unwrap_err();

    assert_custom_error(failure, ErrorCode::ConstraintTokenOwner);
}
