//! Shared LiteSVM setup for the quote and initial price parity tests.
use anchor_lang::solana_program::instruction::Instruction;
use anchor_lang::solana_program::pubkey::Pubkey;
use anchor_lang::{
    system_program, AccountDeserialize, AnchorDeserialize, AnchorSerialize, Discriminator,
    InstructionData, ToAccountMetas,
};
use anchor_spl::token_2022::spl_token_2022::{
    self, extension::transfer_fee::instruction::initialize_transfer_fee_config,
    extension::ExtensionType, instruction::initialize_mint2, instruction::mint_to,
    state::Mint as MintState,
};
use damm_v2_commons::cp_amm::client::{accounts, args};
use damm_v2_commons::cp_amm::events::EvtSwap2;
use damm_v2_commons::cp_amm::types;
use damm_v2_commons::*;
use litesvm::types::{FailedTransactionMetadata, TransactionMetadata};
use litesvm::LiteSVM;
use litesvm_token::spl_token::state::Account as SplTokenAccount;
use litesvm_token::{get_spl_account, CreateAssociatedTokenAccount, CreateMint};
use solana_clock::Clock;
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;

fn program_so_path() -> String {
    std::env::var("CP_AMM_SO_PATH").unwrap_or_else(|_| {
        concat!(env!("CARGO_MANIFEST_DIR"), "/../tests/fixtures/cp_amm.so").to_string()
    })
}

pub const SQRT_PRICE_ONE: u128 = ONE_Q64;
pub const RESERVE: u64 = 100_000_000_000;
pub const ONE_PERCENT: u64 = FEE_DENOMINATOR / 100;

pub struct Market {
    pub svm: LiteSVM,
    pub payer: Keypair,
    pub swapper: Keypair,
    pub token_a_mint: Pubkey,
    pub token_b_mint: Pubkey,
    pub token_a_program: Pubkey,
    pub payer_token_a: Pubkey,
    pub payer_token_b: Pubkey,
    pub swapper_token_a: Pubkey,
    pub swapper_token_b: Pubkey,
}

/// Send `ixs` and return the transaction metadata on success. The blockhash
/// is rotated afterwards so an identical transaction is not rejected as a
/// duplicate.
fn try_send(
    svm: &mut LiteSVM,
    ixs: &[Instruction],
    payer: &Keypair,
    signers: &[&Keypair],
) -> Result<TransactionMetadata, Box<FailedTransactionMetadata>> {
    let tx = Transaction::new_signed_with_payer(
        ixs,
        Some(&payer.pubkey()),
        signers,
        svm.latest_blockhash(),
    );
    let result = svm.send_transaction(tx);
    svm.expire_blockhash();
    result.map_err(Box::new)
}

fn send(svm: &mut LiteSVM, ixs: &[Instruction], payer: &Keypair, signers: &[&Keypair]) {
    expect_sent(try_send(svm, ixs, payer, signers));
}

fn expect_sent(
    result: Result<TransactionMetadata, Box<FailedTransactionMetadata>>,
) -> TransactionMetadata {
    result.unwrap_or_else(|failed| {
        panic!(
            "transaction failed: {}\n{:#?}",
            failed.err, failed.meta.logs
        )
    })
}

fn emitted_event<E: AnchorDeserialize + Discriminator>(meta: &TransactionMetadata) -> Option<E> {
    meta.inner_instructions.iter().flatten().find_map(|ix| {
        // event CPI data: 8-byte event tag || event discriminator || event
        let event = ix
            .instruction
            .data
            .get(8..)?
            .strip_prefix(E::DISCRIMINATOR)?;
        E::try_from_slice(event).ok()
    })
}

fn funded_keypair(svm: &mut LiteSVM) -> Keypair {
    let keypair = Keypair::new();
    svm.airdrop(&keypair.pubkey(), 100_000_000_000).unwrap();
    keypair
}

