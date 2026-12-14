import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/d156668f-8a53-445e-840a-fe9ef292a7a9';

async function main() {
  console.log('--- Starting Playwright UI Verification: Modal Open AI Access & Inherited Role Q&A ---');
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
    console.log('Clicking Create Database User button to open dialog...');
    await createBtn.click();
    await page.waitForSelector('text=Create Database User', { state: 'visible', timeout: 5000 });
    console.log('Create Database User modal opened.');

    // 3. Verify AI button on TopBar is crisp and visible above modal backdrop
    const aiBtn = page.locator('#btn-global-ai-assistant');
    await aiBtn.waitFor({ state: 'visible', timeout: 5000 });
    
    // Screenshot 1: Modal open, AI Assistant button shining on TopBar
    const shot1Path = path.join(ARTIFACTS_DIR, '01_modal_open_ai_button_crisp.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Saved screenshot: ${shot1Path}`);

    // 4. Click the AI Assistant button on TopBar while modal is OPEN
    console.log('Clicking #btn-global-ai-assistant on TopBar while modal is open...');
    await aiBtn.click();

    // Verify Drawer opens and overlays the modal
    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: 'visible', timeout: 5000 });
    console.log('AI Assistant drawer opened successfully over the modal dialog.');

    // Screenshot 2: AI Drawer slid out over the modal
    const shot2Path = path.join(ARTIFACTS_DIR, '02_drawer_opened_over_modal.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Saved screenshot: ${shot2Path}`);

    // 5. Ask question about Inherited Base Role for analyst
    const question = 'Inherited Base Role là gì và tôi nên chọn role nào cho analyst?';
    console.log(`Submitting question: "${question}" ...`);
    
    const inputLocator = page.locator('input[placeholder*="Ask anything"], #input-assistant-query');
    await inputLocator.waitFor({ state: 'visible', timeout: 5000 });
    await inputLocator.fill(question);
    await inputLocator.press('Enter');

    // 6. Wait for AI response (allow up to 30s for multi-stage LLM pipeline)
    console.log('Waiting for AI multi-stage synthesis response...');
    await page.waitForSelector('.markdown-content', { state: 'visible', timeout: 30000 });
    
    // Additional wait for markdown rendering completion
    await page.waitForTimeout(2000);

    // Screenshot 3: AI response explaining Inherited Base Role in Vietnamese markdown
    const shot3Path = path.join(ARTIFACTS_DIR, '03_ai_explanation_inherited_role.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Saved screenshot: ${shot3Path}`);

    // 7. Check if evidence accordion exists and expand it
    const evidenceTrigger = page.locator('button:has-text("View Evidence")').first();
    if (await evidenceTrigger.count() > 0) {
      console.log('Expanding Evidence Accordion...');
      await evidenceTrigger.click();
      await page.waitForTimeout(1000);
      const shot4Path = path.join(ARTIFACTS_DIR, '04_evidence_blueprint_details.png');
      await page.screenshot({ path: shot4Path, fullPage: false });
      console.log(`Saved screenshot: ${shot4Path}`);
    }

    console.log('--- Playwright verification completed successfully! ---');
  } catch (err) {
    console.error('Error during verification:', err);
    const errPath = path.join(ARTIFACTS_DIR, 'error_modal_ai_verification.png');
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
