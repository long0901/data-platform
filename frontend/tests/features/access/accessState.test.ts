import { describe, expect, it } from "vitest";
import {
  getAccessPosture,
  formatAccessCheckedAt,
  getAccessErrorMessage,
} from "@/features/access/model/accessFormatters";

describe("access posture state", () => {
  it.each([
    [{ critical_findings: 1, warning_findings: 0 }, "critical"],
    [{ critical_findings: 0, warning_findings: 2 }, "warning"],
    [{ critical_findings: 0, warning_findings: 0 }, "healthy"],
  ])("prioritizes findings for %j", (counts, expected) => {
    expect(getAccessPosture(counts)).toBe(expected);
  });

  it("formats a server timestamp for the UI", () => {
    expect(formatAccessCheckedAt("2026-09-08T10:00:00Z")).toContain("2026");
  });

  it("does not turn unavailable contract into a healthy message", () => {
    expect(getAccessErrorMessage(new Error("server unavailable"))).toBe("server unavailable");
    expect(getAccessErrorMessage(undefined)).toBe("Unable to verify database access posture.");
  });

  it("marks an overview with no evaluated checks as limited", () => {
    expect(getAccessPosture({ critical_findings: 0, warning_findings: 0 }, [])).toBe("limited");
  });
});
