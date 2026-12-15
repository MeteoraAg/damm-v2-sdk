export const LAMPORTS_PER_SOL = 1_000_000_000n;
export const DECIMALS = 6;

// Set the decimals, fee basis points, and maximum fee
export const FEE_BASIS_POINT = 100; // 1%
export const MAX_FEE = BigInt(9 * Math.pow(10, DECIMALS)); // 9 tokens
