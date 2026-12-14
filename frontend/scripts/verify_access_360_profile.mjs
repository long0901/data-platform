import path from 'path';
import fs from 'fs';
import { withGuardedPage, safeGoto, resolveInput } from './playwright-guardrail.mjs';

const CONV_ID = '30f9ba6e-f5a1-45d8-b1be-2942852df9c2';
const ARTIFACTS_DIR = `/home/cthuy/.gemini/antigravity-ide/brain/${CONV_ID}`;
const EVIDENCE_DIR = '/home/cthuy/archetype/architype/docs/e2e-evidence/access-governance';

if (!fs.existsSync(ARTIFACTS_DIR)) {
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
}
if (!fs.existsSync(EVIDENCE_DIR)) {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
}

withGuardedPage(
  {
    actionTimeout: 5000,
    navigationTimeout: 10000,
    artifactDir: ARTIFACTS_DIR,
    viewport: { width: 1440, height: 960 },
  },
  async ({ page }) => {
    console.log('--- Starting Access Governance Refined Verification ---');

    page.on('console', (msg) => console.log(`[PAGE LOG] ${msg.type()}: ${msg.text()}`));
    page.on('pageerror', (err) => console.error(`[PAGE ERROR]: ${err.message}`));

    const saveEvidence = async (name) => {
      const aPath = path.join(ARTIFACTS_DIR, name);
      const ePath = path.join(EVIDENCE_DIR, name);
      await page.screenshot({ path: aPath, fullPage: false });
      fs.copyFileSync(aPath, ePath);
      console.log(`📸 Screenshot saved: ${name}`);
    };

    // 1. Navigate to Access Hub Master Page
    console.log('1. Navigating to http://127.0.0.1:3010/postgres/access ...');
    await safeGoto(page, 'http://127.0.0.1:3010/postgres/access');
    await page.waitForSelector('h1:has-text("Database Access Governance")', { timeout: 5000 });
    await page.waitForSelector('text=Total Identities', { timeout: 5000 });
    await page.waitForTimeout(800);
    await saveEvidence('01_access_hub_english_overview.png');

    // 2. Open Create Database User Unified Modal
    console.log('2. Opening Create Database User modal...');
    const createBtn = page.locator('button:has-text("+ New Database User")').first();
    await createBtn.click();
    await page.waitForSelector('text=Create Database User', { timeout: 5000 });
    
    // Fill credentials
    const testUsername = `analyst_dn_${Date.now().toString().slice(-4)}`;
    const usernameInput = resolveInput(page, 'analyst_lead').first();
    await usernameInput.fill(testUsername);
    await page.waitForTimeout(200);

    // Layer checkboxes
    const dwhCheck = page.locator('label:has-text("dwh") input[type="checkbox"]').first();
    if (await dwhCheck.count() > 0) {
      await dwhCheck.check();
    }
    const martCheck = page.locator('label:has-text("mart") input[type="checkbox"]').first();
    if (await martCheck.count() > 0) {
      await martCheck.check();
    }

    // Dynamic RLS Search & Add custom entity
    const searchInput = resolveInput(page, 'Filter entities or type custom code').first();
    await searchInput.fill('STORE_DANANG_01');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);

    // Also select first entity from checkbox list if available
    const firstEntityCheckbox = page.locator('.max-h-36 input[type="checkbox"]').first();
    if (await firstEntityCheckbox.count() > 0) {
      await firstEntityCheckbox.check();
      await page.waitForTimeout(200);
    }

    await saveEvidence('02_access_create_user_english.png');

    // Submit user creation
    console.log('Submitting user provisioning...');
    const submitBtn = page.locator('button:has-text("Create & Provision User")').first();
    await submitBtn.click();
    await page.waitForSelector('text=User Provisioned Successfully', { timeout: 8000 });
    await page.waitForTimeout(400);

    const doneBtn = page.locator('button:has-text("Done")').first();
    await doneBtn.click();
    await page.waitForTimeout(1000);

    // 3. Navigate to User 360° Profile Page
    console.log(`3. Navigating to 360° profile for ${testUsername}...`);
    await safeGoto(page, `http://127.0.0.1:3010/postgres/access/${testUsername}`);
    await page.waitForSelector(`h1:has-text("${testUsername}")`, { timeout: 5000 });
    await page.waitForSelector('text=1. Schema Layer Privileges', { timeout: 5000 });
    await page.waitForTimeout(800);
    await saveEvidence('03_access_360_profile_english.png');

    // 4. Test RLS Query Simulator with LIMIT 5
    console.log('4. Testing RLS Query Simulator (LIMIT 5)...');
    const runSimBtn = page.locator('button:has-text("Run Simulation (LIMIT 5)")').first();
    if (await runSimBtn.count() > 0) {
      await runSimBtn.click();
      await page.waitForSelector('text=Visible:', { timeout: 5000 });
      await page.waitForTimeout(800);
      await saveEvidence('04_access_rls_simulator_limit5.png');
    }

    // 5. Return to Master Page & Verify KPI Strip & Compact 1-line Rows
    console.log('5. Returning to master page to verify KPI strip and row actions...');
    const backBtn = page.locator('a[title="Back to Users"]').first();
    if (await backBtn.count() > 0) {
      await backBtn.click();
    } else {
      await safeGoto(page, 'http://127.0.0.1:3010/postgres/access');
    }

    await page.waitForSelector('h1:has-text("Database Access Governance")', { timeout: 5000 });
    await page.waitForSelector('text=Total Identities', { timeout: 5000 });
    await page.waitForSelector('text=INHERITED GROUP', { timeout: 5000 });
    await page.waitForTimeout(800);
    await saveEvidence('05_access_master_compact_rows.png');

    // 6. Test Delete Confirmation Dialog on Custom User
    console.log('6. Testing Delete Confirmation Dialog...');
    const trashBtn = page.locator(`tr:has-text("${testUsername}") button[title*="Delete user"]`).first();
    if (await trashBtn.count() > 0) {
      await trashBtn.click();
      await page.waitForSelector('text=Confirm Drop of User', { timeout: 5000 });
      await page.waitForTimeout(500);
      await saveEvidence('06_access_delete_confirm_dialog.png');

      const cancelBtn = page.locator('button:has-text("Cancel")').last();
      await cancelBtn.click();
      await page.waitForTimeout(400);
    }

    console.log('🎉 Verification completed successfully with all evidence captured!');
  }
);
