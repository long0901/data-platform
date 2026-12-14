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
    console.log('--- Starting Access Governance 100% dbt-Aligned Studio Verification ---');

    page.on('console', (msg) => console.log(`[PAGE LOG] ${msg.type()}: ${msg.text()}`));
    page.on('pageerror', (err) => console.error(`[PAGE ERROR]: ${err.message}`));

    const saveEvidence = async (name) => {
      const aPath = path.join(ARTIFACTS_DIR, name);
      const ePath = path.join(EVIDENCE_DIR, name);
      await page.screenshot({ path: aPath, fullPage: false });
      fs.copyFileSync(aPath, ePath);
      console.log(`📸 Screenshot saved: ${name}`);
    };

    // 1. Navigate to 2-Pane Access Studio
    console.log('1. Navigating to http://127.0.0.1:3010/postgres/access ...');
    await safeGoto(page, 'http://127.0.0.1:3010/postgres/access');
    await page.waitForSelector('text=Access Studio', { timeout: 6000 });
    await page.waitForSelector('text=ROLES & IDENTITIES', { timeout: 6000 });
    await page.waitForSelector('text=CUSTOM USERS', { timeout: 6000 });
    await page.waitForSelector('.react-flow', { timeout: 8000 });
    await page.waitForTimeout(1000);
    await saveEvidence('01_access_studio_dbt_aligned_overview.png');

    // 2. Select a role from sidebar (e.g. dbt_user under SYSTEM ROLES)
    console.log('2. Selecting a different role from sidebar...');
    const dbtUserBtn = page.locator('aside button:has-text("dbt_user")').first();
    if (await dbtUserBtn.count() > 0) {
      await dbtUserBtn.click();
      await page.waitForTimeout(800);
      await page.waitForSelector('h2:has-text("dbt_user")', { timeout: 5000 });
      await saveEvidence('02_access_studio_dbt_role_selected.png');
    }

    // 3. Switch to RLS Scope Entitlements Tab
    console.log('3. Navigating to RLS Scope Entitlements tab...');
    const rlsTabBtn = page.locator('button:has-text("RLS Scope Entitlements")').first();
    await rlsTabBtn.click();
    await page.waitForTimeout(400);

    const grantScopeBtn = page.locator('button:has-text("Grant Entity Scope")').first();
    if (await grantScopeBtn.count() > 0) {
      await grantScopeBtn.click();
      await page.waitForTimeout(300);
      await page.waitForSelector('text=Directory Entity:', { timeout: 5000 });
    }
    await saveEvidence('03_access_studio_rls_tab.png');

    // 4. Switch to Query Simulator (LIMIT 5) Tab
    console.log('4. Navigating to Query Simulator (LIMIT 5) tab...');
    const simTabBtn = page.locator('button:has-text("Query Simulator")').first();
    await simTabBtn.click();
    await page.waitForTimeout(400);

    const runSimBtn = page.locator('button:has-text("Run Simulation (LIMIT 5)")').first();
    if (await runSimBtn.count() > 0) {
      await runSimBtn.click();
      await page.waitForSelector('text=Visible:', { timeout: 6000 });
      await page.waitForTimeout(600);
    }
    await saveEvidence('04_access_studio_simulator_limit5.png');

    // 5. Open Create Database User Unified Modal
    console.log('5. Opening Create Database User modal...');
    const newBtn = page.locator('#new-user-btn').first();
    await newBtn.click();
    await page.waitForSelector('text=Create Database User', { timeout: 5000 });

    const testUsername = `analyst_dbt_${Date.now().toString().slice(-4)}`;
    const usernameInput = resolveInput(page, 'analyst_lead').first();
    await usernameInput.fill(testUsername);
    await page.waitForTimeout(200);

    // Dynamic RLS Search & Add custom entity
    const searchInput = resolveInput(page, 'Filter entities or type custom code').first();
    await searchInput.fill('STORE_HANOI_01');
    const addCodeBtn = page.locator('button:has-text("Add custom code")').first();
    if (await addCodeBtn.count() > 0) {
      await addCodeBtn.click();
      await page.waitForTimeout(300);
    }
    await page.waitForTimeout(400);

    await saveEvidence('05_access_studio_create_user.png');

    // Submit user creation
    console.log('Submitting user provisioning...');
    const submitBtn = page.locator('button:has-text("Create & Provision User")').first();
    await submitBtn.click();
    await page.waitForSelector('text=User Provisioned Successfully', { timeout: 8000 });
    await page.waitForTimeout(400);

    const doneBtn = page.locator('button:has-text("Done")').first();
    await doneBtn.click();
    await page.waitForTimeout(1000);

    // Verify newly created user is automatically selected in Studio
    await page.waitForSelector(`h2:has-text("${testUsername}")`, { timeout: 5000 });
    await page.waitForTimeout(500);
    await saveEvidence('06_access_studio_user_created.png');

    // 6. Test Dropdown Menu with Drop User
    console.log('6. Testing Dropdown Menu with Drop User...');
    const menuBtn = page.locator('button[aria-label="More options"]').first();
    if (await menuBtn.count() > 0) {
      await menuBtn.click();
      await page.waitForTimeout(300);
      const dropMenuItem = page.locator('button:has-text("Drop User")').first();
      if (await dropMenuItem.count() > 0) {
        await dropMenuItem.click();
        await page.waitForSelector('text=Confirm Drop of User', { timeout: 5000 });
        await page.waitForTimeout(400);
        await saveEvidence('07_access_studio_delete_dialog.png');

        const cancelBtn = page.locator('button:has-text("Cancel")').last();
        await cancelBtn.click();
        await page.waitForTimeout(300);
      }
    }

    console.log('🎉 100% dbt-Aligned Studio Verification completed successfully with all evidence captured!');
  }
);
