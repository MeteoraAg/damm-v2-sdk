import {
  address,
  appendTransactionMessageInstructions,
  assertIsTransactionWithBlockhashLifetime,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";
import { CpAmm, getTokenProgram } from "../src";

(async () => {
  const CONFIG = {
    keypairPath: "~/.config/solana/id.json",
    rpcUrl: "https://api.mainnet-beta.solana.com",
    poolAddress: address("E1SHKcwAcjQjaWyCpCJHK24XWvGKdooCrhKhyG6uUzJ9"),
    userAddress: address("4JTYKJAyS7eAXQRSxvMbmqgf6ajf3LR9JrAXpVEcww2q"),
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

  const userPositions = await cpAmm.getUserPositionByPool(
    CONFIG.poolAddress,
    CONFIG.userAddress,
  );
  // get position with largest liquidity
  const position = userPositions[0];
  const poolState = await cpAmm.fetchPoolState(CONFIG.poolAddress);

  const { instructions } = await cpAmm.claimPositionFee({
    receiver: wallet.address,
    owner: wallet,
    pool: CONFIG.poolAddress,
    position: position.position,
    positionNftAccount: position.positionNftAccount,
    tokenAVault: poolState.tokenAVault,
    tokenBVault: poolState.tokenBVault,
    tokenAMint: poolState.tokenAMint,
    tokenBMint: poolState.tokenBMint,
    tokenAProgram: getTokenProgram(poolState.tokenAFlag),
    tokenBProgram: getTokenProgram(poolState.tokenBFlag),
  });

  const transaction = await sign(instructions, wallet);
  console.log(
    await rpc
      .simulateTransaction(getBase64EncodedWireTransaction(transaction), {
        encoding: "base64",
      })
      .send(),
  );

  const signature = await send(instructions, wallet);

  console.log("Claimed position fees: ", {
    position: position.position,
    signature,
  });
})();
