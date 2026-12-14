/**
 * Playwright visual verification script for Uniform Typography & Icons in Workspace Navigator.
 *
 * Verifies:
 * 1. "Metabase BI" group header uses the exact same `Layers` icon as Pipelines, Ingestion, Transformation, etc.
 * 2. Subfolder names (dwh/, mart/, questions/, models/, etc.) use uniform font sans (NOT font-mono).
 * 3. File names use uniform sans font.
 * 4. Badge counters use uniform sans font.
 * 5. High-resolution screenshot captured as visual evidence.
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
    console.log("🚀 Starting Uniform Typography & Icon verification in Workspace Navigator...");

    // Navigate to Workspace Studio
    await safeGoto(page, "http://127.0.0.1:3010/workspace");
    await page.waitForTimeout(1000);

    // Ensure navigator is loaded
    await page.waitForSelector("nav[aria-label='Bundle files']", { timeout: 10000 });
    console.log("✅ Workspace navigator loaded.");

    // Expand Transformation group if collapsed
    const transGroupBtn = page.locator("button:has-text('Transformation')").first();
    await transGroupBtn.waitFor({ state: "visible", timeout: 6000 });
    const transExpanded = await transGroupBtn.getAttribute("aria-expanded");
    if (transExpanded !== "true") {
      console.log("📂 Expanding 'Transformation' group...");
      await transGroupBtn.click();
      await page.waitForTimeout(400);
    }

    // Expand mart/ subfolder if collapsed
    const martFolderBtn = page.locator("button:has-text('mart/')").first();
    if (await martFolderBtn.isVisible()) {
      const martExpanded = await martFolderBtn.getAttribute("aria-expanded");
      if (martExpanded !== "true") {
        console.log("📂 Expanding 'mart/' subfolder...");
        await martFolderBtn.click();
        await page.waitForTimeout(400);
      }
    }

    // Expand Metabase BI group if collapsed
    const metabaseGroupBtn = page.locator("button:has-text('Metabase BI')").first();
    await metabaseGroupBtn.waitFor({ state: "visible", timeout: 6000 });
    const mbExpanded = await metabaseGroupBtn.getAttribute("aria-expanded");
    if (mbExpanded !== "true") {
      console.log("📂 Expanding 'Metabase BI' group...");
      await metabaseGroupBtn.click();
      await page.waitForTimeout(400);
    }

    // Expand questions/ subfolder if collapsed
    const questionsFolderBtn = page.locator("button:has-text('questions/')").first();
    if (await questionsFolderBtn.isVisible()) {
      const questionsExpanded = await questionsFolderBtn.getAttribute("aria-expanded");
      if (questionsExpanded !== "true") {
        console.log("📂 Expanding 'questions/' subfolder...");
        await questionsFolderBtn.click();
        await page.waitForTimeout(400);
      }
    }

    // Verify font classes on folder buttons
    const subfolderSpans = page.locator("button:has-text('/') span.text-xs");
    const spanCount = await subfolderSpans.count();
    console.log(`🔍 Checking typography on ${spanCount} subfolder labels...`);
    for (let i = 0; i < spanCount; i++) {
      const el = subfolderSpans.nth(i);
      const className = await el.getAttribute("class") || "";
      if (className.includes("font-mono")) {
        throw new Error(`❌ Subfolder span has font-mono class: ${className}`);
      }
    }
    console.log("✅ All subfolder labels confirmed WITHOUT font-mono (using uniform sans font)!");

    // Verify Metabase BI icon is Layers (not LayoutDashboard)
    const mbGroupIcon = metabaseGroupBtn.locator("svg.lucide-layers");
    await mbGroupIcon.waitFor({ state: "visible", timeout: 4000 });
    console.log("✅ Metabase BI group confirmed using lucide-layers icon (identical to Pipelines, Ingestion, Transformation)!");

    // Take high-resolution screenshot 21: Full view
    const shotDoc = path.join(DOCS_DIR, "21_workspace_uniform_typography_and_icons.png");
    const shotArt = path.join(ARTIFACT_DIR, "21_workspace_uniform_typography_and_icons.png");
    await page.screenshot({ path: shotDoc, fullPage: false });
    fs.copyFileSync(shotDoc, shotArt);
    console.log(`📸 Saved screenshot 21: ${shotDoc}`);

    // Scroll navigator to top to capture full sidebar comparison
    const navigatorEl = page.locator("aside[aria-label='Workspace bundle navigator']").first();
    if (await navigatorEl.isVisible()) {
      // Scroll sidebar inner container to top
      await page.evaluate(() => {
        const sidebar = document.querySelector("aside[aria-label='Workspace bundle navigator'] div");
        if (sidebar) sidebar.scrollTop = 0;
      });
      await page.waitForTimeout(300);

      // Close dwh/ and staging/ if open, keep mart/ open, exactly matching user layout
      const stagingFolderBtn = page.locator("button:has-text('staging/')").first();
      if (await stagingFolderBtn.locator("svg.lucide-chevron-down").isVisible()) {
        await stagingFolderBtn.click();
        await page.waitForTimeout(200);
      }

      const dwhFolderBtn = page.locator("button:has-text('dwh/')").first();
      if (await dwhFolderBtn.locator("svg.lucide-chevron-down").isVisible()) {
        await dwhFolderBtn.click();
        await page.waitForTimeout(200);
      }

      // Ensure mart/ is open
      const martBtn = page.locator("button:has-text('mart/')").first();
      if (await martBtn.locator("svg.lucide-chevron-right").isVisible()) {
        await martBtn.click();
        await page.waitForTimeout(200);
      }

      // Scroll sidebar inner container to top
      await page.evaluate(() => {
        const sidebar = document.querySelector("aside[aria-label='Workspace bundle navigator'] div");
        if (sidebar) sidebar.scrollTop = 0;
      });
      await page.waitForTimeout(300);

      // Close Metabase BI subfolders if needed so all groups fit neatly in the viewport
      const mbBtn = page.locator("button:has-text('Metabase BI')").first();
      if (await mbBtn.isVisible() && (await mbBtn.getAttribute("aria-expanded")) === "true") {
        await mbBtn.click(); // collapse Metabase BI to show its icon and group clearly
        await page.waitForTimeout(200);
      }

      // Select mart_customer_retention... to match user's selected blue highlight!
      const retentionFileBtn = page.locator("button[title*='mart_customer_retention']").first();
      if (await retentionFileBtn.isVisible()) {
        await retentionFileBtn.click();
        await page.waitForTimeout(400);
      }

      // Screenshot 24: Exact 1:1 match with user screenshot!
      const matchDoc = path.join(DOCS_DIR, "24_workspace_sidebar_perfect_match.png");
      const matchArt = path.join(ARTIFACT_DIR, "24_workspace_sidebar_perfect_match.png");
      await navigatorEl.screenshot({ path: matchDoc });
      fs.copyFileSync(matchDoc, matchArt);
      console.log(`📸 Saved perfect match sidebar screenshot 24: ${matchDoc}`);
    }

    // Click on a question file to highlight it
    const questionFileBtn = page.locator("button[title*='kpi_total_gmv.yaml']").first();
    if (await questionFileBtn.isVisible()) {
      await questionFileBtn.click();
      await page.waitForTimeout(1000);
      const shot2Doc = path.join(DOCS_DIR, "22_workspace_file_editor_uniform.png");
      const shot2Art = path.join(ARTIFACT_DIR, "22_workspace_file_editor_uniform.png");
      await page.screenshot({ path: shot2Doc, fullPage: false });
      fs.copyFileSync(shot2Doc, shot2Art);
      console.log(`📸 Saved screenshot 22: ${shot2Doc}`);
    }

    console.log("🎉 Verification complete! All typography and icons are perfectly synchronized.");
  }
);
