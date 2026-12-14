import { describe, expect, it } from "vitest";
import {
  buildWorkspaceSearch,
  parseWorkspaceSearch,
  requiresDiscardConfirmation,
} from "@/features/workspace/model/workspaceNavigation";

describe("workspace navigation model", () => {
  it("falls back safely for an unknown tab and keeps the selected file", () => {
    expect(parseWorkspaceSearch(new URLSearchParams("tab=invalid&file=models/orders.yaml")))
      .toEqual({ tab: "overview", file: "models/orders.yaml" });
  });

  it("builds a stable URL with tab and optional file", () => {
    expect(buildWorkspaceSearch({ tab: "history", file: null })).toBe("?tab=history");
    expect(buildWorkspaceSearch({ tab: "overview", file: "models/orders.yaml" }))
      .toBe("?tab=overview&file=models%2Forders.yaml");
  });

  it("requires confirmation when leaving a dirty editor", () => {
    expect(requiresDiscardConfirmation("new", "original", "models/customers.yaml")).toBe(true);
    expect(requiresDiscardConfirmation("same", "same", "models/orders.yaml")).toBe(false);
  });
});
