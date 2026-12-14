import path from 'path';
import { withGuardedPage, safeGoto } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/dca12833-7301-419c-b6d8-bcc55852d371';

async function humanClick(locator, delay = 150) {
  await locator.hover();
  await new Promise((r) => setTimeout(r, delay));
  await locator.click();
}

withGuardedPage(
  {
    actionTimeout: 10000,
    navigationTimeout: 15000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('=== MULTI-STUDIO RESPONSIVE & COLLAPSIBLE SIDEBAR VERIFICATION ===');
    await page.setViewportSize({ width: 1440, height: 900 });

    // ==========================================
    // 1. PIPELINES STUDIO (/pipelines)
    // ==========================================
    console.log('\n--- 1. Testing Pipelines Studio (/pipelines) ---');
    await safeGoto(page, 'http://127.0.0.1:3010/pipelines');
    await page.waitForSelector('aside', { timeout: 8000 });
    await page.waitForTimeout(1000);

    // Chụp ảnh khi Sidebar mở
    const shotPipelinesOpen = path.join(ARTIFACTS_DIR, '07_pipelines_sidebar_expanded.png');
    await page.screenshot({ path: shotPipelinesOpen, fullPage: false });
    console.log(`Đã chụp ảnh Pipelines (Expanded): ${shotPipelinesOpen}`);

    // Click Thu gọn Sidebar
    const collapsePipelinesBtn = page.locator('#btn-pipelines-collapse-sidebar');
    if (await collapsePipelinesBtn.isVisible()) {
      console.log('Clicking #btn-pipelines-collapse-sidebar...');
      await humanClick(collapsePipelinesBtn);
      await page.waitForTimeout(500);

      const shotPipelinesClosed = path.join(ARTIFACTS_DIR, '08_pipelines_sidebar_collapsed.png');
      await page.screenshot({ path: shotPipelinesClosed, fullPage: false });
      console.log(`Đã chụp ảnh Pipelines (Collapsed): ${shotPipelinesClosed}`);

      // Mở lại Sidebar để reset
      const expandPipelinesBtn = page.locator(':is(#btn-pipelines-expand-sidebar, #btn-pipelines-expand-sidebar-empty)').first();
      if (await expandPipelinesBtn.isVisible()) {
        console.log('Mở lại Pipelines sidebar...');
        await humanClick(expandPipelinesBtn);
        await page.waitForTimeout(500);
      }
    }

    // ==========================================
    // 2. TRANSFORMATION STUDIO (/dbt)
    // ==========================================
    console.log('\n--- 2. Testing Transformation Studio (/dbt) ---');
    await safeGoto(page, 'http://127.0.0.1:3010/dbt');
    await page.waitForSelector('aside', { timeout: 8000 });
    await page.waitForTimeout(1000);

    const shotDbtOpen = path.join(ARTIFACTS_DIR, '09_dbt_sidebar_expanded.png');
    await page.screenshot({ path: shotDbtOpen, fullPage: false });
    console.log(`Đã chụp ảnh dbt (Expanded): ${shotDbtOpen}`);

    const collapseDbtBtn = page.locator('#btn-dbt-collapse-sidebar');
    if (await collapseDbtBtn.isVisible()) {
      console.log('Clicking #btn-dbt-collapse-sidebar...');
      await humanClick(collapseDbtBtn);
      await page.waitForTimeout(500);

      const shotDbtClosed = path.join(ARTIFACTS_DIR, '10_dbt_sidebar_collapsed.png');
      await page.screenshot({ path: shotDbtClosed, fullPage: false });
      console.log(`Đã chụp ảnh dbt (Collapsed): ${shotDbtClosed}`);

      const expandDbtBtn = page.locator('#btn-dbt-expand-sidebar');
      if (await expandDbtBtn.isVisible()) {
        console.log('Mở lại dbt sidebar...');
        await humanClick(expandDbtBtn);
        await page.waitForTimeout(500);
      }
    }

    // ==========================================
    // 3. INGESTION STUDIO (/dlt)
    // ==========================================
    console.log('\n--- 3. Testing Ingestion Studio (/dlt) ---');
    await safeGoto(page, 'http://127.0.0.1:3010/dlt');
    await page.waitForSelector('aside', { timeout: 8000 });
    await page.waitForTimeout(1000);

    const shotDltOpen = path.join(ARTIFACTS_DIR, '11_dlt_sidebar_expanded.png');
    await page.screenshot({ path: shotDltOpen, fullPage: false });
    console.log(`Đã chụp ảnh dlt (Expanded): ${shotDltOpen}`);

    const collapseDltBtn = page.locator('#btn-dlt-collapse-sidebar');
    if (await collapseDltBtn.isVisible()) {
      console.log('Clicking #btn-dlt-collapse-sidebar...');
      await humanClick(collapseDltBtn);
      await page.waitForTimeout(500);

      const shotDltClosed = path.join(ARTIFACTS_DIR, '12_dlt_sidebar_collapsed.png');
      await page.screenshot({ path: shotDltClosed, fullPage: false });
      console.log(`Đã chụp ảnh dlt (Collapsed): ${shotDltClosed}`);

      const expandDltBtn = page.locator('#btn-dlt-expand-sidebar');
      if (await expandDltBtn.isVisible()) {
        console.log('Mở lại dlt sidebar...');
        await humanClick(expandDltBtn);
        await page.waitForTimeout(500);
      }
    }

    // ==========================================
    // 4. POSTGRESQL STUDIO (/postgres)
    // ==========================================
    console.log('\n--- 4. Testing PostgreSQL Studio (/postgres) ---');
    await safeGoto(page, 'http://127.0.0.1:3010/postgres');
    await page.waitForSelector('aside', { timeout: 8000 });
    await page.waitForTimeout(1000);

    const shotPostgresOpen = path.join(ARTIFACTS_DIR, '13_postgres_sidebar_expanded.png');
    await page.screenshot({ path: shotPostgresOpen, fullPage: false });
    console.log(`Đã chụp ảnh Postgres (Expanded): ${shotPostgresOpen}`);

    const collapsePostgresBtn = page.locator('#btn-postgres-collapse-sidebar');
    if (await collapsePostgresBtn.isVisible()) {
      console.log('Clicking #btn-postgres-collapse-sidebar...');
      await humanClick(collapsePostgresBtn);
      await page.waitForTimeout(500);

      const shotPostgresClosed = path.join(ARTIFACTS_DIR, '14_postgres_sidebar_collapsed.png');
      await page.screenshot({ path: shotPostgresClosed, fullPage: false });
      console.log(`Đã chụp ảnh Postgres (Collapsed): ${shotPostgresClosed}`);

      const expandPostgresBtn = page.locator('#btn-postgres-expand-sidebar');
      if (await expandPostgresBtn.isVisible()) {
        console.log('Mở lại Postgres sidebar...');
        await humanClick(expandPostgresBtn);
        await page.waitForTimeout(500);
      }
    }

    // ==========================================
    // 5. INGESTION FILES STUDIO (/dlt/files)
    // ==========================================
    console.log('\n--- 5. Testing Ingestion Files Studio (/dlt/files) ---');
    await safeGoto(page, 'http://127.0.0.1:3010/dlt/files');
    await page.waitForSelector('aside', { timeout: 8000 });
    await page.waitForTimeout(1000);

    const collapseDltFilesBtn = page.locator('#btn-dlt-collapse-sidebar');
    if (await collapseDltFilesBtn.isVisible()) {
      console.log('Clicking #btn-dlt-collapse-sidebar on /dlt/files...');
      await humanClick(collapseDltFilesBtn);
      await page.waitForTimeout(500);

      const shotDltFilesClosed = path.join(ARTIFACTS_DIR, '16_dlt_files_collapsed.png');
      await page.screenshot({ path: shotDltFilesClosed, fullPage: false });
      console.log(`Đã chụp ảnh DLT Files (Collapsed): ${shotDltFilesClosed}`);

      const expandDltFilesBtn = page.locator('#btn-dlt-files-expand-sidebar');
      if (await expandDltFilesBtn.isVisible()) {
        console.log('Mở lại DLT Files sidebar (#btn-dlt-files-expand-sidebar)...');
        await humanClick(expandDltFilesBtn);
        await page.waitForTimeout(500);
      }
    }

    // ==========================================
    // 6. VECTOR SEARCH STUDIO (/vectors)
    // ==========================================
    console.log('\n--- 6. Testing Vector Search Studio (/vectors) ---');
    await safeGoto(page, 'http://127.0.0.1:3010/vectors');
    await page.waitForSelector('aside', { timeout: 8000 });
    await page.waitForTimeout(1000);

    const collapseVectorsBtn = page.locator('#btn-master-collapse-sidebar');
    if (await collapseVectorsBtn.isVisible()) {
      console.log('Clicking #btn-master-collapse-sidebar on /vectors...');
      await humanClick(collapseVectorsBtn);
      await page.waitForTimeout(500);

      const shotVectorsClosed = path.join(ARTIFACTS_DIR, '17_vectors_collapsed.png');
      await page.screenshot({ path: shotVectorsClosed, fullPage: false });
      console.log(`Đã chụp ảnh Vectors (Collapsed): ${shotVectorsClosed}`);

      const expandVectorsBtn = page.locator('#btn-vectors-expand-sidebar');
      if (await expandVectorsBtn.isVisible()) {
        console.log('Mở lại Vectors sidebar (#btn-vectors-expand-sidebar)...');
        await humanClick(expandVectorsBtn);
        await page.waitForTimeout(500);
      }
    }

    // ==========================================
    // 7. TOPBAR APPSHELL SIDEBAR TOGGLE
    // ==========================================
    console.log('\n--- 7. Testing AppShell Topbar PanelLeft Toggle ---');
    const appSidebarToggleBtn = page.locator('#btn-app-sidebar-toggle');
    if (await appSidebarToggleBtn.isVisible()) {
      console.log('Clicking #btn-app-sidebar-toggle...');
      await humanClick(appSidebarToggleBtn);
      await page.waitForTimeout(500);

      const shotTopbarPanelLeft = path.join(ARTIFACTS_DIR, '15_topbar_panel_left.png');
      await page.screenshot({ path: shotTopbarPanelLeft, fullPage: false });
      console.log(`Đã chụp ảnh Topbar PanelLeft Toggle: ${shotTopbarPanelLeft}`);

      // Toggle lại để khôi phục trạng thái mở
      await humanClick(appSidebarToggleBtn);
      await page.waitForTimeout(500);
    }

    console.log('\n=== MULTI-STUDIO VERIFICATION COMPLETED SUCCESSFULLY ===');
  }
);
