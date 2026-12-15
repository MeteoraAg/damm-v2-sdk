import { ConfigPermission, PositionDelegatePermission } from "../types";

export function encodeDelegatePermissions(
  permissions: PositionDelegatePermission[],
) {
  return permissions.reduce((acc, p) => acc | (1 << (p as number)), 0);
}

export function isConfigPermissionAllow(
  permission: bigint,
  flag: ConfigPermission,
): boolean {
  return (permission & (1n << BigInt(flag))) !== 0n;
}
