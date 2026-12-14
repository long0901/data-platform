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
    console.log('--- Verifying 2-Tab Studio Layout (RLS Scope + Active Sessions) ---');

    const saveEvidence = async (name) => {
      const aPath = path.join(ARTIFACTS_DIR, name);
      const ePath = path.join(EVIDENCE_DIR, name);
      await page.screenshot({ path: aPath, fullPage: false });
      fs.copyFileSync(aPath, ePath);
      console.log(`📸 Screenshot saved: ${name}`);
    };

    // 1. Navigate to Access Studio
    console.log('1. Navigating to http://127.0.0.1:3010/postgres/access ...');
    await safeGoto(page, 'http://127.0.0.1:3010/postgres/access');
    await page.waitForSelector('text=Access Studio', { timeout: 6000 });
    await page.waitForSelector('text=ROLES & IDENTITIES', { timeout: 6000 });
    await page.waitForSelector('.react-flow', { timeout: 8000 });
    await page.waitForTimeout(1000);

    // 2. Verify tabs: strictly 2 tabs exist
    console.log('2. Checking tabs presence...');
    const rlsTab = page.locator('button[role="tab"]:has-text("RLS Scope Entitlements")');
    const sessionsTab = page.locator('button[role="tab"]:has-text("Active Sessions")');
    const privilegesTab = page.locator('button[role="tab"]:has-text("Layer Privileges")');
    const simulatorTab = page.locator('button[role="tab"]:has-text("Query Simulator")');

    if (await rlsTab.count() === 1) {
      console.log('✓ RLS Scope Entitlements tab found!');
    } else {
      throw new Error('RLS Scope Entitlements tab not found!');
    }

    if (await sessionsTab.count() === 1) {
      console.log('✓ Active Sessions tab found!');
    } else {
      throw new Error('Active Sessions tab not found!');
    }

    if (await privilegesTab.count() === 0) {
      console.log('✓ Layer Privileges tab is successfully removed!');
    } else {
      throw new Error('Layer Privileges tab is still present!');
    }

    if (await simulatorTab.count() === 0) {
      console.log('✓ Query Simulator tab is successfully removed!');
    } else {
      throw new Error('Query Simulator tab is still present!');
    }

    // 3. Verify simulator button in toolbar is gone
    const simButton = page.locator('button:has-text("Run Simulation")');
    if (await simButton.count() === 0) {
      console.log('✓ Run Simulation button is successfully removed from toolbar!');
    } else {
      throw new Error('Run Simulation button still present in toolbar!');
    }

    // 4. Verify RLS tab is active by default and 5 Protected Mart Tables is GONE
    await page.waitForSelector('text=Row-Level Security Scope Entitlements', { timeout: 5000 });
    const protectedTablesText = page.locator('text=5 Protected Mart Tables');
    if (await protectedTablesText.count() === 0) {
      console.log('✓ 5 Protected Mart Tables block is successfully removed!');
    } else {
      throw new Error('5 Protected Mart Tables block still visible!');
    }
    await saveEvidence('01_two_tabs_rls_default_view.png');

    // 5. Switch to Active Sessions Tab
    console.log('5. Clicking Active Sessions tab...');
    await sessionsTab.click();
    await page.waitForTimeout(500);
    await page.waitForSelector('text=Live Client Connections', { timeout: 5000 });
    await saveEvidence('02_two_tabs_active_sessions_view.png');

    console.log('✓ All 2-tab layout and cleanup checks passed cleanly!');
  }
);
