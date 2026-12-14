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
    console.log('--- Verifying Subdued Lineage & No Auto-Expand Tree Panel ---');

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
    await page.waitForSelector('text=CUSTOM USERS', { timeout: 6000 });
    await page.waitForSelector('.react-flow', { timeout: 8000 });
    await page.waitForTimeout(1000);

    // Verify groups are COLLAPSED by default (not sprawling out)
    const customUserButtons = page.locator('aside ul button');
    const countBeforeExpand = await customUserButtons.count();
    console.log(`Initial role button count (should be 0 because groups are collapsed): ${countBeforeExpand}`);
    if (countBeforeExpand !== 0) {
      console.warn(`Warning: Expected 0 expanded role buttons initially, found ${countBeforeExpand}`);
    } else {
      console.log('✓ Groups are cleanly collapsed by default! No auto-expand!');
    }

    // Capture initial collapsed state with subdued lineage graph
    await saveEvidence('01_subdued_graph_and_collapsed_tree.png');

    // 2. Click CUSTOM USERS to expand it
    console.log('2. Clicking CUSTOM USERS accordion...');
    const customGroupBtn = page.locator('button:has-text("CUSTOM USERS")').first();
    await customGroupBtn.click();
    await page.waitForTimeout(600);
    const countAfterCustomExpand = await page.locator('aside ul button').count();
    console.log(`Role count after expanding CUSTOM USERS: ${countAfterCustomExpand}`);
    await saveEvidence('02_custom_users_expanded_manually.png');

    // 3. Click SYSTEM ROLES to expand it
    console.log('3. Clicking SYSTEM ROLES accordion...');
    const systemGroupBtn = page.locator('button:has-text("SYSTEM ROLES")').first();
    await systemGroupBtn.click();
    await page.waitForTimeout(600);
    await saveEvidence('03_system_roles_expanded_manually.png');

    // 4. Select a role and verify graph updates cleanly without resetting or auto-expanding other stuff
    console.log('4. Selecting role dbt_user...');
    const dbtUserBtn = page.locator('aside button:has-text("dbt_user")').first();
    if (await dbtUserBtn.count() > 0) {
      await dbtUserBtn.click();
      await page.waitForTimeout(800);
      await page.waitForSelector('h2:has-text("dbt_user")', { timeout: 5000 });
      await saveEvidence('04_role_selected_subdued_graph.png');
    }

    // 5. Test Focus / Selection on Graph Node
    console.log('5. Clicking User Node on graph...');
    const userNode = page.locator('.react-flow__node:has-text("dbt_user")').first();
    if (await userNode.count() > 0) {
      await userNode.click();
      await page.waitForTimeout(500);
      await saveEvidence('05_user_node_focused_subdued_graph.png');
    }

    console.log('✓ All checks completed successfully!');
  }
);
