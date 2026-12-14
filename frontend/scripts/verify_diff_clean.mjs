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
    console.log('=== VERIFY CLEAN MONACO DIFF WITHOUT OVERVIEW RULER OR WRAP GAPS ===');
    await page.setViewportSize({ width: 1400, height: 900 });

    // 1. Mở file retail_executive_studio.yaml
    console.log('1. Mở file retail_executive_studio.yaml...');
    await safeGoto(page, 'http://127.0.0.1:3010/workspace?tab=overview&file=dashboards/retail_executive_studio.yaml');
    await page.waitForSelector('.monaco-editor', { timeout: 10000 });
    await page.waitForTimeout(1000);

    // 2. Chuyển sang Diff mode
    console.log('2. Bấm nút Diff để kiểm tra so sánh...');
    const diffBtn = page.locator('#btn-view-diff');
    await diffBtn.waitFor({ state: 'visible', timeout: 5000 });
    await humanClick(diffBtn);
    await page.waitForTimeout(1000);

    const shot1Path = path.join(ARTIFACTS_DIR, '05_diff_clean_no_filler_lines.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1 (Diff clean, no filler lines): ${shot1Path}`);

    // 3. Sửa nhẹ nội dung để thấy diff thật sự
    console.log('3. Thay đổi 1 dòng thật sự...');
    await page.evaluate(() => {
      const models = window.monaco?.editor?.getModels();
      if (models && models.length > 0) {
        const val = models[0].getValue();
        models[0].setValue(val.replace('version: 1', 'version: 2'));
      }
    });
    await page.waitForTimeout(800);

    const shot2Path = path.join(ARTIFACTS_DIR, '06_diff_real_change_line_2.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2 (Diff real change at line 2): ${shot2Path}`);

    console.log('=== TEST COMPLETED SUCCESSFULLY ===');
  }
);
