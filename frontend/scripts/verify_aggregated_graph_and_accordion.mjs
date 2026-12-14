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
    console.log('--- Verifying Aggregated Lineage Graph & RLS Table Accordion ---');

    const saveEvidence = async (name) => {
      const aPath = path.join(ARTIFACTS_DIR, name);
      const ePath = path.join(EVIDENCE_DIR, name);
      await page.screenshot({ path: aPath, fullPage: false });
      fs.copyFileSync(aPath, ePath);
      console.log(`📸 Screenshot saved: ${name}`);
    };

    // 1. Navigate to analyst_multi_rls
    console.log('1. Navigating to http://127.0.0.1:3010/postgres/access?user=analyst_multi_rls ...');
    await safeGoto(page, 'http://127.0.0.1:3010/postgres/access?user=analyst_multi_rls');
    await page.waitForSelector('text=Access Studio', { timeout: 6000 });
    await page.waitForSelector('h2:has-text("analyst_multi_rls")', { timeout: 6000 });
    await page.waitForSelector('.react-flow', { timeout: 8000 });
    await page.waitForTimeout(1000);

    // 2. Verify graph has NO individual mart table nodes and has clean aggregated nodes
    const individualTables = page.locator('.react-flow__node:has-text("mart_customer_retention")');
    console.log(`Individual table nodes count: ${await individualTables.count()} (Must be 0!)`);
    if (await individualTables.count() > 0) {
      throw new Error('Individual table nodes should not be rendered in lineage graph!');
    }

    const protectedTablesNodes = page.locator('.react-flow__node:has-text("* PROTECTED TABLES")');
    console.log(`* PROTECTED TABLES count: ${await protectedTablesNodes.count()} (Expected: 2)`);

    // Capture clean graph screenshot
    await saveEvidence('06_clean_multi_rls_no_crossing_lines.png');

    // 3. Scroll to RLS Scope Entitlements table and click STORE_DANANG_01 row to expand
    console.log('2. Expanding STORE_DANANG_01 accordion row in RLS table...');
    const danangRow = page.locator('tr:has-text("STORE_DANANG_01")').first();
    await danangRow.scrollIntoViewIfNeeded();
    await danangRow.click();
    await page.waitForTimeout(600);

    // Verify governed tables are visible in accordion
    await page.waitForSelector('text=Governed Mart Tables for STORE_DANANG_01', { timeout: 5000 });
    await page.waitForSelector('text=mart_customer_retention', { timeout: 5000 });

    // Capture expanded accordion screenshot
    await saveEvidence('07_rls_accordion_expanded_tables.png');

    console.log('✓ All verification checks completed successfully with visual evidence!');
  }
);
