import { BN } from "@coral-xyz/anchor";
import {
  AccountLayout,
  createAssociatedTokenAccountInstruction,
  createInitializeMint2Instruction,
  createInitializeTransferFeeConfigInstruction,
  createMintToInstruction,
  createSyncNativeInstruction,
  ExtensionType,
  getAssociatedTokenAddressSync,
  getMintLen,
  MINT_SIZE,
  MintLayout,
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { DECIMALS } from "./constants";
import type { LiteSVM } from "./litesvm";
import { sendTransaction } from "./svm";

export function getOrCreateAssociatedTokenAccount(
  svm: LiteSVM,
  payer: Keypair,
  mint: PublicKey,
  owner: PublicKey,
  tokenProgram = TOKEN_PROGRAM_ID,
) {
  const ataKey = getAssociatedTokenAddressSync(mint, owner, true, tokenProgram);

  if (svm.getAccount(ataKey) === null) {
    const createAtaIx = createAssociatedTokenAccountInstruction(
      payer.publicKey,
      ataKey,
      owner,
      mint,
      tokenProgram,
    );
    sendTransaction(svm, new Transaction().add(createAtaIx), [payer]);
  }

  return ataKey;
}

export function createToken(
  svm: LiteSVM,
  payer: Keypair,
  mintKeypair: Keypair,
  mintAuthority: PublicKey,
) {
  const lamports = svm.minimumBalanceForRentExemption(BigInt(MINT_SIZE));

  const createAccountIx = SystemProgram.createAccount({
    fromPubkey: payer.publicKey,
    newAccountPubkey: mintKeypair.publicKey,
    space: MINT_SIZE,
    lamports: Number(lamports),
    programId: TOKEN_PROGRAM_ID,
  });

  const initializeMintIx = createInitializeMint2Instruction(
    mintKeypair.publicKey,
    DECIMALS,
    mintAuthority,
    null,
  );

  sendTransaction(
    svm,
    new Transaction().add(createAccountIx, initializeMintIx),
    [payer, mintKeypair],
  );
}

export function wrapSOL(svm: LiteSVM, payer: Keypair, amount: BN) {
  const solAta = getOrCreateAssociatedTokenAccount(
    svm,
    payer,
    NATIVE_MINT,
    payer.publicKey,
  );

  const solTransferIx = SystemProgram.transfer({
    fromPubkey: payer.publicKey,
    toPubkey: solAta,
    lamports: BigInt(amount.toString()),
  });

  const syncNativeIx = createSyncNativeInstruction(solAta);

  sendTransaction(svm, new Transaction().add(solTransferIx, syncNativeIx), [
    payer,
  ]);
}

export function mintTo(
  svm: LiteSVM,
  payer: Keypair,
  mint: PublicKey,
  mintAuthority: Keypair,
  toWallet: PublicKey,
  amount: bigint,
) {
  const destination = getOrCreateAssociatedTokenAccount(
    svm,
    payer,
    mint,
    toWallet,
  );

  const mintIx = createMintToInstruction(
    mint,
    destination,
    mintAuthority.publicKey,
    amount,
  );

  sendTransaction(svm, new Transaction().add(mintIx), [payer, mintAuthority]);
}

export function createToken2022(
  svm: LiteSVM,
  payer: Keypair,
  mintKeypair: Keypair,
  extensions: ExtensionType[],
) {
  const maxFee = BigInt(9 * Math.pow(10, DECIMALS));
  const feeBasisPoints = 100;
  const transferFeeConfigAuthority = Keypair.generate();
  const withdrawWithheldAuthority = Keypair.generate();

  const mintLen = getMintLen(extensions);
  const mintLamports = svm.minimumBalanceForRentExemption(BigInt(mintLen));
  const transaction = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mintKeypair.publicKey,
      space: mintLen,
      lamports: Number(mintLamports),
      programId: TOKEN_2022_PROGRAM_ID,
    }),
    createInitializeTransferFeeConfigInstruction(
      mintKeypair.publicKey,
      transferFeeConfigAuthority.publicKey,
      withdrawWithheldAuthority.publicKey,
      feeBasisPoints,
      maxFee,
      TOKEN_2022_PROGRAM_ID,
    ),
    createInitializeMint2Instruction(
      mintKeypair.publicKey,
      DECIMALS,
      payer.publicKey,
      null,
      TOKEN_2022_PROGRAM_ID,
    ),
  );

  sendTransaction(svm, transaction, [payer, mintKeypair]);
}

export function mintToToken2022(
  svm: LiteSVM,
  payer: Keypair,
  mintAuthority: Keypair,
  mint: PublicKey,
  toWallet: PublicKey,
  amount: bigint,
) {
  const destination = getOrCreateAssociatedTokenAccount(
    svm,
    payer,
    mint,
    toWallet,
    TOKEN_2022_PROGRAM_ID,
  );
  const mintIx = createMintToInstruction(
    mint,
    destination,
    mintAuthority.publicKey,
    amount,
    [],
    TOKEN_2022_PROGRAM_ID,
  );

  sendTransaction(svm, new Transaction().add(mintIx), [payer, mintAuthority]);
}

export function getMint(svm: LiteSVM, mint: PublicKey) {
  const account = svm.getAccount(mint);
  if (!account) {
    throw new Error(`account ${mint.toBase58()} not found`);
  }
  return MintLayout.decode(Buffer.from(account.data));
}

export function getTokenAccount(svm: LiteSVM, key: PublicKey) {
  const account = svm.getAccount(key);
  if (!account) {
    throw new Error(`account ${key.toBase58()} not found`);
  }
  return AccountLayout.decode(Buffer.from(account.data));
}
