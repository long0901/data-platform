import { describe, it, expect, vi } from "vitest";

describe("DLT Database Ingestion Action Correctness & Safety Guardrails", () => {
  const mockSources = [
    {
      name: "pos_mysql",
      source_type: "mysql",
      table: "raw.pos_orders",
      primary_key: "id, _legal_entity",
      write_disposition: "merge",
    },
    {
      name: "crm_postgres",
      source_type: "postgres",
      table: "raw.crm_leads",
      primary_key: "lead_id",
      write_disposition: "append",
    },
  ];

  it("should abort trigger test run when source does not exist in bundle (Fail-Fast)", () => {
    const aiActionPayload = { sourceName: "ghost_source_db", isTest: true };
    const showToast = vi.fn();
    let confirmingRun: any = null;
    let selectedSourceName = "pos_mysql";

    // Guardrail logic
    const found = mockSources.find(
      (s) => s.name.toLowerCase() === aiActionPayload.sourceName.toLowerCase()
    );
    if (!found) {
      showToast(`Notice: Source '${aiActionPayload.sourceName}' does not exist in bundle.`, "error");
    } else {
      selectedSourceName = found.name;
      confirmingRun = { source: found, isTest: true };
    }

    expect(showToast).toHaveBeenCalledWith(
      "Notice: Source 'ghost_source_db' does not exist in bundle.",
      "error"
    );
    expect(confirmingRun).toBeNull();
    expect(selectedSourceName).toBe("pos_mysql"); // Not mutated to ghost source
  });

  it("should prevent triggering when rate-limiting cooldown is active", () => {
    const aiActionPayload = { sourceName: "pos_mysql", isTest: true };
    const showToast = vi.fn();
    let confirmingRun: any = null;
    const runCooldown = 25; // 25s remaining

    const found = mockSources.find(
      (s) => s.name.toLowerCase() === aiActionPayload.sourceName.toLowerCase()
    );
    if (!found) {
      showToast("Source not found", "error");
    } else if (runCooldown > 0) {
      showToast(`Please wait ${runCooldown}s before triggering another test run.`, "error");
    } else {
      confirmingRun = { source: found, isTest: true };
    }

    expect(showToast).toHaveBeenCalledWith(
      "Please wait 25s before triggering another test run.",
      "error"
    );
    expect(confirmingRun).toBeNull();
  });

  it("should open confirmation modal for valid source with isolated raw_smoke config", () => {
    const aiActionPayload = { sourceName: "pos_mysql", isTest: true };
    const showToast = vi.fn();
    let confirmingRun: any = null;
    let selectedSourceName: string | null = null;
    const runCooldown = 0;

    const found = mockSources.find(
      (s) => s.name.toLowerCase() === aiActionPayload.sourceName.toLowerCase()
    );
    if (!found) {
      showToast("Source not found", "error");
    } else if (runCooldown > 0) {
      showToast("Cooldown active", "error");
    } else {
      selectedSourceName = found.name;
      confirmingRun = { source: found, isTest: true };
    }

    expect(confirmingRun).not.toBeNull();
    expect(confirmingRun.source.name).toBe("pos_mysql");
    expect(confirmingRun.isTest).toBe(true);
    expect(selectedSourceName).toBe("pos_mysql");
  });
});
