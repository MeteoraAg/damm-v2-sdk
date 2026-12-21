import {
  generateKeyPairSigner,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import type { LiteSVM } from "litesvm";
import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  getBaseFeeParams,
  InitializeCustomizeablePoolParams,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  PoolFeesParams,
} from "../../src";
import { DECIMALS } from "./constants";
import { sendTransaction } from "./svm";

/**
 * Creates a customizable pool with a single full-range position for use in tests.
 * The compounding fee is enabled automatically when `collectFeeMode` is Compounding.
 */
export async function createPool(
  svm: LiteSVM,
  ammInstance: CpAmm,
  payer: KeyPairSigner,
  creator: KeyPairSigner,
  tokenAMint: Address,
  tokenBMint: Address,
  collectFeeMode: CollectFeeMode = CollectFeeMode.BothToken,
): Promise<{ pool: Address; position: Address; positionNft: Address }> {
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

  const positionNft = await generateKeyPairSigner();
  const tokenAAmount = BigInt(1000 * 10 ** DECIMALS);
  const tokenBAmount = BigInt(1000 * 10 ** DECIMALS);
  const { liquidityDelta, initSqrtPrice } =
    ammInstance.preparePoolCreationParams({
      tokenAAmount,
      tokenBAmount,
      minSqrtPrice: MIN_SQRT_PRICE,
      maxSqrtPrice: MAX_SQRT_PRICE,
      collectFeeMode,
    });

  const params: InitializeCustomizeablePoolParams = {
    payer,
    creator: creator.address,
    positionNft,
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
    tokenAProgram: TOKEN_PROGRAM_ADDRESS,
    tokenBProgram: TOKEN_PROGRAM_ADDRESS,
  };

  const { instructions, pool, position } =
    await ammInstance.createCustomPool(params);
  await sendTransaction(svm, instructions, payer);
  return { pool, position, positionNft: positionNft.address };
}
