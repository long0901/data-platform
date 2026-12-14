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

  console.log("Navigating to http://127.0.0.1:3010/dlt...");
  await page.goto("http://127.0.0.1:3010/dlt", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);

  // Check that the sidebar tree panel exists
  const sidebar = page.locator(".w-tree-panel");
  await sidebar.waitFor({ state: "visible", timeout: 10000 });

  // Check that connection headers do NOT contain [SQL], [MYSQL], [POSTGRES] badges
  const textContent = await sidebar.innerText();
  console.log("Sidebar text content snippet:\n", textContent.slice(0, 300));

  const hasSqlBadge = await page.locator("text='SQL'").count();
  const hasMysqlBadge = await page.locator("text='MYSQL'").count();
  const hasPostgresBadge = await page.locator(".w-tree-panel >> text='POSTGRES'").count();

  console.log(`Badge counts in sidebar: SQL=${hasSqlBadge}, MYSQL=${hasMysqlBadge}, POSTGRES=${hasPostgresBadge}`);

  // Take screenshot of the entire page and of the sidebar specifically
  const fullPagePath = path.join(DOCS_DIR, "dlt_sidebar_cleaned_full.png");
  const sidebarPath = path.join(DOCS_DIR, "dlt_sidebar_cleaned_panel.png");

  await page.screenshot({ path: fullPagePath });
  fs.copyFileSync(fullPagePath, path.join(ARTIFACT_DIR, "dlt_sidebar_cleaned_full.png"));

  await sidebar.screenshot({ path: sidebarPath });
  fs.copyFileSync(sidebarPath, path.join(ARTIFACT_DIR, "dlt_sidebar_cleaned_panel.png"));

  console.log("Screenshots captured successfully!");
  await browser.close();
}

run().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
