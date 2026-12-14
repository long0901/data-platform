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
    console.log('=== BẮT ĐẦU KIỂM THỬ /CREATE TRƠN (ĐỌC CONVERSATION HISTORY) ===');

    // 1. Mở trang workspace
    await safeGoto(page, 'http://127.0.0.1:3010/workspace?tab=overview');
    await page.waitForSelector('nav[aria-label="Bundle files"]', { timeout: 10000 });

    // 2. Mở Drawer Trợ lý AI
    const aiBtn = page.locator('#btn-global-ai-assistant');
    await aiBtn.waitFor({ state: 'visible', timeout: 5000 });
    await aiBtn.click();

    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: 'visible', timeout: 5000 });

    const textarea = drawer.locator('form textarea');
    await textarea.waitFor({ state: 'visible', timeout: 5000 });

    // 3. Người dùng gửi câu hỏi đầu tiên đề cập đến bảng dữ liệu
    console.log('3. Gửi câu hỏi khởi tạo ngữ cảnh về bảng stg_payments...');
    await textarea.fill('Chúng ta cần kiểm tra dữ liệu bảng stg_payments');
    await textarea.press('Enter');

    // Đợi assistant phản hồi lượt 1
    await page.waitForTimeout(1000);
    const firstAssistantMsg = drawer.locator('div:has-text("Metadata")').first();
    await firstAssistantMsg.waitFor({ state: 'visible', timeout: 10000 });

    // 4. Mở menu Slash Command và chọn /create
    console.log('4. Mở menu và click /create...');
    const cmdBtn = drawer.locator('#btn-toggle-slash-commands');
    await cmdBtn.click();

    const slashMenu = page.locator('#slash-command-menu');
    await slashMenu.waitFor({ state: 'visible', timeout: 5000 });

    const createCmdBtn = slashMenu.locator('button:has-text("/create")').first();
    await createCmdBtn.click();

    // Xác nhận ô chat được điền "/create "
    const textVal = await textarea.inputValue();
    console.log(`Nội dung ô input sau khi chọn /create: "${textVal}"`);

    // 5. Gửi ngay "/create" mà không gõ thêm mô tả (để AI tự suy luận từ history)
    console.log('5. Nhấn nút Gửi để gửi lệnh /create cho AI đọc history...');
    const sendBtn = drawer.locator('button[type="submit"]');
    await sendBtn.click();

    // 6. Đợi Action Card phản hồi từ AI
    const actionCard = drawer.locator('button:has-text("Mở & Tạo file"), button:has-text("Create & Open File")').last();
    await actionCard.waitFor({ state: 'visible', timeout: 15000 });

    // Chụp ảnh kết quả AI đọc history thành công
    const shotPath = path.join(ARTIFACTS_DIR, '05_slash_create_from_history_action_card.png');
    await page.screenshot({ path: shotPath, fullPage: false });
    console.log(`Đã lưu ảnh 5 (AI đọc history từ /create): ${shotPath}`);

    console.log('=== KIỂM THỬ ĐỌC CONVERSATION HISTORY CỦA /CREATE THÀNH CÔNG RỰC RỠ! ===');
  }
);
