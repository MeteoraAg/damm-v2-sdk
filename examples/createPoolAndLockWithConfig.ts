import {
  address,
  appendTransactionMessageInstructions,
  assertIsTransactionWithBlockhashLifetime,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  generateKeyPairSigner,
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
  CpAmm,
  CollectFeeMode,
  derivePoolAddress,
  derivePositionAddress,
  getSqrtPriceFromPrice,
  NATIVE_MINT,
  type LiquidityDeltaParams,
} from "../src";
import {
  fetchMint,
  TOKEN_2022_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";

(async () => {
  const CONFIG = {
    keypairPath: "~/.config/solana/id.json",
    rpcUrl: "https://api.devnet.solana.com",
    tokenAMint: address("9EpFqwBgu9JkxZYEaG1suWzVeA4YR14bkci2gJHU896y"),
    tokenBMint: NATIVE_MINT,
    config: address("8CNy9goNQNLM4wtgRw528tUQGMKD3vSuFRZY2gLGLLvF"),
    tokenADecimals: 9,
    tokenBDecimals: 9,
    tokenAAmount: 1_000_000,
    tokenBAmount: 1, // SOL
    initialPrice: 1, // 1 base token = 1 quote token
  };

  const wallet = await createKeyPairSignerFromBytes(
    Uint8Array.from(Uint8Array.from(require(CONFIG.keypairPath))),
  );

  const rpc = createSolanaRpc(CONFIG.rpcUrl);
  const rpcSubscriptions = createSolanaRpcSubscriptions(
    CONFIG.rpcUrl.replace(/^http/, "ws"),
  );
  const sendAndConfirm = sendAndConfirmTransactionFactory({
    rpc,
    rpcSubscriptions,
  });

  async function send(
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
    await sendAndConfirm(transaction, { commitment: "confirmed" });
    return getSignatureFromTransaction(transaction);
  }
  const cpAmm = new CpAmm(rpc);

  const configState = await cpAmm.fetchConfigState(CONFIG.config);
  const tokenAAccountInfo = await rpc
    .getAccountInfo(CONFIG.tokenAMint, { encoding: "base64" })
    .send();

  let tokenAProgram: Address = TOKEN_PROGRAM_ADDRESS;
  let tokenAInfo: LiquidityDeltaParams["tokenAInfo"];
  if (tokenAAccountInfo.value?.owner === TOKEN_2022_PROGRAM_ADDRESS) {
    tokenAProgram = tokenAAccountInfo.value.owner;
    const baseMint = await fetchMint(rpc, CONFIG.tokenAMint);
    const epochInfo = await rpc.getEpochInfo().send();
    tokenAInfo = {
      mint: baseMint,
      currentEpoch: epochInfo.epoch,
    };
  }

  const initialPoolTokenAAmount =
    BigInt(CONFIG.tokenAAmount) * BigInt(10 ** CONFIG.tokenADecimals);
  const initialPoolTokenBAmount =
    BigInt(CONFIG.tokenBAmount) * BigInt(10 ** CONFIG.tokenBDecimals);
  const initSqrtPrice = getSqrtPriceFromPrice(
    CONFIG.initialPrice.toString(),
    CONFIG.tokenADecimals,
    CONFIG.tokenBDecimals,
  );
  const liquidityDelta = cpAmm.getLiquidityDelta({
    maxAmountTokenA: initialPoolTokenAAmount,
    maxAmountTokenB: initialPoolTokenBAmount,
    sqrtPrice: initSqrtPrice,
    sqrtMinPrice: configState.sqrtMinPrice,
    sqrtMaxPrice: configState.sqrtMaxPrice,
    tokenAInfo,
    collectFeeMode: CollectFeeMode.BothToken,
  });

  // create pool (included create first position)
  console.log("create pool");
  const positionNft = await generateKeyPairSigner();
  const { instructions } = await cpAmm.createPool({
    payer: wallet,
    creator: wallet,
    config: CONFIG.config,
    positionNft,
    tokenAMint: CONFIG.tokenAMint,
    tokenBMint: CONFIG.tokenBMint,
    tokenAAmount: initialPoolTokenAAmount,
    tokenBAmount: initialPoolTokenBAmount,
    liquidityDelta: liquidityDelta,
    initSqrtPrice: initSqrtPrice,
    activationPoint: null,
    tokenAProgram,
    tokenBProgram: TOKEN_PROGRAM_ADDRESS,
    isLockLiquidity: true,
  });

  const signature = await send(instructions, wallet);

  console.log({
    pool: await derivePoolAddress(
      CONFIG.config,
      CONFIG.tokenAMint,
      CONFIG.tokenBMint,
    ),
    position: await derivePositionAddress(positionNft.address),
    positionNft: positionNft.address,
    signature,
  });
})();
