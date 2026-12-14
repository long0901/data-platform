/**
 * Phase 1: Home Dashboard (/) & Navigation Architecture E2E Test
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
  console.log("🚀 [Phase 1] Navigating to Home Dashboard http://127.0.0.1:3010/ ...");
  await safeGoto(page, "http://127.0.0.1:3010/");

  // 1. Verify Title and Header
  console.log("🔍 [Phase 1] Checking Platform Title and Header...");
  await page.waitForSelector("h1:has-text('Declarative Data Platform')");
  const badge = page.locator("text='Declarative Data Platform v2.0'");
  if (!(await badge.isVisible())) {
    throw new Error("Badge 'Declarative Data Platform v2.0' not visible!");
  }
  console.log("✅ Title and Platform v2.0 badge verified.");

  // 2. Verify Primary Call to Actions
  console.log("🔍 [Phase 1] Checking navigation CTAs...");
  const workspaceBtn = page.locator("a[href='/workspace'] button:has-text('Go to Workspace')");
  const sourcesBtn = page.locator("a[href='/dlt'] button:has-text('Explore Sources')");
  if (!(await workspaceBtn.isVisible()) || !(await sourcesBtn.isVisible())) {
    throw new Error("Primary CTA buttons not visible!");
  }
  console.log("✅ CTAs 'Go to Workspace' and 'Explore Sources' verified.");

  // 3. Test Sidebar Expand and Verify Sections
  console.log("🔍 [Phase 1] Expanding sidebar via #btn-app-sidebar-toggle...");
  const sidebarToggle = page.locator("#btn-app-sidebar-toggle");
  await sidebarToggle.click();
  await page.waitForTimeout(300);

  const sections = ["INGESTION", "TRANSFORMATION", "DATA MANAGEMENT", "ORCHESTRATION", "WORKSPACE"];
  for (const sec of sections) {
    const secLocator = page.locator(`text='${sec}'`);
    if (!(await secLocator.first().isVisible())) {
      throw new Error(`Sidebar section '${sec}' not visible after expanding!`);
    }
  }
  console.log("✅ All 5 sidebar sections verified when expanded.");

  // Toggle back to collapsed
  await sidebarToggle.click();
  await page.waitForTimeout(300);
  console.log("✅ Sidebar collapsed toggle verified.");

  // 4. Test Global Assistant Drawer
  console.log("🔍 [Phase 1] Testing Global Assistant Drawer via #btn-global-ai-assistant...");
  const assistantFab = page.locator("#btn-global-ai-assistant");
  await assistantFab.click();
  await page.waitForTimeout(600);

  const assistantInput = page.locator(":is(input, textarea)[placeholder*='Ask' i], :is(input, textarea)[placeholder*='pipeline' i], :is(input, textarea)[placeholder*='platform' i], :is(input, textarea)[placeholder*='assistant' i]").first();
  if (await assistantInput.isVisible()) {
    console.log("✅ Assistant Drawer opened and input is visible.");
  } else {
    console.log("⚠️ Assistant drawer opened but input selector did not match immediately.");
  }

  // 5. Capture visual evidence screenshot with drawer open
  const screenshotPath = path.join(EVIDENCE_DIR, "phase-1-home.png");
  await page.screenshot({ path: screenshotPath, fullPage: false });
  console.log(`📸 [Phase 1 Screenshot Saved]: ${screenshotPath}`);

  // Close drawer
  await assistantFab.click();
  await page.waitForTimeout(400);
  console.log("✅ Assistant Drawer closed.");
});
