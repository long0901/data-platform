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
    console.log('--- Bắt đầu kiểm thử E2E Playwright CDP: DLT Files Studio AI Copilot & Safe Guardrails ---');

    // 1. Mở trang DLT Files Ingestion Studio
    console.log('1. Điều hướng tới http://127.0.0.1:3010/dlt/files ...');
    await safeGoto(page, 'http://127.0.0.1:3010/dlt/files');
    await page.waitForSelector('#btn-global-ai-assistant', { timeout: 10000 });
    console.log('Đã tải xong trang DLT Files Ingestion Studio.');

    // 2. Mở Global Assistant Drawer
    console.log('2. Mở Global Assistant Drawer...');
    const assistantBtn = page.locator('#btn-global-ai-assistant');
    await assistantBtn.click();
    await page.waitForTimeout(600);

    const inputArea = resolveInput(page, 'Ask anything');
    await inputArea.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Global Assistant Drawer đã mở.');

    // 3. Gửi lệnh /profile test_sales.csv
    console.log('3. Gửi lệnh "/profile test_sales.csv" qua Assistant Drawer...');
    await inputArea.fill('/profile test_sales.csv');
    await page.locator('#btn-send-query').click();

    // Chờ Action Card File Profile Inspection xuất hiện
    console.log('Chờ Action Card FILE PROFILE INSPECTION hiển thị...');
    const inspectBtn = page.locator('#btn-inspect-file-profile');
    await inspectBtn.waitFor({ state: 'visible', timeout: 8000 });
    console.log('Action Card FILE PROFILE INSPECTION đã xuất hiện.');

    const shot1Path = path.join(ARTIFACTS_DIR, 'dlt_files_01_profile_inspect_card.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1: ${shot1Path}`);

    // 4. Click "Inspect Profile" để chuyển sang tab Preview của file
    console.log('Click "Inspect Profile"...');
    await inspectBtn.click();
    await page.waitForTimeout(1200);

    const shot2Path = path.join(ARTIFACTS_DIR, 'dlt_files_02_preview_tab_focused.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2: ${shot2Path}`);

    // 5. Kiểm thử Fail-Fast Guardrail: Bắn action cho file không tồn tại `ghost_file_404.csv`
    console.log('5. Kiểm thử Fail-Fast Entity Guardrail với file ảo "ghost_file_404.csv"...');
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('dp:platform-action:spotlight_landing_file', {
          detail: { fileName: 'ghost_file_404.csv', targetTab: 'preview' },
        })
      );
    });
    await page.waitForTimeout(800);

    // Xác nhận Toast lỗi hiển thị
    console.log('Kiểm tra Toast thông báo lỗi...');
    const toastNotice = page.locator('div[role="alert"]').filter({ hasText: 'does not exist in landing zone' }).first();
    await toastNotice.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Toast lỗi đã kích hoạt thành công: Landing file không tồn tại!');

    const shot3Path = path.join(ARTIFACTS_DIR, 'dlt_files_03_wrong_file_blocked_safe.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3: ${shot3Path}`);

    console.log('--- Hoàn thành xuất sắc toàn bộ kịch bản kiểm thử E2E Phase 1 ---');
  }
);
