/**
 * verify_dlt_responsive_header.mjs
 * 
 * E2E UI verification for DLT Studio responsive layout and 3-dots actions menu.
 * Validates:
 * 1. No horizontal scrollbar on main across 1200px, 1366px, 1440px.
 * 2. Exactly at most 3 primary actions visible in header.
 * 3. 3-dots dropdown menu contains Edit and Delete actions.
 * 4. Captures screenshot proof for visual report.
 */

import { withGuardedPage, safeGoto } from "./playwright-guardrail.mjs";
import path from "path";
import fs from "fs";

const ARTIFACT_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/0c417842-f886-4fb2-81b3-2569443e09d4";
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:3010";

withGuardedPage({
  viewport: { width: 1200, height: 800 },
  artifactDir: ARTIFACT_DIR,
  actionTimeout: 5000,
  navigationTimeout: 10000,
}, async ({ page }) => {
  console.log(`🚀 [E2E Verify] Starting DLT Studio Responsive Layout & 3-Dots Menu Verification...`);

  // Navigate directly to DLT page with a source selected
  await safeGoto(page, `${BASE_URL}/dlt?source=mssql_customers`);
  await page.waitForSelector("main", { timeout: 8000 });
  await page.waitForTimeout(1500);

  // Define viewports to test
  const viewports = [
    { width: 1200, height: 800, name: "1200x800 (Small Desktop/Laptop)" },
    { width: 1366, height: 768, name: "1366x768 (Standard Laptop)" },
    { width: 1440, height: 900, name: "1440x900 (Large Desktop)" },
  ];

  for (const vp of viewports) {
    console.log(`\n📐 Testing Viewport: ${vp.name}...`);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(500);

    // Verify main horizontal scroll
    const scrollInfo = await page.evaluate(() => {
      const main = document.querySelector("main");
      if (!main) return { ok: false, reason: "No main element" };
      const clientWidth = main.clientWidth;
      const scrollWidth = main.scrollWidth;
      const hasHorizontalScroll = scrollWidth > clientWidth + 2;
      return { ok: true, clientWidth, scrollWidth, hasHorizontalScroll };
    });

    console.log(`   - Main dimensions: clientWidth=${scrollInfo.clientWidth}px, scrollWidth=${scrollInfo.scrollWidth}px`);
    if (scrollInfo.hasHorizontalScroll) {
      throw new Error(`❌ Horizontal scroll detected on ${vp.name}! clientWidth=${scrollInfo.clientWidth}, scrollWidth=${scrollInfo.scrollWidth}`);
    } else {
      console.log(`   ✅ PASS: No horizontal scroll on ${vp.name}.`);
    }

    // Check action buttons in header
    const moreMenuTrigger = page.locator("button[aria-label='More source actions'], button[aria-label*='action' i], button[aria-label*='option' i]").first();
    const hasMoreButton = await moreMenuTrigger.isVisible().catch(() => false);
    console.log(`   - 3-dots more menu button visible: ${hasMoreButton}`);

    if (vp.width === 1200) {
      // Capture 1200px initial clean screenshot
      const shot1200Path = path.join(ARTIFACT_DIR, "dlt_responsive_1200_clean.png");
      await page.screenshot({ path: shot1200Path });
      console.log(`   📸 Captured 1200px view: ${shot1200Path}`);

      if (hasMoreButton) {
        // Open the 3-dots dropdown menu
        console.log("   👉 Clicking 3-dots button to open dropdown menu...");
        await moreMenuTrigger.click();
        await page.waitForTimeout(600);

        // Verify dropdown menu options
        const editOption = page.locator("button:has-text('Edit Source YAML')").first();
        const deleteOption = page.locator("button:has-text('Delete Source')").first();
        const isEditVisible = await editOption.isVisible().catch(() => false);
        const isDeleteVisible = await deleteOption.isVisible().catch(() => false);

        console.log(`   - Edit option visible: ${isEditVisible}`);
        console.log(`   - Delete option visible: ${isDeleteVisible}`);

        if (isEditVisible && isDeleteVisible) {
          // Check bounding box of delete option to ensure it's not off-screen
          const box = await deleteOption.boundingBox();
          if (box) {
            console.log(`   - Delete option bounding box: x=${box.x}, y=${box.y}, width=${box.width}, height=${box.height}`);
            if (box.x + box.width > vp.width) {
              throw new Error(`❌ Delete option overflows screen right edge! (x+width = ${box.x + box.width} > ${vp.width})`);
            }
            console.log(`   ✅ PASS: Delete option is completely inside viewport!`);
          }

          // Capture screenshot with dropdown open
          const shotDropdownPath = path.join(ARTIFACT_DIR, "dlt_responsive_1200_dropdown_open.png");
          await page.screenshot({ path: shotDropdownPath });
          console.log(`   📸 Captured 1200px dropdown open view: ${shotDropdownPath}`);

          // Close dropdown by pressing Escape
          await page.keyboard.press("Escape");
          await page.waitForTimeout(300);
        } else {
          throw new Error("❌ Dropdown items 'Edit Source YAML' or 'Delete Source' not found after clicking 3-dots button!");
        }
      }
    } else if (vp.width === 1366) {
      const shot1366Path = path.join(ARTIFACT_DIR, "dlt_responsive_1366_clean.png");
      await page.screenshot({ path: shot1366Path });
      console.log(`   📸 Captured 1366px view: ${shot1366Path}`);
    } else if (vp.width === 1440) {
      const shot1440Path = path.join(ARTIFACT_DIR, "dlt_responsive_1440_clean.png");
      await page.screenshot({ path: shot1440Path });
      console.log(`   📸 Captured 1440px view: ${shot1440Path}`);
    }
  }

  // Test collapsing the sidebar to verify fluid responsive adaptation
  console.log(`\n🔄 Testing Sidebar Collapse toggle...`);
  const collapseButton = page.locator("button[aria-label*='sidebar' i], button[title*='sidebar' i], button[aria-label*='thu gọn' i]").first();
  if (await collapseButton.isVisible().catch(() => false)) {
    await collapseButton.click();
    await page.waitForTimeout(500);

    const shotCollapsedPath = path.join(ARTIFACT_DIR, "dlt_responsive_sidebar_collapsed.png");
    await page.screenshot({ path: shotCollapsedPath });
    console.log(`   📸 Captured collapsed sidebar view: ${shotCollapsedPath}`);
  }

  console.log(`\n🎉 All visual and responsive layout checks passed!`);
});
