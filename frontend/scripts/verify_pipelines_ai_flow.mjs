import path from 'path';
import { withGuardedPage, safeGoto, resolveInput } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/dca12833-7301-419c-b6d8-bcc55852d371';

withGuardedPage(
  {
    actionTimeout: 10000,
    navigationTimeout: 15000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('--- Bắt đầu kiểm thử E2E Playwright CDP: Pipelines Orchestrator Studio AI Copilot & Guardrails ---');

    // 1. Mở trang Airflow Pipelines Studio
    console.log('1. Điều hướng tới http://127.0.0.1:3010/pipelines ...');
    await safeGoto(page, 'http://127.0.0.1:3010/pipelines');
    await page.waitForSelector('#btn-global-ai-assistant', { timeout: 10000 });
    console.log('Đã tải xong trang Pipelines Studio.');

    // 2. Mở Global Assistant Drawer
    console.log('2. Mở Global Assistant Drawer...');
    const assistantBtn = page.locator('#btn-global-ai-assistant');
    await assistantBtn.click();
    await page.waitForTimeout(600);

    const inputArea = resolveInput(page, 'Ask anything');
    await inputArea.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Global Assistant Drawer đã mở.');

    // 3. Gửi lệnh /trigger retail_ingest_master_daily
    console.log('3. Gửi lệnh "/trigger retail_ingest_master_daily" qua Assistant Drawer...');
    await inputArea.fill('/trigger retail_ingest_master_daily');
    await page.locator('#btn-send-query').click();

    // Chờ Action Card Trigger DAG Execution xuất hiện
    console.log('Chờ Action Card TRIGGER DAG EXECUTION hiển thị...');
    const triggerBtn = page.locator('#btn-trigger-dag-run');
    await triggerBtn.waitFor({ state: 'visible', timeout: 8000 });
    console.log('Action Card TRIGGER DAG EXECUTION đã xuất hiện.');

    const shot1Path = path.join(ARTIFACTS_DIR, 'pipelines_01_dag_spotlight_action.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1: ${shot1Path}`);

    // 4. Click "Review Run Execution" để mở Modal xác nhận an toàn
    console.log('Click "Review Run Execution"...');
    await triggerBtn.click();
    await page.waitForTimeout(1000);

    // Chờ dialog confirm xuất hiện
    const confirmDialog = page.locator('div[role="alertdialog"], div[role="dialog"]').filter({ hasText: 'Trigger Pipeline' }).first();
    await confirmDialog.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Confirm Dialog đã xuất hiện an toàn.');

    const shot2Path = path.join(ARTIFACTS_DIR, 'pipelines_02_trigger_confirm_modal.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2: ${shot2Path}`);

    // Đóng dialog bằng nút Cancel
    const cancelBtn = confirmDialog.locator('button').filter({ hasText: /Cancel|Hủy/i }).first();
    if (await cancelBtn.isVisible()) {
      await cancelBtn.click();
      await page.waitForTimeout(500);
    }

    // 5. Kiểm thử Fail-Fast Guardrail: Bắn action cho DAG không tồn tại `ghost_dag_sync_404`
    console.log('5. Kiểm thử Fail-Fast Entity Guardrail với DAG ảo "ghost_dag_sync_404"...');
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('dp:platform-action:spotlight_pipeline_dag', {
          detail: { dagId: 'ghost_dag_sync_404', targetTab: 'composition' },
        })
      );
    });
    await page.waitForTimeout(800);

    // Xác nhận Toast lỗi hiển thị
    console.log('Kiểm tra Toast thông báo lỗi...');
    const toastNotice = page.locator('div[role="alert"]').filter({ hasText: 'does not exist in bundle' }).first();
    await toastNotice.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Toast lỗi đã kích hoạt thành công: Pipeline DAG không tồn tại trong bundle!');

    const shot3Path = path.join(ARTIFACTS_DIR, 'pipelines_03_wrong_dag_blocked_safe.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3: ${shot3Path}`);

    console.log('--- Hoàn thành xuất sắc toàn bộ kịch bản kiểm thử E2E Phase 3 Pipelines Studio ---');
  }
);
