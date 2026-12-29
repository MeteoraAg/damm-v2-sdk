import { generateKeyPairSigner, type Address } from "@solana/kit";
import {
  fetchMint,
  findAssociatedTokenPda,
  TOKEN_2022_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import { describe, expect, it } from "vitest";
import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  CpAmm,
  derivePositionNftAccount,
  getBaseFeeParams,
  getDynamicFeeParams,
  SwapMode,
} from "../src";
import {
  advanceTimeBy,
  createAndFundWallet,
  createSvmRpc,
  DECIMALS,
  getBalance,
  getPool,
  initializeSVM,
  sendTransaction,
  setupTestContext,
} from "./helpers";

const SQRT_MIN_PRICE = 1n << 63n;
const SQRT_MAX_PRICE = 1n << 65n;
const AMOUNT = 1_000_000_000n;

const cases = [
  { mode: "BothToken", collectFeeMode: CollectFeeMode.BothToken },
  { mode: "OnlyB", collectFeeMode: CollectFeeMode.OnlyB },
  { mode: "Compounding", collectFeeMode: CollectFeeMode.Compounding },
].flatMap((item) => [
  { ...item, mints: "SPL mints", transferFeeBasisPoints: 0 },
  { ...item, mints: "transfer fee mints", transferFeeBasisPoints: 137 },
]);

