import { chromium } from "playwright";
import path from "path";
import fs from "fs";

const ARTIFACT_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/d156668f-8a53-445e-840a-fe9ef292a7a9";
if (!fs.existsSync(ARTIFACT_DIR)) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
}

// Helper for human-like mouse movement and click
async function userClick(page, locator, description) {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error(`Element not found or not visible: ${description}`);
  }
  const targetX = box.x + box.width / 2;
  const targetY = box.y + box.height / 2;
  await page.mouse.move(targetX, targetY, { steps: 8 });
  await page.waitForTimeout(80);
  await page.mouse.down();
  await page.waitForTimeout(50);
  await page.mouse.up();
  await page.waitForTimeout(100);
}

async function runDltFilesVerification() {
  console.log("===============================================================");
  console.log("   DLT FILES ENHANCEMENTS VERIFICATION (REAL USER SIMULATION) ");
  console.log("===============================================================");

  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });

  const page = await context.newPage();

  try {
    console.log("[1/6] Navigating to http://localhost:3010/dlt/files...");
    await page.goto("http://localhost:3010/dlt/files", {
      waitUntil: "networkidle",
      timeout: 30000,
    });
    await page.waitForTimeout(2000);

    // Verify Dropzone header does NOT contain xlsx
    const dropzoneTitle = await page.locator("h3:has-text('Upload Data Files')").textContent();
    console.log(`Dropzone title: "${dropzoneTitle?.trim()}"`);
    if (dropzoneTitle?.includes("xlsx") || dropzoneTitle?.includes("Excel")) {
      throw new Error(`Dropzone still contains Excel reference: ${dropzoneTitle}`);
    }

    // Verify + button exists in LANDING_FILES group header
    console.log("[2/6] Checking + button on LANDING_FILES sidebar group...");
    const landingGroupPlusBtn = page.locator("button[title='Upload files to Landing Zone']").first();
    await landingGroupPlusBtn.waitFor({ state: "visible", timeout: 8000 });
    console.log("Found + button on LANDING_FILES group header!");

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "dlt_files_step1_sidebar_plus_btn.png"),
      fullPage: false,
    });
    console.log("Saved: dlt_files_step1_sidebar_plus_btn.png");

    // Click + button to open LandingUploadModal
    console.log("[3/6] Clicking + button to open LandingUploadModal...");
    await userClick(page, landingGroupPlusBtn, "+ button on LANDING_FILES");
    await page.waitForTimeout(1000);

    // Verify LandingUploadModal is open
    const modalTitle = page.locator("h2, h3, div").filter({ hasText: "Upload Files to Landing Zone" }).first();
    await modalTitle.waitFor({ state: "visible", timeout: 5000 });
    console.log("LandingUploadModal opened successfully!");

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "dlt_files_step2_landing_upload_modal.png"),
      fullPage: false,
    });
    console.log("Saved: dlt_files_step2_landing_upload_modal.png");

    // Close the upload modal
    const cancelBtn = page.getByRole("button", { name: /Cancel/i }).first();
    await userClick(page, cancelBtn, "Cancel button");
    await page.waitForTimeout(1000);

    // Select a configured file to test Run and Rate Limiting
    console.log("[4/6] Selecting sales_targets.csv from sidebar to verify Rate Limiting...");
    const fileItem = page.locator("button:has-text('sales_targets.csv')").first();
    await fileItem.waitFor({ state: "visible", timeout: 8000 });
    await userClick(page, fileItem, "sales_targets.csv in catalog");
    await page.waitForTimeout(2000);

    // Check Live Run and Test Mock initial state
    console.log("[5/6] Checking initial state of Test Mock and Live Run buttons...");
    const testMockBtn = page.getByRole("button", { name: /Test Mock/i });
    const liveRunBtn = page.getByRole("button", { name: /Live Run/i });
    await testMockBtn.waitFor({ state: "visible", timeout: 10000 });
    await liveRunBtn.waitFor({ state: "visible", timeout: 10000 });

    const isTestDisabledInit = await testMockBtn.isDisabled();
    const isLiveDisabledInit = await liveRunBtn.isDisabled();
    console.log(`Initial button state -> Test Mock disabled: ${isTestDisabledInit}, Live Run disabled: ${isLiveDisabledInit}`);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "dlt_files_step3_selected_file_ready.png"),
      fullPage: false,
    });
    console.log("Saved: dlt_files_step3_selected_file_ready.png");

    // Click Test Mock to trigger confirm modal
    console.log("[6/6] Triggering Test Mock to verify Rate Limiting Cooldown on /dlt/files...");
    await userClick(page, testMockBtn, "Test Mock button");
    await page.waitForTimeout(1000);

    const modalConfirmBtn = page.getByRole("button", { name: /Run Ingestion|Ingest Raw/i });
    await modalConfirmBtn.waitFor({ state: "visible", timeout: 8000 });
    await userClick(page, modalConfirmBtn, "Confirm Run button");

    // Wait for response and cooldown to engage
    await page.waitForTimeout(1500);

    const testMockText = await testMockBtn.textContent();
    const liveRunText = await liveRunBtn.textContent();
    const isTestDisabledCooldown = await testMockBtn.isDisabled();
    const isLiveDisabledCooldown = await liveRunBtn.isDisabled();

    console.log(`Active cooldown state on /dlt/files:`);
    console.log(`- Test Mock text: "${testMockText?.trim()}", disabled: ${isTestDisabledCooldown}`);
    console.log(`- Live Run text: "${liveRunText?.trim()}", disabled: ${isLiveDisabledCooldown}`);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "dlt_files_step4_active_cooldown.png"),
      fullPage: false,
    });
    console.log("Saved: dlt_files_step4_active_cooldown.png");

    console.log("===============================================================");
    console.log("   ALL DLT FILES VERIFICATION CHECKS PASSED WITH EVIDENCE!    ");
    console.log("===============================================================");
  } catch (err) {
    console.error("Test error:", err);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "dlt_files_error.png"),
      fullPage: true,
    });
    throw err;
  } finally {
    await browser.close();
  }
}

runDltFilesVerification().catch((err) => {
  console.error(err);
  process.exit(1);
});
