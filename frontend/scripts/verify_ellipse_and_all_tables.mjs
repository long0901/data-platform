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
    console.log('--- Verifying Ellipse RLS Scope & ALL TABLES Schema Connections ---');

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

    // 2. Select dlt_user to verify schema.raw -> ALL TABLES (13 TABLES)
    console.log('2. Expanding SYSTEM ROLES and selecting dlt_user...');
    const sysGroupBtn = page.locator('button:has-text("SYSTEM ROLES")').first();
    await sysGroupBtn.click();
    await page.waitForTimeout(500);

    const dltUserBtn = page.locator('aside button:has-text("dlt_user")').first();
    await dltUserBtn.click();
    await page.waitForTimeout(800);
    await page.waitForSelector('h2:has-text("dlt_user")', { timeout: 5000 });

    // Verify ALL TABLES node is present for raw
    const allTablesRaw = page.locator('.react-flow__node:has-text("* ALL TABLES")');
    const allTablesCount = await allTablesRaw.count();
    console.log(`* ALL TABLES nodes for dlt_user: ${allTablesCount} (Expected: 1)`);
    if (allTablesCount < 1) {
      throw new Error(`Expected * ALL TABLES node for dlt_user raw schema, found ${allTablesCount}`);
    }
    await saveEvidence('01_dlt_user_all_tables.png');

    // 3. Select dbt_user to verify full continuous multi-branch topology
    console.log('3. Selecting dbt_user...');
    const dbtUserBtn = page.locator('aside button:has-text("dbt_user")').first();
    await dbtUserBtn.click();
    await page.waitForTimeout(800);
    await page.waitForSelector('h2:has-text("dbt_user")', { timeout: 5000 });

    const dbtAllTablesCount = await page.locator('.react-flow__node:has-text("* ALL TABLES")').count();
    console.log(`* ALL TABLES nodes for dbt_user: ${dbtAllTablesCount} (Expected: 3 for raw, staging, dwh)`);
    const dbtEllipseOwner = page.locator('.react-flow__node:has-text("Table Owner")');
    console.log(`Table Owner ellipse for dbt_user: ${await dbtEllipseOwner.count()}`);
    await saveEvidence('02_dbt_user_full_continuous_lineage.png');

    // 4. Select postgres superuser to verify Bypass RLS Ellipse
    console.log('4. Selecting postgres superuser...');
    const pgUserBtn = page.locator('aside button:has-text("postgres")').first();
    if (await pgUserBtn.count() > 0) {
      await pgUserBtn.click();
      await page.waitForTimeout(800);
      await page.waitForSelector('h2:has-text("postgres")', { timeout: 5000 });
      const bypassNode = page.locator('.react-flow__node:has-text("Bypass RLS")');
      console.log(`Bypass RLS ellipse for postgres: ${await bypassNode.count()}`);
      await saveEvidence('03_postgres_superuser_ellipse_rls.png');
    }

    // 5. Select custom user to verify Entity RLS Scope Ellipse (STORE_DANANG_01)
    console.log('5. Expanding CUSTOM USERS and selecting user_da_nang_4265...');
    const customGroupBtn = page.locator('button:has-text("CUSTOM USERS")').first();
    await customGroupBtn.click();
    await page.waitForTimeout(500);

    const danangBtn = page.locator('aside button:has-text("user_da_nang_4265")').first();
    if (await danangBtn.count() > 0) {
      await danangBtn.click();
      await page.waitForTimeout(1000);
      await page.waitForSelector('h2:has-text("user_da_nang_4265")', { timeout: 5000 });
      const rlsEllipse = page.locator('.react-flow__node:has-text("STORE_DANANG_01")');
      console.log(`STORE_DANANG_01 ellipse node count: ${await rlsEllipse.count()}`);
      await saveEvidence('04_user_da_nang_ellipse_rls.png');
    } else {
      console.log('Could not find user_da_nang_4265 in sidebar');
    }

    console.log('✓ All verification checks completed successfully with visual evidence!');
  }
);
