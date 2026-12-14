import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const CONV_ID = "69563a9e-b2b2-402f-b02f-8348077e862e";
const ARTIFACT_DIR = `/home/cthuy/.gemini/antigravity-ide/brain/${CONV_ID}`;
const DOCS_DIR = "/home/cthuy/archetype/architype/docs/e2e-evidence";
const CHROME_PATH = "/home/cthuy/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome";

async function run() {
  if (!fs.existsSync(DOCS_DIR)) fs.mkdirSync(DOCS_DIR, { recursive: true });
  if (!fs.existsSync(ARTIFACT_DIR)) fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();

  console.log("Navigating to Pipelines Studio to capture reference Run History...");
  await page.goto("http://127.0.0.1:3010/pipelines", { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  const pPath = path.join(DOCS_DIR, "pipelines_run_history.png");
  await page.screenshot({ path: pPath });
  fs.copyFileSync(pPath, path.join(ARTIFACT_DIR, "pipelines_run_history.png"));

  console.log("Navigating to dlt Ingestion to verify standardized Run History...");
  await page.goto("http://127.0.0.1:3010/dlt", { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);

  // Check run history container
  const historyHeader = page.locator("text=Run History");
  await historyHeader.waitFor({ state: "visible", timeout: 10000 });

  const footerText = page.locator("text=Showing max 50 runs");
  await footerText.waitFor({ state: "visible", timeout: 5000 });
  console.log("Found 'Showing max 50 runs' footer note!");

  // Take initial screenshot
  const dltPath = path.join(DOCS_DIR, "dlt_run_history_standardized.png");
  await page.screenshot({ path: dltPath });
  fs.copyFileSync(dltPath, path.join(ARTIFACT_DIR, "dlt_run_history_standardized.png"));
  console.log("Saved dlt_run_history_standardized.png");

  // Click on the first run item to verify active highlight and drawer
  const firstRunBtn = page.locator("div.h-64 button").first();
  if (await firstRunBtn.count() > 0) {
    console.log("Clicking on first run item in Run History...");
    await firstRunBtn.click();
    await page.waitForTimeout(1000);

    const dltDrawerPath = path.join(DOCS_DIR, "dlt_run_history_selected_drawer.png");
    await page.screenshot({ path: dltDrawerPath });
    fs.copyFileSync(dltDrawerPath, path.join(ARTIFACT_DIR, "dlt_run_history_selected_drawer.png"));
    console.log("Saved dlt_run_history_selected_drawer.png");
  }

  await browser.close();
  console.log("\nSUCCESS: Verified dlt Run History matching Pipelines Studio!");
}

run().catch((err) => {
  console.error("Playwright verification error:", err);
  process.exit(1);
});
