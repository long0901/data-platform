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
    console.log('=== Bắt đầu kiểm thử E2E: Workspace Studio 100% English & Dirty Guardrail ===');

    page.on('console', msg => console.log(`[PAGE CONSOLE ${msg.type()}]:`, msg.text()));
    page.on('pageerror', err => console.log('>>> UNCAUGHT PAGE ERROR:', err.message));

    // 1. Mở trang Workspace Studio
    console.log('1. Mở trang http://127.0.0.1:3010/workspace ...');
    await safeGoto(page, 'http://127.0.0.1:3010/workspace');
    await page.waitForSelector('text=Workspace Studio', { timeout: 10000 });
    console.log('Đã tải xong trang Workspace Studio.');

    // 2. Mở nhóm Pipelines trong Explorer Tree
    console.log('2. Mở nhóm Pipelines trong Explorer Tree...');
    const pipelinesGroupBtn = page.locator('button:has-text("Pipelines")').first();
    await pipelinesGroupBtn.waitFor({ state: 'visible', timeout: 5000 });
    await pipelinesGroupBtn.click();
    await page.waitForTimeout(500);

    // Click vào file pipeline đầu tiên
    const firstFile = page.locator('section:has-text("Pipelines") button').nth(1);
    await firstFile.waitFor({ state: 'visible', timeout: 5000 });
    await firstFile.click();
    console.log('Đã chọn file trong pipelines.');
    await page.waitForTimeout(1000);

    // 3. Kích hoạt dirty state bằng cách gõ vào editor
    console.log('3. Gõ thay đổi vào Monaco editor để kích hoạt dirty state...');
    const monacoArea = page.locator('.monaco-editor').first();
    await monacoArea.waitFor({ state: 'visible', timeout: 8000 });
    await monacoArea.click();
    await page.keyboard.press('End');
    await page.keyboard.type('\n# test unsaved dirty state verification');
    await page.waitForTimeout(500);

    // 4. Click chuyển sang Tab khác hoặc file khác để kích hoạt UnsavedChangesDialog
    console.log('4. Cố gắng chuyển sang tab History để kích hoạt Unsaved Changes Warning...');
    const historyTabBtn = page.locator('button:has-text("History")').first();
    await historyTabBtn.click();

    const unsavedDialog = page.locator('#workspace-unsaved-dialog');
    await unsavedDialog.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Unsaved Changes Dialog đã xuất hiện!');

    // Chờ 500ms và chụp ảnh xác nhận 100% tiếng Anh
    await page.waitForTimeout(500);
    const shot1 = path.join(ARTIFACTS_DIR, '47_workspace_unsaved_changes_dialog_english.png');
    await page.screenshot({ path: shot1, fullPage: false });
    console.log(`📸 Đã lưu ảnh bằng chứng Unsaved Changes Dialog: ${shot1}`);

    // 5. Bấm "Keep Editing" để ở lại editor
    console.log('5. Bấm Keep Editing để tiếp tục...');
    const keepEditingBtn = page.locator('#btn-unsaved-keep-editing');
    await keepEditingBtn.click();
    await unsavedDialog.waitFor({ state: 'hidden', timeout: 5000 });
    await page.waitForTimeout(500);

    // 6. Nhấn nút Save & Plan Apply để tạo Quick Plan Banner
    console.log('6. Nhấn nút Save & Plan Apply để tạo quick plan in-place...');
    const savePlanBtn = page.locator('button:has-text("Save & Plan Apply")').first();
    await savePlanBtn.waitFor({ state: 'visible', timeout: 5000 });
    await savePlanBtn.click();

    // Chờ Quick Plan Banner xuất hiện
    console.log('Chờ Quick Plan Banner xuất hiện...');
    const quickPlanBanner = page.locator('#workspace-quick-plan-banner');
    await quickPlanBanner.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);

    const shot2 = path.join(ARTIFACTS_DIR, '48_workspace_quick_plan_banner_english.png');
    await page.screenshot({ path: shot2, fullPage: false });
    console.log(`📸 Đã lưu ảnh bằng chứng Quick Plan Banner: ${shot2}`);

    console.log('=== Toàn bộ kịch bản kiểm thử Workspace 100% English & Dirty Guardrail thành công 100%! ===');
  }
);
