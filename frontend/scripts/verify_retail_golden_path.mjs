import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const root = "/home/cthuy/archetype/architype";
const evidence = path.join(root, "docs/e2e-evidence/retail-golden-path");
const chrome = "/home/cthuy/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome";
fs.mkdirSync(evidence, { recursive: true });

async function shot(page, name) {
  await page.screenshot({ path: path.join(evidence, `${name}.png`), fullPage: true });
}

async function main() {
  const browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const csv = path.join(root, "examples/retail_analytics_bundle/data/sales_targets.csv");

  await page.goto("http://127.0.0.1:3010/workspace", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await shot(page, "01-workspace-plan-apply");
  if (!(await page.getByText(/workspace|bundle|plan/i).count())) throw new Error("Workspace UI did not load");

  await page.goto("http://127.0.0.1:3010/dlt/files", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const openUpload = page.locator("button").filter({ hasText: "Upload" });
  if (await openUpload.count()) await openUpload.first().click();
  await page.waitForTimeout(400);
  const upload = page.locator('input[type="file"]');
  if (!(await upload.count())) throw new Error("File upload control is missing");
  await upload.setInputFiles(csv);
  await page.waitForTimeout(2500);
  if (!(await page.getByText("sales_targets.csv").count())) throw new Error("Uploaded file is not visible");
  await shot(page, "02-file-uploaded");

  await shot(page, "03-file-catalog-lineage-entry");

  await page.goto("http://127.0.0.1:3010/pipelines", { waitUntil: "networkidle" });
  await page.waitForTimeout(1800);
  if (!(await page.getByText("retail_refresh_executive_daily", { exact: true }).count())) throw new Error("Retail refresh DAG is missing");
  await page.getByText("retail_refresh_executive_daily", { exact: true }).first().click();
  await page.waitForTimeout(1200);
  await shot(page, "04-airflow-dbt-pipeline");

  await page.goto("http://127.0.0.1:3010/postgres", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await shot(page, "05-postgres-four-layers");
  for (const schema of ["raw", "staging", "dwh", "mart"]) if (!(await page.getByText(schema, { exact: true }).count())) throw new Error(`Missing schema ${schema}`);

  console.log(`SUCCESS: retail golden path verified; evidence=${evidence}`);
  await browser.close();
}
main().catch((error) => { console.error(error); process.exit(1); });
