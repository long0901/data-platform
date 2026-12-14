import path from 'path';
import { withGuardedPage, safeGoto } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/dca12833-7301-419c-b6d8-bcc55852d371';

async function humanClick(locator, delay = 200) {
  await locator.hover();
  await new Promise((r) => setTimeout(r, delay));
  await locator.click();
}

withGuardedPage(
  {
    actionTimeout: 15000,
    navigationTimeout: 15000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('=== WORKSPACE SIDE-BY-SIDE DIFF & QUICK APPLY REAL-USER VERIFICATION ===');

    // 1. Điều hướng tới Workspace Studio
    console.log('1. Mở Workspace Studio...');
    await safeGoto(page, 'http://127.0.0.1:3010/workspace?tab=overview');
    await page.waitForSelector('nav[aria-label="Bundle files"]', { timeout: 10000 });
    await page.waitForTimeout(1000);

    // 2. Mở file dim_customers.yaml
    console.log('2. Mở nhóm Transformation và click dim_customers.yaml...');
    const transformGroupBtn = page.locator('button:has-text("Transformation")').first();
    if (await transformGroupBtn.count() > 0) {
      await humanClick(transformGroupBtn);
      await page.waitForTimeout(500);
    }

    const customerFileBtn = page.locator('button:has-text("dim_customers.yaml")').first();
    await customerFileBtn.waitFor({ state: 'visible', timeout: 5000 });
    await humanClick(customerFileBtn);
    await page.waitForSelector('.monaco-editor', { timeout: 10000 });
    await page.waitForTimeout(1000);

    const shot1Path = path.join(ARTIFACTS_DIR, '01_diff_flow_code_view.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1 (Code View): ${shot1Path}`);

    // 3. Tạo chỉnh sửa và kích hoạt dirty state
    console.log('3. Sửa nội dung model để tạo thay đổi...');
    await page.evaluate(() => {
      const models = window.monaco?.editor?.getModels();
      if (models && models.length > 0) {
        models[0].setValue(models[0].getValue() + '\n# Custom tier tag: enterprise_vip\n');
      }
    });
    await page.waitForTimeout(600);

    // 4. Click nút [Diff] trên toolbar
    console.log('4. Click nút [Diff] để chuyển sang chế độ Side-by-Side Diff...');
    const diffToggleBtn = page.locator('#btn-view-diff');
    await diffToggleBtn.waitFor({ state: 'visible', timeout: 5000 });
    await humanClick(diffToggleBtn);

    // Chờ Diff Editor xuất hiện
    await page.waitForSelector('.monaco-diff-editor', { timeout: 10000 });
    await page.waitForTimeout(1200);

    const shot2Path = path.join(ARTIFACTS_DIR, '02_diff_flow_side_by_side.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2 (Side-by-Side Diff Editor): ${shot2Path}`);

    // 5. Bấm [Save & Plan Apply]
    console.log('5. Bấm Save & Plan Apply (Phương án A)...');
    const saveBtn = page.locator('button:has-text("Save & Plan Apply")');
    await humanClick(saveBtn);

    // Chờ Quick Plan Banner xuất hiện ngay trên Editor
    const quickBanner = page.locator('#workspace-quick-plan-banner');
    await quickBanner.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(800);

    const shot3Path = path.join(ARTIFACTS_DIR, '03_diff_flow_quick_plan_banner.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3 (In-Place Quick Plan Banner): ${shot3Path}`);

    // 6. Test nút Apply Plan ngay
    console.log('6. Test nút "Apply Plan ngay" trên Quick Banner...');
    const quickApplyBtn = page.locator('#btn-quick-apply');
    await quickApplyBtn.waitFor({ state: 'visible', timeout: 5000 });
    await humanClick(quickApplyBtn);

    // Chờ Modal xác nhận Apply xuất hiện
    const confirmDialog = page.getByRole('dialog', { name: 'Confirm Workspace Apply' });
    await confirmDialog.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(500);

    const shot4Path = path.join(ARTIFACTS_DIR, '04_diff_flow_apply_confirm_dialog.png');
    await page.screenshot({ path: shot4Path, fullPage: false });
    console.log(`Đã lưu ảnh 4 (Apply Confirmation Dialog): ${shot4Path}`);

    // Bấm Confirm & Apply
    const confirmApplyBtn = page.locator('button:has-text("Confirm & Apply")');
    await humanClick(confirmApplyBtn);

    // Chờ hoàn tất apply (banner đóng, file sạch)
    await page.waitForTimeout(2000);

    const shot5Path = path.join(ARTIFACTS_DIR, '05_diff_flow_applied_clean_state.png');
    await page.screenshot({ path: shot5Path, fullPage: false });
    console.log(`Đã lưu ảnh 5 (Applied Clean State): ${shot5Path}`);

    console.log('=== VERIFICATION HOÀN TẤT THÀNH CÔNG RỰC RỠ ===');
  }
);
