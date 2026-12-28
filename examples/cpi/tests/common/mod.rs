// Each test file uses a part of this module.
#![allow(dead_code)]

use anchor_lang::{
    prelude::*, solana_program::instruction::Instruction, Discriminator, InstructionData,
};
use anchor_spl::{
    associated_token::get_associated_token_address_with_program_id,
    token::spl_token,
    token_2022::spl_token_2022::{self, state::Account as TokenAccount},
};
use cpi_example::{
    accounts,
    cp_amm::{
        self,
        constants::{
            CUSTOMIZABLE_POOL_PREFIX, POOL_AUTHORITY_PREFIX, POSITION_NFT_ACCOUNT_PREFIX,
            POSITION_PREFIX, TOKEN_VAULT_PREFIX,
        },
        types::{
            BaseFeeParameters, InitializeCustomizablePoolParameters, PoolFeeParameters,
            SwapParameters2,
        },
    },
    instruction,
};
use litesvm::{
    types::{FailedTransactionMetadata, TransactionMetadata},
    LiteSVM,
};
use litesvm_token::{get_spl_account, CreateAssociatedTokenAccount, CreateMint, MintTo};
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::{InstructionError, Transaction, TransactionError};

pub const TOKENS: u64 = 1_000_000;
pub const SQRT_PRICE_ONE: u128 = 1 << 64;
pub const BOTH_TOKENS: u8 = 0;
pub const COMPOUNDING: u8 = 2;

#[derive(Clone, Copy)]
pub struct Token {
    pub mint: Pubkey,
    pub program: Pubkey,
}

impl Token {
    /// The owner's associated token account.
    pub fn account(&self, owner: &Pubkey) -> Pubkey {
        get_associated_token_address_with_program_id(owner, &self.mint, &self.program)
    }
}

pub struct Position {
    pub nft_mint: Pubkey,
    pub nft_account: Pubkey,
    pub address: Pubkey,
}

impl Position {
    pub fn new(nft_mint: Pubkey) -> Self {
        Self {
            nft_mint,
            nft_account: cp_amm_pda(&[POSITION_NFT_ACCOUNT_PREFIX, nft_mint.as_ref()]),
            address: cp_amm_pda(&[POSITION_PREFIX, nft_mint.as_ref()]),
        }
    }
}

/// A pool with a price of 1 and a 1% fee. Token A is a Token 2022 mint, token B an SPL Token mint.
/// The creator owns the pool's first position.
pub struct Market {
    pub svm: LiteSVM,
    pub pool: Pubkey,
    pub token_a: Token,
    pub token_b: Token,
    pub creator: Keypair,
    pub position: Position,
    minter: Keypair,
}

impl Market {
    pub fn new(collect_fee_mode: u8) -> Self {
        let mut market = Self::without_pool();
        market.pool = cp_amm_pda(&[
            CUSTOMIZABLE_POOL_PREFIX,
            market.token_a.mint.max(market.token_b.mint).as_ref(),
            market.token_a.mint.min(market.token_b.mint).as_ref(),
        ]);
        let nft_mint = Keypair::new();
        market.position = Position::new(nft_mint.pubkey());
        let initialize_pool = market.initialize_customizable_pool(collect_fee_mode);
        let creator = market.creator.insecure_clone();
        market
            .send(initialize_pool, &[&creator, &nft_mint])
            .unwrap();
        market
    }

    /// The mints and a funded creator. `pool` and `position` are not set.
    pub fn without_pool() -> Self {
        let mut svm = LiteSVM::new();
        let example = env!("CARGO_MANIFEST_DIR");
        svm.add_program_from_file(
            cpi_example::ID,
            format!("{example}/target/deploy/cpi_example.so"),
        )
        .expect("run `cargo build-sbf --arch v3` first");
        svm.add_program_from_file(
            cp_amm::ID,
            format!("{example}/../../tests/fixtures/cp_amm.so"),
        )
        .unwrap();

        let minter = Keypair::new();
        svm.airdrop(&minter.pubkey(), 10_000_000_000).unwrap();
        let unset = Token {
            mint: Pubkey::default(),
            program: Pubkey::default(),
        };
        let mut market = Self {
            svm,
            pool: Pubkey::default(),
            token_a: unset,
            token_b: unset,
            creator: Keypair::new(),
            position: Position::new(Pubkey::default()),
            minter,
        };
        market.token_a = market.create_mint(spl_token_2022::ID);
        market.token_b = market.create_mint(spl_token::ID);
        market.creator = market.funded_wallet(1_000_000 * TOKENS);
        market
    }

