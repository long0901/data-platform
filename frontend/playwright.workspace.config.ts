import { defineConfig, devices } from "@playwright/test";

const workspaceBaseUrl = process.env.WORKSPACE_E2E_WEB_URL ?? "http://127.0.0.1:3110";
const outputDir = process.env.WORKSPACE_E2E_ARTIFACT_DIR ?? "../artifacts/e2e/workspace/manual";

export default defineConfig({
  testDir: "./e2e",
  outputDir,
  timeout: 60_000,
  // The suite intentionally mutates one isolated workspace across a serial
  // journey. Retrying a single test would reuse that state and change its
  // expected plan from INSERT to NO-CHANGE.
  retries: 0,
  fullyParallel: false,
  use: {
    baseURL: workspaceBaseUrl,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
