import type {
  AccessFindingSeverity,
  AccessOverview,
  AccessOverviewCounts,
  AccessPolicyFinding,
} from "@/features/access/model/accessTypes";

export const accessKeys = {
  all: ["access"] as const,
  overview: () => ["access", "overview"] as const,
  identities: () => ["access", "identities"] as const,
  privileges: () => ["access", "privileges"] as const,
  entityScope: () => ["access", "entity-scope"] as const,
  sessions: () => ["access", "sessions"] as const,
};

const severities = new Set<AccessFindingSeverity>(["critical", "warning", "info"]);
const countFields: Array<keyof AccessOverviewCounts> = [
  "roles",
  "active_roles",
  "custom_roles",
  "system_roles",
  "live_sessions",
  "expiring_credentials",
  "critical_findings",
  "warning_findings",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isFinding(value: unknown): value is AccessPolicyFinding {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    severities.has(value.severity as AccessFindingSeverity) &&
    typeof value.principal === "string" &&
    typeof value.title === "string" &&
    typeof value.detail === "string" &&
    typeof value.rule_id === "string"
  );
}

export function normalizeAccessOverview(value: unknown): AccessOverview {
  if (!isRecord(value) || typeof value.generated_at !== "string" || !isRecord(value.counts)) {
    throw new Error("Invalid access overview response");
  }

  const counts = value.counts;
  if (!countFields.every((field) => isNonNegativeInteger(counts[field]))) {
    throw new Error("Invalid access overview response");
  }

  if (!Array.isArray(value.findings) || !value.findings.every(isFinding)) {
    throw new Error("Invalid access overview response");
  }

  if (!Array.isArray(value.evaluated_checks) || !value.evaluated_checks.every((item) => typeof item === "string")) {
    throw new Error("Invalid access overview response");
  }

  return {
    generated_at: value.generated_at,
    counts: {
      roles: counts.roles as number,
      active_roles: counts.active_roles as number,
      custom_roles: counts.custom_roles as number,
      system_roles: counts.system_roles as number,
      live_sessions: counts.live_sessions as number,
      expiring_credentials: counts.expiring_credentials as number,
      critical_findings: counts.critical_findings as number,
      warning_findings: counts.warning_findings as number,
    },
    findings: value.findings,
    evaluated_checks: value.evaluated_checks,
  };
}