fn token_account_with(
    svm: &mut LiteSVM,
    payer: &Keypair,
    mint: &Pubkey,
    owner: &Pubkey,
    token_program: &Pubkey,
    amount: u64,
) -> Pubkey {
    let ata = CreateAssociatedTokenAccount::new(svm, payer, mint)
        .owner(owner)
        .token_program_id(token_program)
        .send()
        .unwrap();
    let mint_to_ix = mint_to(token_program, mint, &ata, &payer.pubkey(), &[], amount).unwrap();
    send(svm, &[mint_to_ix], payer, &[payer]);
    ata
}

fn create_transfer_fee_mint(svm: &mut LiteSVM, payer: &Keypair) -> Pubkey {
    let mint = Keypair::new();
    let space =
        ExtensionType::try_calculate_account_len::<MintState>(&[ExtensionType::TransferFeeConfig])
            .unwrap();
    let lamports = svm.minimum_balance_for_rent_exemption(space);
    let ixs = [
        solana_system_interface::instruction::create_account(
            &payer.pubkey(),
            &mint.pubkey(),
            lamports,
            space as u64,
            &spl_token_2022::ID,
        ),
        initialize_transfer_fee_config(
            &spl_token_2022::ID,
            &mint.pubkey(),
            Some(&payer.pubkey()),
            Some(&payer.pubkey()),
            100,
            1_000_000_000,
        )
        .unwrap(),
        initialize_mint2(
            &spl_token_2022::ID,
            &mint.pubkey(),
            &payer.pubkey(),
            None,
            6,
        )
        .unwrap(),
    ];
    send(svm, &ixs, payer, &[payer, &mint]);
    mint.pubkey()
}

pub fn create_funded_market() -> Market {
    create_funded_market_inner(false)
}

pub fn create_funded_market_with_transfer_fee_a() -> Market {
    create_funded_market_inner(true)
}

fn create_funded_market_inner(transfer_fee_a: bool) -> Market {
    let mut svm = LiteSVM::new();
    let program_so = program_so_path();
    svm.add_program_from_file(cp_amm::ID, &program_so)
        .unwrap_or_else(|err| panic!("cannot load {program_so} (cp-amm 0.2.6): {err}"));

    // LiteSVM's clock starts at unix_timestamp 0; a real cluster never runs
    // there and the dynamic-fee reference update assumes elapsed time since
    // the epoch exceeds the filter period.
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp = 1_755_000_000;
    svm.set_sysvar(&clock);

    let payer = funded_keypair(&mut svm);
    let swapper = funded_keypair(&mut svm);

    let (token_a_mint, token_a_program) = if transfer_fee_a {
        (
            create_transfer_fee_mint(&mut svm, &payer),
            spl_token_2022::ID,
        )
    } else {
        (
            CreateMint::new(&mut svm, &payer)
                .decimals(6)
                .send()
                .unwrap(),
            litesvm_token::TOKEN_ID,
        )
    };
    let token_b_mint = CreateMint::new(&mut svm, &payer)
        .decimals(6)
        .send()
        .unwrap();

    let [payer_token_a, swapper_token_a] = [&payer, &swapper].map(|owner| {
        token_account_with(
            &mut svm,
            &payer,
            &token_a_mint,
            &owner.pubkey(),
            &token_a_program,
            100 * RESERVE,
        )
    });
    let [payer_token_b, swapper_token_b] = [&payer, &swapper].map(|owner| {
        token_account_with(
            &mut svm,
            &payer,
            &token_b_mint,
            &owner.pubkey(),
            &litesvm_token::TOKEN_ID,
            100 * RESERVE,
        )
    });

    Market {
        svm,
        payer,
        swapper,
        token_a_mint,
        token_b_mint,
        token_a_program,
        payer_token_a,
        payer_token_b,
        swapper_token_a,
        swapper_token_b,
    }
}

pub fn advance_clock(svm: &mut LiteSVM, seconds: u64) {
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp += seconds as i64;
    clock.slot += seconds;
    svm.set_sysvar(&clock);
}

pub fn token_amount(svm: &LiteSVM, address: &Pubkey) -> u64 {
    get_spl_account::<SplTokenAccount>(svm, address)
        .unwrap()
        .amount
}

