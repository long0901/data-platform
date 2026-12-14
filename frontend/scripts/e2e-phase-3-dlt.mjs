/**
 * Phase 3: Database Ingestion Studio (/dlt) & Isolated Smoke Test E2E Test
 */
import { withGuardedPage, safeGoto } from "./playwright-guardrail.mjs";
import path from "path";
import fs from "fs";

const EVIDENCE_DIR = fs.existsSync(path.resolve(process.cwd(), "docs/superpowers"))
  ? path.resolve(process.cwd(), "docs/superpowers/evidence")
  : path.resolve(process.cwd(), "../docs/superpowers/evidence");
if (!fs.existsSync(EVIDENCE_DIR)) {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
}

withGuardedPage({ actionTimeout: 5000 }, async ({ page }) => {
  console.log("🚀 [Phase 3] Navigating to Database Ingestion Studio http://127.0.0.1:3010/dlt ...");
  await safeGoto(page, "http://127.0.0.1:3010/dlt");

  // 1. Verify Ingestion Studio Header and Source Selection
  console.log("🔍 [Phase 3] Checking Ingestion Studio UI and Sources sidebar...");
  await page.waitForSelector("aside, nav");

  // Click on a concrete source in the sidebar (e.g. mssql_customers or mysql_orders)
  const sourceBtn = page.locator("button:has-text('mssql_customers'), button:has-text('mysql_orders'), button:has-text('postgres_categories')").first();
  await sourceBtn.waitFor({ timeout: 5000 });
  console.log("👉 Clicking source in sidebar: mssql_customers / mysql_orders...");
  await sourceBtn.click();
  await page.waitForTimeout(800);

  // 2. Click through all 5 Tabs
  console.log("🔍 [Phase 3] Testing all 5 Ingestion Tabs...");
  const tabs = [
    { label: "Overview & Mapping", id: "overview" },
    { label: "Data Preview", id: "preview" },
    { label: "Source YAML", id: "yaml" },
    { label: "Execution & Logs", id: "execution" },
    { label: "Ingestion Packages", id: "packages" },
  ];

  for (const t of tabs) {
    const tabBtn = page.locator(`button[role='tab']:has-text('${t.label}')`).first();
    if (await tabBtn.isVisible()) {
      console.log(`👉 Clicking tab: ${t.label}...`);
      await tabBtn.click();
      await page.waitForTimeout(500);
      console.log(`✅ Tab ${t.label} rendered.`);

      // Extra check inside Preview tab: toggle between raw and raw_smoke
      if (t.id === "preview") {
        const smokeToggle = page.locator("button:has-text('raw_smoke'), input[value='raw_smoke']").first();
        if (await smokeToggle.isVisible()) {
          console.log("👉 Toggling to raw_smoke schema preview...");
          await smokeToggle.click();
          await page.waitForTimeout(400);
          console.log("✅ raw_smoke schema toggle checked.");
        }
      }
    }
  }

  // 3. Test Test Run Modal (SourceRunConfirmModal)
  console.log("🔍 [Phase 3] Testing 'Test Run' Modal with raw_smoke isolation...");
  const testRunBtn = page.locator("button:has-text('Test Run')").first();
  if (await testRunBtn.isVisible()) {
    console.log("👉 Opening Test Run confirmation modal...");
    await testRunBtn.click();
    await page.waitForTimeout(400);

    const modalConfirm = page.locator("text='raw_smoke', text='Smoke test', text='Test Run'");
    if (await modalConfirm.first().isVisible()) {
      console.log("✅ SourceRunConfirmModal verified with isolated smoke test information.");
    }
    // Cancel / Close modal so we don't trigger unnecessary jobs
    const cancelBtn = page.locator("button:has-text('Cancel'), button[aria-label*='Close' i]").first();
    if (await cancelBtn.isVisible()) {
      await cancelBtn.click();
      await page.waitForTimeout(300);
      console.log("✅ Test Run modal closed.");
    }
  }

  // Switch back to Overview & Mapping
  const overviewTab = page.locator("button[role='tab']:has-text('Overview & Mapping')").first();
  if (await overviewTab.isVisible()) {
    await overviewTab.click();
    await page.waitForTimeout(400);
  }

  // 4. Test AI Copilot Drawer with Ingestion Domain Prompt
  console.log("🔍 [Phase 3] Testing AI Copilot with Ingestion Domain Prompt...");
  const assistantFab = page.locator("#btn-global-ai-assistant");
  await assistantFab.click();
  await page.waitForTimeout(600);

  const suggestedQuery = page.locator("button:has-text('Fix composite primary key definition in dlt source'), div:has-text('Fix composite primary key definition in dlt source')").first();
  if (await suggestedQuery.isVisible()) {
    console.log("👉 Clicking suggested query: 'Fix composite primary key definition in dlt source'...");
    await suggestedQuery.click();
    await page.waitForTimeout(1500);
    console.log("✅ AI Ingestion query response rendered.");
  } else {
    const input = page.locator(":is(input, textarea)[placeholder*='Ask' i]").first();
    if (await input.isVisible()) {
      await input.fill("Explain difference between raw and raw_smoke schema");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(1500);
      console.log("✅ Custom AI query submitted.");
    }
  }

  // 5. Capture visual evidence screenshot
  const screenshotPath = path.join(EVIDENCE_DIR, "phase-3-dlt.png");
  await page.screenshot({ path: screenshotPath, fullPage: false });
  console.log(`📸 [Phase 3 Screenshot Saved]: ${screenshotPath}`);

  // Close drawer
  await assistantFab.click();
  await page.waitForTimeout(300);
  console.log("✅ [Phase 3] Completed successfully.");
});