describe("Quotes match the program", () => {
  it.each(cases)(
    "$mode, $mints",
    async ({ collectFeeMode, transferFeeBasisPoints }) => {
      const isToken2022 = transferFeeBasisPoints > 0;
      const tokenProgram = isToken2022
        ? TOKEN_2022_PROGRAM_ADDRESS
        : TOKEN_PROGRAM_ADDRESS;

      const svm = initializeSVM();
      const root = await createAndFundWallet(svm);
      const { poolCreator, tokenAMint, tokenBMint } = await setupTestContext(
        svm,
        root,
        isToken2022,
        isToken2022
          ? [
              {
                type: "TransferFeeConfig",
                transferFeeBasisPoints,
                maximumFee: AMOUNT,
              },
            ]
          : [],
      );
      const rpc = createSvmRpc(svm);
      const ammInstance = new CpAmm(rpc);

      const tokenInfo = async (mint: Address) =>
        isToken2022
          ? { mint: await fetchMint(rpc, mint), currentEpoch: 0n }
          : undefined;
      const tokenAInfo = await tokenInfo(tokenAMint);
      const tokenBInfo = await tokenInfo(tokenBMint);

      const positionNft = await generateKeyPairSigner();
      const { instructions, pool, position } =
        await ammInstance.createCustomPool({
          payer: poolCreator,
          creator: poolCreator.address,
          positionNft,
          tokenAMint,
          tokenBMint,
          tokenAAmount: AMOUNT,
          tokenBAmount: AMOUNT,
          sqrtMinPrice: SQRT_MIN_PRICE,
          sqrtMaxPrice: SQRT_MAX_PRICE,
          ...ammInstance.preparePoolCreationParams({
            tokenAAmount: AMOUNT,
            tokenBAmount: AMOUNT,
            minSqrtPrice: SQRT_MIN_PRICE,
            maxSqrtPrice: SQRT_MAX_PRICE,
            collectFeeMode,
            tokenAInfo,
            tokenBInfo,
          }),
          poolFees: {
            baseFee: getBaseFeeParams({
              baseFeeMode: BaseFeeMode.FeeTimeSchedulerExponential,
              feeTimeSchedulerParam: {
                startingFeeBps: 5000,
                endingFeeBps: 100,
                numberOfPeriod: 60,
                totalDuration: 600,
              },
            }),
            compoundingFeeBps:
              collectFeeMode === CollectFeeMode.Compounding ? 4000 : 0,
            padding: 0,
            dynamicFee: getDynamicFeeParams(100),
          },
          hasAlphaVault: false,
          activationType: ActivationType.Timestamp,
          collectFeeMode,
          activationPoint: null,
          tokenAProgram: tokenProgram,
          tokenBProgram: tokenProgram,
        });
      await sendTransaction(svm, instructions, poolCreator);

      const { tokenAVault, tokenBVault } = getPool(svm, pool);
      const poolAccounts = {
        pool,
        tokenAMint,
        tokenBMint,
        tokenAVault,
        tokenBVault,
        tokenAProgram: tokenProgram,
        tokenBProgram: tokenProgram,
      };
      const positionAccounts = {
        owner: poolCreator,
        position,
        positionNftAccount: await derivePositionNftAccount(positionNft.address),
      };

      const balance = async (mint: Address) => {
        const [ata] = await findAssociatedTokenPda({
          mint,
          owner: poolCreator.address,
          tokenProgram,
        });
        return getBalance(svm, ata);
      };
      /** Sends the instructions and returns what the wallet gained of each token. */
      const gainOf = async (
        built: Parameters<typeof sendTransaction>[1],
      ): Promise<[bigint, bigint]> => {
        const beforeA = await balance(tokenAMint);
        const beforeB = await balance(tokenBMint);
        await sendTransaction(svm, built, poolCreator);
        return [
          (await balance(tokenAMint)) - beforeA,
          (await balance(tokenBMint)) - beforeB,
        ];
      };

      for (const swapMode of [
        SwapMode.ExactIn,
        SwapMode.PartialFill,
        SwapMode.ExactOut,
      ]) {
        for (const aToB of [true, false]) {
          advanceTimeBy(svm, 25);
          const poolState = getPool(svm, pool);
          const inputTokenMint = aToB ? tokenAMint : tokenBMint;
          const amount = 12_345_678n;
          const quote = ammInstance.getQuote2({
            ...(swapMode === SwapMode.ExactOut
              ? { swapMode, amountOut: amount }
              : { swapMode, amountIn: amount }),
            inputTokenMint,
            slippage: 0,
            currentPoint: svm.getClock().unixTimestamp,
            poolState,
            inputTokenInfo: aToB ? tokenAInfo : tokenBInfo,
            outputTokenInfo: aToB ? tokenBInfo : tokenAInfo,
            tokenADecimal: DECIMALS,
            tokenBDecimal: DECIMALS,
            hasReferral: false,
          });
          const swap = await ammInstance.swap2({
            ...(swapMode === SwapMode.ExactOut
              ? {
                  swapMode,
                  amountOut: amount,
                  maximumAmountIn: quote.maximumAmountIn!,
                }
              : {
                  swapMode,
                  amountIn: amount,
                  minimumAmountOut: quote.minimumAmountOut!,
                }),
            ...poolAccounts,
            payer: poolCreator,
            inputTokenMint,
            outputTokenMint: aToB ? tokenBMint : tokenAMint,
            referralTokenAccount: null,
          });
          const gain = await gainOf(swap.instructions);

          const [paid, received] = aToB
            ? [-gain[0], gain[1]]
            : [-gain[1], gain[0]];
          if (swapMode === SwapMode.ExactOut) {
            expect(paid).toBe(quote.maximumAmountIn);
            expect(received).toBe(amount);
          } else {
            expect(received).toBe(quote.minimumAmountOut);
          }
          expect(getPool(svm, pool).sqrtPrice).toBe(quote.nextSqrtPrice);
        }
      }

      const liquidityState = () => {
        const poolState = getPool(svm, pool);
        return {
          sqrtPrice: poolState.sqrtPrice,
          minSqrtPrice: poolState.sqrtMinPrice,
          maxSqrtPrice: poolState.sqrtMaxPrice,
          collectFeeMode,
          tokenAAmount: poolState.tokenAAmount,
          tokenBAmount: poolState.tokenBAmount,
          liquidity: poolState.liquidity,
        };
      };
      for (const isTokenA of [true, false]) {
        const inAmount = 7_654_321n;
        const deposit = ammInstance.getDepositQuote({
          ...liquidityState(),
          inAmount,
          isTokenA,
          inputTokenInfo: isTokenA ? tokenAInfo : tokenBInfo,
          outputTokenInfo: isTokenA ? tokenBInfo : tokenAInfo,
        });
        const [maxAmountTokenA, maxAmountTokenB] = isTokenA
          ? [inAmount, deposit.outputAmount]
          : [deposit.outputAmount, inAmount];
        const add = await ammInstance.addLiquidity({
          ...poolAccounts,
          ...positionAccounts,
          liquidityDelta: deposit.liquidityDelta,
          maxAmountTokenA,
          maxAmountTokenB,
          tokenAAmountThreshold: maxAmountTokenA,
          tokenBAmountThreshold: maxAmountTokenB,
        });
        const paid = await gainOf(add.instructions);
        expect(-paid[isTokenA ? 1 : 0]).toBe(deposit.outputAmount);

        const withdraw = ammInstance.getWithdrawQuote({
          ...liquidityState(),
          liquidityDelta: deposit.liquidityDelta,
          tokenATokenInfo: tokenAInfo,
          tokenBTokenInfo: tokenBInfo,
        });
        const remove = await ammInstance.removeLiquidity({
          ...poolAccounts,
          ...positionAccounts,
          liquidityDelta: deposit.liquidityDelta,
          tokenAAmountThreshold: withdraw.outAmountA,
          tokenBAmountThreshold: withdraw.outAmountB,
          vestings: [],
          currentPoint: svm.getClock().unixTimestamp,
        });
        expect(await gainOf(remove.instructions)).toEqual([
          withdraw.outAmountA,
          withdraw.outAmountB,
        ]);
      }
    },
  );
});
