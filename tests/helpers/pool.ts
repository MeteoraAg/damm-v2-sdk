import { BN, Program } from "@coral-xyz/anchor";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  deriveConfigAddress,
  deriveOperatorAddress,
  getBaseFeeParams,
  InitializeCustomizeablePoolParams,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
} from "../../src";
import type { CpAmm as CpAmmTypes } from "../../src/idl/cp_amm";
import { DECIMALS } from "./constants";
import type { LiteSVM } from "./litesvm";
import { executeTransaction, sendTransaction } from "./svm";

/**
 * Creates a customizable pool with a single full-range position for use in tests.
 * The compounding fee is enabled automatically when `collectFeeMode` is Compounding.
 */
export async function createPool(
  svm: LiteSVM,
  ammInstance: CpAmm,
  payer: Keypair,
  creator: Keypair,
  tokenAMint: PublicKey,
  tokenBMint: PublicKey,
  collectFeeMode: CollectFeeMode = CollectFeeMode.BothToken,
): Promise<{ pool: PublicKey; position: PublicKey; positionNft: PublicKey }> {
  const baseFee = getBaseFeeParams({
    baseFeeMode: BaseFeeMode.FeeTimeSchedulerLinear,
    feeTimeSchedulerParam: {
      startingFeeBps: 2500,
      endingFeeBps: 2500,
      numberOfPeriod: 0,
      totalDuration: 0,
    },
  });

  const poolFees: PoolFeesParams = {
    baseFee,
    compoundingFeeBps: collectFeeMode === CollectFeeMode.Compounding ? 5000 : 0,
    padding: 0,
    dynamicFee: null,
  };

  const positionNft = Keypair.generate();
  const tokenAAmount = new BN(1000 * 10 ** DECIMALS);
  const tokenBAmount = new BN(1000 * 10 ** DECIMALS);
  const { liquidityDelta, initSqrtPrice } =
    ammInstance.preparePoolCreationParams({
      tokenAAmount,
      tokenBAmount,
      minSqrtPrice: MIN_SQRT_PRICE,
      maxSqrtPrice: MAX_SQRT_PRICE,
      collectFeeMode,
    });

  const params: InitializeCustomizeablePoolParams = {
    payer: payer.publicKey,
    creator: creator.publicKey,
    positionNft: positionNft.publicKey,
    tokenAMint,
    tokenBMint,
    tokenAAmount,
    tokenBAmount,
    sqrtMinPrice: MIN_SQRT_PRICE,
    sqrtMaxPrice: MAX_SQRT_PRICE,
    liquidityDelta,
    initSqrtPrice,
    poolFees,
    hasAlphaVault: false,
    activationType: ActivationType.Timestamp,
    collectFeeMode,
    activationPoint: null,
    tokenAProgram: TOKEN_PROGRAM_ID,
    tokenBProgram: TOKEN_PROGRAM_ID,
  };

  const { tx, pool, position } = await ammInstance.createCustomPool(params);
  executeTransaction(svm, tx, [payer, positionNft]);
  return { pool, position, positionNft: positionNft.publicKey };
}

export async function createDynamicConfig(
  svm: LiteSVM,
  program: Program<CpAmmTypes>,
  admin: Keypair,
  index: BN,
  poolCreatorAuthority: PublicKey,
): Promise<PublicKey> {
  const config = deriveConfigAddress(index);
  const transaction = await program.methods
    .createDynamicConfig(index, {
      poolCreatorAuthority,
      permission: new BN(0),
    })
    .accountsPartial({
      config,
      operator: deriveOperatorAddress(admin.publicKey),
      signer: admin.publicKey,
      payer: admin.publicKey,
    })
    .transaction();

  sendTransaction(svm, transaction, [admin]);
  return config;
}
