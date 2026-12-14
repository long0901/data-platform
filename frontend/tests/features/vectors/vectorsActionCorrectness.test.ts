import { describe, it, expect, vi } from "vitest";
import {
  emitSpotlightVectorTarget,
  onSpotlightVectorTarget,
  emitExecuteVectorSearch,
  onExecuteVectorSearch,
  emitAuditVectorHnsw,
  onAuditVectorHnsw,
  emitPrefillVectorProfile,
  onPrefillVectorProfile,
} from "@/lib/platformCopilotBus";

describe("pgvector Knowledge & Embeddings AI Action Dispatchers & Fail-Fast Entity Guardrails", () => {
  const registeredVectorRelations = [
    {
      relation_schema: "ai",
      relation_name: "schema_metadata_embeddings",
      embedding_column: "embedding",
      dimensions: 1536,
      id_column: "id",
    },
    {
      relation_schema: "dwh",
      relation_name: "product_embeddings",
      embedding_column: "vector_data",
      dimensions: 768,
      id_column: "product_id",
    },
  ];

  const relationKey = (r: { relation_schema: string; relation_name: string; embedding_column: string }) =>
    `${r.relation_schema}.${r.relation_name}.${r.embedding_column}`;

  const findMatchingRelation = (target: string) => {
    if (!target) return undefined;
    const t = target.trim().toLowerCase();
    return registeredVectorRelations.find((r) => {
      const fullKey = relationKey(r).toLowerCase();
      const schemaRel = `${r.relation_schema}.${r.relation_name}`.toLowerCase();
      const relOnly = r.relation_name.toLowerCase();
      return (
        fullKey === t ||
        schemaRel === t ||
        relOnly === t ||
        t.endsWith(`.${relOnly}`) ||
        t.startsWith(`${relOnly}.`)
      );
    });
  };

  it("handles vector target spotlight event with tab selection", () => {
    const handler = vi.fn();
    const unbind = onSpotlightVectorTarget(handler);

    emitSpotlightVectorTarget({
      target: "ai.schema_metadata_embeddings",
      targetTab: "schema",
    });

    expect(handler).toHaveBeenCalledWith({
      target: "ai.schema_metadata_embeddings",
      targetTab: "schema",
    });
    unbind();
  });

  it("enforces fail-fast entity guardrail when vector target does not exist in catalog", () => {
    const showToastMock = vi.fn();
    const setSelectedTargetMock = vi.fn();
    const setActiveTabMock = vi.fn();

    const simulateSpotlightListener = (payload: { target: string; targetTab?: string }) => {
      const foundRel = findMatchingRelation(payload.target);
      if (!foundRel) {
        showToastMock(`Notice: Vector relation '${payload.target}' not found.`, "error");
        return;
      }

      setSelectedTargetMock(relationKey(foundRel));
      if (payload.targetTab) {
        setActiveTabMock(payload.targetTab);
      }
    };

    // 1. Existing Vector Relation -> succeeds
    simulateSpotlightListener({ target: "ai.schema_metadata_embeddings", targetTab: "schema" });
    expect(setSelectedTargetMock).toHaveBeenCalledWith("ai.schema_metadata_embeddings.embedding");
    expect(setActiveTabMock).toHaveBeenCalledWith("schema");
    expect(showToastMock).not.toHaveBeenCalled();

    // 2. Non-existent Vector Relation -> aborted immediately with toast
    simulateSpotlightListener({ target: "unknown_vector_store" });
    expect(setSelectedTargetMock).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledWith(
      "Notice: Vector relation 'unknown_vector_store' not found.",
      "error"
    );
  });

  it("handles semantic vector similarity search execution with distance metric and topK limit", () => {
    const searchHandler = vi.fn();
    const unbind = onExecuteVectorSearch(searchHandler);

    emitExecuteVectorSearch({
      target: "ai.schema_metadata_embeddings",
      query: "calculate monthly recurring revenue",
      metric: "cosine",
      topK: 10,
    });

    expect(searchHandler).toHaveBeenCalledWith({
      target: "ai.schema_metadata_embeddings",
      query: "calculate monthly recurring revenue",
      metric: "cosine",
      topK: 10,
    });
    unbind();
  });

  it("enforces fail-fast guardrail on semantic search if target is invalid", () => {
    const showToastMock = vi.fn();
    const executeSearchMock = vi.fn();

    const simulateSearchListener = (payload: { target: string; query: string }) => {
      const foundRel = findMatchingRelation(payload.target);
      if (!foundRel) {
        showToastMock(`Notice: Vector relation '${payload.target}' not found.`, "error");
        return;
      }
      executeSearchMock(foundRel, payload.query);
    };

    // Valid target
    simulateSearchListener({ target: "dwh.product_embeddings", query: "leather boots" });
    expect(executeSearchMock).toHaveBeenCalledWith(registeredVectorRelations[1], "leather boots");
    expect(showToastMock).not.toHaveBeenCalled();

    // Invalid target
    simulateSearchListener({ target: "non_existent_table", query: "leather boots" });
    expect(executeSearchMock).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledWith(
      "Notice: Vector relation 'non_existent_table' not found.",
      "error"
    );
  });

  it("handles HNSW acceleration index audit request", () => {
    const auditHandler = vi.fn();
    const unbind = onAuditVectorHnsw(auditHandler);

    emitAuditVectorHnsw({
      target: "ai.schema_metadata_embeddings",
    });

    expect(auditHandler).toHaveBeenCalledWith({
      target: "ai.schema_metadata_embeddings",
    });
    unbind();
  });

  it("handles vector search profile scaffolding proposal", () => {
    const prefillHandler = vi.fn();
    const unbind = onPrefillVectorProfile(prefillHandler);

    emitPrefillVectorProfile({
      targetTable: "dwh.products",
      dimensions: 1536,
      model: "text-embedding-3-small",
      textColumns: ["name", "description", "category"],
    });

    expect(prefillHandler).toHaveBeenCalledWith({
      targetTable: "dwh.products",
      dimensions: 1536,
      model: "text-embedding-3-small",
      textColumns: ["name", "description", "category"],
    });
    unbind();
  });
});
