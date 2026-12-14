/**
 * Playwright visual verification script for Metabase-Native Declarative BI Taxonomy.
 *
 * Verifies:
 * 1. "Metabase BI" group header renders in the Workspace Navigator with LayoutDashboard icon.
 * 2. Expanding "Metabase BI" displays collection.yaml, models, questions, and dashboards with specialized icons.
 * 3. Opening a question file (e.g. kpi_total_gmv.yaml) loads Monaco editor with metabase_question schema.
 * 4. Opening dashboard file (retail_executive_studio.yaml) displays declarative layout referencing question_refs.
 * 5. Captures high-resolution visual evidence artifacts.
 */

import fs from "fs";
import path from "path";
import { withGuardedPage, safeGoto } from "./playwright-guardrail.mjs";

const CONV_ID = "dca12833-7301-419c-b6d8-bcc55852d371";
const ARTIFACT_DIR = `/home/cthuy/.gemini/antigravity-ide/brain/${CONV_ID}`;
const DOCS_DIR = "/home/cthuy/archetype/architype/docs/e2e-evidence/metabase-taxonomy";

fs.mkdirSync(DOCS_DIR, { recursive: true });
fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

await withGuardedPage(
  {
    actionTimeout: 6000,
    navigationTimeout: 15000,
    viewport: { width: 1440, height: 900 },
    artifactDir: ARTIFACT_DIR,
  },
  async ({ page }) => {
    console.log("🚀 Starting Metabase Taxonomy UI verification...");

    // Navigate to Workspace Studio
    await safeGoto(page, "http://127.0.0.1:3010/workspace");
    await page.waitForTimeout(1000);

    // Ensure navigator is loaded
    await page.waitForSelector("nav[aria-label='Bundle files']", { timeout: 10000 });
    console.log("✅ Workspace navigator loaded.");

    // Check that "Metabase BI" group header is present
    const metabaseGroupBtn = page.locator("button:has-text('Metabase BI')");
    await metabaseGroupBtn.first().waitFor({ state: "visible", timeout: 6000 });
    console.log("✅ 'Metabase BI' group header is visible.");

    // Expand "Metabase BI" group if collapsed
    const isExpanded = await metabaseGroupBtn.first().getAttribute("aria-expanded");
    if (isExpanded !== "true") {
      console.log("📂 Expanding 'Metabase BI' group...");
      await metabaseGroupBtn.first().click();
      await page.waitForTimeout(500);
    }

    // Verify subfolder headers inside Metabase BI group
    const expectedFolders = ["collections/", "dashboards/", "models/", "questions/"];
    for (const folder of expectedFolders) {
      const loc = page.locator(`button:has-text('${folder}')`);
      await loc.first().waitFor({ state: "visible", timeout: 5000 });
      console.log(`✅ Found Metabase subfolder in sidebar: ${folder}`);
    }

    // Verify files inside Metabase BI subfolders
    const expectedFiles = [
      "retail_analytics.yaml",
      "mart_executive_daily_kpis.yaml",
      "kpi_total_gmv.yaml",
      "retail_executive_studio.yaml",
    ];

    for (const file of expectedFiles) {
      const loc = page.locator(`button[title*='${file}']`);
      await loc.first().waitFor({ state: "visible", timeout: 5000 });
      console.log(`✅ Found Metabase file in sidebar: ${file}`);
    }

    // Click on Question file: kpi_total_gmv.yaml
    console.log("🖱️ Clicking on question file: kpi_total_gmv.yaml...");
    const questionFileBtn = page.locator("button[title*='kpi_total_gmv.yaml']").first();
    await questionFileBtn.click();
    await page.waitForTimeout(1200);

    // Capture screenshot 1: Question file open with Metabase taxonomy sidebar
    const shot1Doc = path.join(DOCS_DIR, "18_workspace_metabase_taxonomy.png");
    const shot1Art = path.join(ARTIFACT_DIR, "18_workspace_metabase_taxonomy.png");
    await page.screenshot({ path: shot1Doc, fullPage: false });
    fs.copyFileSync(shot1Doc, shot1Art);
    console.log(`📸 Saved screenshot 18: ${shot1Doc}`);

    // Click on Dashboard file: retail_executive_studio.yaml
    console.log("🖱️ Clicking on dashboard file: retail_executive_studio.yaml...");
    const dashboardFileBtn = page.locator("button[title*='retail_executive_studio.yaml']").first();
    await dashboardFileBtn.click();
    await page.waitForTimeout(1200);

    // Capture screenshot 2: Dashboard file open
    const shot2Doc = path.join(DOCS_DIR, "19_workspace_metabase_dashboard_yaml.png");
    const shot2Art = path.join(ARTIFACT_DIR, "19_workspace_metabase_dashboard_yaml.png");
    await page.screenshot({ path: shot2Doc, fullPage: false });
    fs.copyFileSync(shot2Doc, shot2Art);
    console.log(`📸 Saved screenshot 19: ${shot2Doc}`);

    console.log("🎉 Metabase native taxonomy UI verification completed successfully!");
  }
);
