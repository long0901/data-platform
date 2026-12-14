import { describe, expect, it } from "vitest";
import {
  accessKeys,
  normalizeAccessOverview,
} from "@/features/access/api/accessKeys";

describe("access query keys and overview contract", () => {
  it("keeps access keys scoped and stable", () => {
    expect(accessKeys.all).toEqual(["access"]);
    expect(accessKeys.overview()).toEqual(["access", "overview"]);
    expect(accessKeys.identities()).toEqual(["access", "identities"]);
    expect(accessKeys.privileges()).toEqual(["access", "privileges"]);
    expect(accessKeys.entityScope()).toEqual(["access", "entity-scope"]);
    expect(accessKeys.sessions()).toEqual(["access", "sessions"]);
  });

  it("normalizes a valid server overview without inventing policy state", () => {
    const overview = normalizeAccessOverview({
      generated_at: "2026-09-08T10:00:00Z",
      counts: {
        roles: 4,
        active_roles: 2,
        custom_roles: 1,
        system_roles: 3,
        live_sessions: 2,
        expiring_credentials: 1,
        critical_findings: 0,
        warning_findings: 1,
      },
      findings: [
        {
          id: "credential-expiry",
          severity: "warning",
          principal: "analyst_user",
          title: "Credential expires soon",
          detail: "Rotate this credential before the expiry date.",
          rule_id: "credential-expiry-window",
        },
      ],
      evaluated_checks: ["credential_expiry"],
    });

    expect(overview.counts.warning_findings).toBe(1);
    expect(overview.findings[0]?.severity).toBe("warning");
    expect(overview.evaluated_checks).toEqual(["credential_expiry"]);
  });

  it("rejects an overview without an evaluated-check contract", () => {
    expect(() => normalizeAccessOverview({
      generated_at: "2026-09-08T10:00:00Z",
      counts: {
        roles: 0,
        active_roles: 0,
        custom_roles: 0,
        system_roles: 0,
        live_sessions: 0,
        expiring_credentials: 0,
        critical_findings: 0,
        warning_findings: 0,
      },
      findings: [],
    })).toThrow("Invalid access overview response");
  });

  it("rejects malformed overview data instead of defaulting to healthy", () => {
    expect(() => normalizeAccessOverview({ counts: {}, findings: [] })).toThrow(
      "Invalid access overview response",
    );
  });
});
