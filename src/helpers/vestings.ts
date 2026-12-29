import { VestingState } from "../types";

/**
 * Checks if a vesting schedule is ready for full release
 * @param vestingData The vesting account data, or the position data for its inner vesting
 * @param currentPoint Current timestamp or slot
 * @returns True if the vesting is complete and all liquidity can be released
 */
export function isVestingComplete(
  vestingData: Pick<VestingState, "innerVesting">,
  currentPoint: bigint,
): boolean {
  const cliffPoint = vestingData.innerVesting.cliffPoint;
  const periodFrequency = vestingData.innerVesting.periodFrequency;
  const numberOfPeriods = vestingData.innerVesting.numberOfPeriod;

  const endPoint = cliffPoint + periodFrequency * BigInt(numberOfPeriods);

  return currentPoint >= endPoint;
}

/**
 * Gets the total amount of liquidity in the vesting schedule
 * @param vestingData The vesting account data
 * @returns The total locked liquidity amount
 */
export function getTotalLockedLiquidity(vestingData: VestingState): bigint {
  return (
    vestingData.innerVesting.cliffUnlockLiquidity +
    vestingData.innerVesting.liquidityPerPeriod *
      BigInt(vestingData.innerVesting.numberOfPeriod)
  );
}

/**
 * Calculates the available liquidity to withdraw based on vesting schedule
 * @param vestingData The vesting account data, or the position data for its inner vesting
 * @param currentPoint Current timestamp or slot
 * @returns The amount of liquidity available to withdraw
 */
export function getAvailableVestingLiquidity(
  vestingData: Pick<VestingState, "innerVesting">,
  currentPoint: bigint,
): bigint {
  const {
    cliffPoint,
    periodFrequency,
    cliffUnlockLiquidity,
    liquidityPerPeriod,
    numberOfPeriod,
    totalReleasedLiquidity,
  } = vestingData.innerVesting;

  if (currentPoint < cliffPoint) {
    return 0n;
  }

  if (periodFrequency === 0n || liquidityPerPeriod === 0n) {
    return cliffUnlockLiquidity - totalReleasedLiquidity;
  }

  let passedPeriod = (currentPoint - cliffPoint) / periodFrequency;

  passedPeriod =
    passedPeriod < BigInt(numberOfPeriod)
      ? passedPeriod
      : BigInt(numberOfPeriod);

  // total unlocked liquidity: cliff + (periods * per_period)
  const unlockedLiquidity =
    cliffUnlockLiquidity + passedPeriod * liquidityPerPeriod;
  const availableReleasingLiquidity =
    unlockedLiquidity - totalReleasedLiquidity;

  return availableReleasingLiquidity;
}
