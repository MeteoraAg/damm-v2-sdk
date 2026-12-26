use anchor_lang::{prelude::*, solana_program::instruction::Instruction, InstructionData};
use anchor_spl::{
    associated_token::get_associated_token_address_with_program_id,
    token::spl_token,
    token_2022::spl_token_2022::{self, state::Account as TokenAccount},
};
use cpi_example::cp_amm::{
    self,
    client::{accounts, args},
    constants::{
        CUSTOMIZABLE_POOL_PREFIX, POOL_AUTHORITY_PREFIX, POSITION_NFT_ACCOUNT_PREFIX,
        POSITION_PREFIX, TOKEN_VAULT_PREFIX,
    },
    types::{BaseFeeParameters, InitializeCustomizablePoolParameters, PoolFeeParameters},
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

const SQRT_PRICE_ONE: u128 = 1 << 64;
const ONE_PERCENT: u64 = cp_amm::constants::FEE_DENOMINATOR / 100;

/// A pool with a price of 1 and a 1% fee. Token A is a Token 2022 mint, token B an SPL Token mint.
pub struct Market {
    pub svm: LiteSVM,
    pub pool: Pubkey,
    pub token_a: Token,
    pub token_b: Token,
    minter: Keypair,
}

#[derive(Clone, Copy)]
pub struct Token {
    pub mint: Pubkey,
    pub program: Pubkey,
    pub pool_vault: Pubkey,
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

impl Market {
    pub fn new() -> Self {
        let mut svm = LiteSVM::new();
        let example = env!("CARGO_MANIFEST_DIR");
        svm.add_program_from_file(
            cpi_example::ID,
            format!("{example}/target/deploy/cpi_example.so"),
        )
        .expect("run `cargo build-sbf` first");
        svm.add_program_from_file(
            cp_amm::ID,
            format!("{example}/../../tests/fixtures/cp_amm.so"),
        )
        .unwrap();

        let minter = Keypair::new();
        svm.airdrop(&minter.pubkey(), 10_000_000_000).unwrap();
        let mut create_mint = |program: Pubkey| {
            CreateMint::new(&mut svm, &minter)
                .decimals(6)
                .token_program_id(&program)
                .send()
                .unwrap()
        };
        let mint_a = create_mint(spl_token_2022::ID);
        let mint_b = create_mint(spl_token::ID);

        let pool = cp_amm_pda(&[
            CUSTOMIZABLE_POOL_PREFIX,
            mint_a.max(mint_b).as_ref(),
            mint_a.min(mint_b).as_ref(),
        ]);
        let token = |mint: Pubkey, program: Pubkey| Token {
            mint,
            program,
            pool_vault: cp_amm_pda(&[TOKEN_VAULT_PREFIX, mint.as_ref(), pool.as_ref()]),
        };

        let mut market = Self {
            svm,
            pool,
            token_a: token(mint_a, spl_token_2022::ID),
            token_b: token(mint_b, spl_token::ID),
            minter,
        };
        market.initialize_pool();
        market
    }

    fn initialize_pool(&mut self) {
        let creator = self.funded_wallet(1_000_000 * TOKENS);
        let nft_mint = Keypair::new();
        let position = Position::new(nft_mint.pubkey());
        let (token_a, token_b) = (self.token_a, self.token_b);

        let mut base_fee = [0; 27];
        base_fee[..8].copy_from_slice(&ONE_PERCENT.to_le_bytes());

        let instruction = Instruction {
            program_id: cp_amm::ID,
            accounts: accounts::InitializeCustomizablePool {
                creator: creator.pubkey(),
                position_nft_mint: position.nft_mint,
                position_nft_account: position.nft_account,
                payer: creator.pubkey(),
                pool_authority: pool_authority(),
                pool: self.pool,
                position: position.address,
                token_a_mint: token_a.mint,
                token_b_mint: token_b.mint,
                token_a_vault: token_a.pool_vault,
                token_b_vault: token_b.pool_vault,
                payer_token_a: token_a.account(&creator.pubkey()),
                payer_token_b: token_b.account(&creator.pubkey()),
                token_a_program: token_a.program,
                token_b_program: token_b.program,
                token_2022_program: spl_token_2022::ID,
                system_program: System::id(),
                event_authority: event_authority(),
                program: cp_amm::ID,
            }
            .to_account_metas(None),
            data: args::InitializeCustomizablePool {
                params: InitializeCustomizablePoolParameters {
                    pool_fees: PoolFeeParameters {
                        base_fee: BaseFeeParameters { data: base_fee },
                        compounding_fee_bps: 0,
                        padding: 0,
                        dynamic_fee: None,
                    },
                    sqrt_min_price: u128::from_le_bytes(cp_amm::constants::MIN_SQRT_PRICE_LE_BYTES),
                    sqrt_max_price: u128::from_le_bytes(cp_amm::constants::MAX_SQRT_PRICE_LE_BYTES),
                    has_alpha_vault: false,
                    liquidity: liquidity(100_000 * TOKENS),
                    sqrt_price: SQRT_PRICE_ONE,
                    activation_type: 0,
                    collect_fee_mode: 0,
                    activation_point: None,
                },
            }
            .data(),
        };
        self.send(instruction, &[&creator, &nft_mint]).unwrap();
    }

    /// A wallet with SOL and `amount` of each token.
    pub fn funded_wallet(&mut self, amount: u64) -> Keypair {
        let wallet = Keypair::new();
        self.svm.airdrop(&wallet.pubkey(), 1_000_000_000).unwrap();
        self.fund(&wallet.pubkey(), amount);
        wallet
    }

    /// Creates the owner's token accounts with `amount` of each token.
    pub fn fund(&mut self, owner: &Pubkey, amount: u64) {
        for token in [self.token_a, self.token_b] {
            let account =
                CreateAssociatedTokenAccount::new(&mut self.svm, &self.minter, &token.mint)
                    .owner(owner)
                    .token_program_id(&token.program)
                    .send()
                    .unwrap();
            MintTo::new(&mut self.svm, &self.minter, &token.mint, &account, amount)
                .token_program_id(&token.program)
                .send()
                .unwrap();
        }
    }

    pub fn balance(&self, token: &Token, owner: &Pubkey) -> u64 {
        get_spl_account::<TokenAccount>(&self.svm, &token.account(owner))
            .unwrap()
            .amount
    }

    pub fn swap(
        &self,
        user: &Pubkey,
        (input, output): (&Token, &Token),
        amount_in: u64,
        minimum_amount_out: u64,
    ) -> Instruction {
        Instruction {
            program_id: cpi_example::ID,
            accounts: cpi_example::accounts::Swap {
                user: *user,
                input_token_account: input.account(user),
                output_token_account: output.account(user),
                pool: self.pool,
                pool_authority: pool_authority(),
                token_a_vault: self.token_a.pool_vault,
                token_b_vault: self.token_b.pool_vault,
                token_a_mint: self.token_a.mint,
                token_b_mint: self.token_b.mint,
                token_a_program: self.token_a.program,
                token_b_program: self.token_b.program,
                cp_amm_event_authority: event_authority(),
                cp_amm_program: cp_amm::ID,
            }
            .to_account_metas(None),
            data: cpi_example::instruction::Swap {
                amount_in,
                minimum_amount_out,
            }
            .data(),
        }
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

fn cp_amm_pda(seeds: &[&[u8]]) -> Pubkey {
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
