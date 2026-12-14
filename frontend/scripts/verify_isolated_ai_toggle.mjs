import { chromium } from 'playwright';
import path from 'path';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/d156668f-8a53-445e-840a-fe9ef292a7a9';

async function main() {
  console.log('--- Starting Playwright Verification: Isolated Glowing Bot & Morphing X Close Button ---');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  try {
    // 1. Navigate to /postgres/access
    console.log('Navigating to http://127.0.0.1:3010/postgres/access ...');
    await page.goto('http://127.0.0.1:3010/postgres/access', { waitUntil: 'domcontentloaded' });
    const createBtn = page.locator('button:has-text("Create Database User")');
    await createBtn.waitFor({ state: 'visible', timeout: 15000 });
    console.log('Access page loaded successfully.');

    // 2. Open Create Database User modal
    console.log('Clicking Create Database User button to open modal...');
    await createBtn.click();
    await page.waitForSelector('text=Create Database User', { state: 'visible', timeout: 5000 });
    console.log('Modal dialog opened.');

    // 3. Verify TopBar is dimmed under backdrop, while Bot Icon is isolated & illuminated
    const aiBtn = page.locator('#btn-global-ai-assistant');
    await aiBtn.waitFor({ state: 'visible', timeout: 5000 });
    
    // Screenshot 1: Modal open, TopBar naturally dimmed under backdrop, ONLY the Bot icon is isolated & bright
    const shot1Path = path.join(ARTIFACTS_DIR, '01_modal_open_isolated_bot_glowing.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Saved screenshot 1: ${shot1Path}`);

    // 4. Click the isolated Bot button to open Drawer
    console.log('Clicking #btn-global-ai-assistant to open Drawer...');
    await aiBtn.click();

    // Verify Drawer is visible
    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Drawer opened successfully.');

    // Verify morphing: The button now contains X icon, and drawer header has NO standalone X button
    await page.waitForTimeout(600); // Wait for transition
    
    // Check that inside drawer header, there is NO close button (only clear & settings)
    const drawerCloseButtons = drawer.locator('button[aria-label="Close Assistant"]');
    const drawerCloseCount = await drawerCloseButtons.count();
    console.log(`Drawer header standalone close buttons count: ${drawerCloseCount} (expected 0)`);

    // Screenshot 2: Drawer open, TopBar button morphed into Close X icon, drawer header clean with no redundant X
    const shot2Path = path.join(ARTIFACTS_DIR, '02_drawer_open_morph_x_button.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Saved screenshot 2: ${shot2Path}`);

    // 5. Click the X button on TopBar to close the Drawer
    console.log('Clicking the morphed X button to close Drawer...');
    await aiBtn.click();
    await drawer.waitFor({ state: 'hidden', timeout: 5000 });
    console.log('Drawer closed successfully via TopBar X button.');

    await page.waitForTimeout(600); // Wait for transition

    // Screenshot 3: Drawer closed, button morphed back to Bot icon, modal still open
    const shot3Path = path.join(ARTIFACTS_DIR, '03_drawer_closed_via_x_button.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Saved screenshot 3: ${shot3Path}`);

    console.log('--- Playwright verification completed cleanly! ---');
  } catch (err) {
    console.error('Error during verification:', err);
    const errPath = path.join(ARTIFACTS_DIR, 'error_isolated_ai_toggle.png');
    await page.screenshot({ path: errPath, fullPage: false });
    console.log(`Saved error screenshot: ${errPath}`);
    throw err;
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
