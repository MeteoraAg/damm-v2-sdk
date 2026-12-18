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
  CollectFeeMode,
  CpAmm,
  derivePositionAddress,
  derivePositionNftAccount,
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
    pool: address("AfSNTGm4nGoQz5ZiDoZRwdYkFZMUr9nudMST8cTQL8Vb"),
    tokenADecimals: 9,
    tokenBDecimals: 9,
    tokenAAmount: 1_000_000,
    tokenBAmount: 1, // SOL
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

  const poolState = await cpAmm.fetchPoolState(CONFIG.pool);
  const tokenAAccountInfo = await rpc
    .getAccountInfo(poolState.tokenAMint, { encoding: "base64" })
    .send();

  let tokenAProgram: Address = TOKEN_PROGRAM_ADDRESS;
  let tokenAInfo: LiquidityDeltaParams["tokenAInfo"];
  if (tokenAAccountInfo.value?.owner === TOKEN_2022_PROGRAM_ADDRESS) {
    tokenAProgram = tokenAAccountInfo.value.owner;
    const baseMint = await fetchMint(rpc, poolState.tokenAMint);
    const epochInfo = await rpc.getEpochInfo().send();
    tokenAInfo = {
      mint: baseMint,
      currentEpoch: epochInfo.epoch,
    };
  }

  const addLidTokenAAmount =
    BigInt(CONFIG.tokenAAmount) * BigInt(10 ** CONFIG.tokenADecimals);
  const addLidTokenBAmount =
    BigInt(CONFIG.tokenBAmount) * BigInt(10 ** CONFIG.tokenBDecimals);

  // create second position
  console.log("create second position and lock");

  const positionNft = await generateKeyPairSigner();
  const position = await derivePositionAddress(positionNft.address);

  const liquidityDelta = cpAmm.getLiquidityDelta({
    maxAmountTokenA: addLidTokenAAmount,
    maxAmountTokenB: addLidTokenBAmount,
    sqrtPrice: poolState.sqrtPrice,
    sqrtMinPrice: poolState.sqrtMinPrice,
    sqrtMaxPrice: poolState.sqrtMaxPrice,
    collectFeeMode: CollectFeeMode.BothToken,
    tokenAInfo,
  });

  const createSecondPosition = await cpAmm.createPositionAndAddLiquidity({
    owner: wallet,
    pool: CONFIG.pool,
    positionNft,
    liquidityDelta,
    maxAmountTokenA: addLidTokenAAmount,
    maxAmountTokenB: addLidTokenBAmount,
    tokenAAmountThreshold: addLidTokenAAmount,
    tokenBAmountThreshold: addLidTokenBAmount,
    tokenAMint: poolState.tokenAMint,
    tokenBMint: poolState.tokenBMint,
    tokenAProgram,
    tokenBProgram: TOKEN_PROGRAM_ADDRESS,
  });

  const permanentLockSecondPosition = await cpAmm.permanentLockPosition({
    owner: wallet,
    position,
    positionNftAccount: await derivePositionNftAccount(positionNft.address),
    pool: CONFIG.pool,
    unlockedLiquidity: liquidityDelta,
  });

  // create second position and permanent lock
  const signature = await send(
    [
      ...createSecondPosition.instructions,
      ...permanentLockSecondPosition.instructions,
    ],
    wallet,
  );

  console.log({
    position: await derivePositionAddress(positionNft.address),
    positionNft: positionNft.address,
    signature,
  });
})();
