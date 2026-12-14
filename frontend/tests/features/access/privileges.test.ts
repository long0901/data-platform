import { describe, expect, it } from "vitest";
import { getPermissionCellState } from "@/features/access/model/accessFormatters";

describe("privilege matrix presentation", () => {
  it("treats an empty permission list as no access", () => {
    expect(getPermissionCellState([])).toBe("none");
  });

  it("does not classify write access as a violation without a server finding", () => {
    expect(getPermissionCellState(["USAGE", "INSERT"])).toBe("granted");
  });
});
