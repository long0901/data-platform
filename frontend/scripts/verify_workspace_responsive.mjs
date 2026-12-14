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
    actionTimeout: 15000,
    navigationTimeout: 15000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('=== WORKSPACE RESPONSIVE & MULTI-SCREEN SIZE VERIFICATION ===');

    // TEST SCENARIO 1: Laptop / Compact Viewport (1280 x 800)
    console.log('1. Thiết lập viewport 1280 x 800 (Laptop / Medium display)...');
    await page.setViewportSize({ width: 1280, height: 800 });

    console.log('2. Mở file retail_ingest_landing_daily.yaml...');
    await safeGoto(page, 'http://127.0.0.1:3010/workspace?tab=overview&file=pipelines/retail_ingest_landing_daily.yaml');
    await page.waitForSelector('.monaco-editor', { timeout: 10000 });
    await page.waitForTimeout(1000);

    // Kiểm tra các nút trên Toolbar xem có cùng 1 hàng không (không rớt dòng)
    const codeBtn = page.locator('#btn-view-code');
    const saveBtn = page.locator('button:has-text("Save & Plan")').first();
    await codeBtn.waitFor({ state: 'visible', timeout: 5000 });
    await saveBtn.waitFor({ state: 'visible', timeout: 5000 });

    const codeBox = await codeBtn.boundingBox();
    const saveBox = await saveBtn.boundingBox();
    console.log(`Code Button Y: ${codeBox?.y}, Save Button Y: ${saveBox?.y}`);
    // Cả 2 nút trên cùng hàng nếu độ lệch Y < 15px
    const isSameRow = Math.abs((codeBox?.y ?? 0) - (saveBox?.y ?? 0)) < 15;
    console.log(`Toolbar buttons on same row: ${isSameRow ? 'YES (PASSED)' : 'NO (WRAPPED)'}`);

    const shot1Path = path.join(ARTIFACTS_DIR, '01_responsive_laptop_toolbar_norap.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1 (Laptop View 1280x800): ${shot1Path}`);

    // Kích hoạt Diff mode trên màn hình 1280x800
    console.log('3. Sửa nhẹ nội dung để kích hoạt Diff mode...');
    await page.evaluate(() => {
      const models = window.monaco?.editor?.getModels();
      if (models && models.length > 0) {
        models[0].setValue(models[0].getValue() + '\n# Verified responsive diff layout\n');
      }
    });
    await page.waitForTimeout(500);

    const diffBtn = page.locator('#btn-view-diff');
    await humanClick(diffBtn);
    await page.waitForTimeout(800);

    const shot2Path = path.join(ARTIFACTS_DIR, '02_responsive_laptop_diff_view.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2 (Laptop Diff View): ${shot2Path}`);

    // TEST SCENARIO 2: Desktop Viewport (1920 x 1080) & Sidebar Collapse
    console.log('4. Thiết lập viewport 1920 x 1080 (Desktop / Full HD)...');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(600);

    // Chuyển lại Code view
    await humanClick(codeBtn);
    await page.waitForTimeout(500);

    // Click nút thu gọn sidebar
    console.log('5. Bấm nút thu gọn sidebar tệp tin (PanelLeftClose)...');
    const collapseBtn = page.locator('#btn-workspace-collapse-sidebar');
    await collapseBtn.waitFor({ state: 'visible', timeout: 5000 });
    await humanClick(collapseBtn);
    await page.waitForTimeout(800);

    // Kiểm tra nút expand xuất hiện
    const expandBtn = page.locator('#btn-workspace-expand-sidebar');
    await expandBtn.waitFor({ state: 'visible', timeout: 5000 });

    const shot3Path = path.join(ARTIFACTS_DIR, '03_responsive_desktop_sidebar_collapsed.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3 (Desktop Collapsed Sidebar - 100% Width Editor): ${shot3Path}`);

    // Click nút mở lại sidebar
    console.log('6. Bấm nút mở lại sidebar (PanelLeftOpen)...');
    await humanClick(expandBtn);
    await page.waitForTimeout(800);

    const shot4Path = path.join(ARTIFACTS_DIR, '04_responsive_desktop_sidebar_expanded.png');
    await page.screenshot({ path: shot4Path, fullPage: false });
    console.log(`Đã lưu ảnh 4 (Desktop Expanded Sidebar): ${shot4Path}`);

    console.log('=== VERIFICATION COMPLETED SUCCESSFULLY ===');
  }
);