    fn initialize_customizable_pool(&self, collect_fee_mode: u8) -> Instruction {
        let creator = self.creator.pubkey();
        cpi_instruction(
            accounts::InitializeCustomizablePool {
                creator,
                position_nft_mint: self.position.nft_mint,
                position_nft_account: self.position.nft_account,
                payer: creator,
                pool_authority: pool_authority(),
                pool: self.pool,
                position: self.position.address,
                token_a_mint: self.token_a.mint,
                token_b_mint: self.token_b.mint,
                token_a_vault: self.vault(&self.token_a),
                token_b_vault: self.vault(&self.token_b),
                payer_token_a: self.token_a.account(&creator),
                payer_token_b: self.token_b.account(&creator),
                token_a_program: self.token_a.program,
                token_b_program: self.token_b.program,
                token_2022_program: spl_token_2022::ID,
                system_program: System::id(),
                cp_amm_event_authority: event_authority(),
                cp_amm_program: cp_amm::ID,
            },
            instruction::InitializeCustomizablePool {
                params: pool_parameters(collect_fee_mode),
            },
        )
    }

    pub fn create_mint(&mut self, program: Pubkey) -> Token {
        let mint = CreateMint::new(&mut self.svm, &self.minter)
            .decimals(6)
            .token_program_id(&program)
            .send()
            .unwrap();
        Token { mint, program }
    }

    pub fn wallet(&mut self) -> Keypair {
        let wallet = Keypair::new();
        self.svm.airdrop(&wallet.pubkey(), 1_000_000_000).unwrap();
        wallet
    }

    /// A wallet with SOL and `amount` of token A and token B.
    pub fn funded_wallet(&mut self, amount: u64) -> Keypair {
        let wallet = self.wallet();
        for token in [self.token_a, self.token_b] {
            self.fund(&token, &wallet.pubkey(), amount);
        }
        wallet
    }

    /// Creates the owner's token account with `amount` of the token.
    pub fn fund(&mut self, token: &Token, owner: &Pubkey, amount: u64) {
        let account = CreateAssociatedTokenAccount::new(&mut self.svm, &self.minter, &token.mint)
            .owner(owner)
            .token_program_id(&token.program)
            .send()
            .unwrap();
        if amount > 0 {
            MintTo::new(&mut self.svm, &self.minter, &token.mint, &account, amount)
                .token_program_id(&token.program)
                .send()
                .unwrap();
        }
    }

    pub fn vault(&self, token: &Token) -> Pubkey {
        cp_amm_pda(&[TOKEN_VAULT_PREFIX, token.mint.as_ref(), self.pool.as_ref()])
    }

    pub fn balance(&self, token: &Token, owner: &Pubkey) -> u64 {
        self.amount(&token.account(owner))
    }

    pub fn amount(&self, token_account: &Pubkey) -> u64 {
        get_spl_account::<TokenAccount>(&self.svm, token_account)
            .unwrap()
            .amount
    }

    /// The data of a DAMM v2 account.
    pub fn state<T: Discriminator + bytemuck::Pod>(&self, address: &Pubkey) -> T {
        let data = self.svm.get_account(address).unwrap().data;
        assert!(data.starts_with(T::DISCRIMINATOR));
        bytemuck::pod_read_unaligned(&data[T::DISCRIMINATOR.len()..])
    }

    pub fn exists(&self, address: &Pubkey) -> bool {
        self.svm
            .get_account(address)
            .is_some_and(|account| account.lamports > 0)
    }

    pub fn warp(&mut self, seconds: u64) {
        let mut clock: Clock = self.svm.get_sysvar();
        clock.unix_timestamp += seconds as i64;
        self.svm.set_sysvar(&clock);
    }

    pub fn swap(
        &self,
        user: &Pubkey,
        (input, output): (&Token, &Token),
        amount_in: u64,
        minimum_amount_out: u64,
    ) -> Instruction {
        cpi_instruction(
            accounts::Swap2 {
                pool_authority: pool_authority(),
                pool: self.pool,
                input_token_account: input.account(user),
                output_token_account: output.account(user),
                token_a_vault: self.vault(&self.token_a),
                token_b_vault: self.vault(&self.token_b),
                token_a_mint: self.token_a.mint,
                token_b_mint: self.token_b.mint,
                payer: *user,
                token_a_program: self.token_a.program,
                token_b_program: self.token_b.program,
                referral_token_account: None,
                cp_amm_event_authority: event_authority(),
                cp_amm_program: cp_amm::ID,
            },
            instruction::Swap2 {
                params: SwapParameters2 {
                    amount_0: amount_in,
                    amount_1: minimum_amount_out,
                    swap_mode: 0,
                },
            },
        )
    }

    /// Swaps in both directions, so that the positions earn fees in both tokens.
    pub fn trade(&mut self) {
        let trader = self.funded_wallet(100 * TOKENS);
        let (token_a, token_b) = (self.token_a, self.token_b);
        for tokens in [(&token_a, &token_b), (&token_b, &token_a)] {
            let swap = self.swap(&trader.pubkey(), tokens, 50 * TOKENS, 0);
            self.send(swap, &[&trader]).unwrap();
        }
    }

