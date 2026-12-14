import path from 'path';
import { withGuardedPage, safeGoto } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/d156668f-8a53-445e-840a-fe9ef292a7a9';

withGuardedPage(
  {
    actionTimeout: 25000,
    navigationTimeout: 15000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('--- Bắt đầu kiểm thử E2E: Nút Add Resource, Unsaved Changes Guardrail & AI Spotlight trên Workspace ---');

    // 1. Điều hướng tới trang Workspace Studio
    console.log('1. Mở trang http://127.0.0.1:3010/workspace?tab=overview ...');
    await safeGoto(page, 'http://127.0.0.1:3010/workspace?tab=overview');
    await page.waitForSelector('nav[aria-label="Bundle files"]', { timeout: 10000 });
    console.log('Đã tải xong trang Workspace Studio.');

    // 2. Kiểm tra nút `+` chính ở Header và nút `+` ở từng Group
    console.log('2. Kiểm tra các nút Add Resource trên cây thư mục Workspace...');
    const addHeaderBtn = page.locator('#btn-workspace-add-resource');
    await addHeaderBtn.waitFor({ state: 'visible', timeout: 5000 });

    const addPipelineBtn = page.locator('#btn-add-resource-pipelines');
    await addPipelineBtn.waitFor({ state: 'visible', timeout: 5000 });

    const shot1Path = path.join(ARTIFACTS_DIR, '01_workspace_tree_with_add_resource_buttons.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1: ${shot1Path}`);

    // 3. Mở CreateResourceDialog từ nút Header
    console.log('3. Nhấn nút Add Resource ở Header để mở Modal...');
    await addHeaderBtn.click();

    const modal = page.locator('#create-resource-modal');
    await modal.waitFor({ state: 'visible', timeout: 5000 });

    // Chọn dbt Model và nhập tên
    console.log('Chọn loại "dbt Model", layer "staging", nhập tên "test_copilot"...');
    await page.locator('#btn-kind-model').click();
    await page.locator('#btn-layer-staging').click();
    await page.locator('#input-resource-name').fill('test_copilot');

    const shot2Path = path.join(ARTIFACTS_DIR, '02_create_resource_dialog_model_scaffolding.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2: ${shot2Path}`);

    // Đóng modal
    await page.locator('#btn-cancel-create-resource').click();
    await modal.waitFor({ state: 'hidden', timeout: 5000 });
    console.log('Modal đã đóng an toàn.');

    // 4. Mở một file trong Workspace để test Unsaved Changes Guardrail
    console.log('4. Mở một file trong cây thư mục để chỉnh sửa...');
    // Mở group transformation nếu chưa mở
    const modelsGroupBtn = page.locator('button[aria-controls="workspace-group-transformation"]');
    if (await modelsGroupBtn.isVisible()) {
      const isExpanded = await modelsGroupBtn.getAttribute('aria-expanded');
      if (isExpanded !== 'true') {
        await modelsGroupBtn.click();
        await page.waitForTimeout(400);
      }
    }

    const firstFileItem = page.locator('ul#workspace-group-transformation button').first();
    await firstFileItem.waitFor({ state: 'visible', timeout: 5000 });
    const targetFileName = (await firstFileItem.textContent())?.trim() || 'model file';
    console.log(`Click mở file: ${targetFileName}...`);
    await firstFileItem.click();

    // Chờ editor load
    await page.waitForTimeout(1200);

    // Kích hoạt dirty state bằng cách can thiệp vào textarea/editor
    console.log('Gõ nội dung chỉnh sửa vào Monaco Editor để tạo dirty state...');
    await page.evaluate(() => {
      // Tìm Monaco editor model hoặc dispatch event
      const monacoInstances = window.monaco?.editor?.getModels();
      if (monacoInstances && monacoInstances.length > 0) {
        const curVal = monacoInstances[0].getValue();
        monacoInstances[0].setValue(curVal + '\n-- Modified by Copilot Playwright Test for Guardrail verification');
      }
    });
    await page.waitForTimeout(500);

    // 5. Thử chuyển sang tab History để kiểm tra Unsaved Changes Guardrail
    console.log('5. Thử chuyển sang tab "History & rollback" khi chưa lưu...');
    const historyTabBtn = page.locator('button[role="tab"]:has-text("History")');
    await historyTabBtn.waitFor({ state: 'visible', timeout: 5000 });
    await historyTabBtn.click();

    // Guardrail dialog phải xuất hiện
    const guardrailDialog = page.locator('#workspace-unsaved-dialog');
    await guardrailDialog.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Unsaved Changes Guardrail đã kích hoạt thành công và chặn chuyển view!');

    const shot3Path = path.join(ARTIFACTS_DIR, '03_workspace_unsaved_changes_guardrail_dialog.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3: ${shot3Path}`);

    // Bấm [Tiếp tục chỉnh sửa]
    console.log('Bấm [Tiếp tục chỉnh sửa]...');
    await page.locator('#btn-unsaved-keep-editing').click();
    await guardrailDialog.waitFor({ state: 'hidden', timeout: 5000 });
    console.log('Dialog đã đóng, vẫn ở lại màn hình chỉnh sửa.');

    // Reset lại nội dung để không làm bẩn workspace test
    await page.evaluate(() => {
      const monacoInstances = window.monaco?.editor?.getModels();
      if (monacoInstances && monacoInstances.length > 0) {
        const curVal = monacoInstances[0].getValue();
        monacoInstances[0].setValue(curVal.replace('\n-- Modified by Copilot Playwright Test for Guardrail verification', ''));
      }
    });
    await page.waitForTimeout(500);

    // 6. Mở Global AI Assistant Drawer
    console.log('6. Mở Trợ lý AI Drawer trên Workspace...');
    const aiBtn = page.locator('#btn-global-ai-assistant');
    await aiBtn.waitFor({ state: 'visible', timeout: 5000 });
    await aiBtn.click();

    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: 'visible', timeout: 5000 });

    // Kiểm tra slash command menu
    console.log('Kiểm tra Slash Command Menu của Workspace...');
    const cmdToggleBtn = drawer.locator('#btn-toggle-slash-commands');
    await cmdToggleBtn.waitFor({ state: 'visible', timeout: 5000 });
    await cmdToggleBtn.click();

    const slashMenu = drawer.locator('#slash-command-menu');
    await slashMenu.waitFor({ state: 'visible', timeout: 5000 });

    const shot4Path = path.join(ARTIFACTS_DIR, '04_workspace_slash_commands_menu.png');
    await page.screenshot({ path: shot4Path, fullPage: false });
    console.log(`Đã lưu ảnh 4: ${shot4Path}`);

    await cmdToggleBtn.click();
    await page.waitForTimeout(200);

    // 7. Gửi lệnh /create pipeline pos_orders
    console.log('7. Gửi lệnh "/create pipeline pos_orders"...');
    const textarea = drawer.locator('form textarea');
    await textarea.fill('/create pipeline pos_orders');
    await drawer.locator('#btn-send-query').click();

    // Chờ Action Card prefill_resource xuất hiện
    console.log('Chờ Action Card [➕ Mở & Tạo file]...');
    const prefillResBtn = page.locator('button:has-text("Mở & Tạo file")').first();
    await prefillResBtn.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(500);

    const shot5Path = path.join(ARTIFACTS_DIR, '05_ai_action_card_prefill_resource.png');
    await page.screenshot({ path: shot5Path, fullPage: false });
    console.log(`Đã lưu ảnh 5: ${shot5Path}`);

    // Click [➕ Mở & Tạo file] để mở CreateResourceDialog với prefill
    console.log('Nhấn Action Card [➕ Mở & Tạo file]...');
    await prefillResBtn.click();
    await page.locator('#create-resource-modal').waitFor({ state: 'visible', timeout: 5000 });
    const prefilledName = await page.locator('#input-resource-name').inputValue();
    console.log(`Tên trong modal đã được điền sẵn: "${prefilledName}"`);
    await page.locator('#btn-cancel-create-resource').click();
    await page.locator('#create-resource-modal').waitFor({ state: 'hidden', timeout: 5000 });

    // 8. Gửi lệnh /info stg_orders để test Spotlight File
    console.log('8. Gửi lệnh "/info stg_orders"...');
    await textarea.fill('/info stg_orders');
    await drawer.locator('#btn-send-query').click();

    // Chờ Action Card spotlight_file xuất hiện
    console.log('Chờ Action Card [📂 Mở & Soi file]...');
    const spotlightBtn = page.locator('button:has-text("Mở & Soi file")').first();
    await spotlightBtn.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(500);

    const shot6Path = path.join(ARTIFACTS_DIR, '06_ai_action_card_spotlight_file.png');
    await page.screenshot({ path: shot6Path, fullPage: false });
    console.log(`Đã lưu ảnh 6: ${shot6Path}`);

    // 9. Click [📂 Mở & Soi file] -> Spotlight Focus kích hoạt
    console.log('9. Click [📂 Mở & Soi file] để soi file trên cây thư mục & Monaco Editor...');
    await spotlightBtn.click();
    await page.waitForTimeout(1000);

    // Kiểm tra dòng file có class spotlight phát sáng
    const spotlightedFile = page.locator('button[id*="workspace-file-"][class*="animate-pulse"]').first();
    await spotlightedFile.waitFor({ state: 'visible', timeout: 5000 });
    console.log('File đã được Spotlight thành công trên cây thư mục (ring phát sáng & beacon)!');

    const shot7Path = path.join(ARTIFACTS_DIR, '07_workspace_file_spotlighted_in_tree_and_editor.png');
    await page.screenshot({ path: shot7Path, fullPage: false });
    console.log(`Đã lưu ảnh 7: ${shot7Path}`);

    console.log('--- TOÀN BỘ KỊCH BẢN KIỂM THỬ E2E WORKSPACE COPILOT ĐÃ HOÀN TẤT XUẤT SẮC! ---');
  }
);
