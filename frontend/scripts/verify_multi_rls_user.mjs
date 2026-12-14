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
    console.log('--- Verifying Multi-RLS User Graph Layout ---');

    const saveEvidence = async (name) => {
      const aPath = path.join(ARTIFACTS_DIR, name);
      const ePath = path.join(EVIDENCE_DIR, name);
      await page.screenshot({ path: aPath, fullPage: false });
      fs.copyFileSync(aPath, ePath);
      console.log(`📸 Screenshot saved: ${name}`);
    };

    // 1. Navigate directly to analyst_multi_rls
    console.log('1. Navigating to http://127.0.0.1:3010/postgres/access?user=analyst_multi_rls ...');
    await safeGoto(page, 'http://127.0.0.1:3010/postgres/access?user=analyst_multi_rls');
    await page.waitForSelector('text=Access Studio', { timeout: 6000 });
    await page.waitForSelector('h2:has-text("analyst_multi_rls")', { timeout: 6000 });
    await page.waitForSelector('.react-flow', { timeout: 8000 });
    await page.waitForTimeout(1500);

    // 2. Verify both RLS cards are present
    const danangNode = page.locator('.react-flow__node:has-text("STORE_DANANG_01")');
    const hanoiNode = page.locator('.react-flow__node:has-text("STORE_HANOI_01")');
    const allTablesNode = page.locator('.react-flow__node:has-text("* ALL TABLES")');

    console.log(`STORE_DANANG_01 nodes: ${await danangNode.count()}`);
    console.log(`STORE_HANOI_01 nodes: ${await hanoiNode.count()}`);
    console.log(`* ALL TABLES nodes: ${await allTablesNode.count()}`);

    if (await danangNode.count() === 0 || await hanoiNode.count() === 0) {
      throw new Error('Expected both STORE_DANANG_01 and STORE_HANOI_01 nodes to be rendered in graph!');
    }

    // Save screenshot
    await saveEvidence('05_analyst_multi_rls_graph.png');
    console.log('✓ Multi-RLS graph verification finished successfully!');
  }
);
