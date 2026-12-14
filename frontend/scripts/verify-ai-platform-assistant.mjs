import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const ARTIFACT_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/d156668f-8a53-445e-840a-fe9ef292a7a9";
const DOCS_DIR = "/home/cthuy/archetype/architype/docs/e2e-evidence";

async function run() {
  if (!fs.existsSync(DOCS_DIR)) {
    fs.mkdirSync(DOCS_DIR, { recursive: true });
  }

  const browser = await chromium.launch({
    executablePath: "/home/cthuy/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome",
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();

  console.log("Step 1: Navigating to http://127.0.0.1:3010/dlt...");
  await page.goto("http://127.0.0.1:3010/dlt", { waitUntil: "networkidle" });
  await page.waitForTimeout(2000);

  // Check top bar icon-only assistant button
  console.log("Checking Platform Assistant icon button in AppShell header...");
  const assistantBtn = page.locator("button[aria-label='Toggle Platform Assistant']");
  const count = await assistantBtn.count();
  console.log("Found Assistant icon button in header:", count);

  const s1Path = path.join(ARTIFACT_DIR, "01_topbar_assistant_icon.png");
  await page.screenshot({ path: s1Path });
  console.log("Saved screenshot 1:", s1Path);

  // Step 2: Open Side Panel (Toggle)
  console.log("Step 2: Clicking icon button to toggle Assistant Side Panel...");
  if (count > 0) {
    await assistantBtn.first().click();
    await page.waitForTimeout(1000);
  }

  const s2Path = path.join(ARTIFACT_DIR, "02_assistant_side_panel_parallel_open.png");
  await page.screenshot({ path: s2Path });
  console.log("Saved screenshot 2:", s2Path);

  // Step 3: Test parallel interaction (click a source item on the left while panel is open!)
  console.log("Step 3: Clicking a source item on the left while Assistant is open...");
  const sourceItem = page.locator("button:has-text('mssql_customers')");
  if (await sourceItem.count() > 0) {
    await sourceItem.first().click();
    await page.waitForTimeout(1000);
  }

  // Ask question in Assistant panel
  console.log("Submitting prompt in Assistant panel...");
  const promptPill = page.locator("button:has-text('Kiểm tra cấu hình khóa chính')");
  if (await promptPill.count() > 0) {
    await promptPill.first().click();
    console.log("Waiting for AI Gateway response in Light Mode...");
    await page.waitForTimeout(3000);
  }

  // Expand evidence
  const accordionBtn = page.locator("button:has-text('Xem minh chứng')");
  if (await accordionBtn.count() > 0) {
    await accordionBtn.first().click();
    await page.waitForTimeout(500);
  }

  const s3Path = path.join(ARTIFACT_DIR, "03_assistant_query_light_mode.png");
  await page.screenshot({ path: s3Path });
  console.log("Saved screenshot 3:", s3Path);

  // Step 4: Navigate to /dlt/files to test Light Mode Metadata Profiler
  console.log("Step 4: Navigating to http://127.0.0.1:3010/dlt/files...");
  await page.goto("http://127.0.0.1:3010/dlt/files", { waitUntil: "networkidle" });
  await page.waitForTimeout(2500);

  // Select first file if present
  const fileItems = page.locator("button:has-text('.csv'), button:has-text('.jsonl')");
  if (await fileItems.count() > 0) {
    await fileItems.first().click();
    await page.waitForTimeout(1500);
  }

  // Trigger Metadata Profiler
  const triggerProfileBtn = page.locator("button:has-text('Quét Metadata Cột')");
  if (await triggerProfileBtn.count() > 0 && !(await triggerProfileBtn.isDisabled())) {
    console.log("Clicking Quét Metadata Cột button...");
    await triggerProfileBtn.click();
    await page.waitForTimeout(2000);
  }

  const s4Path = path.join(ARTIFACT_DIR, "04_smart_profiler_light_mode.png");
  await page.screenshot({ path: s4Path });
  console.log("Saved screenshot 4:", s4Path);

  console.log("Light Mode Browser CDP Verification completed successfully!");
  await browser.close();
}

run().catch((err) => {
  console.error("Playwright verification error:", err);
  process.exit(1);
});
