import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

const frontendRoot = path.resolve(import.meta.dirname, "../..");
const genericRoots = ["src/shared/ui", "src/components/ui"];
const forbiddenImport = /from\s+["'](?:@\/components\/|\.\.\/)(?:postgres|dlt|dbt|vectors)(?:\/|["'])/;

async function listSourceFiles(relativeDir: string): Promise<string[]> {
  const absoluteDir = path.join(frontendRoot, relativeDir);
  const entries = await readdir(absoluteDir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const relativePath = path.join(relativeDir, entry.name);
    if (entry.isDirectory()) files.push(...await listSourceFiles(relativePath));
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(relativePath);
  }
  return files;
}

describe("frontend import boundaries", () => {
  it("keeps generic UI independent from domain components", async () => {
    const violations: string[] = [];
    for (const relativePath of (await Promise.all(genericRoots.map(listSourceFiles))).flat()) {
      const source = await readFile(path.join(frontendRoot, relativePath), "utf8");
      if (forbiddenImport.test(source)) violations.push(relativePath);
    }
    expect(violations).toEqual([]);
  });

  it("keeps Workspace page dependencies feature-owned", async () => {
    const source = await readFile(path.join(frontendRoot, "src/app/workspace/page.tsx"), "utf8");
    expect(source).toContain("@/features/workspace/api/workspaceApi");
    expect(source).toContain("@/features/workspace/hooks/useWorkspaceNavigation");
    expect(source).not.toContain("apiGetWorkspaceFile");
    expect(source).not.toContain("apiGetWorkspaceTree");
  });
});
