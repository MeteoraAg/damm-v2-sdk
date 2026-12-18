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
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";
import {
  CollectFeeMode,
  CpAmm,
  derivePoolAddress,
  derivePositionAddress,
  derivePositionNftAccount,
  getSqrtPriceFromPrice,
  NATIVE_MINT,
} from "../src";
import {
  AuthorityType,
  getSetAuthorityInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";

(async () => {
  const CONFIG = {
    keypairPath: "~/.config/solana/id.json",
    rpcUrl: "https://api.devnet.solana.com",
    creator: address("C7sHUEk9AhiuBZU3cCDaguBcW5PCichpEzqyRHTUY5WZ"),
    tokenAMint: address("J2bs44Z5voXgD9SCimErU5KboaWXd9HPELEQgiW44vo9"),
    tokenBMint: NATIVE_MINT,
    config: address("8CNy9goNQNLM4wtgRw528tUQGMKD3vSuFRZY2gLGLLvF"),
    tokenADecimals: 9,
    tokenBDecimals: 9,
    tokenAAmount: 1_000_000,
    tokenBAmount: 1, // SOL
    initialPrice: 1, // 1 base token = 1 quote token
  };

  const payer = await createKeyPairSignerFromBytes(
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
    collectFeeMode: CollectFeeMode.BothToken,
  });

  // create pool with payer is creator
  console.log("create pool");
  const positionNft = await generateKeyPairSigner();
  const { instructions } = await cpAmm.createPool({
    payer,
    creator: payer,
    config: CONFIG.config,
    positionNft,
    tokenAMint: CONFIG.tokenAMint,
    tokenBMint: CONFIG.tokenBMint,
    tokenAAmount: initialPoolTokenAAmount,
    tokenBAmount: initialPoolTokenBAmount,
    liquidityDelta: liquidityDelta,
    initSqrtPrice: initSqrtPrice,
    activationPoint: null,
    tokenAProgram: TOKEN_PROGRAM_ADDRESS,
    tokenBProgram: TOKEN_PROGRAM_ADDRESS,
    isLockLiquidity: true, // lock liquidity
  });

  const createPoolSig = await send(instructions, payer);

  // transfer locked nft position from payer to creator
  console.log("transfer position to creator");
  const positionNftAccount = await derivePositionNftAccount(
    positionNft.address,
  );
  const setAuthorityIx = getSetAuthorityInstruction({
    owned: positionNftAccount,
    owner: payer,
    authorityType: AuthorityType.AccountOwner,
    newAuthority: CONFIG.creator,
  });
  const assignSig = await send([setAuthorityIx], payer);

  console.log({
    pool: await derivePoolAddress(
      CONFIG.config,
      CONFIG.tokenAMint,
      CONFIG.tokenBMint,
    ),
    position: await derivePositionAddress(positionNft.address),
    positionNft: positionNft.address,
    createPoolSig,
    assignSig,
  });
})();
