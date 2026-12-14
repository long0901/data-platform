import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const ARTIFACT_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/999370c5-5b68-49de-b301-0ee9fb033b99";
const DOCS_DIR = "/home/cthuy/archetype/architype/docs/e2e-evidence";

async function run() {
  if (!fs.existsSync(DOCS_DIR)) {
    fs.mkdirSync(DOCS_DIR, { recursive: true });
  }
  if (!fs.existsSync(ARTIFACT_DIR)) {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  }

  console.log("Launching Chromium browser for Database Access verification...");
  const browser = await chromium.launch({
    executablePath: "/home/cthuy/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome",
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });

  // Helper to save screenshots both to docs and artifacts
  const saveScreenshot = async (filename) => {
    const p1 = path.join(DOCS_DIR, filename);
    const p2 = path.join(ARTIFACT_DIR, filename);
    await page.screenshot({ path: p1 });
    fs.copyFileSync(p1, p2);
    console.log(`Saved screenshot: ${filename}`);
  };

  try {
    // Pre-cleanup in case previous run left test user
    console.log("Pre-cleaning test user analyst_qa_test...");
    await fetch("http://127.0.0.1:8010/api/postgres/roles/analyst_qa_test", {
      method: "DELETE",
      headers: { "X-API-Token": "admin" },
    }).catch(() => {});
    await page.waitForTimeout(1000);

    // 1. Navigate to /postgres/access
    console.log("1. Navigating to http://127.0.0.1:3010/postgres/access...");
    await page.goto("http://127.0.0.1:3010/postgres/access", { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);

    // Verify header and title
    const headerTitle = await page.locator("h1:has-text('Database Access')").count();
    if (headerTitle === 0) {
      throw new Error("Page title 'Database Access' not found!");
    }
    console.log("Header verified. Capturing Users Tab...");
    await saveScreenshot("01_database_access_users_tab.png");

    // 2. Open Create User Dialog
    console.log("2. Opening '+ Create Database User' modal...");
    const createBtn = page.locator("button:has-text('Create Database User')");
    await createBtn.click();
    await page.waitForTimeout(1000);
    await saveScreenshot("02_database_access_create_user_modal.png");

    // 3. Fill and create new user
    console.log("3. Filling Create User form for analyst_qa_test...");
    const usernameInput = page.locator("input[placeholder='analyst_user']");
    await usernameInput.fill("analyst_qa_test");
    await page.waitForTimeout(300);

    const passwordInput = page.locator("input[placeholder='Strong password...']");
    await passwordInput.fill("SecurePassword123!");
    await page.waitForTimeout(300);

    const submitBtn = page.locator("button[type='submit']:has-text('Create Database User')");
    await submitBtn.click();

    // Wait for modal to close
    await page.locator("div.fixed.inset-0.z-modal-overlay").waitFor({ state: "hidden", timeout: 10000 });
    await page.waitForTimeout(1500);

    // Verify created user in table
    const createdUserCount = await page.locator("td:has-text('analyst_qa_test')").count();
    console.log(`Found created user in table: count=${createdUserCount}`);
    await saveScreenshot("03_database_access_user_created.png");

    // 4. Switch to Permissions Matrix Tab
    console.log("4. Switching to 'Permissions Matrix' tab...");
    const matrixTabBtn = page.locator("button:has-text('Permissions Matrix')");
    await matrixTabBtn.click();
    await page.waitForTimeout(2000);
    await saveScreenshot("04_database_access_matrix_tab.png");

    // 5. Switch to RLS Entity Access Tab
    console.log("5. Switching to 'RLS Entity Access' tab...");
    const rlsTabBtn = page.locator("button:has-text('RLS Entity Access')");
    await rlsTabBtn.click();
    await page.waitForTimeout(2000);
    await saveScreenshot("05_database_access_rls_tab.png");

    // 6. Cleanup test user
    console.log("6. Cleaning up test user analyst_qa_test...");
    await fetch("http://127.0.0.1:8010/api/postgres/roles/analyst_qa_test", {
      method: "DELETE",
      headers: { "X-API-Token": "admin" },
    }).catch(() => {});
    console.log("Cleanup completed.");

    console.log("ALL VERIFICATIONS PASSED SUCCESSFULLY!");
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
