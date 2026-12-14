import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const CONV_ID = "65b11b8c-f560-4a12-9d20-853c422eb345";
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

  console.log("=== VERIFYING /dlt/files STUDIO LAYOUT ===");

  // 1. Check Empty State
  console.log("Navigating to http://127.0.0.1:3010/dlt/files...");
  await page.goto("http://127.0.0.1:3010/dlt/files", { waitUntil: "networkidle" });
  await page.waitForTimeout(2000);

  const titleCount = await page.locator("h3:has-text('File Ingestion Studio')").count();
  const graphCount = await page.locator(".react-flow").count();
  console.log(`Initial Load -> Title visible: ${titleCount > 0}, Lineage Graphs visible: ${graphCount} (Expect 0)`);

  if (titleCount === 0) {
    throw new Error("Empty state title 'File Ingestion Studio' not found!");
  }
  if (graphCount > 0) {
    throw new Error("Lineage Graph must be hidden when in empty state!");
  }

  const s1Path1 = path.join(DOCS_DIR, "files_studio_01_empty.png");
  const s1Path2 = path.join(ARTIFACT_DIR, "files_studio_01_empty.png");
  await page.screenshot({ path: s1Path1 });
  fs.copyFileSync(s1Path1, s1Path2);
  console.log("Captured: files_studio_01_empty.png");

  // 2. Select a file from the sidebar
  const fileItems = page.locator("button[title*='File:']");
  const count = await fileItems.count();
  console.log(`Found ${count} file items in sidebar`);

  if (count > 0) {
    console.log("Clicking the first file item in sidebar...");
    await fileItems.first().click();
    await page.waitForTimeout(3000);

    const selectedGraphCount = await page.locator(".react-flow").count();
    console.log(`Selected State -> Lineage Graphs visible: ${selectedGraphCount}`);

    const s2Path1 = path.join(DOCS_DIR, "files_studio_02_selected_preview.png");
    const s2Path2 = path.join(ARTIFACT_DIR, "files_studio_02_selected_preview.png");
    await page.screenshot({ path: s2Path1 });
    fs.copyFileSync(s2Path1, s2Path2);
    console.log("Captured: files_studio_02_selected_preview.png");

    // Check Overview tab
    console.log("Switching to Overview & Schema tab...");
    const overviewTab = page.locator("button:has-text('Overview & Schema')");
    if (await overviewTab.count() > 0) {
      await overviewTab.click();
      await page.waitForTimeout(1500);
      const s3Path1 = path.join(DOCS_DIR, "files_studio_03_overview_schema.png");
      const s3Path2 = path.join(ARTIFACT_DIR, "files_studio_03_overview_schema.png");
      await page.screenshot({ path: s3Path1 });
      fs.copyFileSync(s3Path1, s3Path2);
      console.log("Captured: files_studio_03_overview_schema.png");
    }

    // Check YAML tab
    console.log("Switching to Ingestion Spec tab...");
    const yamlTab = page.locator("button:has-text('Ingestion Spec')");
    if (await yamlTab.count() > 0) {
      await yamlTab.click();
      await page.waitForTimeout(1500);
      const s4Path1 = path.join(DOCS_DIR, "files_studio_04_spec_yaml.png");
      const s4Path2 = path.join(ARTIFACT_DIR, "files_studio_04_spec_yaml.png");
      await page.screenshot({ path: s4Path1 });
      fs.copyFileSync(s4Path1, s4Path2);
      console.log("Captured: files_studio_04_spec_yaml.png");
    }
  }

  console.log("SUCCESS: /dlt/files Studio verification completed!");
  await browser.close();
}

run().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
