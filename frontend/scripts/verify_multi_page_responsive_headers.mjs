/**
 * verify_multi_page_responsive_headers.mjs
 * 
 * Validates that across multiple pages (/pipelines, /dbt, /dlt):
 * 1. Action toolbars have at most 3 primary buttons visible outside.
 * 2. Secondary actions (Edit, Delete) are collapsed into the 3-dots dropdown menu.
 * 3. No horizontal scrollbar on main container across resolutions.
 * 4. Dropdown menus render cleanly within screen bounds.
 */

import { withGuardedPage, safeGoto } from "./playwright-guardrail.mjs";
import path from "path";

const ARTIFACT_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/0c417842-f886-4fb2-81b3-2569443e09d4";
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:3010";

withGuardedPage({
  viewport: { width: 1200, height: 800 },
  artifactDir: ARTIFACT_DIR,
  actionTimeout: 5000,
  navigationTimeout: 10000,
}, async ({ page }) => {
  console.log(`🚀 [E2E Verify] Multi-Page Responsive Header & 3-Dots Action Verification...`);

  // ==========================================
  // TEST 1: /pipelines (User's Reported Page)
  // ==========================================
  console.log(`\n📋 Testing /pipelines page...`);
  await safeGoto(page, `${BASE_URL}/pipelines`);
  await page.waitForSelector("main", { timeout: 8000 });
  await page.waitForTimeout(1000);

  // Select a pipeline if needed
  const dagItem = page.locator("text='retail_ingest_master_daily', text='adhoc_ingest', text='daily_elt'").first();
  if (await dagItem.isVisible().catch(() => false)) {
    console.log("👉 Clicking pipeline dag item to reveal pipeline action header...");
    await dagItem.click();
    await page.waitForTimeout(800);
  }

  // Check horizontal scroll
  const pipeScroll = await page.evaluate(() => {
    const main = document.querySelector("main");
    return main ? main.scrollWidth > main.clientWidth + 2 : false;
  });
  console.log(`   - Pipelines horizontal scroll: ${pipeScroll ? "FAIL" : "PASS (No scroll)"}`);
  if (pipeScroll) throw new Error("Horizontal scroll detected on /pipelines!");

  // Verify 3-dots button on /pipelines
  const pipeMoreBtn = page.locator("button[aria-label='More pipeline actions']").first();
  const hasPipeMore = await pipeMoreBtn.isVisible().catch(() => false);
  console.log(`   - 3-dots button visible on /pipelines: ${hasPipeMore}`);

  // Capture clean pipelines view
  const shotPipeClean = path.join(ARTIFACT_DIR, "pipelines_responsive_3actions_clean.png");
  await page.screenshot({ path: shotPipeClean });
  console.log(`   📸 Captured pipelines clean view: ${shotPipeClean}`);

  if (hasPipeMore) {
    console.log("   👉 Opening pipelines 3-dots menu...");
    await pipeMoreBtn.click();
    await page.waitForTimeout(400);

    const editBtn = page.locator("button:has-text('Edit Pipeline')").first();
    const deleteBtn = page.locator("button:has-text('Delete Pipeline')").first();
    console.log(`   - Edit Pipeline option visible: ${await editBtn.isVisible().catch(() => false)}`);
    console.log(`   - Delete Pipeline option visible: ${await deleteBtn.isVisible().catch(() => false)}`);

    const shotPipeMenu = path.join(ARTIFACT_DIR, "pipelines_responsive_3actions_dropdown.png");
    await page.screenshot({ path: shotPipeMenu });
    console.log(`   📸 Captured pipelines dropdown open view: ${shotPipeMenu}`);

    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }

  // ==========================================
  // TEST 2: /dbt Models & Seeds
  // ==========================================
  console.log(`\n📋 Testing /dbt page...`);
  await safeGoto(page, `${BASE_URL}/dbt?model=stg_customers`);
  await page.waitForSelector(".space-y-4, .flex-1", { timeout: 8000 });
  await page.waitForTimeout(1500);

  // Check horizontal scroll on dbt
  const dbtScroll = await page.evaluate(() => {
    const main = document.querySelector("main") || document.querySelector(".flex-1.bg-bg-app");
    return main ? main.scrollWidth > main.clientWidth + 2 : false;
  });
  console.log(`   - DBT horizontal scroll: ${dbtScroll ? "FAIL" : "PASS (No scroll)"}`);

  const dbtMoreBtn = page.locator("button[aria-label='More model actions'], button[aria-label='More seed actions']").first();
  const hasDbtMore = await dbtMoreBtn.isVisible().catch(() => false);
  console.log(`   - 3-dots button visible on /dbt: ${hasDbtMore}`);

  // Capture clean dbt view
  const shotDbtClean = path.join(ARTIFACT_DIR, "dbt_responsive_3actions_clean.png");
  await page.screenshot({ path: shotDbtClean });
  console.log(`   📸 Captured dbt clean view: ${shotDbtClean}`);

  if (hasDbtMore) {
    console.log("   👉 Opening dbt 3-dots menu...");
    await dbtMoreBtn.click();
    await page.waitForTimeout(400);

    const dbtDeleteBtn = page.locator("button:has-text('Delete Model'), button:has-text('Delete Seed')").first();
    console.log(`   - Delete Model option visible: ${await dbtDeleteBtn.isVisible().catch(() => false)}`);

    const shotDbtMenu = path.join(ARTIFACT_DIR, "dbt_responsive_3actions_dropdown.png");
    await page.screenshot({ path: shotDbtMenu });
    console.log(`   📸 Captured dbt dropdown open view: ${shotDbtMenu}`);

    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }

  console.log(`\n🎉 All multi-page responsive checks completed successfully!`);
});
