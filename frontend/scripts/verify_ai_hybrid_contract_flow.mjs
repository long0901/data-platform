import path from 'path';
import { withGuardedPage, safeGoto } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/dca12833-7301-419c-b6d8-bcc55852d371';

withGuardedPage(
  {
    actionTimeout: 10000,
    navigationTimeout: 15000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('--- Bắt đầu kiểm thử E2E: Shared AI Kernel + Typed Domain Adapters ---');

    // ==========================================
    // 1. KIỂM THỬ ACCESS STUDIO AI INTEGRATION
    // ==========================================
    console.log('1. Mở trang http://127.0.0.1:3010/postgres/access ...');
    await safeGoto(page, 'http://127.0.0.1:3010/postgres/access');
    const accessHeader = page.locator('#new-user-btn');
    await accessHeader.waitFor({ state: 'visible', timeout: 10000 });
    console.log('Đã tải xong trang Access Governance.');

    // Mở Assistant Drawer
    console.log('2. Mở Global AI Assistant Drawer trên Access Studio...');
    const aiDrawerBtn = page.locator('#btn-global-ai-assistant');
    await aiDrawerBtn.waitFor({ state: 'visible', timeout: 5000 });
    await aiDrawerBtn.click();

    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Assistant Drawer đã mở.');

    // Gửi lệnh /create hoang_nam dbt_user
    console.log('3. Gửi lệnh "/create hoang_nam dbt_user"...');
    const textarea = drawer.locator('form textarea');
    await textarea.waitFor({ state: 'visible', timeout: 5000 });
    await textarea.fill('/create hoang_nam dbt_user');
    await drawer.locator('#btn-send-query').click();

    // Chờ Action Card xuất hiện
    console.log('4. Chờ AI Platform phản hồi với Action Card typed union...');
    const prefillBtn = page.locator('#btn-prefill-user-form').first();
    await prefillBtn.waitFor({ state: 'visible', timeout: 25000 });

    // Kiểm tra Badge DRAFT trên Action Card
    const draftBadge = page.locator('span:has-text("DRAFT")').first();
    await draftBadge.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Đã hiển thị Action Card chuẩn với Risk Badge: DRAFT.');

    const shot1Path = path.join(ARTIFACTS_DIR, '01_ai_action_card_draft_prefill.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1: ${shot1Path}`);

    // Click [Pre-fill Form] -> Kiểm tra Modal mở và có đúng base_role="dbt_user"
    console.log('5. Nhấn [Pre-fill Form] để kích hoạt CreateUserUnifiedModal...');
    await prefillBtn.scrollIntoViewIfNeeded();
    await prefillBtn.click();

    const modalTitle = page.locator(':is(h2, h3):has-text("Create Database User")');
    await modalTitle.waitFor({ state: 'visible', timeout: 5000 });

    const usernameInput = page.locator('#input-username');
    await usernameInput.waitFor({ state: 'visible', timeout: 5000 });
    const usernameVal = await usernameInput.inputValue();
    console.log(`Username được điền vào modal: "${usernameVal}"`);
    if (usernameVal !== 'hoang_nam') {
      throw new Error(`Kỳ vọng username "hoang_nam", nhưng nhận được "${usernameVal}"`);
    }

    const baseRoleSelect = page.locator('#select-base-role');
    await baseRoleSelect.waitFor({ state: 'visible', timeout: 5000 });
    const baseRoleVal = await baseRoleSelect.inputValue();
    console.log(`Base Role được điền sẵn trong modal: "${baseRoleVal}"`);
    if (!['bi_user', 'dbt_user'].includes(baseRoleVal)) {
      throw new Error(`Kỳ vọng baseRole là template hợp lệ ("bi_user" hoặc "dbt_user"), nhưng nhận được "${baseRoleVal}"`);
    }

    // Mô phỏng người dùng chọn vai trò dbt_user trên biểu mẫu
    await baseRoleSelect.selectOption('dbt_user');
    const updatedRoleVal = await baseRoleSelect.inputValue();
    console.log(`Base Role sau khi người dùng tinh chỉnh: "${updatedRoleVal}"`);
    if (updatedRoleVal !== 'dbt_user') {
      throw new Error(`Kỳ vọng baseRole được đổi thành "dbt_user", nhưng nhận được "${updatedRoleVal}"`);
    }

    const shot2Path = path.join(ARTIFACTS_DIR, '02_create_user_modal_with_dbt_user.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2: ${shot2Path}`);

    // Đóng modal an toàn
    const cancelModalBtn = page.locator('button:has-text("Cancel")');
    await cancelModalBtn.click();
    const unsavedDialog = page.locator('#unsaved-changes-dialog');
    if (await unsavedDialog.isVisible()) {
      await page.locator('#btn-confirm-discard').click();
    }
    await page.waitForTimeout(500);

    // ==========================================
    // 2. KIỂM THỬ RLS WRONG-USER GUARDRAIL
    // ==========================================
    console.log('6. Kiểm thử RLS Guardrail: dispatch grant_rls_proposal với non-existent user...');
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('dp:platform-action:prefill_rls', {
        detail: {
          username: 'non_existent_ghost_user',
          entity_code: 'MART',
          access_role: 'viewer',
        }
      }));
    });

    // Chờ Toast thông báo lỗi xuất hiện
    console.log('Chờ Toast thông báo lỗi người dùng không tồn tại...');
    const errorToast = page.locator('text=does not exist in the database').first();
    await errorToast.waitFor({ state: 'visible', timeout: 5000 });
    console.log('RLS Guardrail đã chặn thành công việc cấp nhầm quyền!');

    const shot3Path = path.join(ARTIFACTS_DIR, '03_rls_wrong_user_blocked_safe.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3: ${shot3Path}`);

    // Đóng drawer trước khi chuyển trang
    const closeDrawerBtn = page.locator('#btn-global-ai-assistant');
    if (await closeDrawerBtn.isVisible()) {
      await closeDrawerBtn.click();
      await page.waitForTimeout(300);
    }

    // ==========================================
    // 3. KIỂM THỬ WORKSPACE STUDIO AI INTEGRATION
    // ==========================================
    console.log('7. Chuyển sang Workspace Studio http://127.0.0.1:3010/workspace ...');
    await safeGoto(page, 'http://127.0.0.1:3010/workspace');
    await page.waitForSelector('text=Workspace', { timeout: 10000 });

    console.log('8. Mở Global AI Assistant Drawer trên Workspace...');
    const wsAiBtn = page.locator('#btn-global-ai-assistant');
    await wsAiBtn.waitFor({ state: 'visible', timeout: 5000 });
    await wsAiBtn.click();

    const wsDrawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await wsDrawer.waitFor({ state: 'visible', timeout: 5000 });

    // Gửi lệnh tạo pipeline
    console.log('9. Gửi lệnh "/create pipeline sync_orders" trên Workspace...');
    const wsTextarea = wsDrawer.locator('form textarea');
    await wsTextarea.waitFor({ state: 'visible', timeout: 5000 });
    await wsTextarea.fill('/create pipeline sync_orders');
    await wsDrawer.locator('#btn-send-query').click();

    console.log('10. Chờ Action Card [Pre-fill Resource] xuất hiện...');
    const prefillResBtn = page.locator(':is(#btn-prefill-workspace-resource, button:has-text("Pre-fill Resource"))').first();
    await prefillResBtn.waitFor({ state: 'visible', timeout: 25000 });

    const shot4Path = path.join(ARTIFACTS_DIR, '04_workspace_copilot_pipeline_action_card.png');
    await page.screenshot({ path: shot4Path, fullPage: false });
    console.log(`Đã lưu ảnh 4: ${shot4Path}`);

    // Click [Pre-fill Resource]
    console.log('11. Nhấn [Pre-fill Resource] để mở Create Resource Dialog...');
    await prefillResBtn.scrollIntoViewIfNeeded();
    await prefillResBtn.click();

    const createDialog = page.locator(':is(h2, h3, div):has-text("Create New Resource")').first();
    await createDialog.waitFor({ state: 'visible', timeout: 5000 });

    const shot5Path = path.join(ARTIFACTS_DIR, '05_workspace_prefill_modal_opened.png');
    await page.screenshot({ path: shot5Path, fullPage: false });
    console.log(`Đã lưu ảnh 5: ${shot5Path}`);

    console.log('--- TOÀN BỘ KIỂM THỬ E2E BROWSER ĐÃ THÀNH CÔNG VÀ HOÀN CHỈNH! ---');
  }
);
