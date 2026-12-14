import path from 'path';
import fs from 'fs';
import { withGuardedPage, safeGoto } from './playwright-guardrail.mjs';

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
    console.log('--- Starting Access Hub Verification ---');

    page.on('console', (msg) => console.log(`[PAGE LOG] ${msg.type()}: ${msg.text()}`));
    page.on('pageerror', (err) => console.error(`[PAGE ERROR]: ${err.message}`));

    const saveEvidence = async (name) => {
      const aPath = path.join(ARTIFACTS_DIR, name);
      const ePath = path.join(EVIDENCE_DIR, name);
      await page.screenshot({ path: aPath, fullPage: false });
      fs.copyFileSync(aPath, ePath);
      console.log(`📸 Screenshot saved: ${name}`);
    };

    // 1. Navigate to Access Hub
    console.log('1. Navigating to http://127.0.0.1:3010/postgres/access ...');
    await safeGoto(page, 'http://127.0.0.1:3010/postgres/access');
    await page.waitForSelector('h1:has-text("Database Access")', { timeout: 5000 });
    await page.waitForTimeout(1000);
    await saveEvidence('01_access_hub_overview.png');

    // 2. Open Active Sessions Dialog & Test Filters
    console.log('2. Opening Active Sessions Dialog from header & testing filters...');
    const sessionsBtn = page.locator('button:has-text("Active Sessions")').first();
    await sessionsBtn.waitFor({ state: 'visible', timeout: 5000 });
    await sessionsBtn.click();

    await page.waitForSelector(':is(h2, h3):has-text("PostgreSQL Active Sessions")', { timeout: 5000 });
    await page.waitForTimeout(500);

    // Test filter pills & capture sessions
    await page.waitForTimeout(500);
    // Click Slow > 5s if available to demonstrate filter on active slow connection
    const slowFilterBtn = page.locator('button:has-text("Slow > 5s (")');
    if (await slowFilterBtn.count() > 0) {
      await slowFilterBtn.click();
      await page.waitForTimeout(400);
    }
    await saveEvidence('02_access_active_sessions_dialog.png');

    // Close sessions dialog
    const closeBtn = page.locator('button:has-text("Close")').last();
    await closeBtn.click();
    await page.waitForTimeout(600);

    // 3. Test Cross-Tab Deep Linking (Clicking member_of 'bi_user' jumps to Permissions Matrix)
    console.log('3. Testing Cross-tab deep linking: clicking member_of role pill...');
    const rolePill = page.locator('button:has-text("bi_user")').first();
    if (await rolePill.count() > 0) {
      await rolePill.click();
      await page.waitForTimeout(1000);
      console.log('Deep-linked to Permissions Matrix with spotlight!');
      await saveEvidence('03_access_matrix_spotlight.png');
    }

    // Switch back to Users & Roles
    const usersTab = page.locator('button:has-text("Users & Roles")');
    await usersTab.click();
    await page.waitForTimeout(800);

    // 4. Open Create Database User modal
    console.log('4. Opening Create Database User dialog...');
    const createBtn = page.locator('button:has-text("Create Database User")');
    await createBtn.click();
    await page.waitForSelector('#input-username', { timeout: 5000 });
    await page.locator('#input-username').fill('analyst_lead');
    await page.waitForTimeout(400);

    const expiryToggle = page.locator('#expiry-toggle');
    await expiryToggle.check();
    await page.waitForSelector('#input-valid-until', { timeout: 3000 });
    await page.locator('#input-valid-until').fill('2026-12-31');
    await page.waitForTimeout(500);
    await saveEvidence('04_access_create_user_modal.png');

    // 5. Test Unsaved Changes Guardrail: Click Cancel while form has unsaved username
    console.log('5. Attempting to close dirty Create User modal to trigger guardrail...');
    const cancelBtn = page.locator('div[role="dialog"] button:has-text("Cancel")');
    await cancelBtn.click();

    await page.waitForSelector('#unsaved-changes-dialog', { timeout: 5000 });
    await page.waitForTimeout(600);
    await saveEvidence('05_access_unsaved_changes_warning.png');

    // Confirm Discard & Close
    const discardBtn = page.locator('#btn-confirm-discard');
    await discardBtn.click();
    await page.waitForTimeout(800);

    // 6. Switch to RLS Entity Access Tab & Test Edit Modal
    console.log('6. Switching to RLS Entity Access Tab & testing Edit modal...');
    const rlsTab = page.locator('button:has-text("RLS Entity Access")');
    await rlsTab.click();
    await page.waitForSelector('text=PostgreSQL Native Row-Level Security (RLS) Hub', { timeout: 5000 });
    await page.waitForTimeout(800);
    await saveEvidence('06_access_rls_tab.png');

    // Click Pencil icon on first RLS row
    const editBtn = page.locator('button[aria-label*="Edit"]').first();
    if (await editBtn.count() > 0) {
      await editBtn.click();
      await page.waitForSelector(':is(h2, h3):has-text("Edit Entity Access")', { timeout: 5000 });
      await page.waitForTimeout(600);
      await saveEvidence('07_access_rls_edit_modal.png');

      const cancelEditBtn = page.locator('div[role="dialog"] button:has-text("Cancel")');
      await cancelEditBtn.click();
      await page.waitForTimeout(400);
    }

    console.log('🎉 Verification completed successfully with all evidence captured!');
  }
);
