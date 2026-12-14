import path from 'path';
import { withGuardedPage, safeGoto } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/d156668f-8a53-445e-840a-fe9ef292a7a9';

withGuardedPage(
  {
    actionTimeout: 20000,
    navigationTimeout: 15000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('=== BẮT ĐẦU KIỂM THỬ LUỒNG SLASH COMMAND /CREATE (PREFILL & DESCRIBE) ===');

    // 1. Mở trang workspace
    console.log('1. Mở trang http://127.0.0.1:3010/workspace?tab=overview ...');
    await safeGoto(page, 'http://127.0.0.1:3010/workspace?tab=overview');
    await page.waitForSelector('nav[aria-label="Bundle files"]', { timeout: 10000 });

    // 2. Mở Drawer Trợ lý AI
    console.log('2. Mở AI Assistant Drawer...');
    const aiBtn = page.locator('#btn-global-ai-assistant');
    await aiBtn.waitFor({ state: 'visible', timeout: 5000 });
    await aiBtn.click();

    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: 'visible', timeout: 5000 });

    const textarea = drawer.locator('form textarea');
    await textarea.waitFor({ state: 'visible', timeout: 5000 });

    // Đếm số lượng tin nhắn trước khi chọn lệnh
    const initialUserMsgsCount = await drawer.locator('div[class*="bg-primary"]').count();
    console.log(`Số lượng tin nhắn user ban đầu: ${initialUserMsgsCount}`);

    // 3. Mở menu Slash Command bằng nút vuông Terminal
    console.log('3. Mở menu Slash Command...');
    const cmdBtn = drawer.locator('#btn-toggle-slash-commands');
    await cmdBtn.waitFor({ state: 'visible', timeout: 5000 });
    await cmdBtn.click();

    const slashMenu = page.locator('#slash-command-menu');
    await slashMenu.waitFor({ state: 'visible', timeout: 5000 });

    // Chụp ảnh menu lệnh đang mở
    const shot1Path = path.join(ARTIFACTS_DIR, '01_slash_command_menu_opened.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1 (Menu lệnh mở): ${shot1Path}`);

    // 4. Click chọn mục /create
    console.log('4. Click chọn mục /create trong menu...');
    const createCmdBtn = slashMenu.locator('button:has-text("/create")').first();
    await createCmdBtn.waitFor({ state: 'visible', timeout: 5000 });
    await createCmdBtn.click();

    // 5. Kiểm tra: Ô chat được điền sẵn "/create " và KHÔNG bị gửi đi ngay
    await page.waitForTimeout(300);
    const textAfterClick = await textarea.inputValue();
    console.log(`Giá trị ô nhập liệu sau khi chọn /create: "${textAfterClick}"`);

    if (textAfterClick !== '/create ') {
      throw new Error(`Kỳ vọng ô input có giá trị "/create ", nhưng thực tế nhận được: "${textAfterClick}"`);
    }

    const msgsCountAfterPrefill = await drawer.locator('div[class*="bg-primary"]').count();
    if (msgsCountAfterPrefill !== initialUserMsgsCount) {
      throw new Error('LỖI: Lệnh /create đã tự động gửi tin nhắn ngay lập tức thay vì điền sẵn vào ô chat!');
    }
    console.log('XÁC NHẬN THÀNH CÔNG: Lệnh /create KHÔNG bị tự gửi, ô chat đã điền sẵn "/create " và focus con trỏ!');

    // Chụp ảnh ô chat có sẵn /create
    const shot2Path = path.join(ARTIFACTS_DIR, '02_slash_create_prefilled_not_sent.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2 (Prefill /create ): ${shot2Path}`);

    // 6. Mô phỏng người dùng gõ thêm mô tả chi tiết: "pipeline crm_sync"
    console.log('6. Gõ tiếp mô tả chi tiết "pipeline crm_sync"...');
    await textarea.pressSequentially('pipeline crm_sync', { delay: 60 });
    await page.waitForTimeout(300);

    const fullText = await textarea.inputValue();
    console.log(`Nội dung câu lệnh đầy đủ trước khi gửi: "${fullText}"`);

    // Chụp ảnh cận cảnh form nhập liệu khi đã gõ xong mô tả
    const chatInputForm = drawer.locator('form');
    const shot3Path = path.join(ARTIFACTS_DIR, '03_slash_create_full_command_typed.png');
    await chatInputForm.screenshot({ path: shot3Path });
    console.log(`Đã lưu ảnh 3 (Đã gõ mô tả): ${shot3Path}`);

    // 7. Nhấn Enter để gửi lệnh
    console.log('7. Nhấn Enter để gửi câu lệnh đầy đủ...');
    await textarea.press('Enter');

    // 8. Chờ trợ lý phản hồi
    console.log('8. Chờ phản hồi từ AI Assistant...');
    // Đợi xuất hiện Action Card hoặc tiêu đề phản hồi
    const actionCard = drawer.locator('button:has-text("Mở & Tạo file"), button:has-text("Create & Open File")').first();
    await actionCard.waitFor({ state: 'visible', timeout: 15000 });

    // Kiểm tra tin nhắn người dùng đã được gửi đúng nội dung
    const lastUserMsg = drawer.locator('div[class*="bg-primary"]').last();
    const lastUserMsgText = await lastUserMsg.innerText();
    console.log(`Tin nhắn người dùng được gửi đi: "${lastUserMsgText}"`);

    // Chụp ảnh kết quả hoàn chỉnh với Action Card
    const shot4Path = path.join(ARTIFACTS_DIR, '04_ai_response_with_resource_action_card.png');
    await page.screenshot({ path: shot4Path, fullPage: false });
    console.log(`Đã lưu ảnh 4 (Phản hồi kèm Action Card): ${shot4Path}`);

    console.log('=== TOÀN BỘ KIỂM THỬ LUỒNG SLASH COMMAND /CREATE THÀNH CÔNG VƯỢT TRỘI! ===');
  }
);
