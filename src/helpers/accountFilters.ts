import type { Address, GetProgramAccountsMemcmpFilter } from "@solana/kit";

/**
 * Filters for the position by pool
 * @param pool - The pool address
 * @returns The filter for the position by pool
 */
export const positionByPoolFilter = (
  pool: Address,
): GetProgramAccountsMemcmpFilter => {
  return {
    memcmp: {
      bytes: pool,
      encoding: "base58",
      offset: 8n,
    },
  };
};

/**
 * Filters for the vesting by position
 * @param position - The position address
 * @returns The filter for the vesting by position
 */
export const vestingByPositionFilter = (
  position: Address,
): GetProgramAccountsMemcmpFilter => {
  return {
    memcmp: {
      bytes: position,
      encoding: "base58",
      offset: 8n,
    },
  };
};

/**
 * Create a memcmp filter for offset-based filtering
 * @param value - The value to filter by
 * @param offset - The offset where the value field is located in the account data
 * @returns A GetProgramAccountsMemcmpFilter array with the value filter
 */
export function offsetBasedFilter(
  value: Address,
  offset: number,
): GetProgramAccountsMemcmpFilter[] {
  return [
    {
      memcmp: {
        offset: BigInt(offset),
        bytes: value,
        encoding: "base58",
      },
    },
  ];
}
