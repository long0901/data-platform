import { describe, it, expect, vi } from "vitest";
import {
  emitPlatformAction,
  onPlatformAction,
  emitSpotlightRole,
  onSpotlightRole,
  emitAIRlsPrefill,
  onAIRlsPrefill,
  emitSpotlightWorkspaceFile,
  onSpotlightWorkspaceFile,
  emitSpotlightSource,
  onSpotlightSource,
  emitPrefillSourceForm,
  onPrefillSourceForm,
  emitTriggerSourceTest,
  onTriggerSourceTest,
  emitSpotlightLandingFile,
  onSpotlightLandingFile,
  emitInspectFileProfile,
  onInspectFileProfile,
  emitPrefillFileSource,
  onPrefillFileSource,
  emitSpotlightModel,
  onSpotlightModel,
  emitPreviewModel,
  onPreviewModel,
  emitPrefillDbtModel,
  onPrefillDbtModel,
  emitSpotlightPgRelation,
  onSpotlightPgRelation,
  emitInspectPgBloat,
  onInspectPgBloat,
  emitRecommendPgVacuum,
  onRecommendPgVacuum,
  emitPrefillPgTableForm,
  onPrefillPgTableForm,
  emitSpotlightVectorTarget,
  onSpotlightVectorTarget,
  emitExecuteVectorSearch,
  onExecuteVectorSearch,
  emitAuditVectorHnsw,
  onAuditVectorHnsw,
  emitPrefillVectorProfile,
  onPrefillVectorProfile,
} from "@/lib/platformCopilotBus";

