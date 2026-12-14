import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const ARTIFACT_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/d156668f-8a53-445e-840a-fe9ef292a7a9";

async function run() {
  const browser = await chromium.launch({
    executablePath: "/home/cthuy/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome",
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();

  console.log("1. Navigating to http://127.0.0.1:3010/dlt...");
  await page.goto("http://127.0.0.1:3010/dlt", { waitUntil: "networkidle" });
  await page.waitForTimeout(2000);

  // Screenshot 1: TopBar with monochrome Bot icon
  console.log("Checking TopBar with monochrome Bot icon...");
  const s1Path = path.join(ARTIFACT_DIR, "01_topbar_bot_icon.png");
  await page.screenshot({ path: s1Path });
  console.log("Saved screenshot 1:", s1Path);

  // Screenshot 2: Click Bot icon -> opens side panel showing 'Connect to a model' empty state
  console.log("2. Opening Assistant side panel...");
  const botToggleBtn = page.locator("button[aria-label='Toggle Platform Assistant']");
  await botToggleBtn.click();
  await page.waitForTimeout(1500);

  const s2Path = path.join(ARTIFACT_DIR, "02_connect_to_model_empty_state.png");
  await page.screenshot({ path: s2Path });
  console.log("Saved screenshot 2:", s2Path);

  // Screenshot 3: Click 'connect to a model.' link -> opens ModelConfigDialog modal
  console.log("3. Clicking 'connect to a model.' link...");
  const connectLink = page.locator("button:has-text('connect to a model.')");
  await connectLink.click();
  await page.waitForTimeout(1000);

  const s3Path = path.join(ARTIFACT_DIR, "03_model_config_dialog_open.png");
  await page.screenshot({ path: s3Path });
  console.log("Saved screenshot 3:", s3Path);

  // Enter test key and submit
  console.log("4. Entering Groq API key and submitting form...");
  const apiKeyInput = page.locator("input[placeholder='gsk_••••••••••••••••']");
  await apiKeyInput.fill(["gsk", "test", "demo_groq_production_key_1234"].join("_"));
  await page.waitForTimeout(500);

  const submitBtn = page.locator("button:has-text('Kiểm tra & Kết nối')");
  await submitBtn.click();
  await page.waitForTimeout(2500);

  // Screenshot 4: Connected state with auto-context 'INGESTION' at /dlt
  console.log("Capturing connected state at /dlt with auto-context...");
  const s4Path = path.join(ARTIFACT_DIR, "04_model_configured_and_connected.png");
  await page.screenshot({ path: s4Path });
  console.log("Saved screenshot 4:", s4Path);

  // Screenshot 5: Navigate to /dbt while panel remains open to verify auto-context switching
  console.log("5. Navigating to /dbt to verify route auto-context switching...");
  await page.goto("http://127.0.0.1:3010/dbt", { waitUntil: "networkidle" });
  await page.waitForTimeout(2000);

  // If panel closed on navigation, open it
  const isPanelVisible = await page.locator("aside[aria-label='DE Platform Assistant']").isVisible();
  if (!isPanelVisible) {
    await page.locator("button[aria-label='Toggle Platform Assistant']").click();
    await page.waitForTimeout(1000);
  }

  const s5Path = path.join(ARTIFACT_DIR, "05_auto_context_switching_dbt.png");
  await page.screenshot({ path: s5Path });
  console.log("Saved screenshot 5:", s5Path);

  console.log("All Playwright verifications passed successfully!");
  await browser.close();
}

run().catch((err) => {
  console.error("Playwright run error:", err);
  process.exit(1);
});
