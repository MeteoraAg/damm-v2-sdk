import {
  address,
  getTransactionDecoder,
  lamports,
  type Address,
} from "@solana/kit";
import { PublicKey, type Transaction } from "@solana/web3.js";
import {
  LiteSVM as KitLiteSVM,
  type Clock,
  type FailedTransactionMetadata,
  type TransactionMetadata,
} from "litesvm";

export type SvmAccount = {
  lamports: number;
  data: Uint8Array;
  owner: PublicKey;
  executable: boolean;
};

export type SvmProgramAccount = SvmAccount & { address: PublicKey };

const transactionDecoder = getTransactionDecoder();

function toAddress(pubkey: PublicKey): Address {
  return address(pubkey.toBase58());
}

/**
 * litesvm 1.x, the first to load SBPF v3 programs, takes @solana/kit types.
 * This keeps the web3.js surface the suite uses.
 */
export class LiteSVM {
  private readonly inner = new KitLiteSVM();

  addProgramFromFile(programId: PublicKey, path: string): void {
    this.inner.addProgramFromFile(toAddress(programId), path);
  }

  airdrop(pubkey: PublicKey, amount: bigint): void {
    this.inner.airdrop(toAddress(pubkey), lamports(amount));
  }

  getAccount(pubkey: PublicKey): SvmAccount | null {
    const account = this.inner.getAccount(toAddress(pubkey));
    if (!account.exists) {
      return null;
    }
    return {
      lamports: Number(account.lamports),
      data: account.data,
      owner: new PublicKey(account.programAddress),
      executable: account.executable,
    };
  }

  setAccount(pubkey: PublicKey, account: SvmAccount): void {
    this.inner.setAccount({
      address: toAddress(pubkey),
      data: account.data,
      executable: account.executable,
      lamports: lamports(BigInt(account.lamports)),
      programAddress: toAddress(account.owner),
      space: BigInt(account.data.length),
    });
  }

  getProgramAccounts(programId: PublicKey): SvmProgramAccount[] {
    return this.inner
      .getProgramAccounts(toAddress(programId))
      .map((account) => ({
        address: new PublicKey(account.address),
        lamports: Number(account.lamports),
        data: new Uint8Array(account.data),
        owner: new PublicKey(account.programAddress),
        executable: account.executable,
      }));
  }

  getBalance(pubkey: PublicKey): bigint | null {
    return this.inner.getBalance(toAddress(pubkey));
  }

  minimumBalanceForRentExemption(dataLength: bigint): bigint {
    return this.inner.minimumBalanceForRentExemption(dataLength);
  }

  latestBlockhash(): string {
    return this.inner.latestBlockhash();
  }

  expireBlockhash(): void {
    this.inner.expireBlockhash();
  }

  getClock(): Clock {
    return this.inner.getClock();
  }

  setClock(clock: Clock): void {
    this.inner.setClock(clock);
  }

  warpToSlot(slot: bigint): void {
    this.inner.warpToSlot(slot);
  }

  sendTransaction(
    tx: Transaction,
  ): TransactionMetadata | FailedTransactionMetadata {
    const wire = tx.serialize({
      requireAllSignatures: true,
      verifySignatures: false,
    });
    return this.inner.sendTransaction(transactionDecoder.decode(wire));
  }
}