pub fn load_pool(market: &Market, pool: Pubkey) -> Pool {
    let data = market.svm.get_account(&pool).unwrap().data;
    Pool::try_deserialize(&mut data.as_slice()).unwrap()
}

/// Overwrites the pool state, for pools the program can no longer create.
pub fn store_pool(market: &mut Market, pool: Pubkey, state: &Pool) {
    let mut account = market.svm.get_account(&pool).unwrap();
    account.data[Pool::DISCRIMINATOR.len()..].copy_from_slice(bytemuck::bytes_of(state));
    market.svm.set_account(pool, account).unwrap();
}

fn encode_base_fee(params: impl AnchorSerialize) -> types::BaseFeeParameters {
    let mut data = [0u8; 27];
    params.serialize(&mut data.as_mut_slice()).unwrap();
    types::BaseFeeParameters { data }
}

pub fn fixed_fee(cliff_fee_numerator: u64) -> types::BaseFeeParameters {
    encode_base_fee(types::BorshFeeTimeScheduler {
        cliff_fee_numerator,
        number_of_period: 0,
        period_frequency: 0,
        reduction_factor: 0,
        base_fee_mode: BaseFeeMode::FeeTimeSchedulerLinear.into(),
    })
}

/// From 50% down over ten periods of 30 slots or seconds.
pub fn time_scheduler(
    base_fee_mode: BaseFeeMode,
    reduction_factor: u64,
) -> types::BaseFeeParameters {
    encode_base_fee(types::BorshFeeTimeScheduler {
        cliff_fee_numerator: 50 * ONE_PERCENT,
        number_of_period: 10,
        period_frequency: 30,
        reduction_factor,
        base_fee_mode: base_fee_mode.into(),
    })
}

/// From 50% down over a hundred steps of 0.1% in the square root price.
pub fn market_cap_scheduler(
    base_fee_mode: BaseFeeMode,
    reduction_factor: u64,
) -> types::BaseFeeParameters {
    encode_base_fee(types::BorshFeeMarketCapScheduler {
        cliff_fee_numerator: 50 * ONE_PERCENT,
        number_of_period: 100,
        sqrt_price_step_bps: 10,
        scheduler_expiration_duration: 1_000,
        reduction_factor,
        base_fee_mode: base_fee_mode.into(),
    })
}

/// A pool with a price of 1 and about `RESERVE` of each token.
pub fn pool_parameters(
    collect_fee_mode: CollectFeeMode,
    base_fee: types::BaseFeeParameters,
) -> types::InitializeCustomizablePoolParameters {
    let compounding_fee_bps = match collect_fee_mode {
        CollectFeeMode::Compounding => 5_000,
        _ => 0,
    };
    types::InitializeCustomizablePoolParameters {
        pool_fees: types::PoolFeeParameters {
            base_fee,
            compounding_fee_bps,
            padding: 0,
            dynamic_fee: None,
        },
        sqrt_min_price: MIN_SQRT_PRICE,
        sqrt_max_price: MAX_SQRT_PRICE,
        has_alpha_vault: false,
        liquidity: u128::from(RESERVE) << 64,
        sqrt_price: SQRT_PRICE_ONE,
        activation_type: ActivationType::Timestamp.into(),
        collect_fee_mode: collect_fee_mode.into(),
        activation_point: None,
    }
}

pub fn initialize_customizable_pool(
    market: &mut Market,
    params: types::InitializeCustomizablePoolParameters,
) -> Pubkey {
    let pool = derive_customizable_pool(market.token_a_mint, market.token_b_mint);
    let nft_mint = Keypair::new();
    let initialize_pool = Instruction {
        program_id: cp_amm::ID,
        accounts: accounts::InitializeCustomizablePool {
            creator: market.payer.pubkey(),
            position_nft_mint: nft_mint.pubkey(),
            position_nft_account: derive_position_nft_account(nft_mint.pubkey()),
            payer: market.payer.pubkey(),
            pool_authority: pool_authority::ID,
            pool,
            position: derive_position(nft_mint.pubkey()),
            token_a_mint: market.token_a_mint,
            token_b_mint: market.token_b_mint,
            token_a_vault: derive_token_vault(market.token_a_mint, pool),
            token_b_vault: derive_token_vault(market.token_b_mint, pool),
            payer_token_a: market.payer_token_a,
            payer_token_b: market.payer_token_b,
            token_a_program: market.token_a_program,
            token_b_program: litesvm_token::TOKEN_ID,
            token_2022_program: spl_token_2022::ID,
            system_program: system_program::ID,
            event_authority: derive_event_authority(),
            program: cp_amm::ID,
        }
        .to_account_metas(None),
        data: args::InitializeCustomizablePool { params }.data(),
    };
    send(
        &mut market.svm,
        &[initialize_pool],
        &market.payer,
        &[&market.payer, &nft_mint],
    );
    pool
}

