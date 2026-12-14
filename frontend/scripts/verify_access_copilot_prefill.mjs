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
    console.log('--- Bắt đầu kiểm thử E2E: /create tinh gọn, Spotlight Focus & Unsaved Changes Guardrail ---');

    // 1. Điều hướng tới trang Database Access
    console.log('1. Mở trang http://127.0.0.1:3010/postgres/access?tab=users ...');
    await safeGoto(page, 'http://127.0.0.1:3010/postgres/access?tab=users');
    const createBtn = page.locator('button:has-text("Create Database User")');
    await createBtn.waitFor({ state: 'visible', timeout: 10000 });
    console.log('Đã tải xong trang Access Governance.');

    // 2. Mở Global AI Assistant Drawer
    console.log('2. Mở ngăn kéo Trợ lý AI (Drawer)...');
    const aiBtn = page.locator('#btn-global-ai-assistant');
    await aiBtn.waitFor({ state: 'visible', timeout: 5000 });
    await aiBtn.click();

    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Drawer đã mở thành công.');

    // 3. Kiểm tra Slash Command Menu tinh gọn
    console.log('3. Kiểm tra Menu Slash Command: Lệnh /create tinh gọn...');
    const cmdToggleBtn = drawer.locator('#btn-toggle-slash-commands');
    await cmdToggleBtn.waitFor({ state: 'visible', timeout: 5000 });
    await cmdToggleBtn.click();

    const slashMenu = drawer.locator('#slash-command-menu');
    await slashMenu.waitFor({ state: 'visible', timeout: 5000 });

    const createCmd = slashMenu.locator('#slash-cmd-create');
    await createCmd.waitFor({ state: 'visible', timeout: 5000 });
    const createText = await createCmd.textContent();
    console.log('Nội dung lệnh /create trong menu:', createText?.trim());

    const shot1Path = path.join(ARTIFACTS_DIR, '01_slash_command_create_streamlined.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1: ${shot1Path}`);

    // Đóng menu command
    await cmdToggleBtn.click();
    await page.waitForTimeout(200);

    const textarea = drawer.locator('form textarea');
    await textarea.waitFor({ state: 'visible', timeout: 5000 });

    // 4. Gửi ngữ cảnh trước: "Chúng ta cần tạo tài khoản cho anh Huy để truy cập xem báo cáo mart."
    console.log('4. Gửi ngữ cảnh hội thoại có nhắc tới tên "Huy"...');
    await textarea.fill('Chúng ta cần tạo tài khoản cho anh Huy để truy cập xem báo cáo mart.');
    await drawer.locator('#btn-send-query').click();

    console.log('Chờ trợ lý AI phản hồi câu ngữ cảnh...');
    await page.waitForFunction(() => {
      const assistantMsg = document.querySelector('aside[aria-label="DE Platform Assistant"] .items-start');
      const loader = document.querySelector('aside[aria-label="DE Platform Assistant"] .animate-spin');
      return Boolean(assistantMsg && !loader);
    }, undefined, { timeout: 25000 });
    await page.waitForTimeout(1000);

    // 5. Gửi lệnh /create tinh gọn (không tham số)
    console.log('5. Gửi lệnh "/create" tinh gọn không kèm username...');
    await textarea.fill('/create');
    await drawer.locator('#btn-send-query').click();

    console.log('Chờ trợ lý AI đọc history và trả về Action Card pre-fill cho "huy"...');
    const prefillBtn = page.locator('#btn-prefill-user-form').first();
    await prefillBtn.waitFor({ state: 'visible', timeout: 25000 });
    await page.waitForTimeout(1000);

    const shot2Path = path.join(ARTIFACTS_DIR, '02_ai_history_prefill_proposal.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2: ${shot2Path}`);

    // 6. Click [Điền vào Biểu Mẫu] -> Mở modal Create User với prefill "huy"
    console.log('6. Nhấn [Điền vào Biểu Mẫu]...');
    await prefillBtn.scrollIntoViewIfNeeded();
    await prefillBtn.click();

    const modalTitle = page.locator(':is(h2, h3):has-text("Create Database User")');
    await modalTitle.waitFor({ state: 'visible', timeout: 5000 });

    const usernameInput = page.locator('#input-username');
    await usernameInput.waitFor({ state: 'visible', timeout: 5000 });
    const usernameVal = await usernameInput.inputValue();
    console.log(`Giá trị username được điền sẵn: "${usernameVal}"`);
    if (!usernameVal.toLowerCase().includes('huy')) {
      throw new Error(`Kỳ vọng username có chứa "huy", nhưng nhận được: "${usernameVal}"`);
    }

    const aiBanner = page.locator('#banner-ai-prefilled');
    await aiBanner.waitFor({ state: 'visible', timeout: 5000 });

    const shot3Path = path.join(ARTIFACTS_DIR, '03_modal_opened_prefilled_guardrail_active.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3: ${shot3Path}`);

    // 7. Kiểm thử Cơ Chế Chống Mất Dữ Liệu (Unsaved Changes Guardrail)
    console.log('7. Thử nhấn Cancel khi form đang có dữ liệu để kiểm tra Guardrail...');
    const cancelBtn = page.locator('button:has-text("Cancel")');
    await cancelBtn.click();

    // Hộp thoại xác nhận phải xuất hiện
    const unsavedDialog = page.locator('#unsaved-changes-dialog');
    await unsavedDialog.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Guardrail đã kích hoạt thành công: Hiển thị hộp thoại cảnh báo dữ liệu chưa lưu!');

    const shot4Path = path.join(ARTIFACTS_DIR, '04_unsaved_changes_dialog_prevented_loss.png');
    await page.screenshot({ path: shot4Path, fullPage: false });
    console.log(`Đã lưu ảnh 4: ${shot4Path}`);

    // Bấm "Tiếp tục chỉnh sửa" -> Form không bị mất
    console.log('Bấm "Tiếp tục chỉnh sửa" để kiểm tra tính bảo toàn dữ liệu...');
    const keepBtn = page.locator('#btn-keep-editing');
    await keepBtn.click();
    await page.waitForTimeout(300);

    const valAfterKeep = await usernameInput.inputValue();
    console.log(`Dữ liệu sau khi bấm Tiếp tục: "${valAfterKeep}"`);
    if (!valAfterKeep.toLowerCase().includes('huy')) {
      throw new Error('Dữ liệu biểu mẫu bị mất sau khi hủy bỏ đóng!');
    }

    // Sau đó đóng an toàn: Bấm Cancel -> Bấm "Hủy thay đổi & Đóng"
    await cancelBtn.click();
    await unsavedDialog.waitFor({ state: 'visible', timeout: 5000 });
    const discardBtn = page.locator('#btn-confirm-discard');
    await discardBtn.click();
    await page.waitForTimeout(500);
    console.log('Đã đóng biểu mẫu thành công sau xác nhận.');

    // 8. Kiểm thử Spotlight Focus (Soi dòng trên Ma trận Phân quyền)
    console.log('8. Chờ Trợ lý hoàn tất phản hồi trước đó...');
    await page.waitForFunction(() => {
      const loader = document.querySelector('aside[aria-label="DE Platform Assistant"] .animate-spin');
      const ta = document.querySelector('aside[aria-label="DE Platform Assistant"] form textarea');
      return !loader && ta && !ta.disabled;
    }, undefined, { timeout: 25000 });
    await page.waitForTimeout(500);

    console.log('Gửi câu hỏi "/info bi_user" để kích hoạt Spotlight Action Card...');
    await textarea.fill('/info bi_user');
    await drawer.locator('#btn-send-query').click();

    console.log('Chờ trợ lý phản hồi và sinh nút [👁️ Soi dòng bi_user trên Ma trận]...');
    const spotlightBtn = page.locator('#btn-spotlight-role-bi_user').first();
    await spotlightBtn.waitFor({ state: 'visible', timeout: 25000 });
    await page.waitForTimeout(1000);

    const shot5Path = path.join(ARTIFACTS_DIR, '05_ai_spotlight_action_card.png');
    await page.screenshot({ path: shot5Path, fullPage: false });
    console.log(`Đã lưu ảnh 5: ${shot5Path}`);

    // Click nút Soi dòng bi_user
    console.log('Nhấn nút [👁️ Soi dòng bi_user trên Ma trận]...');
    await spotlightBtn.scrollIntoViewIfNeeded();
    await spotlightBtn.click();

    // Kiểm tra trang tự động chuyển tab Permissions Matrix và cuộn tới dòng bi_user
    console.log('Chờ tab Permissions Matrix hiển thị và dòng bi_user phát sáng...');
    const matrixRow = page.locator('#role-row-matrix-bi_user');
    await matrixRow.waitFor({ state: 'visible', timeout: 8000 });

    // Đợi 400ms để hiệu ứng animation phát sáng rõ rệt
    await page.waitForTimeout(400);

    const shot6Path = path.join(ARTIFACTS_DIR, '06_matrix_row_spotlighted_live_evidence.png');
    await page.screenshot({ path: shot6Path, fullPage: false });
    console.log(`Đã lưu ảnh 6: ${shot6Path}`);

    console.log('--- Tất cả các bước kiểm thử E2E đã hoàn thành xuất sắc! ---');
  }
);
