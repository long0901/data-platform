import { chromium } from "playwright";
import path from "path";

const ARTIFACTS_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/dca12833-7301-419c-b6d8-bcc55852d371";

(async () => {
  let browser;
  try {
    console.log("Launching browser...");
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

    const errors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        errors.push(msg.text());
        console.log(`[BROWSER ERROR] ${msg.text()}`);
      }
    });
    page.on("pageerror", (err) => {
      errors.push(err.message);
      console.log(`[PAGE ERROR] ${err.message}`);
    });

    console.log("Navigating to /dbt with model=stg_orders and tab=yaml...");
    await page.goto("http://127.0.0.1:3010/dbt?model=stg_orders&tab=yaml", {
      waitUntil: "domcontentloaded",
      timeout: 10000,
    });

    console.log("Waiting for Model YAML tab content to render...");
    await page.waitForSelector("text=Declarative YAML Spec", { timeout: 10000 });
    console.log("Found 'Declarative YAML Spec' heading!");

    await page.waitForSelector("text=transformation/staging/stg_orders.yaml", { timeout: 10000 });
    console.log("Found file path badge: transformation/staging/stg_orders.yaml!");

    // Verify Action buttons
    await page.waitForSelector("button:has-text('Save Changes')", { timeout: 10000 });
    await page.waitForSelector("button:has-text('Save & Build')", { timeout: 10000 });
    await page.waitForSelector("button:has-text('Discard')", { timeout: 10000 });
    console.log("Found all action buttons: Save Changes, Save & Build, Discard!");

    // Wait a brief moment for Monaco Editor to hydrate/render
    await page.waitForTimeout(2000);

    const screenshotPath = path.join(ARTIFACTS_DIR, "34_dbt_model_yaml_tab.png");
    await page.screenshot({ path: screenshotPath, fullPage: false });
    console.log(`Saved screenshot to ${screenshotPath}`);

    // Verify tab switching to SQL Editor and back
    console.log("Testing tab switch to SQL Editor...");
    const sqlTab = page.locator("button, [role='tab']").filter({ hasText: /^SQL Editor$/ }).first();
    await sqlTab.click();
    await page.waitForSelector("text=Source Jinja SQL Template", { timeout: 5000 });
    console.log("Successfully switched to SQL Editor tab!");

    console.log("Testing tab switch back to Model YAML...");
    const yamlTab = page.locator("button, [role='tab']").filter({ hasText: /^Model YAML$/ }).first();
    await yamlTab.click();
    await page.waitForSelector("text=Declarative YAML Spec", { timeout: 5000 });
    console.log("Successfully switched back to Model YAML tab!");

    console.log(`Verification completed successfully. Total critical errors: ${errors.length}`);
    if (errors.length > 0) {
      console.warn("Errors noted:", errors);
    }
  } catch (err) {
    console.error("Test failed with error:", err);
    process.exitCode = 1;
  } finally {
    if (browser) {
      await browser.close();
    }
  }
})();
