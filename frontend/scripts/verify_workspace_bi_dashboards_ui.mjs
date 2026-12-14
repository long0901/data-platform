import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const CONV_ID = "6a6f8f55-8871-4fbf-b886-32ad5cbc7569";
const ARTIFACT_DIR = `/home/cthuy/.gemini/antigravity-ide/brain/${CONV_ID}`;
const DOCS_DIR = "/home/cthuy/archetype/architype/docs/e2e-evidence";

async function run() {
  if (!fs.existsSync(DOCS_DIR)) {
    fs.mkdirSync(DOCS_DIR, { recursive: true });
  }

  const browser = await chromium.launch({
    executablePath: "/home/cthuy/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome",
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();

  console.log("Navigating to http://127.0.0.1:3010/workspace...");
  await page.goto("http://127.0.0.1:3010/workspace", { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);

  // Clear localStorage to test pure first-visit default collapsed state
  await page.evaluate(() => {
    localStorage.removeItem("dp_workspace_tree_expanded_groups");
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(1500);

  // 1. Verify all 7 group headers exist
  console.log("Checking that all 7 group headers are visible...");
  const headers = ["PIPELINES", "INGESTION", "TRANSFORMATION", "SEEDS", "VECTORS", "DASHBOARDS", "CONFIG & OTHERS"];
  for (const h of headers) {
    const loc = page.locator(`button span:has-text('${h}')`);
    await loc.first().waitFor({ state: "visible", timeout: 5000 });
  }

  // 2. Verify all groups are COLLAPSED by default
  console.log("Verifying all groups are COLLAPSED by default...");
  const sampleFiles = ["retail_executive_studio.yaml", "stg_categories.yaml", "retail_ingest_master_daily.yaml"];
  for (const f of sampleFiles) {
    const isVisible = await page.locator(`span:has-text('${f}')`).isVisible();
    if (isVisible) {
      throw new Error(`Expected ${f} to be hidden when collapsed, but it was visible!`);
    }
  }
  console.log("PASS: All group file lists are hidden by default!");

  // Screenshot 11: All groups collapsed
  const sPath11a = path.join(DOCS_DIR, "11_workspace_sidebar_all_collapsed.png");
  const sPath11b = path.join(ARTIFACT_DIR, "11_workspace_sidebar_all_collapsed.png");
  await page.screenshot({ path: sPath11a });
  fs.copyFileSync(sPath11a, sPath11b);
  console.log("Captured 11_workspace_sidebar_all_collapsed.png");

  // 3. Click DASHBOARDS group to expand it
  console.log("Clicking DASHBOARDS group header...");
  await page.locator("button span:has-text('DASHBOARDS')").first().click();
  await page.waitForTimeout(500);

  // Verify retail_executive_studio.yaml is now visible
  const dashFile = page.locator("span:has-text('retail_executive_studio.yaml')");
  await dashFile.first().waitFor({ state: "visible", timeout: 5000 });
  console.log("PASS: DASHBOARDS group expanded and retail_executive_studio.yaml is visible!");

  // Verify other groups remain collapsed
  const stgVisible = await page.locator("span:has-text('stg_categories.yaml')").isVisible();
  if (stgVisible) {
    throw new Error("Expected TRANSFORMATION to remain collapsed, but stg_categories.yaml was visible!");
  }

  // Screenshot 12: DASHBOARDS expanded, others collapsed
  const sPath12a = path.join(DOCS_DIR, "12_workspace_sidebar_dashboard_expanded.png");
  const sPath12b = path.join(ARTIFACT_DIR, "12_workspace_sidebar_dashboard_expanded.png");
  await page.screenshot({ path: sPath12a });
  fs.copyFileSync(sPath12a, sPath12b);
  console.log("Captured 12_workspace_sidebar_dashboard_expanded.png");

  // 4. Test LocalStorage persistence across page reload
  console.log("Reloading page to test LocalStorage persistence...");
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(1500);

  // Verify DASHBOARDS is STILL expanded after reload
  await dashFile.first().waitFor({ state: "visible", timeout: 5000 });
  const stgStillHidden = !(await page.locator("span:has-text('stg_categories.yaml')").isVisible());
  if (!stgStillHidden) {
    throw new Error("Expected TRANSFORMATION to remain collapsed after reload!");
  }
  console.log("PASS: LocalStorage correctly preserved DASHBOARDS expanded state across page reload!");

  // 5. Test Search Auto-Expand
  console.log("Testing search auto-expand with query 'master'...");
  const searchInput = page.locator("input[placeholder*='Search files in bundle']");
  await searchInput.fill("master");
  await page.waitForTimeout(500);

  // PIPELINES should auto-expand to show retail_ingest_master_daily.yaml
  const masterFile = page.locator("span:has-text('retail_ingest_master_daily')");
  await masterFile.first().waitFor({ state: "visible", timeout: 5000 });
  console.log("PASS: Search auto-expanded PIPELINES group to reveal matching file!");

  // Screenshot 13: Search auto-expand
  const sPath13a = path.join(DOCS_DIR, "13_workspace_search_auto_expand.png");
  const sPath13b = path.join(ARTIFACT_DIR, "13_workspace_search_auto_expand.png");
  await page.screenshot({ path: sPath13a });
  fs.copyFileSync(sPath13a, sPath13b);
  console.log("Captured 13_workspace_search_auto_expand.png");

  // Clear search input and verify PIPELINES collapses back
  await searchInput.fill("");
  await page.waitForTimeout(500);
  const masterStillVisible = await masterFile.first().isVisible();
  if (masterStillVisible) {
    throw new Error("Expected PIPELINES to collapse back after clearing search!");
  }
  console.log("PASS: Group collapsed back to persistent state after clearing search!");

  console.log("All Playwright verification tests passed with full visual evidence!");
  await browser.close();
}

run().catch((err) => {
  console.error("Playwright verification error:", err);
  process.exit(1);
});
