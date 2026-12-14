import { describe, expect, it } from "vitest";
import { getRlsRevokeConfirmation } from "@/features/access/model/accessFormatters";

describe("entity scope destructive actions", () => {
  it("identifies the full grant tuple for revoke confirmation", () => {
    expect(getRlsRevokeConfirmation("analyst_user", "VN01", "viewer")).toBe(
      "analyst_user:VN01:viewer",
    );
  });
});
