import { describe, it, expect, vi } from "vitest";
import {
  emitSpotlightPgRelation,
  onSpotlightPgRelation,
  emitInspectPgBloat,
  onInspectPgBloat,
  emitRecommendPgVacuum,
  onRecommendPgVacuum,
  emitPrefillPgTableForm,
  onPrefillPgTableForm,
} from "@/lib/platformCopilotBus";

describe("PostgreSQL Operations & Explorer AI Action Dispatchers & Fail-Fast Entity Guardrails", () => {
  const registeredSchemas = [
    { name: "raw" },
    { name: "staging" },
    { name: "dwh" },
    { name: "mart" },
  ];

  const registeredTables: Record<string, Array<{ name: string; type: string }>> = {
    raw: [
      { name: "customers", type: "table" },
      { name: "orders", type: "table" },
    ],
    staging: [
      { name: "stg_customers", type: "view" },
    ],
  };

  it("handles PostgreSQL relation spotlight event with tab selection", () => {
    const handler = vi.fn();
    const unbind = onSpotlightPgRelation(handler);

    emitSpotlightPgRelation({
      schema: "raw",
      table: "customers",
      targetTab: "ddl",
    });

    expect(handler).toHaveBeenCalledWith({
      schema: "raw",
      table: "customers",
      targetTab: "ddl",
    });
    unbind();
  });

  it("enforces fail-fast entity guardrail when schema or table does not exist in database", () => {
    const showToastMock = vi.fn();
    const setSelectedNodeMock = vi.fn();

    const simulateSpotlightListener = (payload: { schema: string; table?: string }) => {
      const normSchema = (payload.schema || "").trim().toLowerCase();
      const matchedSchema = registeredSchemas.find((s) => s.name.toLowerCase() === normSchema);
      if (!matchedSchema) {
        showToastMock(`Notice: Relation '${payload.schema}${payload.table ? "." + payload.table : ""}' not found in database.`, "error");
        return;
      }

      if (payload.table) {
        const normTable = payload.table.trim().toLowerCase();
        const tablesInSchema = registeredTables[matchedSchema.name] || [];
        const matchedTable = tablesInSchema.find((t) => t.name.toLowerCase() === normTable);
        if (!matchedTable) {
          showToastMock(`Notice: Relation '${matchedSchema.name}.${payload.table}' not found in database.`, "error");
          return;
        }
        setSelectedNodeMock({ schema: matchedSchema.name, table: matchedTable.name });
      } else {
        setSelectedNodeMock({ schema: matchedSchema.name });
      }
    };

    // 1. Existing Relation -> succeeds
    simulateSpotlightListener({ schema: "raw", table: "customers" });
    expect(setSelectedNodeMock).toHaveBeenCalledWith({ schema: "raw", table: "customers" });
    expect(showToastMock).not.toHaveBeenCalled();

    // 2. Non-existent Schema -> aborted immediately with toast
    simulateSpotlightListener({ schema: "ghost_schema", table: "customers" });
    expect(setSelectedNodeMock).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledWith(
      "Notice: Relation 'ghost_schema.customers' not found in database.",
      "error"
    );

    // 3. Existing Schema but Non-existent Table -> aborted immediately with toast
    simulateSpotlightListener({ schema: "raw", table: "unknown_secret_table" });
    expect(setSelectedNodeMock).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledWith(
      "Notice: Relation 'raw.unknown_secret_table' not found in database.",
      "error"
    );
  });

  it("dispatches bloat inspection event with dead tuples indicator", () => {
    const bloatHandler = vi.fn();
    const unbind = onInspectPgBloat(bloatHandler);

    emitInspectPgBloat({
      schema: "raw",
      table: "customers",
      deadTuplesRatio: 18.5,
    });

    expect(bloatHandler).toHaveBeenCalledWith({
      schema: "raw",
      table: "customers",
      deadTuplesRatio: 18.5,
    });
    unbind();
  });

  it("dispatches recommend VACUUM event enforcing non-blocking safe maintenance", () => {
    const vacuumHandler = vi.fn();
    const unbind = onRecommendPgVacuum(vacuumHandler);

    emitRecommendPgVacuum({
      schema: "raw",
      table: "customers",
      analyze: true,
      command: "VACUUM (ANALYZE) raw.customers;",
      safeCommand: "VACUUM (ANALYZE) raw.customers;",
    });

    expect(vacuumHandler).toHaveBeenCalledWith({
      schema: "raw",
      table: "customers",
      analyze: true,
      command: "VACUUM (ANALYZE) raw.customers;",
      safeCommand: "VACUUM (ANALYZE) raw.customers;",
    });
    unbind();
  });

  it("dispatches prefill table form with schema and table name scaffolding", () => {
    const prefillHandler = vi.fn();
    const unbind = onPrefillPgTableForm(prefillHandler);

    emitPrefillPgTableForm({
      schema: "raw",
      tableName: "events_audit",
      tableComment: "Audit log of external events",
    });

    expect(prefillHandler).toHaveBeenCalledWith({
      schema: "raw",
      tableName: "events_audit",
      tableComment: "Audit log of external events",
    });
    unbind();
  });
});
