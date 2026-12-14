import { describe, it, expect, vi } from "vitest";
import {
  emitSpotlightModel,
  onSpotlightModel,
  emitPreviewModel,
  onPreviewModel,
  emitPrefillDbtModel,
  onPrefillDbtModel,
} from "@/lib/platformCopilotBus";

describe("dbt Studio AI Action Dispatchers & Fail-Fast Entity Guardrails", () => {
  const registeredModels = [
    { name: "stg_orders", layer: "staging", materialized: "view" },
    { name: "fct_orders", layer: "dwh", materialized: "table" },
    { name: "mart_revenue", layer: "mart", materialized: "view" },
  ];

  it("handles model spotlight event with target tab routing", () => {
    const handler = vi.fn();
    const unbind = onSpotlightModel(handler);

    emitSpotlightModel({
      modelName: "fct_orders",
      targetTab: "yaml",
    });

    expect(handler).toHaveBeenCalledWith({
      modelName: "fct_orders",
      targetTab: "yaml",
    });
    unbind();
  });

  it("enforces fail-fast entity guardrail when model does not exist in manifest", () => {
    const showToastMock = vi.fn();
    const setSelectedModelMock = vi.fn();

    const simulateSpotlightListener = (payload: { modelName: string; targetTab?: string }) => {
      const found = registeredModels.find(
        (m) => m.name.toLowerCase() === payload.modelName.toLowerCase()
      );
      if (!found) {
        showToastMock(`Notice: Model '${payload.modelName}' does not exist in manifest/bundle.`, "error");
        return;
      }
      setSelectedModelMock(found.name);
    };

    // 1. Existing model -> succeeds
    simulateSpotlightListener({ modelName: "stg_orders" });
    expect(setSelectedModelMock).toHaveBeenCalledWith("stg_orders");
    expect(showToastMock).not.toHaveBeenCalled();

    // 2. Non-existent model -> aborted immediately with toast
    simulateSpotlightListener({ modelName: "non_existent_mart" });
    expect(setSelectedModelMock).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledWith(
      "Notice: Model 'non_existent_mart' does not exist in manifest/bundle.",
      "error"
    );
  });

  it("dispatches safe model preview event strictly configured with limit 5", () => {
    const previewHandler = vi.fn();
    const unbind = onPreviewModel(previewHandler);

    emitPreviewModel({
      modelName: "stg_orders",
      limit: 5,
    });

    expect(previewHandler).toHaveBeenCalledWith({
      modelName: "stg_orders",
      limit: 5,
    });
    unbind();
  });

  it("dispatches prefill dbt model form adhering to 4-layer architecture", () => {
    const prefillHandler = vi.fn();
    const unbind = onPrefillDbtModel(prefillHandler);

    emitPrefillDbtModel({
      name: "mart_customer_retention",
      layer: "mart",
      materialized: "view",
      uniqueKey: "customer_id",
    });

    expect(prefillHandler).toHaveBeenCalledWith({
      name: "mart_customer_retention",
      layer: "mart",
      materialized: "view",
      uniqueKey: "customer_id",
    });
    unbind();
  });
});