describe("Platform Copilot Unified Event Bus", () => {
  it("dispatches and receives typed platform actions", () => {
    const handler = vi.fn();
    const unbind = onPlatformAction("spotlight_role", handler);

    emitPlatformAction({
      type: "spotlight_role",
      payload: { roleName: "bi_user" },
      risk: "view",
    });

    expect(handler).toHaveBeenCalledWith({ roleName: "bi_user" });
    unbind();

    // After unbind, no more events received
    emitPlatformAction({
      type: "spotlight_role",
      payload: { roleName: "dbt_user" },
      risk: "view",
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("supports backward-compatible role spotlight dispatchers", () => {
    const handler = vi.fn();
    const unbind = onSpotlightRole(handler);

    emitSpotlightRole("dlt_user");
    expect(handler).toHaveBeenCalledWith("dlt_user");
    unbind();
  });

  it("supports backward-compatible RLS prefill dispatchers", () => {
    const handler = vi.fn();
    const unbind = onAIRlsPrefill(handler);

    emitAIRlsPrefill({
      username: "lead_analyst",
      entity_code: "CORP_HQ",
      access_role: "analyst",
      notes: "Pre-filled by AI",
    });

    expect(handler).toHaveBeenCalledWith({
      username: "lead_analyst",
      entity_code: "CORP_HQ",
      access_role: "analyst",
      notes: "Pre-filled by AI",
    });
    unbind();
  });

  it("supports backward-compatible workspace file spotlight dispatchers", () => {
    const handler = vi.fn();
    const unbind = onSpotlightWorkspaceFile(handler);

    emitSpotlightWorkspaceFile("pipelines/pos_sync.yaml");
    expect(handler).toHaveBeenCalledWith("pipelines/pos_sync.yaml");
    unbind();
  });

  it("supports DLT database source action dispatchers", () => {
    // 1. Spotlight Source
    const spotlightHandler = vi.fn();
    const unbindSpotlight = onSpotlightSource(spotlightHandler);
    emitSpotlightSource("pos_mysql", "yaml");
    expect(spotlightHandler).toHaveBeenCalledWith({ sourceName: "pos_mysql", targetTab: "yaml" });
    unbindSpotlight();

    // 2. Prefill Source Form
    const prefillHandler = vi.fn();
    const unbindPrefill = onPrefillSourceForm(prefillHandler);
    emitPrefillSourceForm({
      sourceName: "crm_postgres",
      sourceType: "postgres",
      writeDisposition: "merge",
    });
    expect(prefillHandler).toHaveBeenCalledWith({
      sourceName: "crm_postgres",
      sourceType: "postgres",
      writeDisposition: "merge",
    });
    unbindPrefill();

    // 3. Trigger Smoke Test Run
    const triggerHandler = vi.fn();
    const unbindTrigger = onTriggerSourceTest(triggerHandler);
    emitTriggerSourceTest("pos_mysql", true);
    expect(triggerHandler).toHaveBeenCalledWith({ sourceName: "pos_mysql", isTest: true });
    unbindTrigger();
  });

  it("supports DLT landing file action dispatchers", () => {
    // 1. Spotlight Landing File
    const spotlightFileHandler = vi.fn();
    const unbindSpotlight = onSpotlightLandingFile(spotlightFileHandler);
    emitSpotlightLandingFile("orders_2026.csv", "overview");
    expect(spotlightFileHandler).toHaveBeenCalledWith({
      fileName: "orders_2026.csv",
      targetTab: "overview",
    });
    unbindSpotlight();

    // 2. Inspect File Profile
    const inspectHandler = vi.fn();
    const unbindInspect = onInspectFileProfile(inspectHandler);
    emitInspectFileProfile("orders_2026.parquet", "preview");
    expect(inspectHandler).toHaveBeenCalledWith({
      fileName: "orders_2026.parquet",
      targetTab: "preview",
    });
    unbindInspect();

    // 3. Prefill File Source
    const prefillFileHandler = vi.fn();
    const unbindPrefill = onPrefillFileSource(prefillFileHandler);
    emitPrefillFileSource({
      sourceName: "sales_files",
      sourceType: "filesystem",
      fileGlob: "sales/*.csv",
      destTable: "raw.sales_orders",
    });
    expect(prefillFileHandler).toHaveBeenCalledWith({
      sourceName: "sales_files",
      sourceType: "filesystem",
      fileGlob: "sales/*.csv",
      destTable: "raw.sales_orders",
    });
    unbindPrefill();
  });

  it("supports dbt transformation action dispatchers", () => {
    // 1. Spotlight Model
    const spotlightHandler = vi.fn();
    const unbindSpotlight = onSpotlightModel(spotlightHandler);
    emitSpotlightModel({ modelName: "fct_orders", targetTab: "sql" });
    expect(spotlightHandler).toHaveBeenCalledWith({
      modelName: "fct_orders",
      targetTab: "sql",
    });
    unbindSpotlight();

    // 2. Safe Model Preview (5 rows)
    const previewHandler = vi.fn();
    const unbindPreview = onPreviewModel(previewHandler);
    emitPreviewModel({ modelName: "stg_orders", limit: 5 });
    expect(previewHandler).toHaveBeenCalledWith({
      modelName: "stg_orders",
      limit: 5,
    });
    unbindPreview();

    // 3. Prefill dbt Model
    const prefillHandler = vi.fn();
    const unbindPrefill = onPrefillDbtModel(prefillHandler);
    emitPrefillDbtModel({
      name: "mart_revenue",
      layer: "mart",
      materialized: "view",
      uniqueKey: "date",
    });
    expect(prefillHandler).toHaveBeenCalledWith({
      name: "mart_revenue",
      layer: "mart",
      materialized: "view",
      uniqueKey: "date",
    });
    unbindPrefill();
  });

  it("supports Airflow pipeline orchestrator action dispatchers", () => {
    // 1. Spotlight Pipeline DAG
    const spotlightHandler = vi.fn();
    const unbindSpotlight = onPlatformAction("spotlight_pipeline_dag", spotlightHandler);
    emitPlatformAction({
      type: "spotlight_pipeline_dag",
      payload: { dagId: "pos_sync", targetTab: "schedule" },
      risk: "view",
    });
    expect(spotlightHandler).toHaveBeenCalledWith({ dagId: "pos_sync", targetTab: "schedule" });
    unbindSpotlight();

    // 2. Diagnose Pipeline Run
    const diagnoseHandler = vi.fn();
    const unbindDiagnose = onPlatformAction("diagnose_pipeline_run", diagnoseHandler);
    emitPlatformAction({
      type: "diagnose_pipeline_run",
      payload: { dagId: "pos_sync" },
      risk: "view",
    });
    expect(diagnoseHandler).toHaveBeenCalledWith({ dagId: "pos_sync" });
    unbindDiagnose();

    // 3. Prefill Pipeline Form
    const prefillHandler = vi.fn();
    const unbindPrefill = onPlatformAction("prefill_pipeline_form", prefillHandler);
    emitPlatformAction({
      type: "prefill_pipeline_form",
      payload: { name: "hourly_sync", schedule: "@hourly", catchup: false },
      risk: "draft",
    });
    expect(prefillHandler).toHaveBeenCalledWith({ name: "hourly_sync", schedule: "@hourly", catchup: false });
    unbindPrefill();

    // 4. Trigger DAG Run (MUTATE)
    const triggerHandler = vi.fn();
    const unbindTrigger = onPlatformAction("trigger_dag_run", triggerHandler);
    emitPlatformAction({
      type: "trigger_dag_run",
      payload: { dagId: "pos_sync" },
      risk: "mutate",
    });
    expect(triggerHandler).toHaveBeenCalledWith({ dagId: "pos_sync" });
    unbindTrigger();
  });

  it("supports PostgreSQL operations & explorer action dispatchers", () => {
    // 1. Spotlight Relation
    const spotlightHandler = vi.fn();
    const unbindSpotlight = onSpotlightPgRelation(spotlightHandler);
    emitSpotlightPgRelation({ schema: "raw", table: "customers", targetTab: "ddl" });
    expect(spotlightHandler).toHaveBeenCalledWith({ schema: "raw", table: "customers", targetTab: "ddl" });
    unbindSpotlight();

    // 2. Inspect Bloat
    const bloatHandler = vi.fn();
    const unbindBloat = onInspectPgBloat(bloatHandler);
    emitInspectPgBloat({ schema: "raw", table: "customers", deadTuplesRatio: 12.3 });
    expect(bloatHandler).toHaveBeenCalledWith({ schema: "raw", table: "customers", deadTuplesRatio: 12.3 });
    unbindBloat();

    // 3. Recommend Safe VACUUM
    const vacuumHandler = vi.fn();
    const unbindVacuum = onRecommendPgVacuum(vacuumHandler);
    emitRecommendPgVacuum({ schema: "raw", table: "customers", analyze: true, command: "VACUUM (ANALYZE) raw.customers;" });
    expect(vacuumHandler).toHaveBeenCalledWith({ schema: "raw", table: "customers", analyze: true, command: "VACUUM (ANALYZE) raw.customers;" });
    unbindVacuum();

    // 4. Prefill Table Form
    const prefillHandler = vi.fn();
    const unbindPrefill = onPrefillPgTableForm(prefillHandler);
    emitPrefillPgTableForm({ schema: "raw", tableName: "events" });
    expect(prefillHandler).toHaveBeenCalledWith({ schema: "raw", tableName: "events" });
    unbindPrefill();
  });

  it("supports pgvector knowledge & embeddings action dispatchers", () => {
    // 1. Spotlight Vector Target
    const spotlightHandler = vi.fn();
    const unbindSpotlight = onSpotlightVectorTarget(spotlightHandler);
    emitSpotlightVectorTarget({ target: "ai.schema_metadata_embeddings", targetTab: "schema" });
    expect(spotlightHandler).toHaveBeenCalledWith({
      target: "ai.schema_metadata_embeddings",
      targetTab: "schema",
    });
    unbindSpotlight();

    // 2. Execute Vector Search
    const searchHandler = vi.fn();
    const unbindSearch = onExecuteVectorSearch(searchHandler);
    emitExecuteVectorSearch({
      target: "ai.schema_metadata_embeddings",
      query: "revenue metrics",
      metric: "cosine",
      topK: 5,
    });
    expect(searchHandler).toHaveBeenCalledWith({
      target: "ai.schema_metadata_embeddings",
      query: "revenue metrics",
      metric: "cosine",
      topK: 5,
    });
    unbindSearch();

    // 3. Audit Vector HNSW Index
    const hnswHandler = vi.fn();
    const unbindHnsw = onAuditVectorHnsw(hnswHandler);
    emitAuditVectorHnsw({ target: "ai.schema_metadata_embeddings" });
    expect(hnswHandler).toHaveBeenCalledWith({ target: "ai.schema_metadata_embeddings" });
    unbindHnsw();

    // 4. Prefill Vector Profile
    const prefillHandler = vi.fn();
    const unbindPrefill = onPrefillVectorProfile(prefillHandler);
    emitPrefillVectorProfile({
      targetTable: "dwh.products",
      dimensions: 1536,
      model: "text-embedding-3-small",
      textColumns: ["name", "description"],
    });
    expect(prefillHandler).toHaveBeenCalledWith({
      targetTable: "dwh.products",
      dimensions: 1536,
      model: "text-embedding-3-small",
      textColumns: ["name", "description"],
    });
    unbindPrefill();
  });
});

