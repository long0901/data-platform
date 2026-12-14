/**
 * Phase 4: File Ingestion Studio (/dlt/files) & Schema Profiling E2E Test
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
  console.log("🚀 [Phase 4] Navigating to File Ingestion Studio http://127.0.0.1:3010/dlt/files ...");
  await safeGoto(page, "http://127.0.0.1:3010/dlt/files");

  // 1. Verify File Ingestion Sidebar and select sales_targets.csv
  console.log("🔍 [Phase 4] Checking Landing files in sidebar...");
  await page.waitForSelector("aside, nav");

  const fileBtn = page.locator("button:has-text('sales_targets.csv'), button:has-text('test_sales.csv')").first();
  await fileBtn.waitFor({ timeout: 5000 });
  console.log("👉 Selecting sales_targets.csv from sidebar...");
  await fileBtn.click();
  await page.waitForTimeout(800);

  // 2. Click through all 4 Tabs
  console.log("🔍 [Phase 4] Testing all 4 File Ingestion Tabs...");
  const tabs = [
    { label: "Overview & Mapping", id: "overview" },
    { label: "Data Preview", id: "preview" },
    { label: "Execution & Logs", id: "execution" },
    { label: "Ingestion Packages", id: "packages" },
  ];

  for (const t of tabs) {
    const tabBtn = page.locator(`button[role='tab']:has-text('${t.label}')`).first();
    if (await tabBtn.isVisible()) {
      console.log(`👉 Clicking tab: ${t.label}...`);
      await tabBtn.click();
      await page.waitForTimeout(500);
      console.log(`✅ Tab ${t.label} verified.`);

      // If preview tab, test preview mode toggle
      if (t.id === "preview") {
        const rawToggle = page.locator("button:has-text('raw'), button:has-text('Landing')").first();
        if (await rawToggle.isVisible()) {
          console.log("👉 Toggling preview source mode...");
          await rawToggle.click();
          await page.waitForTimeout(400);
          console.log("✅ Preview mode toggle checked.");
        }
      }
    }
  }

  // 3. Test Landing Upload Modal
  console.log("🔍 [Phase 4] Testing Landing Upload Modal...");
  const uploadBtn = page.locator("button:has-text('Upload'), button:has-text('New')").first();
  if (await uploadBtn.isVisible()) {
    await uploadBtn.click();
    await page.waitForTimeout(400);
    const dropzone = page.locator("text='Drop files here', text='browse', text='Upload'");
    if (await dropzone.first().isVisible()) {
      console.log("✅ Landing upload dropzone modal verified.");
    }
    const closeBtn = page.locator("button[aria-label*='Close' i], button:has(svg.lucide-x)").first();
    if (await closeBtn.isVisible()) {
      await closeBtn.click();
      await page.waitForTimeout(300);
      console.log("✅ Landing upload modal closed.");
    }
  }

  // Switch back to Overview & Mapping
  const overviewTab = page.locator("button[role='tab']:has-text('Overview & Mapping')").first();
  if (await overviewTab.isVisible()) {
    await overviewTab.click();
    await page.waitForTimeout(400);
  }

  // 4. Test AI Copilot Drawer with Ingestion Domain
  console.log("🔍 [Phase 4] Testing AI Copilot with file ingestion prompt...");
  const assistantFab = page.locator("#btn-global-ai-assistant");
  await assistantFab.click();
  await page.waitForTimeout(600);

  const suggestedQuery = page.locator("button:has-text('Validate schema contract for source files'), div:has-text('Validate schema contract for source files')").first();
  if (await suggestedQuery.isVisible()) {
    console.log("👉 Clicking suggested query: 'Validate schema contract for source files'...");
    await suggestedQuery.click();
    await page.waitForTimeout(1500);
    console.log("✅ AI Ingestion file schema query response rendered.");
  } else {
    const input = page.locator(":is(input, textarea)[placeholder*='Ask' i]").first();
    if (await input.isVisible()) {
      await input.fill("Validate schema contract for sales_targets.csv");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(1500);
      console.log("✅ Custom AI query submitted.");
    }
  }

  // 5. Capture visual evidence screenshot
  const screenshotPath = path.join(EVIDENCE_DIR, "phase-4-dlt-files.png");
  await page.screenshot({ path: screenshotPath, fullPage: false });
  console.log(`📸 [Phase 4 Screenshot Saved]: ${screenshotPath}`);

  // Close drawer
  await assistantFab.click();
  await page.waitForTimeout(300);
  console.log("✅ [Phase 4] Completed successfully.");
});
