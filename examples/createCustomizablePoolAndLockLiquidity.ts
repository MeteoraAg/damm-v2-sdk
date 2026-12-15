import {
  address,
  appendTransactionMessageInstructions,
  assertIsTransactionWithBlockhashLifetime,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  generateKeyPairSigner,
  getBase64EncodedWireTransaction,
  pipe,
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

(async () => {
  const POOL_CONFIG = {
    keypairPath: "~/.config/solana/id.json",
    rpcUrl: "https://api.devnet.solana.com",
    tokenAMint: address("Hy3yvkb8am3xcdN8nfbtKshAhF6hiYU4h5f3F5jTcBvy"),
    tokenBMint: NATIVE_MINT,
    tokenADecimals: 9,
    tokenBDecimals: 9,
    maxTokenAAmount: 1_000_000,
    maxTokenBAmount: 1, // SOL
    initialPrice: 1, // 1 base token = 1 quote token
    startingFeeBps: 5000, // 50%
    endingFeeBps: 25, // 0.25%
    useDynamicFee: true,
    isLockLiquidity: true,
    baseFeeMode: BaseFeeMode.FeeTimeSchedulerExponential,
    numberOfPeriod: 60, // 60 peridos
    totalDuration: 3600, // 60 * 60
  };

  const wallet = await createKeyPairSignerFromBytes(
    Uint8Array.from(Uint8Array.from(require(POOL_CONFIG.keypairPath))),
  );

  const rpc = createSolanaRpc(POOL_CONFIG.rpcUrl);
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

  const cpAmm = new CpAmm(rpc);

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

  const tokenAAmountInLamport =
    BigInt(POOL_CONFIG.maxTokenAAmount) *
    BigInt(10 ** POOL_CONFIG.tokenADecimals);
  const tokenBAmountInLamport =
    BigInt(POOL_CONFIG.maxTokenBAmount) *
    BigInt(10 ** POOL_CONFIG.tokenBDecimals);
  const initSqrtPrice = getSqrtPriceFromPrice(
    POOL_CONFIG.initialPrice.toString(),
    POOL_CONFIG.tokenADecimals,
    POOL_CONFIG.tokenBDecimals,
  );
  const liquidityDelta = cpAmm.getLiquidityDelta({
    maxAmountTokenA: tokenAAmountInLamport,
    maxAmountTokenB: tokenBAmountInLamport,
    sqrtPrice: initSqrtPrice,
    sqrtMinPrice: MIN_SQRT_PRICE,
    sqrtMaxPrice: MAX_SQRT_PRICE,
    collectFeeMode: CollectFeeMode.BothToken,
    tokenAInfo,
  });

  const baseFeeParams = getBaseFeeParams({
    baseFeeMode: POOL_CONFIG.baseFeeMode,
    feeTimeSchedulerParam: {
      startingFeeBps: POOL_CONFIG.startingFeeBps,
      endingFeeBps: POOL_CONFIG.endingFeeBps,
      numberOfPeriod: POOL_CONFIG.numberOfPeriod,
      totalDuration: POOL_CONFIG.totalDuration,
    },
  });
  const dynamicFeeParams = POOL_CONFIG.useDynamicFee
    ? getDynamicFeeParams(POOL_CONFIG.endingFeeBps)
    : null;

  const poolFees: PoolFeesParams = {
    baseFee: baseFeeParams,
    compoundingFeeBps: 0,
    padding: 0,
    dynamicFee: dynamicFeeParams,
  };
  const positionNft = await generateKeyPairSigner();

  const { instructions } = await cpAmm.createCustomPool({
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
    tokenBProgram: TOKEN_PROGRAM_ADDRESS,
    isLockLiquidity: POOL_CONFIG.isLockLiquidity,
  });

  const transaction = await sign(instructions, wallet);
  const wireTransaction = getBase64EncodedWireTransaction(transaction);

  console.log(
    await rpc
      .simulateTransaction(wireTransaction, { encoding: "base64" })
      .send(),
  );
  //   const signature = await rpc
  //     .sendTransaction(wireTransaction, { encoding: "base64" })
  //     .send();
  //   console.log({ signature });
})();
