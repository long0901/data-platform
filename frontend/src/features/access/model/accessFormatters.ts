import type { AccessOverviewCounts } from "@/features/access/model/accessTypes";

export type AccessPosture = "healthy" | "warning" | "critical" | "limited";

export type PermissionCellState = "none" | "granted";

export function getPermissionCellState(permissions: string[]): PermissionCellState {
  return permissions.length > 0 ? "granted" : "none";
}

export function getRlsRevokeConfirmation(username: string, entityCode: string, accessRole: string): string {
  return `${username}:${entityCode}:${accessRole}`;
}

export function getAccessPosture(
  counts: Pick<AccessOverviewCounts, "critical_findings" | "warning_findings">,
  evaluatedChecks?: string[],
): AccessPosture {
  if (counts.critical_findings > 0) return "critical";
  if (counts.warning_findings > 0) return "warning";
  if (evaluatedChecks && evaluatedChecks.length === 0) return "limited";
  return "healthy";
}

export function formatAccessCheckedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function getAccessErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Unable to verify database access posture.";
}
