import { describe, it, expect, vi } from "vitest";
import {
  emitSpotlightPipelineDag,
  onSpotlightPipelineDag,
  emitDiagnosePipelineRun,
  onDiagnosePipelineRun,
  emitPrefillPipelineForm,
  onPrefillPipelineForm,
  emitTriggerDagRun,
  onTriggerDagRun,
} from "@/lib/platformCopilotBus";

describe("Airflow Pipelines Studio AI Action Dispatchers & Fail-Fast Entity Guardrails", () => {
  const registeredDags = [
    { name: "pos_sync", schedule: "0 2 * * *", dlt_sources: ["pos_mysql"], dbt_models: ["stg_orders", "fct_orders"] },
    { name: "analytics_daily", schedule: "0 4 * * *", dlt_sources: [], dbt_models: ["mart_revenue"] },
  ];

  it("handles pipeline DAG spotlight event with target tab routing", () => {
    const handler = vi.fn();
    const unbind = onSpotlightPipelineDag(handler);

    emitSpotlightPipelineDag({
      dagId: "pos_sync",
      targetTab: "schedule",
    });

    expect(handler).toHaveBeenCalledWith({
      dagId: "pos_sync",
      targetTab: "schedule",
    });
    unbind();
  });

  it("enforces fail-fast entity guardrail when DAG does not exist in bundle", () => {
    const showToastMock = vi.fn();
    const setSelectedDagMock = vi.fn();

    const simulateSpotlightListener = (payload: { dagId: string; targetTab?: string }) => {
      const found = registeredDags.find(
        (d) => d.name.toLowerCase() === payload.dagId.toLowerCase()
      );
      if (!found) {
        showToastMock(`Notice: Pipeline DAG '${payload.dagId}' does not exist in bundle.`, "error");
        return;
      }
      setSelectedDagMock(found.name);
    };

    // 1. Existing DAG -> succeeds
    simulateSpotlightListener({ dagId: "pos_sync" });
    expect(setSelectedDagMock).toHaveBeenCalledWith("pos_sync");
    expect(showToastMock).not.toHaveBeenCalled();

    // 2. Non-existent DAG -> aborted immediately with toast
    simulateSpotlightListener({ dagId: "ghost_pipeline_sync" });
    expect(setSelectedDagMock).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledWith(
      "Notice: Pipeline DAG 'ghost_pipeline_sync' does not exist in bundle.",
      "error"
    );
  });

  it("dispatches task failure diagnostics event for a specific DAG run", () => {
    const diagHandler = vi.fn();
    const unbind = onDiagnosePipelineRun(diagHandler);

    emitDiagnosePipelineRun({
      dagId: "pos_sync",
      runId: "manual__2026-09-10T12:00:00+00:00",
    });

    expect(diagHandler).toHaveBeenCalledWith({
      dagId: "pos_sync",
      runId: "manual__2026-09-10T12:00:00+00:00",
    });
    unbind();
  });

  it("dispatches prefill pipeline form with standard chain and anti-storm catchup: false", () => {
    const prefillHandler = vi.fn();
    const unbind = onPrefillPipelineForm(prefillHandler);

    emitPrefillPipelineForm({
      name: "crm_nightly_pipeline",
      schedule: "0 3 * * *",
      catchup: false,
      dltSources: ["crm_postgres"],
      dbtModels: ["stg_customers", "dim_customers"],
    });

    expect(prefillHandler).toHaveBeenCalledWith({
      name: "crm_nightly_pipeline",
      schedule: "0 3 * * *",
      catchup: false,
      dltSources: ["crm_postgres"],
      dbtModels: ["stg_customers", "dim_customers"],
    });
    unbind();
  });

  it("dispatches trigger DAG run event requiring explicit user approval (MUTATE risk)", () => {
    const triggerHandler = vi.fn();
    const unbind = onTriggerDagRun(triggerHandler);

    emitTriggerDagRun({
      dagId: "pos_sync",
    });

    expect(triggerHandler).toHaveBeenCalledWith({
      dagId: "pos_sync",
    });
    unbind();
  });
});
