import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

const srcRoot = path.resolve(import.meta.dirname, "../../src");
const forbiddenUrl = /(?:localhost:(?:3020|3030|8080)|127\.0\.0\.1:8080)/;

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(absolutePath));
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(absolutePath);
  }
  return files;
}

describe("service URL configuration", () => {
  it("keeps external service links out of application components", async () => {
    const violations: string[] = [];
    for (const file of await sourceFiles(srcRoot)) {
      if (file.endsWith("/shared/config/runtime.ts")) continue;
      const source = await readFile(file, "utf8");
      if (forbiddenUrl.test(source)) violations.push(path.relative(srcRoot, file));
    }
    expect(violations).toEqual([]);
  });
});