fn swapper_token_accounts(market: &Market, a_to_b: bool) -> (Pubkey, Pubkey) {
    if a_to_b {
        (market.swapper_token_a, market.swapper_token_b)
    } else {
        (market.swapper_token_b, market.swapper_token_a)
    }
}

/// Quotes the swap that `swap2` does for `swap_mode`. `amount` is the output
/// of an exact-out swap and the input of the others.
pub fn quote(
    market: &Market,
    pool: Pubkey,
    swap_mode: SwapMode,
    amount: u64,
    a_to_b: bool,
    has_referral: bool,
) -> Result<QuoteResult, anchor_lang::error::Error> {
    let mint_data = |mint| market.svm.get_account(mint).unwrap().data;
    let (token_a, token_b) = (
        mint_data(&market.token_a_mint),
        mint_data(&market.token_b_mint),
    );
    let (input_mint_data, output_mint_data) = if a_to_b {
        (&token_a, &token_b)
    } else {
        (&token_b, &token_a)
    };
    let pool = &load_pool(market, pool);
    let clock = &market.svm.get_sysvar();
    let swapper = Some(market.swapper.pubkey());

    let exact_in = QuoteExactInParams {
        pool,
        input_amount: amount,
        a_to_b,
        has_referral,
        swapper,
        clock,
        input_mint_data,
        output_mint_data,
    };
    match swap_mode {
        SwapMode::ExactIn => quote_exact_in(exact_in),
        SwapMode::PartialFill => quote_partial_fill(exact_in),
        SwapMode::ExactOut => quote_exact_out(QuoteExactOutParams {
            pool,
            output_amount: amount,
            a_to_b,
            has_referral,
            swapper,
            clock,
            input_mint_data,
            output_mint_data,
        }),
    }
}

fn try_execute_swap(
    market: &mut Market,
    pool: Pubkey,
    swap_mode: SwapMode,
    amount: u64,
    a_to_b: bool,
    referral: Option<Pubkey>,
) -> Result<TransactionMetadata, Box<FailedTransactionMetadata>> {
    let (input_token_account, output_token_account) = swapper_token_accounts(market, a_to_b);
    let slippage_limit = match swap_mode {
        SwapMode::ExactOut => u64::MAX,
        _ => 0,
    };
    let swap = Instruction {
        program_id: cp_amm::ID,
        accounts: accounts::Swap2 {
            pool_authority: pool_authority::ID,
            pool,
            input_token_account,
            output_token_account,
            token_a_vault: derive_token_vault(market.token_a_mint, pool),
            token_b_vault: derive_token_vault(market.token_b_mint, pool),
            token_a_mint: market.token_a_mint,
            token_b_mint: market.token_b_mint,
            payer: market.swapper.pubkey(),
            token_a_program: market.token_a_program,
            token_b_program: litesvm_token::TOKEN_ID,
            referral_token_account: referral,
            event_authority: derive_event_authority(),
            program: cp_amm::ID,
        }
        .to_account_metas(None),
        data: args::Swap2 {
            _params: types::SwapParameters2 {
                amount_0: amount,
                amount_1: slippage_limit,
                swap_mode: swap_mode.into(),
            },
        }
        .data(),
    };
    try_send(
        &mut market.svm,
        &[swap],
        &market.swapper,
        &[&market.swapper],
    )
}

