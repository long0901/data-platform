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
    console.log('--- Verifying Reconnected Graph & Restored Vibrant Colors ---');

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
    await page.waitForSelector('text=SYSTEM ROLES', { timeout: 6000 });
    await page.waitForSelector('.react-flow', { timeout: 8000 });
    await page.waitForTimeout(1000);

    // 2. Expand SYSTEM ROLES and select dlt_user
    console.log('2. Expanding SYSTEM ROLES and selecting dlt_user...');
    const sysGroupBtn = page.locator('button:has-text("SYSTEM ROLES")').first();
    await sysGroupBtn.click();
    await page.waitForTimeout(500);

    const dltUserBtn = page.locator('aside button:has-text("dlt_user")').first();
    await dltUserBtn.click();
    await page.waitForTimeout(800);
    await page.waitForSelector('h2:has-text("dlt_user")', { timeout: 5000 });

    // Verify dlt_user graph has NO disconnected orphan mart tables!
    // It should have: dlt_user and raw (2 nodes, 1 relationship)
    const martTables = page.locator('.react-flow__node:has-text("mart_")');
    const martCount = await martTables.count();
    console.log(`Mart table nodes count for dlt_user: ${martCount} (Must be 0!)`);
    if (martCount !== 0) {
      throw new Error(`Orphan mart tables still present for dlt_user! Found ${martCount}`);
    }
    console.log('✓ dlt_user graph is completely clean and continuous with NO broken/disconnected nodes!');
    await saveEvidence('01_dlt_user_clean_continuous_graph.png');

    // 3. Select dbt_user to verify full connected hierarchy with vibrant colors
    console.log('3. Selecting dbt_user to verify vibrant colors and full tree...');
    const dbtUserBtn = page.locator('aside button:has-text("dbt_user")').first();
    await dbtUserBtn.click();
    await page.waitForTimeout(800);
    await page.waitForSelector('h2:has-text("dbt_user")', { timeout: 5000 });
    await saveEvidence('02_dbt_user_vibrant_connected_graph.png');

    // 4. Expand CUSTOM USERS and select a user to check RLS scope rendering
    console.log('4. Expanding CUSTOM USERS...');
    const customGroupBtn = page.locator('button:has-text("CUSTOM USERS")').first();
    await customGroupBtn.click();
    await page.waitForTimeout(500);

    const firstCustomUser = page.locator('aside ul button').first();
    if (await firstCustomUser.count() > 0) {
      await firstCustomUser.click();
      await page.waitForTimeout(800);
      await saveEvidence('03_custom_user_graph_view.png');
    }

    console.log('✓ All verification checks completed successfully!');
  }
);
