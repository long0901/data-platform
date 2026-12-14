import path from 'path';
import { withGuardedPage, safeGoto } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/dca12833-7301-419c-b6d8-bcc55852d371';

withGuardedPage(
  {
    actionTimeout: 15000,
    navigationTimeout: 20000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('=== Bắt đầu kiểm thử E2E: Workspace AI Ecosystem & Declarative Flow ===');

    page.on('console', msg => console.log(`[PAGE CONSOLE ${msg.type()}]:`, msg.text()));
    page.on('pageerror', err => console.log('>>> UNCAUGHT PAGE ERROR:', err.message, err.stack));

    // 1. Điều hướng tới trang Workspace
    console.log('1. Mở trang http://127.0.0.1:3010/workspace ...');
    await safeGoto(page, 'http://127.0.0.1:3010/workspace');
    await page.waitForSelector('nav[aria-label="Bundle files"]', { timeout: 10000 });
    console.log('Đã tải xong trang Workspace Studio.');

    // 2. Mở Global Assistant Drawer từ nút trên Workspace Navigator
    console.log('2. Nhấn nút Sparkles trên Workspace Navigator (#btn-workspace-open-ai)...');
    const openAiBtn = page.locator('#btn-workspace-open-ai');
    await openAiBtn.waitFor({ state: 'visible', timeout: 5000 });
    await openAiBtn.click();

    const queryInput = page.locator('textarea[placeholder*="Ask anything"]');
    await queryInput.waitFor({ state: 'visible', timeout: 5000 });
    const sendBtn = page.locator('#btn-send-query');
    console.log('Global Assistant Drawer đã mở thành công!');

    // 3. Test lệnh /list
    console.log('3. Gửi lệnh /list để kiểm tra metadata context broker...');
    await queryInput.fill('/list');
    await page.waitForTimeout(300);
    await sendBtn.click();

    // Chờ kết quả chứa Models và Sources
    console.log('Chờ kết quả /list từ AI Gateway...');
    await page.waitForSelector('text=stg_orders', { timeout: 15000 });
    await page.waitForTimeout(1000);

    const shot1 = path.join(ARTIFACTS_DIR, '39_workspace_ai_list_response.png');
    await page.screenshot({ path: shot1, fullPage: false });
    console.log(`Đã lưu ảnh bằng chứng 1: ${shot1}`);

    // 4. Test lệnh /info stg_orders & Spotlight Action
    console.log('4. Gửi lệnh /info stg_orders...');
    await queryInput.fill('/info stg_orders');
    await page.waitForTimeout(300);
    await sendBtn.click();

    console.log('Chờ kết quả /info stg_orders...');
    await page.waitForSelector('text=transformation/staging/stg_orders.yaml', { timeout: 15000 });
    await page.waitForTimeout(800);

    const shot2 = path.join(ARTIFACTS_DIR, '43_workspace_english_spotlight_card.png');
    await page.screenshot({ path: shot2, fullPage: false });
    console.log(`Đã lưu ảnh bằng chứng Spotlight English Card: ${shot2}`);

    // Tìm nút Spotlight File
    const spotlightBtn = page.locator('button[id^="btn-spotlight-file-"]').last();
    await spotlightBtn.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Click nút "📂 Open & Spotlight File" để kích hoạt spotlight trên cây thư mục...');
    await spotlightBtn.click();

    // Chờ Monaco editor hoặc file tree mở file
    await page.waitForTimeout(2000);

    // 5. Test lệnh /create model stg_customer_metrics staging & Prefill Action
    // Mở lại AI Drawer nếu spotlight đóng drawer
    if (!(await queryInput.isVisible())) {
      console.log('Mở lại Drawer...');
      await openAiBtn.click();
      await queryInput.waitFor({ state: 'visible', timeout: 5000 });
    }

    console.log('5. Gửi lệnh /create model stg_customer_metrics staging...');
    await queryInput.fill('/create model stg_customer_metrics staging');
    await page.waitForTimeout(300);
    await sendBtn.click();

    console.log('Chờ kết quả /create và proposed action...');
    const prefillBtn = page.locator('button[id^="btn-prefill-resource-"]').last();
    await prefillBtn.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);

    console.log('Click nút "➕ Open & Create File" để prefill CreateResourceDialog...');
    await prefillBtn.click();

    // Xác nhận CreateResourceDialog mở lên với đúng thông tin tiếng Anh
    const modal = page.locator('#create-resource-modal');
    await modal.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForSelector('text=Create New Resource (Declarative Bundle)', { timeout: 5000 });
    await page.waitForSelector('text=Resource Type', { timeout: 5000 });
    await page.waitForSelector('text=Architecture Layer', { timeout: 5000 });
    await page.waitForTimeout(1000);

    const shot3 = path.join(ARTIFACTS_DIR, '42_workspace_english_prefill_dialog.png');
    await page.screenshot({ path: shot3, fullPage: false });
    console.log(`Đã lưu ảnh bằng chứng Modal English: ${shot3}`);

    console.log('=== Toàn bộ kịch bản kiểm thử E2E Workspace AI 100% English thành công! ===');
  }
);
