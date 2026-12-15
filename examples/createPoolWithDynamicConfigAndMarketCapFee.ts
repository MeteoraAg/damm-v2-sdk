import {
  address,
  appendTransactionMessageInstructions,
  assertIsTransactionWithBlockhashLifetime,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  generateKeyPairSigner,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";
import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  getBaseFeeParams,
  getDynamicFeeParams,
  getSqrtPriceFromPrice,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  NATIVE_MINT,
  type LiquidityDeltaParams,
  type PoolFeesParams,
} from "../src";
import {
  fetchMint,
  TOKEN_2022_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import fs from "fs";
import path from "path";

/**
 * Example: Create a DAMM v2 pool with Dynamic Config and FeeMarketCapSchedulerExponential
 *
 * This example demonstrates:
 * 1. Creating a pool using createCustomPoolWithDynamicConfig
 * 2. Using FeeMarketCapSchedulerExponential for fee scheduling based on price/market cap changes
 * 3. The fee decreases as the price increases (market cap grows)
 */

// Set DRY_RUN to false to actually deploy to devnet
const DRY_RUN = true;

(async () => {
  /**
   * POOL CONFIGURATION
   *
   * IMPORTANT: Update tokenAMint and tokenBMint to your actual tokens!
   *
   * Requirements:
   * 1. Both tokens must be SPL tokens (not Token-2022) if using native SOL
   * 2. Or both tokens must be Token-2022 (no native SOL)
   * 3. You must have sufficient balance of both tokens
   * 4. createCustomPool allows only ONE pool per token pair (no config in PDA)
   *    - If pool already exists, you'll get "account already in use" error
   *    - Use createCustomPoolWithDynamicConfig with a unique config for multiple pools
   *
   * To create test SPL tokens on devnet:
   * ```
   * spl-token create-token --decimals 9
   * spl-token create-account <TOKEN_MINT>
   * spl-token mint <TOKEN_MINT> 1000000
   * ```
   */
  const POOL_CONFIG = {
    // Update this path to your keypair
    keypairPath: "~/.config/solana/id.json",
    rpcUrl: "https://api.devnet.solana.com",
    // Token mints - UPDATE THESE TO YOUR ACTUAL TOKENS!
    // NOTE: createCustomPool only allows ONE pool per token pair
    tokenAMint: address("Bqn5Pkffz8izgXA7QxxL6vyw3LW9qK312WLe8nHhN27M"), // Test SPL token
    tokenBMint: NATIVE_MINT, // Wrapped SOL as quote token
    tokenADecimals: 9, // Test token has 9 decimals
    tokenBDecimals: 9, // SOL has 9 decimals
    // Pool amounts
    maxTokenAAmount: 1000, // 1000 test tokens
    maxTokenBAmount: 0.1, // 0.1 SOL
    initialPrice: 0.0001, // 1 test token = 0.0001 SOL (10000 tokens per SOL)
    // Fee configuration with FeeMarketCapSchedulerExponential
    startingFeeBps: 5000, // 50% starting fee (anti-sniper)
    endingFeeBps: 100, // 1% ending fee
    numberOfPeriod: 180, // 180 price steps
    priceMultiple: 1000, // 1000x price multiple
    schedulerExpirationDuration: 2592000, // 30 days expiration
    // Dynamic fee on top of base fee
    useDynamicFee: true,
    // Lock liquidity permanently
    isLockLiquidity: false,
    // Dynamic config address - you need to create this first or use an existing one
    // Set to null to skip (will error if not provided)
    dynamicConfig: null as Address | null,
    poolCreatorAuthority: null as TransactionSigner | null, // Will be set to wallet
  };

  // Load wallet from keypair file
  const keypairData = JSON.parse(
    fs.readFileSync(path.resolve(POOL_CONFIG.keypairPath), "utf-8"),
  );
  const wallet = await createKeyPairSignerFromBytes(
    Uint8Array.from(keypairData),
  );

  console.log("Wallet:", wallet.address);
  console.log("DRY_RUN:", DRY_RUN);

  const rpc = createSolanaRpc(POOL_CONFIG.rpcUrl);
  const rpcSubscriptions = createSolanaRpcSubscriptions(
    POOL_CONFIG.rpcUrl.replace(/^http/, "ws"),
  );
  const sendAndConfirm = sendAndConfirmTransactionFactory({
    rpc,
    rpcSubscriptions,
  });

  async function sign(
    instructions: Instruction[],
    feePayer: TransactionSigner,
  ) {
    const { value: latestBlockhash } = await rpc.getLatestBlockhash().send();
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(feePayer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
      (m) => appendTransactionMessageInstructions(instructions, m),
    );
    const transaction = await signTransactionMessageWithSigners(message);
    assertIsTransactionWithBlockhashLifetime(transaction);
    return transaction;
  }

  async function send(
    instructions: Instruction[],
    feePayer: TransactionSigner,
  ) {
    const transaction = await sign(instructions, feePayer);
    await sendAndConfirm(transaction, { commitment: "confirmed" });
    return getSignatureFromTransaction(transaction);
  }

  const cpAmm = new CpAmm(rpc);

  // Check wallet balance
  const { value: balance } = await rpc.getBalance(wallet.address).send();
  console.log("Wallet balance:", Number(balance) / 1e9, "SOL");

  if (balance < 0.05 * 1e9) {
    console.error("Insufficient balance. Need at least 0.05 SOL for fees.");
    return;
  }

  // Get token A info (for Token-2022 support)
  const tokenAAccountInfo = await rpc
    .getAccountInfo(POOL_CONFIG.tokenAMint, { encoding: "base64" })
    .send();

  let tokenAProgram: Address = TOKEN_PROGRAM_ADDRESS;
  let tokenAInfo: LiquidityDeltaParams["tokenAInfo"];
  if (tokenAAccountInfo.value?.owner === TOKEN_2022_PROGRAM_ADDRESS) {
    tokenAProgram = tokenAAccountInfo.value.owner;
    const baseMint = await fetchMint(rpc, POOL_CONFIG.tokenAMint);
    const epochInfo = await rpc.getEpochInfo().send();
    tokenAInfo = {
      mint: baseMint,
      currentEpoch: epochInfo.epoch,
    };
  }

  // Get token B info
  const tokenBAccountInfo = await rpc
    .getAccountInfo(POOL_CONFIG.tokenBMint, { encoding: "base64" })
    .send();
  let tokenBProgram: Address = TOKEN_PROGRAM_ADDRESS;
  if (tokenBAccountInfo.value?.owner === TOKEN_2022_PROGRAM_ADDRESS) {
    tokenBProgram = tokenBAccountInfo.value.owner;
  }

  // Calculate amounts in lamports
  const tokenAAmountInLamport = BigInt(
    Math.floor(POOL_CONFIG.maxTokenAAmount * 10 ** POOL_CONFIG.tokenADecimals),
  );
  const tokenBAmountInLamport = BigInt(
    Math.floor(POOL_CONFIG.maxTokenBAmount * 10 ** POOL_CONFIG.tokenBDecimals),
  );

  console.log("Token A amount:", tokenAAmountInLamport.toString());
  console.log("Token B amount:", tokenBAmountInLamport.toString());

  // Calculate initial sqrt price
  const initSqrtPrice = getSqrtPriceFromPrice(
    POOL_CONFIG.initialPrice.toString(),
    POOL_CONFIG.tokenADecimals,
    POOL_CONFIG.tokenBDecimals,
  );
  console.log("Init sqrt price:", initSqrtPrice.toString());

  // Calculate liquidity delta
  const liquidityDelta = cpAmm.getLiquidityDelta({
    maxAmountTokenA: tokenAAmountInLamport,
    maxAmountTokenB: tokenBAmountInLamport,
    sqrtPrice: initSqrtPrice,
    sqrtMinPrice: MIN_SQRT_PRICE,
    sqrtMaxPrice: MAX_SQRT_PRICE,
    collectFeeMode: CollectFeeMode.BothToken,
    tokenAInfo,
  });
  console.log("Liquidity delta:", liquidityDelta.toString());

  // Setup base fee with FeeMarketCapSchedulerExponential
  console.log("\nFee Configuration:");
  console.log("  Base Fee Mode: FeeMarketCapSchedulerExponential");
  console.log("  Starting Fee:", POOL_CONFIG.startingFeeBps / 100, "%");
  console.log("  Ending Fee:", POOL_CONFIG.endingFeeBps / 100, "%");
  console.log("  Number of Periods:", POOL_CONFIG.numberOfPeriod);
  console.log("  Price Multiple:", POOL_CONFIG.priceMultiple);
  console.log(
    "  Scheduler Expiration:",
    POOL_CONFIG.schedulerExpirationDuration / 86400,
    "days",
  );

  const baseFeeParams = getBaseFeeParams({
    baseFeeMode: BaseFeeMode.FeeMarketCapSchedulerExponential,
    feeMarketCapSchedulerParam: {
      startingFeeBps: POOL_CONFIG.startingFeeBps,
      endingFeeBps: POOL_CONFIG.endingFeeBps,
      numberOfPeriod: POOL_CONFIG.numberOfPeriod,
      priceMultiple: POOL_CONFIG.priceMultiple,
      schedulerExpirationDuration: POOL_CONFIG.schedulerExpirationDuration,
    },
  });

  // Optional: Add dynamic fee on top
  const dynamicFeeParams = POOL_CONFIG.useDynamicFee
    ? getDynamicFeeParams(POOL_CONFIG.endingFeeBps)
    : null;

  if (dynamicFeeParams) {
    console.log("  Dynamic Fee: Enabled (20% of base fee max)");
  }

  const poolFees: PoolFeesParams = {
    baseFee: baseFeeParams,
    compoundingFeeBps: 0,
    padding: 0,
    dynamicFee: dynamicFeeParams,
  };

  const positionNft = await generateKeyPairSigner();

  // If dynamic config is not provided, use createCustomPool instead
  if (!POOL_CONFIG.dynamicConfig) {
    console.log("\nNo dynamic config provided, using createCustomPool...");

    const {
      instructions: initCustomizePoolInstructions,
      pool,
      position,
    } = await cpAmm.createCustomPool({
      payer: wallet,
      creator: wallet,
      positionNft,
      tokenAMint: POOL_CONFIG.tokenAMint,
      tokenBMint: POOL_CONFIG.tokenBMint,
      tokenAAmount: tokenAAmountInLamport,
      tokenBAmount: tokenBAmountInLamport,
      sqrtMinPrice: MIN_SQRT_PRICE,
      sqrtMaxPrice: MAX_SQRT_PRICE,
      liquidityDelta: liquidityDelta,
      initSqrtPrice: initSqrtPrice,
      poolFees: poolFees,
      hasAlphaVault: false,
      activationType: ActivationType.Timestamp,
      collectFeeMode: 0,
      activationPoint: null,
      tokenAProgram,
      tokenBProgram,
      isLockLiquidity: POOL_CONFIG.isLockLiquidity,
    });

    console.log("\nPool Address:", pool);
    console.log("Position Address:", position);
    console.log("Position NFT:", positionNft.address);

    if (DRY_RUN) {
      console.log("\n--- DRY RUN: Simulating transaction ---");
      const simulation = await rpc
        .simulateTransaction(
          getBase64EncodedWireTransaction(
            await sign(initCustomizePoolInstructions, wallet),
          ),
          { encoding: "base64" },
        )
        .send();
      console.log("Simulation result:", simulation.value.err || "Success");
      if (simulation.value.logs) {
        console.log("Logs:", simulation.value.logs.slice(-10).join("\n"));
      }
      console.log("\nSet DRY_RUN = false to deploy to devnet");
    } else {
      console.log("\n--- Deploying to devnet ---");
      const signature = await send(initCustomizePoolInstructions, wallet);
      console.log("Transaction signature:", signature);
      console.log(
        "Explorer:",
        `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
      );
    }
  } else {
    // Use createCustomPoolWithDynamicConfig if dynamic config is provided
    console.log("\nUsing createCustomPoolWithDynamicConfig...");
    console.log("Dynamic Config:", POOL_CONFIG.dynamicConfig);

    const poolCreatorAuthority = POOL_CONFIG.poolCreatorAuthority || wallet;

    const {
      instructions: initPoolInstructions,
      pool,
      position,
    } = await cpAmm.createCustomPoolWithDynamicConfig({
      payer: wallet,
      creator: wallet,
      positionNft,
      config: POOL_CONFIG.dynamicConfig,
      poolCreatorAuthority: poolCreatorAuthority,
      tokenAMint: POOL_CONFIG.tokenAMint,
      tokenBMint: POOL_CONFIG.tokenBMint,
      tokenAAmount: tokenAAmountInLamport,
      tokenBAmount: tokenBAmountInLamport,
      sqrtMinPrice: MIN_SQRT_PRICE,
      sqrtMaxPrice: MAX_SQRT_PRICE,
      liquidityDelta: liquidityDelta,
      initSqrtPrice: initSqrtPrice,
      poolFees: poolFees,
      hasAlphaVault: false,
      activationType: ActivationType.Timestamp,
      collectFeeMode: 0,
      activationPoint: null,
      tokenAProgram,
      tokenBProgram,
      isLockLiquidity: POOL_CONFIG.isLockLiquidity,
    });

    console.log("\nPool Address:", pool);
    console.log("Position Address:", position);
    console.log("Position NFT:", positionNft.address);

    if (DRY_RUN) {
      console.log("\n--- DRY RUN: Simulating transaction ---");
      const simulation = await rpc
        .simulateTransaction(
          getBase64EncodedWireTransaction(
            await sign(initPoolInstructions, wallet),
          ),
          { encoding: "base64" },
        )
        .send();
      console.log("Simulation result:", simulation.value.err || "Success");
      if (simulation.value.logs) {
        console.log("Logs:", simulation.value.logs.slice(-10).join("\n"));
      }
      console.log("\nSet DRY_RUN = false to deploy to devnet");
    } else {
      console.log("\n--- Deploying to devnet ---");
      const signature = await send(initPoolInstructions, wallet);
      console.log("Transaction signature:", signature);
      console.log(
        "Explorer:",
        `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
      );
    }
  }
})();
