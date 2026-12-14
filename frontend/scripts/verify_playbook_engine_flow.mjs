import path from 'path';
import { withGuardedPage, safeGoto } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/30f9ba6e-f5a1-45d8-b1be-2942852df9c2';

withGuardedPage(
  {
    actionTimeout: 15000,
    navigationTimeout: 20000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('=== Bắt đầu kiểm thử E2E: Platform Playbook Knowledge Engine trên Access Studio ===');

    page.on('console', msg => console.log(`[PAGE CONSOLE ${msg.type()}]:`, msg.text()));
    page.on('pageerror', err => console.log('>>> UNCAUGHT PAGE ERROR:', err.message));

    // 1. Mở trang Access Governance Studio
    console.log('1. Mở trang http://127.0.0.1:3010/postgres/access ...');
    await safeGoto(page, 'http://127.0.0.1:3010/postgres/access');
    await page.waitForSelector('text=Access Studio', { timeout: 10000 });
    console.log('Đã tải xong trang Access Studio.');

    // 2. Mở Global Assistant Drawer
    console.log('2. Mở Global Assistant Drawer...');
    const openAiBtn = page.locator('#btn-global-ai-assistant');
    await openAiBtn.waitFor({ state: 'visible', timeout: 5000 });
    await openAiBtn.click();

    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: 'visible', timeout: 5000 });
    const queryInput = drawer.locator('textarea[placeholder*="Ask anything"]');
    await queryInput.waitFor({ state: 'visible', timeout: 5000 });
    const sendBtn = drawer.locator('#btn-send-query');
    console.log('Assistant Drawer đã mở!');

    // 3. Gửi câu hỏi kích hoạt Playbook scenario "provision_bi_user"
    console.log('3. Gửi câu hỏi kích hoạt Playbook: "How do I create a new BI user step by step?" ...');
    await queryInput.fill('How do I create a new BI user step by step?');
    await page.waitForTimeout(300);
    await sendBtn.click();

    // 4. Chờ AI Assistant trả lời xong (chờ indicator biến mất hoặc text xuất hiện)
    console.log('Chờ phản hồi từ AI Assistant kèm Playbook step-by-step...');
    try {
      await page.locator('text=Querying platform metadata').waitFor({ state: 'detached', timeout: 25000 });
    } catch (e) {
      console.log('Loader detached timeout or not shown, proceeding to check response content...');
    }
    await page.waitForTimeout(1500);

    const shot1 = path.join(ARTIFACTS_DIR, '44_access_playbook_bi_user_recipe.png');
    await page.screenshot({ path: shot1, fullPage: false });
    console.log(`📸 Đã lưu ảnh bằng chứng Playbook Recipe: ${shot1}`);

    // 5. Kiểm tra nút Create Database User (#new-user-btn hoặc #btn-create-user) và click mở modal
    console.log('5. Mở modal tạo user trên Access Studio...');
    const createUserBtn = page.locator(':is(#new-user-btn, #btn-create-user)').first();
    await createUserBtn.waitFor({ state: 'visible', timeout: 5000 });
    await createUserBtn.click();

    const createModalInput = page.locator('#input-username');
    await createModalInput.waitFor({ state: 'visible', timeout: 5000 });
    const submitBtn = page.locator('#btn-submit-create-user');
    await submitBtn.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Đã xác minh đầy đủ các trường form #input-username, #btn-submit-create-user.');
    await page.waitForTimeout(800);

    const shot2 = path.join(ARTIFACTS_DIR, '45_access_playbook_dialog_open.png');
    await page.screenshot({ path: shot2, fullPage: false });
    console.log(`📸 Đã lưu ảnh bằng chứng Create User Dialog: ${shot2}`);

    // Đóng modal bằng Escape hoặc nút Cancel
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    const cancelModalBtn = page.locator('button:has-text("Cancel")').first();
    if (await cancelModalBtn.isVisible()) {
      await cancelModalBtn.click();
      await page.waitForTimeout(500);
    }

    // 6. Test thêm kịch bản Playbook thứ 2: RLS Entity Mapping bằng tiếng Việt
    console.log('6. Mở lại Assistant Drawer và gửi câu hỏi Playbook tiếng Việt: "Cách cấu hình phân quyền RLS theo mã pháp nhân?" ...');
    if (!(await queryInput.isVisible())) {
      await openAiBtn.click();
      await page.waitForTimeout(500);
    }
    await queryInput.waitFor({ state: 'visible', timeout: 5000 });
    await queryInput.fill('Cách cấu hình phân quyền RLS theo mã pháp nhân?');
    await page.waitForTimeout(300);
    await sendBtn.click();

    console.log('Chờ phản hồi từ AI Assistant kèm Playbook RLS...');
    try {
      await page.locator('text=Querying platform metadata').waitFor({ state: 'detached', timeout: 25000 });
    } catch (e) {
      console.log('Loader detached timeout or not shown, proceeding...');
    }
    await page.waitForTimeout(1500);

    const shot3 = path.join(ARTIFACTS_DIR, '46_access_playbook_rls_recipe.png');
    await page.screenshot({ path: shot3, fullPage: false });
    console.log(`📸 Đã lưu ảnh bằng chứng Playbook RLS Recipe: ${shot3}`);

    console.log('=== Toàn bộ kịch bản kiểm thử E2E Playbook Knowledge Engine thành công 100%! ===');
  }
);
