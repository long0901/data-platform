import { chromium } from "playwright";
import path from "path";
import fs from "fs";

const ARTIFACT_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/d156668f-8a53-445e-840a-fe9ef292a7a9";
if (!fs.existsSync(ARTIFACT_DIR)) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
}

async function run() {
  console.log("Starting Browser Automation E2E Verification for Ingestion Studio...");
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
    // 1. Visit Ingestion Catalog Dashboard (Empty / Overview State)
    console.log("Navigating to http://localhost:3010/dlt ...");
    await page.goto("http://localhost:3010/dlt", { waitUntil: "networkidle" });
    await page.waitForSelector("text=dlt Ingestion Studio", { timeout: 10000 });
    await page.waitForTimeout(1000);

    const catalogPath = path.join(ARTIFACT_DIR, "catalog_dashboard.png");
    await page.screenshot({ path: catalogPath });
    console.log(`✓ Captured Catalog Dashboard screenshot: ${catalogPath}`);

    // 2. Select Source 'mysql_orders'
    console.log("Clicking on 'mysql_orders' source card...");
    const orderBtn = page.locator('button:has-text("mysql_orders")').first();
    await orderBtn.click();
    await page.waitForURL(/source=mysql_orders/, { timeout: 10000 });
    await page.waitForTimeout(1500);

    // Verify Header KPIs and Lineage
    await page.waitForSelector("text=Total Records", { timeout: 8000 });
    await page.waitForSelector("text=Table Size", { timeout: 8000 });
    await page.waitForSelector("text=Downstream dbt Transformations", { timeout: 8000 });

    const overviewPath = path.join(ARTIFACT_DIR, "source_detail_overview.png");
    await page.screenshot({ path: overviewPath });
    console.log(`✓ Captured Source Detail Overview screenshot: ${overviewPath}`);

    // 3. Tab 2: Data Preview
    console.log("Testing Tab 2: Data Preview...");
    await page.click('button:has-text("Data Preview")');
    await page.waitForTimeout(2000);
    await page.waitForSelector("text=Target Schema:", { timeout: 8000 });
    const previewPath = path.join(ARTIFACT_DIR, "tab_data_preview.png");
    await page.screenshot({ path: previewPath });
    console.log(`✓ Captured Data Preview screenshot: ${previewPath}`);

    // 4. Tab 3: Source YAML
    console.log("Testing Tab 3: Source YAML...");
    await page.click('button:has-text("Source YAML")');
    await page.waitForTimeout(2000);
    await page.waitForSelector("text=ingestion/mysql_orders.yaml", { timeout: 8000 });
    const yamlPath = path.join(ARTIFACT_DIR, "tab_source_yaml.png");
    await page.screenshot({ path: yamlPath });
    console.log(`✓ Captured Source YAML screenshot: ${yamlPath}`);

    // 5. Tab 4: Execution & Logs
    console.log("Testing Tab 4: Execution & Logs...");
    await page.click('button:has-text("Execution & Logs")');
    await page.waitForTimeout(2000);
    // Click View Logs on first run if available
    const viewLogsBtn = page.locator('button:has-text("View Logs")').first();
    if (await viewLogsBtn.isVisible()) {
      console.log("Expanding first execution run inline log...");
      await viewLogsBtn.click();
      await page.waitForTimeout(1500);
    }
    const executionPath = path.join(ARTIFACT_DIR, "tab_execution_logs.png");
    await page.screenshot({ path: executionPath });
    console.log(`✓ Captured Execution & Logs screenshot: ${executionPath}`);

    // 6. Tab 5: Ingestion Packages
    console.log("Testing Tab 5: Ingestion Packages...");
    await page.click('button:has-text("Ingestion Packages")');
    await page.waitForTimeout(2000);
    const viewDetailsBtn = page.locator('button:has-text("View Details")').first();
    if (await viewDetailsBtn.isVisible()) {
      console.log("Opening LoadPackageDetailModal via 'View Details' button...");
      await viewDetailsBtn.click();
      await page.waitForSelector("text=dlt Load Package Details", { timeout: 8000 });
      await page.waitForTimeout(1000);

      const modalPath = path.join(ARTIFACT_DIR, "load_package_detail_modal.png");
      await page.screenshot({ path: modalPath });
      console.log(`✓ Captured LoadPackageDetailModal screenshot: ${modalPath}`);

      // Close modal
      const closeBtn = page.locator('button[aria-label="Close"]').first();
      if (await closeBtn.isVisible()) {
        await closeBtn.click();
      }
    }

    console.log("All browser verification tests passed successfully!");
  } catch (err) {
    console.error("Test failure:", err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

run();
