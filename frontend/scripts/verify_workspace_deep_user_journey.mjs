import path from 'path';
import { withGuardedPage, safeGoto } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/d156668f-8a53-445e-840a-fe9ef292a7a9';

// Helper mô phỏng người dùng thật di chuột và click
async function humanClick(locator, delay = 200) {
  await locator.hover();
  await new Promise((r) => setTimeout(r, delay));
  await locator.click();
}

// Helper mô phỏng người dùng thật gõ phím với độ trễ tự nhiên
async function humanType(locator, text, delayMs = 45) {
  await locator.focus();
  for (const char of text) {
    await locator.pressSequentially(char, { delay: delayMs });
  }
}

withGuardedPage(
  {
    actionTimeout: 25000,
    navigationTimeout: 15000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('=== BẮT ĐẦU KIỂM THỬ REAL USER DEEP SIMULATION TRÊN WORKSPACE STUDIO ===');

    // ==========================================
    // STAGE 1: Mở Workspace & Thử Tìm Kiếm Files
    // ==========================================
    console.log('\n--- STAGE 1: Điều hướng tới Workspace Studio & Tìm kiếm tài nguyên ---');
    await safeGoto(page, 'http://127.0.0.1:3010/workspace?tab=overview');
    await page.waitForSelector('nav[aria-label="Bundle files"]', { timeout: 10000 });
    await page.waitForTimeout(1000);

    const searchInput = page.locator('input[placeholder*="Search files in bundle"]');
    await searchInput.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Mô phỏng người dùng gõ tìm kiếm "orders"...');
    await humanType(searchInput, 'orders', 60);
    await page.waitForTimeout(800);

    const shot1Path = path.join(ARTIFACTS_DIR, '01_real_user_bundle_search.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1: ${shot1Path}`);

    // Xóa tìm kiếm để hiển thị lại đầy đủ
    console.log('Xóa ô tìm kiếm để hiển thị lại toàn bộ cây thư mục...');
    await searchInput.fill('');
    await page.waitForTimeout(600);

    // ==========================================
    // STAGE 2: Click Nút `+` Nhóm & Nhập Liệu Modal
    // ==========================================
    console.log('\n--- STAGE 2: Bấm nút "+" tại nhóm Transformation & Nhập liệu Modal ---');
    const addTransformBtn = page.locator('#btn-add-resource-transformation');
    await addTransformBtn.waitFor({ state: 'visible', timeout: 5000 });
    await humanClick(addTransformBtn);

    const modal = page.locator('#create-resource-modal');
    await modal.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Modal CreateResourceDialog đã mở.');

    // Chọn layer staging và gõ tên model
    const stagingBtn = page.locator('#btn-layer-staging');
    await humanClick(stagingBtn);

    const nameInput = page.locator('#input-resource-name');
    console.log('Mô phỏng người dùng gõ tên model "stg_marketing_leads"...');
    await humanType(nameInput, 'stg_marketing_leads', 50);
    await page.waitForTimeout(500);

    const shot2Path = path.join(ARTIFACTS_DIR, '02_real_user_modal_typing_model.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2: ${shot2Path}`);

    // ==========================================
    // STAGE 3: Submit Tạo Tài Nguyên Mới
    // ==========================================
    console.log('\n--- STAGE 3: Nhấn nút "Tạo & Nạp vào Editor" ---');
    const submitBtn = page.locator('#btn-submit-create-resource');
    await humanClick(submitBtn);

    await modal.waitFor({ state: 'hidden', timeout: 5000 });
    await page.waitForTimeout(1200);

    const shot3Path = path.join(ARTIFACTS_DIR, '03_real_user_new_resource_in_editor.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3: ${shot3Path}`);

    // ==========================================
    // STAGE 4: Soạn thảo & Test Guardrail [Tiếp tục chỉnh sửa]
    // ==========================================
    console.log('\n--- STAGE 4: Nhập code và test Guardrail [Tiếp tục chỉnh sửa] khi click file khác ---');
    await page.evaluate(() => {
      const monacoInstances = window.monaco?.editor?.getModels();
      if (monacoInstances && monacoInstances.length > 0) {
        const curVal = monacoInstances[0].getValue();
        monacoInstances[0].setValue(curVal + '\n-- Step 4: Logic tính toán chi phí quảng cáo (User Edit)');
      }
    });
    await page.waitForTimeout(600);

    // Mở group Transformation nếu đang đóng
    const modelsGroupBtn = page.locator('button[aria-controls="workspace-group-transformation"]');
    if (await modelsGroupBtn.isVisible()) {
      const isExpanded = await modelsGroupBtn.getAttribute('aria-expanded');
      if (isExpanded !== 'true') {
        await modelsGroupBtn.click();
        await page.waitForTimeout(400);
      }
    }

    // Click vào file khác: dim_customers.yaml
    const otherFileBtn = page.locator('button[id*="dim_customers"]').first();
    await otherFileBtn.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Người dùng click vào file "dim_customers.yaml" khi chưa lưu...');
    await humanClick(otherFileBtn);

    // Guardrail dialog phải hiển thị
    const guardrailDialog = page.locator('#workspace-unsaved-dialog');
    await guardrailDialog.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Unsaved Changes Guardrail xuất hiện chính xác!');

    const shot4Path = path.join(ARTIFACTS_DIR, '04_real_user_guardrail_keep_editing.png');
    await page.screenshot({ path: shot4Path, fullPage: false });
    console.log(`Đã lưu ảnh 4: ${shot4Path}`);

    // Click [Tiếp tục chỉnh sửa]
    console.log('Người dùng click [Tiếp tục chỉnh sửa]...');
    await humanClick(page.locator('#btn-unsaved-keep-editing'));
    await guardrailDialog.waitFor({ state: 'hidden', timeout: 5000 });
    console.log('Đã đóng dialog, mã nguồn chưa lưu vẫn được bảo vệ.');

    // ==========================================
    // STAGE 5: Test Guardrail [Bỏ thay đổi & Chuyển]
    // ==========================================
    console.log('\n--- STAGE 5: Click chuyển tab "History & rollback" và chọn [Bỏ thay đổi & Chuyển] ---');
    const historyTabBtn = page.locator('button[role="tab"]:has-text("History")');
    await humanClick(historyTabBtn);

    await guardrailDialog.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Unsaved Guardrail xuất hiện lần 2.');

    // Click [Bỏ thay đổi & Chuyển]
    console.log('Người dùng chọn [Bỏ thay đổi & Chuyển]...');
    await humanClick(page.locator('#btn-unsaved-discard'));
    await guardrailDialog.waitFor({ state: 'hidden', timeout: 5000 });
    await page.waitForTimeout(800);

    const shot5Path = path.join(ARTIFACTS_DIR, '05_real_user_guardrail_discard_and_navigated.png');
    await page.screenshot({ path: shot5Path, fullPage: false });
    console.log(`Đã lưu ảnh 5: ${shot5Path}`);

    // ==========================================
    // STAGE 6: Mở AI Assistant Drawer & Lệnh /list
    // ==========================================
    console.log('\n--- STAGE 6: Trở lại Overview, mở Trợ lý AI và gửi lệnh /list ---');
    const overviewTabBtn = page.locator('button[role="tab"]').first();
    await humanClick(overviewTabBtn);
    await page.waitForTimeout(600);

    const aiBtn = page.locator('#btn-global-ai-assistant');
    await humanClick(aiBtn);

    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: 'visible', timeout: 5000 });

    const textarea = drawer.locator('form textarea');
    await textarea.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Mô phỏng người dùng gõ lệnh "/list"...');
    await humanType(textarea, '/list', 60);
    await page.waitForTimeout(400);
    await humanClick(drawer.locator('#btn-send-query'));

    console.log('Chờ phản hồi danh mục tài nguyên từ Copilot...');
    await page.waitForSelector('div:has-text("Danh Sách")', { timeout: 15000 });
    await page.waitForTimeout(1000);

    const shot6Path = path.join(ARTIFACTS_DIR, '06_real_user_copilot_list_bundle.png');
    await page.screenshot({ path: shot6Path, fullPage: false });
    console.log(`Đã lưu ảnh 6: ${shot6Path}`);

    // ==========================================
    // STAGE 7: Gửi câu hỏi ngôn ngữ tự nhiên
    // ==========================================
    console.log('\n--- STAGE 7: Gửi câu hỏi tự nhiên "Xem chi tiết bảng stg_orders" ---');
    await humanType(textarea, 'Xem chi tiết bảng stg_orders', 40);
    await page.waitForTimeout(300);
    await humanClick(drawer.locator('#btn-send-query'));

    console.log('Chờ AI phản hồi với Action Card Mở & Soi file...');
    const spotlightActionBtn = page.locator('button:has-text("Mở & Soi file")').last();
    await spotlightActionBtn.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);

    const shot7Path = path.join(ARTIFACTS_DIR, '07_real_user_copilot_natural_query_card.png');
    await page.screenshot({ path: shot7Path, fullPage: false });
    console.log(`Đã lưu ảnh 7: ${shot7Path}`);

    // ==========================================
    // STAGE 8: Bấm [📂 Mở & Soi file] -> Spotlight
    // ==========================================
    console.log('\n--- STAGE 8: Click [📂 Mở & Soi file] để kích hoạt Spotlight Focus ---');
    await humanClick(spotlightActionBtn);
    await page.waitForTimeout(1200);

    // Kiểm tra nút file có spotlight ring và animate-pulse
    const spotlightItem = page.locator('button[id*="stg_orders"][class*="animate-pulse"]').first();
    await spotlightItem.waitFor({ state: 'visible', timeout: 5000 });
    console.log('File stg_orders.yaml đã được rọi sáng thành công trên cây thư mục!');

    const shot8Path = path.join(ARTIFACTS_DIR, '08_real_user_spotlight_focused_live.png');
    await page.screenshot({ path: shot8Path, fullPage: false });
    console.log(`Đã lưu ảnh 8: ${shot8Path}`);

    console.log('\n=== TOÀN BỘ 8 STAGE KIỂM THỬ REAL USER DEEP SIMULATION ĐÃ HOÀN TẤT XUẤT SẮC! ===');
  }
);