    /// Creates an empty position that the owner pays for.
    pub fn create_position(&mut self, owner: &Keypair) -> Position {
        let nft_mint = Keypair::new();
        let position = Position::new(nft_mint.pubkey());
        let create_position = cpi_instruction(
            accounts::CreatePosition {
                owner: owner.pubkey(),
                position_nft_mint: position.nft_mint,
                position_nft_account: position.nft_account,
                pool: self.pool,
                position: position.address,
                pool_authority: pool_authority(),
                payer: owner.pubkey(),
                token_program: spl_token_2022::ID,
                system_program: System::id(),
                cp_amm_event_authority: event_authority(),
                cp_amm_program: cp_amm::ID,
            },
            instruction::CreatePosition {},
        );
        self.send(create_position, &[owner, &nft_mint]).unwrap();
        position
    }

    /// The `remove_all_liquidity` accounts, which `remove_liquidity` has too.
    pub fn remove_liquidity_accounts(
        &self,
        owner: &Pubkey,
        position: &Position,
    ) -> accounts::RemoveAllLiquidity {
        accounts::RemoveAllLiquidity {
            pool_authority: pool_authority(),
            pool: self.pool,
            position: position.address,
            token_a_account: self.token_a.account(owner),
            token_b_account: self.token_b.account(owner),
            token_a_vault: self.vault(&self.token_a),
            token_b_vault: self.vault(&self.token_b),
            token_a_mint: self.token_a.mint,
            token_b_mint: self.token_b.mint,
            position_nft_account: position.nft_account,
            signer: *owner,
            token_a_program: self.token_a.program,
            token_b_program: self.token_b.program,
            cp_amm_event_authority: event_authority(),
            cp_amm_program: cp_amm::ID,
        }
    }

    pub fn remove_all_liquidity(&self, owner: &Pubkey, position: &Position) -> Instruction {
        cpi_instruction(
            self.remove_liquidity_accounts(owner, position),
            instruction::RemoveAllLiquidity {
                token_a_amount_threshold: 0,
                token_b_amount_threshold: 0,
            },
        )
    }

    /// Sends the instruction. The first signer pays the fee.
    pub fn send(
        &mut self,
        instruction: Instruction,
        signers: &[&Keypair],
    ) -> std::result::Result<TransactionMetadata, Box<FailedTransactionMetadata>> {
        self.svm.expire_blockhash();
        let transaction = Transaction::new_signed_with_payer(
            &[instruction],
            Some(&signers[0].pubkey()),
            signers,
            self.svm.latest_blockhash(),
        );
        self.svm.send_transaction(transaction).map_err(Box::new)
    }
}

/// An instruction of the example program.
pub fn cpi_instruction(accounts: impl ToAccountMetas, data: impl InstructionData) -> Instruction {
    Instruction {
        program_id: cpi_example::ID,
        accounts: accounts.to_account_metas(None),
        data: data.data(),
    }
}

pub fn pool_fees(compounding_fee_bps: u16) -> PoolFeeParameters {
    let one_percent = cp_amm::constants::FEE_DENOMINATOR / 100;
    let mut base_fee = [0; 27];
    base_fee[..8].copy_from_slice(&one_percent.to_le_bytes());
    PoolFeeParameters {
        base_fee: BaseFeeParameters { data: base_fee },
        compounding_fee_bps,
        padding: 0,
        dynamic_fee: None,
    }
}

/// The parameters of a pool with about 100,000 of each token over the full price range.
pub fn pool_parameters(collect_fee_mode: u8) -> InitializeCustomizablePoolParameters {
    InitializeCustomizablePoolParameters {
        pool_fees: pool_fees(if collect_fee_mode == COMPOUNDING {
            5_000
        } else {
            0
        }),
        sqrt_min_price: u128::from_le_bytes(cp_amm::constants::MIN_SQRT_PRICE_LE_BYTES),
        sqrt_max_price: u128::from_le_bytes(cp_amm::constants::MAX_SQRT_PRICE_LE_BYTES),
        has_alpha_vault: false,
        liquidity: liquidity(100_000 * TOKENS),
        sqrt_price: SQRT_PRICE_ONE,
        // Timestamp.
        activation_type: 1,
        collect_fee_mode,
        activation_point: None,
    }
}

/// Liquidity that takes about `amount` of each token at a price of 1 over the full price range.
pub fn liquidity(amount: u64) -> u128 {
    u128::from(amount) << 64
}

pub fn pool_authority() -> Pubkey {
    cp_amm_pda(&[POOL_AUTHORITY_PREFIX])
}

pub fn event_authority() -> Pubkey {
    cp_amm_pda(&[b"__event_authority"])
}

pub fn cp_amm_pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &cp_amm::ID).0
}

pub fn replace_account(instruction: &mut Instruction, from: Pubkey, to: Pubkey) {
    for account in &mut instruction.accounts {
        if account.pubkey == from {
            account.pubkey = to;
        }
    }
}

pub fn assert_custom_error(failure: Box<FailedTransactionMetadata>, error: impl Into<u32>) {
    assert_eq!(
        failure.err,
        TransactionError::InstructionError(0, InstructionError::Custom(error.into())),
        "{:#?}",
        failure.meta.logs,
    );
}
