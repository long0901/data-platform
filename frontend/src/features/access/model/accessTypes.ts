export type AccessFindingSeverity = "critical" | "warning" | "info";

export interface AccessPolicyFinding {
  id: string;
  severity: AccessFindingSeverity;
  principal: string;
  scope?: { schema?: string; entity_code?: string };
  title: string;
  detail: string;
  rule_id: string;
}

export interface AccessOverviewCounts {
  roles: number;
  active_roles: number;
  custom_roles: number;
  system_roles: number;
  live_sessions: number;
  expiring_credentials: number;
  critical_findings: number;
  warning_findings: number;
}

export interface AccessOverview {
  generated_at: string;
  counts: AccessOverviewCounts;
  findings: AccessPolicyFinding[];
  evaluated_checks: string[];
}

export class AccessContractUnavailableError extends Error {
  readonly code = "ACCESS_OVERVIEW_UNAVAILABLE";

  constructor() {
    super("Access posture is unavailable because the server contract is not deployed.");
    this.name = "AccessContractUnavailableError";
  }
}
