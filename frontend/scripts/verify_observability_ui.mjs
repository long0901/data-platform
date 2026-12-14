import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const ARTIFACT_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/65b11b8c-f560-4a12-9d20-853c422eb345";
const DOCS_DIR = "/home/cthuy/archetype/architype/docs/e2e-evidence";

async function run() {
  if (!fs.existsSync(DOCS_DIR)) {
    fs.mkdirSync(DOCS_DIR, { recursive: true });
  }

  const browser = await chromium.launch({
    executablePath: "/home/cthuy/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome",
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });

  // 1. Check Data Platform AppShell Top Bar Header with both Metabase and Grafana
  console.log("Navigating to Data Platform Web (http://127.0.0.1:3010/postgres)...");
  await page.goto("http://127.0.0.1:3010/postgres", { waitUntil: "networkidle" });
  await page.waitForTimeout(2000);

  const metabaseBtn = page.locator("header a:has-text('Metabase')");
  const grafanaBtn = page.locator("header a:has-text('Grafana')");
  const airflowBtn = page.locator("header a:has-text('Airflow')");

  const mbCount = await metabaseBtn.count();
  const gfCount = await grafanaBtn.count();
  const afCount = await airflowBtn.count();
  console.log(`Found buttons: Metabase=${mbCount}, Grafana=${gfCount}, Airflow=${afCount}`);

  if (mbCount === 0 || gfCount === 0 || afCount === 0) {
    throw new Error("Missing Metabase, Grafana, or Airflow launcher button in header!");
  }

  console.log("Capturing 01_app_shell_header_metabase_grafana_airflow.png...");
  const s1Path1 = path.join(DOCS_DIR, "01_app_shell_header_metabase_grafana_airflow.png");
  const s1Path2 = path.join(ARTIFACT_DIR, "01_app_shell_header_metabase_grafana_airflow.png");
  await page.screenshot({ path: s1Path1 });
  fs.copyFileSync(s1Path1, s1Path2);

  // 2. Check Grafana Login / Dashboard
  console.log("Navigating to Grafana (http://127.0.0.1:3030)...");
  await page.goto("http://127.0.0.1:3030/login", { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);

  // Perform login
  await page.fill("input[name='user']", "admin");
  await page.fill("input[name='password']", "admin");
  await page.click("button[type='submit']");
  await page.waitForTimeout(2000);

  // Open Platform Overview Dashboard
  console.log("Opening Platform Overview Dashboard...");
  await page.goto("http://127.0.0.1:3030/d/dp-platform-overview/platform-overview", { waitUntil: "networkidle" });
  await page.waitForTimeout(3000);

  console.log("Capturing 02_grafana_platform_overview_dashboard.png...");
  const s2Path1 = path.join(DOCS_DIR, "02_grafana_platform_overview_dashboard.png");
  const s2Path2 = path.join(ARTIFACT_DIR, "02_grafana_platform_overview_dashboard.png");
  await page.screenshot({ path: s2Path1 });
  fs.copyFileSync(s2Path1, s2Path2);

  // Open PostgreSQL 18 Warehouse Dashboard
  console.log("Opening PostgreSQL 18 Warehouse Dashboard...");
  await page.goto("http://127.0.0.1:3030/d/dp-postgres-warehouse/postgresql-18-warehouse", { waitUntil: "networkidle" });
  await page.waitForTimeout(3000);

  console.log("Capturing 03_grafana_postgres_warehouse_dashboard.png...");
  const s3Path1 = path.join(DOCS_DIR, "03_grafana_postgres_warehouse_dashboard.png");
  const s3Path2 = path.join(ARTIFACT_DIR, "03_grafana_postgres_warehouse_dashboard.png");
  await page.screenshot({ path: s3Path1 });
  fs.copyFileSync(s3Path1, s3Path2);

  console.log("Observability verification completed successfully!");
  await browser.close();
}

run().catch((err) => {
  console.error("Observability verification failed:", err);
  process.exit(1);
});
