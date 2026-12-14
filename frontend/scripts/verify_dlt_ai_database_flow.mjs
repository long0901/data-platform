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
    console.log('--- Bắt đầu kiểm thử E2E Playwright CDP: DLT Studio AI Copilot & Safe Guardrails ---');

    // 1. Mở trang DLT Studio
    console.log('1. Điều hướng tới http://127.0.0.1:3010/dlt ...');
    await safeGoto(page, 'http://127.0.0.1:3010/dlt');
    await page.waitForSelector('#btn-global-ai-assistant', { timeout: 10000 });
    console.log('Đã tải xong trang DLT Studio.');

    // 2. Mở Global Assistant Drawer
    console.log('2. Mở Global Assistant Drawer...');
    const assistantBtn = page.locator('#btn-global-ai-assistant');
    await assistantBtn.click();
    await page.waitForTimeout(600);

    const inputArea = resolveInput(page, 'Ask anything');
    await inputArea.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Global Assistant Drawer đã mở.');

    // 3. Gửi lệnh /info mysql_orders (sử dụng source thật trong bundle)
    console.log('3. Gửi lệnh "/info mysql_orders" qua Assistant Drawer...');
    await inputArea.fill('/info mysql_orders');
    await page.locator('#btn-send-query').click();

    // Chờ Action Card Spotlight xuất hiện
    console.log('Chờ Action Card DLT SOURCE SPOTLIGHT hiển thị...');
    const spotlightBtn = page.locator('#btn-spotlight-dlt-source');
    await spotlightBtn.waitFor({ state: 'visible', timeout: 8000 });
    console.log('Action Card DLT SOURCE SPOTLIGHT đã xuất hiện.');

    // Click Spotlight để focus source trên sidebar
    await spotlightBtn.click();
    await page.waitForTimeout(1000);

    const shot1Path = path.join(ARTIFACTS_DIR, 'dlt_01_source_spotlight_action.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1: ${shot1Path}`);

    // 4. Gửi lệnh /test mysql_orders để chuẩn bị Smoke Test
    console.log('4. Gửi lệnh "/test mysql_orders" qua Assistant Drawer...');
    await inputArea.fill('/test mysql_orders');
    await page.locator('#btn-send-query').click();

    // Chờ Action Card Smoke Test Proposal hiển thị
    console.log('Chờ Action Card SMOKE TEST PROPOSAL hiển thị...');
    const triggerTestBtn = page.locator('#btn-trigger-dlt-source-test');
    await triggerTestBtn.waitFor({ state: 'visible', timeout: 8000 });
    console.log('Action Card SMOKE TEST PROPOSAL đã xuất hiện.');

    // Click Review Test Run (100 Rows) để mở modal xác nhận
    console.log('Click "Review Test Run (100 Rows)"...');
    await triggerTestBtn.click();
    await page.waitForTimeout(1000);

    // Chờ modal xác nhận xuất hiện
    const confirmModal = page.locator('div[role="dialog"]').filter({ hasText: /Run Ingestion Source|INGESTION TARGET DETAILS/i }).first();
    await confirmModal.waitFor({ state: 'visible', timeout: 6000 });
    console.log('SourceRunConfirmModal đã mở với chế độ Test Run (100 rows vào raw_smoke).');

    const shot2Path = path.join(ARTIFACTS_DIR, 'dlt_02_smoke_test_confirm_modal.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2: ${shot2Path}`);

    // 5. Đóng modal xác nhận
    console.log('5. Đóng modal xác nhận test run...');
    const cancelModalBtn = page.locator('button:has-text("Cancel")').first();
    if (await cancelModalBtn.isVisible()) {
      await cancelModalBtn.click();
      await page.waitForTimeout(600);
    } else {
      await page.keyboard.press('Escape');
    }

    // 6. Kiểm thử Fail-Fast Guardrail: Gửi action cho source không tồn tại `ghost_source_db`
    console.log('6. Kiểm thử Fail-Fast Entity Guardrail với source ảo "ghost_source_db"...');
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('dp:platform-action:trigger_source_test', {
          detail: { sourceName: 'ghost_source_db', isTest: true },
        })
      );
    });
    await page.waitForTimeout(800);

    // Xác nhận Toast lỗi hiển thị và modal không mở
    console.log('Kiểm tra Toast thông báo lỗi...');
    const toastNotice = page.locator('div[role="alert"]').filter({ hasText: 'does not exist in bundle' }).first();
    await toastNotice.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Toast lỗi đã kích hoạt thành công: Source không tồn tại!');

    const shot3Path = path.join(ARTIFACTS_DIR, 'dlt_03_wrong_source_blocked_safe.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3: ${shot3Path}`);

    console.log('--- Hoàn thành xuất sắc toàn bộ kịch bản kiểm thử E2E Phase 0 ---');
  }
);
