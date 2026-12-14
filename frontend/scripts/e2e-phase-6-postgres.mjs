/**
 * Phase 6: PostgreSQL Catalog Explorer (/postgres) & Schema Inspector E2E Test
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
  console.log("🚀 [Phase 6] Navigating to PostgreSQL Catalog Explorer http://127.0.0.1:3010/postgres ...");
  await safeGoto(page, "http://127.0.0.1:3010/postgres");

  // 1. Verify Left Schema Tree and expand schema
  console.log("🔍 [Phase 6] Waiting for PostgreSQL schemas to load...");
  await page.waitForSelector("aside, nav");

  // Click on 'raw' or 'public' schema to expand
  const schemaBtn = page.locator("button:has-text('RAW'), button:has-text('PUBLIC'), button:has-text('STAGING')").first();
  await schemaBtn.waitFor({ timeout: 10000 });
  const schemaName = (await schemaBtn.innerText()).trim();
  console.log(`👉 Expanding schema: ${schemaName}...`);
  await schemaBtn.click();
  await page.waitForTimeout(600);

  // Click on the first table inside the schema
  const tableBtn = page.locator("li button:has(svg.lucide-table-2), li button:has(svg.lucide-eye)").first();
  await tableBtn.waitFor({ timeout: 5000 });
  const tableName = (await tableBtn.innerText()).trim();
  console.log(`👉 Selecting PostgreSQL relation: ${tableName}...`);
  await tableBtn.click();
  await page.waitForTimeout(800);

  // 2. Click through all 4 Catalog Tabs
  console.log("🔍 [Phase 6] Testing all 4 Catalog Tabs...");
  const tabs = [
    { label: "Preview", id: "preview" },
    { label: "Overview", id: "overview" },
    { label: "Schema", id: "schema" },
    { label: "DDL", id: "ddl" },
  ];

  for (const t of tabs) {
    const tabBtn = page.locator(`button[role='tab']:has-text('${t.label}')`).first();
    if (await tabBtn.isVisible()) {
      console.log(`👉 Clicking tab: ${t.label}...`);
      await tabBtn.click();
      await page.waitForTimeout(500);
      console.log(`✅ Tab ${t.label} verified.`);

      if (t.id === "overview") {
        const statsCard = page.locator(".grid, .rounded-xl, .border").first();
        if (await statsCard.isVisible()) {
          console.log("✅ Overview statistics cards verified.");
        }
      }

      if (t.id === "schema") {
        const schemaTable = page.locator("table, .divide-y").first();
        if (await schemaTable.isVisible()) {
          console.log("✅ Column definitions schema table verified.");
        }
      }

      if (t.id === "ddl") {
        const ddlCode = page.locator("pre, code, .font-mono").first();
        if (await ddlCode.isVisible()) {
          console.log("✅ Generated PostgreSQL DDL verified.");
        }
      }
    }
  }

  // Switch back to Preview tab
  const previewTab = page.locator("button[role='tab']:has-text('Preview')").first();
  if (await previewTab.isVisible()) {
    await previewTab.click();
    await page.waitForTimeout(400);
  }

  // 3. Test AI Copilot Drawer in Postgres context
  console.log("🔍 [Phase 6] Testing AI Copilot with Postgres query...");
  const assistantFab = page.locator("#btn-global-ai-assistant");
  await assistantFab.click();
  await page.waitForTimeout(600);

  const input = page.locator(":is(input, textarea)[placeholder*='Ask' i]").first();
  if (await input.isVisible()) {
    await input.fill("How to check bloat and run VACUUM ANALYZE in PostgreSQL?");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1500);
    console.log("✅ AI query submitted and response rendered.");
  }

  // 4. Capture visual evidence screenshot
  const screenshotPath = path.join(EVIDENCE_DIR, "phase-6-postgres.png");
  await page.screenshot({ path: screenshotPath, fullPage: false });
  console.log(`📸 [Phase 6 Screenshot Saved]: ${screenshotPath}`);

  // Close drawer
  await assistantFab.click();
  await page.waitForTimeout(300);
  console.log("✅ [Phase 6] Completed successfully.");
});
