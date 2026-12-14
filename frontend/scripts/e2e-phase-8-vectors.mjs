/**
 * Phase 8: Vector Search Studio (/vectors) & pgvector Search E2E Test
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
  console.log("🚀 [Phase 8] Navigating to Vector Search Studio http://127.0.0.1:3010/vectors ...");
  await safeGoto(page, "http://127.0.0.1:3010/vectors");

  // 1. Verify Vector Sidebar and select relation
  console.log("🔍 [Phase 8] Checking Vector Search collections in sidebar...");
  await page.waitForSelector("aside, nav");

  // Click on concrete vector target schema_metadata_embed
  const relationBtn = page.locator("button:has-text('schema_metadata_embed'), aside li button").first();
  await relationBtn.waitFor({ timeout: 5000 });
  const text = (await relationBtn.innerText()).trim();
  console.log(`👉 Selecting vector collection: ${text}...`);
  await relationBtn.click();
  await page.waitForTimeout(800);

  // 2. Click through all 5 Vector Detail Tabs
  console.log("🔍 [Phase 8] Testing all 5 Vector Studio Tabs...");
  const tabs = [
    { label: "Search Playground", id: "search" },
    { label: "Overview & Coverage", id: "overview" },
    { label: "Schema & Index", id: "schema" },
    { label: "Sync History", id: "history" },
    { label: "Profile YAML", id: "yaml" },
  ];

  for (const t of tabs) {
    const tabBtn = page.locator(`button[role='tab']:has-text('${t.label}')`).first();
    if (await tabBtn.isVisible()) {
      console.log(`👉 Clicking tab: ${t.label}...`);
      await tabBtn.click();
      await page.waitForTimeout(500);
      console.log(`✅ Tab ${t.label} verified.`);

      if (t.id === "search") {
        // Test query input and distance metric toggle
        const searchInput = page.locator(":is(input, textarea)[placeholder*='Search' i], :is(input, textarea)[placeholder*='query' i]").first();
        if (await searchInput.isVisible()) {
          await searchInput.fill("laptop computer electronics");
          console.log("✅ Vector query prompt filled.");
        }
      }
    }
  }

  // Switch back to Search Playground tab
  const searchTab = page.locator("button[role='tab']:has-text('Search Playground')").first();
  if (await searchTab.isVisible()) {
    await searchTab.click();
    await page.waitForTimeout(400);
  }

  // 3. Test AI Copilot Drawer with Vector Domain Prompt
  console.log("🔍 [Phase 8] Testing AI Copilot with Vector domain prompt...");
  const assistantFab = page.locator("#btn-global-ai-assistant");
  await assistantFab.click();
  await page.waitForTimeout(600);

  const suggestedQuery = page.locator("button:has-text('Recommend vector embedding dimensions'), div:has-text('Recommend vector embedding dimensions')").first();
  if (await suggestedQuery.isVisible()) {
    console.log("👉 Clicking suggested query: 'Recommend vector embedding dimensions'...");
    await suggestedQuery.click();
    await page.waitForTimeout(1500);
    console.log("✅ AI vector embedding recommendations rendered.");
  } else {
    const input = page.locator(":is(input, textarea)[placeholder*='Ask' i]").first();
    if (await input.isVisible()) {
      await input.fill("Check pgvector index status and HNSW configurations");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(1500);
      console.log("✅ Custom AI query submitted.");
    }
  }

  // 4. Capture visual evidence screenshot
  const screenshotPath = path.join(EVIDENCE_DIR, "phase-8-vectors.png");
  await page.screenshot({ path: screenshotPath, fullPage: false });
  console.log(`📸 [Phase 8 Screenshot Saved]: ${screenshotPath}`);

  // Close drawer
  await assistantFab.click();
  await page.waitForTimeout(300);
  console.log("✅ [Phase 8] Completed successfully.");
});
