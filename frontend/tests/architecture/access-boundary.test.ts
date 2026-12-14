import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pageSource = readFileSync("src/app/postgres/access/page.tsx", "utf8");

describe("access feature boundary", () => {
  it("keeps the route composed from feature-owned components", () => {
    expect(pageSource).toContain("@/features/access/components/AccessState");
    expect(pageSource).toContain("@/features/access/components/ActiveSessionsDialog");
    expect(pageSource).toContain("@/features/access/components/CreateUserUnifiedModal");
    expect(pageSource).not.toContain("@/components/postgres/access");
    expect(pageSource).not.toContain("@/features/access/components/IdentitiesPanel");
  });

  it("ensures legacy components/postgres/access directory has been eliminated", () => {
    expect(existsSync("src/components/postgres/access")).toBe(false);
  });
});
