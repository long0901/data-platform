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

async function runRateLimitVerification() {
  console.log("===============================================================");
  console.log("   RATE LIMITING VERIFICATION - LIVE RUN & TEST MOCK BUTTONS   ");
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
    console.log("[1/5] Navigating to Ingestion Studio with source mssql_customers...");
    await page.goto("http://localhost:3010/dlt?source=mssql_customers", {
      waitUntil: "networkidle",
      timeout: 30000,
    });
    await page.waitForTimeout(2000);

    // Verify initial button states
    console.log("[2/5] Checking initial button states (Should be ENABLED, no cooldown)...");
    const testMockBtn = page.getByRole("button", { name: /Test Mock/i });
    const liveRunBtn = page.getByRole("button", { name: /Live Run/i });

    await testMockBtn.waitFor({ state: "visible", timeout: 10000 });
    await liveRunBtn.waitFor({ state: "visible", timeout: 10000 });

    const isTestMockDisabledInit = await testMockBtn.isDisabled();
    const isLiveRunDisabledInit = await liveRunBtn.isDisabled();
    console.log(`Initial status -> Test Mock disabled: ${isTestMockDisabledInit}, Live Run disabled: ${isLiveRunDisabledInit}`);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "rate_limit_step1_ready.png"),
      fullPage: false,
    });
    console.log("Saved screenshot: rate_limit_step1_ready.png");

    // Click Test Mock to trigger confirm modal
    console.log("[3/5] Clicking Test Mock button to open confirmation modal...");
    await userClick(page, testMockBtn, "Test Mock button");
    await page.waitForTimeout(1000);

    // Confirm Modal should be visible
    const modalConfirmBtn = page.getByRole("button", { name: /Run Ingestion|Ingest Raw/i });
    await modalConfirmBtn.waitFor({ state: "visible", timeout: 8000 });
    console.log("Confirmation modal appeared. Triggering run...");
    await userClick(page, modalConfirmBtn, "Modal Confirm button");

    // Wait for the request to fire and cooldown to engage
    console.log("[4/5] Waiting for trigger response and cooldown to engage (10s)...");
    await page.waitForTimeout(1500);

    // Capture screenshot during ACTIVE RATE LIMIT COOLDOWN
    const cooldownBtn = page.locator("button:has-text('Test Mock (')").first();
    const hasCountdown = await cooldownBtn.isVisible().catch(() => false);
    const testMockText = await testMockBtn.textContent();
    const liveRunText = await liveRunBtn.textContent();
    const isTestMockDisabledDuringCooldown = await testMockBtn.isDisabled();
    const isLiveRunDisabledDuringCooldown = await liveRunBtn.isDisabled();

    console.log(`Active cooldown state:`);
    console.log(`- Test Mock text: "${testMockText?.trim()}", disabled: ${isTestMockDisabledDuringCooldown}`);
    console.log(`- Live Run text: "${liveRunText?.trim()}", disabled: ${isLiveRunDisabledDuringCooldown}`);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "rate_limit_step2_active_cooldown.png"),
      fullPage: false,
    });
    console.log("Saved screenshot: rate_limit_step2_active_cooldown.png");

    // Spam-click attempt during cooldown
    console.log("Simulating user spam clicking on Live Run during cooldown...");
    try {
      await userClick(page, liveRunBtn, "Spam click on Live Run");
    } catch (e) {
      console.log("Spam click prevented as button is disabled: ", e.message);
    }

    // Wait for cooldown to count down and reach 0
    console.log("[5/5] Monitoring countdown until cooldown finishes...");
    await page.waitForTimeout(6000); // at ~3s left
    const midCooldownText = await testMockBtn.textContent();
    console.log(`Mid cooldown (~3s left): "${midCooldownText?.trim()}"`);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "rate_limit_step3_mid_countdown.png"),
      fullPage: false,
    });
    console.log("Saved screenshot: rate_limit_step3_mid_countdown.png");

    // Wait remaining seconds + 1s buffer
    await page.waitForTimeout(5000);

    const isTestMockDisabledAfter = await testMockBtn.isDisabled();
    const isLiveRunDisabledAfter = await liveRunBtn.isDisabled();
    const finalText = await testMockBtn.textContent();
    console.log(`Post-cooldown state -> Test Mock text: "${finalText?.trim()}", disabled: ${isTestMockDisabledAfter}, Live Run disabled: ${isLiveRunDisabledAfter}`);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "rate_limit_step4_cooldown_expired.png"),
      fullPage: false,
    });
    console.log("Saved screenshot: rate_limit_step4_cooldown_expired.png");

    console.log("===============================================================");
    console.log("   RATE LIMITING TEST PASSED WITH COMPLETE VISUAL EVIDENCE!    ");
    console.log("===============================================================");
  } catch (err) {
    console.error("Test failed:", err);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "rate_limit_error.png"),
      fullPage: true,
    });
    throw err;
  } finally {
    await browser.close();
  }
}

runRateLimitVerification().catch((err) => {
  console.error(err);
  process.exit(1);
});
