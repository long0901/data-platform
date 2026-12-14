import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const DOCS_DIR = "/home/cthuy/archetype/architype/docs/e2e-evidence";
const ARTIFACT_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/6a6f8f55-8871-4fbf-b886-32ad5cbc7569";
const CHROME_PATH = "/home/cthuy/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome";
const DASHBOARD_ID = 36;
const METABASE_URL = "http://127.0.0.1:3020";

async function run() {
  if (!fs.existsSync(DOCS_DIR)) {
    fs.mkdirSync(DOCS_DIR, { recursive: true });
  }

  // 1. Get session token via API
  console.log("Authenticating with Metabase API...");
  const loginRes = await fetch(`${METABASE_URL}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: "admin@example.com",
      password: "admin!Archetype2026"
    })
  });
  const sessionData = await loginRes.json();
  const sessionToken = sessionData.id;
  console.log("Got Metabase session:", sessionToken.slice(0, 8) + "...");

  console.log("Launching Chromium browser...");
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });

  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 }
  });

  // Set Metabase session cookie
  await context.addCookies([
    {
      name: "metabase.SESSION",
      value: sessionToken,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: false,
      secure: false,
      sameSite: "Lax"
    }
  ]);

  const page = await context.newPage();

  console.log(`Navigating to Dashboard #${DASHBOARD_ID}...`);
  await page.goto(`${METABASE_URL}/dashboard/${DASHBOARD_ID}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(4000);

  // Tab 1: Overview
  console.log("Capturing Tab 1: Overview...");
  const s1Path = path.join(DOCS_DIR, "03_metabase_retail_dashboard_overview.png");
  const s1Artifact = path.join(ARTIFACT_DIR, "03_metabase_retail_dashboard_overview.png");
  await page.screenshot({ path: s1Path, fullPage: true });
  fs.copyFileSync(s1Path, s1Artifact);

  // Real filter smoke test: baseline GMV must change when the region widget is used.
  const baselineGmv = await page.getByText(/₫817\.3M/).count();
  const regionFilter = page.getByRole("button", { name: "Khu Vực" });
  await regionFilter.click();
  // Remove any value retained by Metabase from a previous browser session.
  const staleNorth = page.locator('[role="dialog"] [data-testid="North-filter-value"]');
  if (await staleNorth.isChecked().catch(() => false)) await staleNorth.click();
  await page.locator('[role="dialog"]').locator('[data-testid="NORTH-filter-value"]').click();
  await page.locator('[role="dialog"]').getByRole("button", { name: /Update filter|Add filter/ }).click();
  await page.waitForTimeout(2500);
  console.log("Filtered GMV text:", (await page.locator("body").innerText()).match(/Tổng GMV[\s\S]{0,80}/)?.[0]);
  if (baselineGmv && (await page.getByText(/₫817\.3M/).count())) {
    throw new Error("Region filter did not change the executive GMV KPI");
  }
  const filteredPath = path.join(DOCS_DIR, "03b_metabase_retail_dashboard_region_north.png");
  await page.screenshot({ path: filteredPath, fullPage: true });
  // Reload without query parameters before switching tabs so screenshots
  // represent the default dashboard state.
  await page.goto(`${METABASE_URL}/dashboard/${DASHBOARD_ID}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(2500);

  // List all elements with text
  const elements = await page.locator("a, button, div, span").evaluateAll(els => 
    els.map(e => ({ tag: e.tagName, text: e.innerText?.trim(), role: e.getAttribute("role") }))
       .filter(e => e.text && (e.text.includes("Sales") || e.text.includes("Overview") || e.text.includes("Product")))
  );
  console.log("Found matching elements:", elements.slice(0, 10));

  // Tab 2: Hiệu Quả Kinh Doanh & Khu Vực
  console.log("Switching to Tab 2: Hiệu Quả Kinh Doanh & Khu Vực...");
  const tab2 = page.locator("a:has-text('Hiệu Quả Kinh Doanh & Khu Vực'), [role='tab']:has-text('Hiệu Quả Kinh Doanh & Khu Vực'), div:has-text('Hiệu Quả Kinh Doanh & Khu Vực')").last();
  await tab2.waitFor({ state: "visible", timeout: 8000 });
  await tab2.click();
  await page.waitForTimeout(3500);
  console.log("Capturing Tab 2: Hiệu Quả Kinh Doanh & Khu Vực...");
  const s2Path = path.join(DOCS_DIR, "04_metabase_retail_dashboard_sales.png");
  const s2Artifact = path.join(ARTIFACT_DIR, "04_metabase_retail_dashboard_sales.png");
  await page.screenshot({ path: s2Path, fullPage: true });
  fs.copyFileSync(s2Path, s2Artifact);

  // Tab 3: Lợi Nhuận Sản Phẩm & Khách Hàng
  console.log("Switching to Tab 3: Lợi Nhuận Sản Phẩm & Khách Hàng...");
  const tab3 = page.locator("a:has-text('Lợi Nhuận Sản Phẩm & Khách Hàng'), [role='tab']:has-text('Lợi Nhuận Sản Phẩm & Khách Hàng'), div:has-text('Lợi Nhuận Sản Phẩm & Khách Hàng')").last();
  await tab3.waitFor({ state: "visible", timeout: 8000 });
  await tab3.click();
  await page.waitForTimeout(3500);
  console.log("Capturing Tab 3: Lợi Nhuận Sản Phẩm & Khách Hàng...");
  const s3Path = path.join(DOCS_DIR, "05_metabase_retail_dashboard_products.png");
  const s3Artifact = path.join(ARTIFACT_DIR, "05_metabase_retail_dashboard_products.png");
  await page.screenshot({ path: s3Path, fullPage: true });
  fs.copyFileSync(s3Path, s3Artifact);




  await browser.close();
  console.log("Verification completed successfully!");
}

run().catch(err => {
  console.error("Verification failed:", err);
  process.exit(1);
});
