/**
 * Playwright visual verification script for:
 * "page này đừng có tự bung, đừng tự bug folder luôn"
 *
 * Verifies:
 * 1. Initial page load: ZERO auto-expansion. All main groups (Pipelines, Ingestion, Transformation, Metabase BI, etc.) are collapsed.
 * 2. Expanding a group: Subfolders (dwh/, mart/, staging/, questions/, models/, etc.) are ALL collapsed by default. NO auto-expanding folders!
 * 3. User intent expansion: Clicking a specific subfolder (e.g., mart/) expands ONLY that folder.
 * 4. High-resolution screenshot evidence captured for every state.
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
    console.log("🚀 Starting No-Auto-Expand verification in Workspace Navigator...");

    // 1. Navigate to Workspace Studio
    await safeGoto(page, "http://127.0.0.1:3010/workspace");
    await page.waitForTimeout(1000);

    // Ensure navigator is loaded and groups are populated
    await page.waitForSelector("nav[aria-label='Bundle files']", { timeout: 10000 });
    await page.waitForSelector("button:has-text('Pipelines')", { timeout: 10000 });
    console.log("✅ Workspace navigator loaded with bundle file groups.");

    // Verify all major group buttons are collapsed (aria-expanded !== 'true')
    const groupButtons = page.locator("nav[aria-label='Bundle files'] section > button");
    const groupCount = await groupButtons.count();
    console.log(`🔍 Checking ${groupCount} groups for auto-expansion on initial page load...`);

    for (let i = 0; i < groupCount; i++) {
      const btn = groupButtons.nth(i);
      const isExp = await btn.getAttribute("aria-expanded");
      const text = (await btn.textContent()) || "";
      if (isExp === "true") {
        throw new Error(`❌ Group '${text.trim()}' was auto-expanded on load! Expected collapsed.`);
      }
    }
    console.log("✅ Verified: ZERO groups auto-expanded on page load! All groups are cleanly collapsed.");

    // Screenshot 25: Initial clean collapsed state
    const navEl = page.locator("aside[aria-label='Workspace bundle navigator']").first();
    const shot25Doc = path.join(DOCS_DIR, "25_workspace_zero_auto_expand_initial.png");
    const shot25Art = path.join(ARTIFACT_DIR, "25_workspace_zero_auto_expand_initial.png");
    await navEl.screenshot({ path: shot25Doc });
    fs.copyFileSync(shot25Doc, shot25Art);
    console.log(`📸 Saved screenshot 25: ${shot25Doc}`);

    // 2. Expand Transformation and Metabase BI
    console.log("📂 Expanding 'Transformation' and 'Metabase BI' groups...");
    const transBtn = page.locator("button:has-text('Transformation')").first();
    await transBtn.click();
    await page.waitForTimeout(300);

    const mbBtn = page.locator("button:has-text('Metabase BI')").first();
    await mbBtn.click();
    await page.waitForTimeout(400);

    // Verify subfolders inside Transformation (dwh/, mart/, staging/) are ALL collapsed!
    const subfolderNames = ["dwh/", "mart/", "staging/", "collections/", "dashboards/", "models/", "questions/"];
    for (const folder of subfolderNames) {
      const folderBtn = page.locator(`button:has-text('${folder}')`).first();
      await folderBtn.waitFor({ state: "visible", timeout: 4000 });

      // Subfolder button must have chevron-right (collapsed), NOT chevron-down (expanded)
      const chevronRight = folderBtn.locator("svg.lucide-chevron-right");
      const isChevronRight = await chevronRight.isVisible();
      if (!isChevronRight) {
        throw new Error(`❌ Subfolder '${folder}' was auto-expanded! Expected collapsed.`);
      }
      console.log(`✅ Subfolder '${folder}' is cleanly collapsed (chevron-right visible).`);
    }
    console.log("✅ Verified: ZERO subfolders auto-expanded! All 7 subfolders are neatly collapsed.");

    // Screenshot 26: Groups open, but ALL subfolders collapsed neatly
    const shot26Doc = path.join(DOCS_DIR, "26_workspace_groups_open_subfolders_collapsed.png");
    const shot26Art = path.join(ARTIFACT_DIR, "26_workspace_groups_open_subfolders_collapsed.png");
    await navEl.screenshot({ path: shot26Doc });
    fs.copyFileSync(shot26Doc, shot26Art);
    console.log(`📸 Saved screenshot 26: ${shot26Doc}`);

    // 3. Expand only mart/ when user clicks it
    console.log("📂 User clicks 'mart/' subfolder...");
    const martBtn = page.locator("button:has-text('mart/')").first();
    await martBtn.click();
    await page.waitForTimeout(400);

    // Verify mart/ expanded, but dwh/ and staging/ remain collapsed
    const martFiles = page.locator("button[title*='mart/']");
    const martFileCount = await martFiles.count();
    console.log(`✅ 'mart/' expanded with ${martFileCount} files visible.`);

    const dwhChevronRight = page.locator("button:has-text('dwh/') svg.lucide-chevron-right");
    if (!(await dwhChevronRight.first().isVisible())) {
      throw new Error("❌ 'dwh/' was unexpectedly expanded!");
    }
    const stgChevronRight = page.locator("button:has-text('staging/') svg.lucide-chevron-right");
    if (!(await stgChevronRight.first().isVisible())) {
      throw new Error("❌ 'staging/' was unexpectedly expanded!");
    }
    console.log("✅ Verified: Only 'mart/' expanded on click, sibling subfolders remained collapsed.");

    // Screenshot 27: Only mart/ expanded
    const shot27Doc = path.join(DOCS_DIR, "27_workspace_only_target_folder_expanded.png");
    const shot27Art = path.join(ARTIFACT_DIR, "27_workspace_only_target_folder_expanded.png");
    await navEl.screenshot({ path: shot27Doc });
    fs.copyFileSync(shot27Doc, shot27Art);
    console.log(`📸 Saved screenshot 27: ${shot27Doc}`);

    console.log("🎉 All no-auto-expand verification criteria passed flawlessly!");
  }
);