pub fn execute_swap_expect_failure(
    market: &mut Market,
    pool: Pubkey,
    swap_mode: SwapMode,
    amount: u64,
    a_to_b: bool,
) -> Vec<String> {
    try_execute_swap(market, pool, swap_mode, amount, a_to_b, None)
        .expect_err("swap was expected to fail")
        .meta
        .logs
}

pub fn assert_quote_matches_execution(
    market: &mut Market,
    pool: Pubkey,
    swap_mode: SwapMode,
    amount: u64,
    a_to_b: bool,
) -> QuoteResult {
    assert_quote_matches_execution_with_referral(market, pool, swap_mode, amount, a_to_b, false)
}

pub fn assert_quote_matches_execution_with_referral(
    market: &mut Market,
    pool: Pubkey,
    swap_mode: SwapMode,
    amount: u64,
    a_to_b: bool,
    has_referral: bool,
) -> QuoteResult {
    let quote = quote(market, pool, swap_mode, amount, a_to_b, has_referral).unwrap();

    let (in_account, out_account) = swapper_token_accounts(market, a_to_b);
    let in_before = token_amount(&market.svm, &in_account);
    let out_before = token_amount(&market.svm, &out_account);
    let referral = has_referral.then(|| {
        let trade_direction = if a_to_b {
            TradeDirection::AtoB
        } else {
            TradeDirection::BtoA
        };
        let collect_fee_mode = load_pool(market, pool).get_collect_fee_mode().unwrap();
        let fee_mode = FeeMode::get_fee_mode(collect_fee_mode, trade_direction, true);
        if fee_mode.fees_on_token_a {
            market.payer_token_a
        } else {
            market.payer_token_b
        }
    });

    let meta = expect_sent(try_execute_swap(
        market, pool, swap_mode, amount, a_to_b, referral,
    ));
    let event: EvtSwap2 = emitted_event(&meta).expect("swap emits EvtSwap2");

    let paid = in_before - token_amount(&market.svm, &in_account);
    let received = token_amount(&market.svm, &out_account) - out_before;
    assert_eq!(paid, quote.included_transfer_fee_amount_in);
    assert_eq!(received, quote.excluded_transfer_fee_amount_out);

    assert_eq!(
        format!("{:#?}", quote.swap_result),
        format!("{:#?}", event.swap_result),
        "{swap_mode:?}, a_to_b {a_to_b}, has_referral {has_referral}"
    );
    assert_eq!(
        (
            quote.included_transfer_fee_amount_in,
            quote.included_transfer_fee_amount_out,
            quote.excluded_transfer_fee_amount_out,
        ),
        (
            event.included_transfer_fee_amount_in,
            event.included_transfer_fee_amount_out,
            event.excluded_transfer_fee_amount_out,
        )
    );
    assert_eq!(
        load_pool(market, pool).sqrt_price,
        quote.swap_result.next_sqrt_price
    );
    assert_eq!(quote.swap_result.referral_fee > 0, has_referral);
    quote
}

pub const COLLECT_FEE_MODES: [CollectFeeMode; 3] = [
    CollectFeeMode::BothToken,
    CollectFeeMode::OnlyB,
    CollectFeeMode::Compounding,
];
pub const SWAP_MODES: [SwapMode; 3] =
    [SwapMode::ExactIn, SwapMode::PartialFill, SwapMode::ExactOut];

/// Every swap mode in both directions, with and without a referral, at
/// several points of a fee schedule and after its end.
pub fn assert_quotes_match_over_time(market: &mut Market, pool: Pubkey) {
    for seconds in [0, 90, 1, 30, 200, 5_000] {
        advance_clock(&mut market.svm, seconds);
        for swap_mode in SWAP_MODES {
            for has_referral in [false, true] {
                for (amount, a_to_b) in [(2_000_000_000, false), (1_234_000_567, true)] {
                    assert_quote_matches_execution_with_referral(
                        market,
                        pool,
                        swap_mode,
                        amount,
                        a_to_b,
                        has_referral,
                    );
                }
            }
        }
    }
}
