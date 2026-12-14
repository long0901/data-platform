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
    console.log('--- Bắt đầu kiểm thử E2E Playwright CDP: dbt Transformation Studio AI Copilot & Guardrails ---');

    // 1. Mở trang dbt Transformation Studio
    console.log('1. Điều hướng tới http://127.0.0.1:3010/dbt ...');
    await safeGoto(page, 'http://127.0.0.1:3010/dbt');
    await page.waitForSelector('#btn-global-ai-assistant', { timeout: 10000 });
    console.log('Đã tải xong trang dbt Transformation Studio.');

    // 2. Mở Global Assistant Drawer
    console.log('2. Mở Global Assistant Drawer...');
    const assistantBtn = page.locator('#btn-global-ai-assistant');
    await assistantBtn.click();
    await page.waitForTimeout(600);

    const inputArea = resolveInput(page, 'Ask anything');
    await inputArea.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Global Assistant Drawer đã mở.');

    // 3. Gửi lệnh /preview stg_orders
    console.log('3. Gửi lệnh "/preview stg_orders" qua Assistant Drawer...');
    await inputArea.fill('/preview stg_orders');
    await page.locator('#btn-send-query').click();

    // Chờ Action Card Safe Model Preview xuất hiện
    console.log('Chờ Action Card SAFE MODEL PREVIEW hiển thị...');
    const previewBtn = page.locator('#btn-preview-dbt-model');
    await previewBtn.waitFor({ state: 'visible', timeout: 8000 });
    console.log('Action Card SAFE MODEL PREVIEW đã xuất hiện.');

    const shot1Path = path.join(ARTIFACTS_DIR, 'dbt_01_model_spotlight_action.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1: ${shot1Path}`);

    // 4. Click "Preview 5 Rows (Safe)" để chuyển sang model và tab Preview
    console.log('Click "Preview 5 Rows (Safe)"...');
    await previewBtn.click();
    await page.waitForTimeout(1200);

    const shot2Path = path.join(ARTIFACTS_DIR, 'dbt_02_safe_preview_5_rows.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2: ${shot2Path}`);

    // 5. Kiểm thử Fail-Fast Guardrail: Bắn action cho model không tồn tại `ghost_model_404`
    console.log('5. Kiểm thử Fail-Fast Entity Guardrail với model ảo "ghost_model_404"...');
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('dp:platform-action:spotlight_model', {
          detail: { modelName: 'ghost_model_404', targetTab: 'preview' },
        })
      );
    });
    await page.waitForTimeout(800);

    // Xác nhận Toast lỗi hiển thị
    console.log('Kiểm tra Toast thông báo lỗi...');
    const toastNotice = page.locator('div[role="alert"]').filter({ hasText: 'does not exist in manifest/bundle' }).first();
    await toastNotice.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Toast lỗi đã kích hoạt thành công: Model không tồn tại trong manifest/bundle!');

    const shot3Path = path.join(ARTIFACTS_DIR, 'dbt_03_wrong_model_blocked_safe.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3: ${shot3Path}`);

    console.log('--- Hoàn thành xuất sắc toàn bộ kịch bản kiểm thử E2E Phase 2 dbt Studio ---');
  }
);
