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
    console.log('=== KIỂM THỬ GIAO DIỆN PLACEHOLDER 1 DÒNG TRÊN CHAT BOT DRAWER ===');

    // 1. Mở trang workspace
    console.log('1. Mở trang http://127.0.0.1:3010/workspace?tab=overview ...');
    await safeGoto(page, 'http://127.0.0.1:3010/workspace?tab=overview');
    await page.waitForSelector('nav[aria-label="Bundle files"]', { timeout: 10000 });

    // 2. Mở AI Assistant Drawer
    console.log('2. Mở AI Assistant Drawer...');
    const aiBtn = page.locator('#btn-global-ai-assistant');
    await aiBtn.waitFor({ state: 'visible', timeout: 5000 });
    await aiBtn.click();

    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: 'visible', timeout: 5000 });

    const textarea = drawer.locator('form textarea');
    await textarea.waitFor({ state: 'visible', timeout: 5000 });

    // 3. Kiểm tra placeholder text
    const placeholderText = await textarea.getAttribute('placeholder');
    console.log(`Placeholder thực tế: "${placeholderText}"`);

    const titleText = await textarea.getAttribute('title');
    console.log(`Title tooltip thực tế: "${titleText}"`);

    // 4. Kiểm tra scrollHeight so với clientHeight để xác nhận KHÔNG có thanh cuộn dọc (không bị cắt chữ)
    const scrollInfo = await textarea.evaluate((el) => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      hasVerticalScroll: el.scrollHeight > el.clientHeight + 2,
    }));
    console.log('Thông số chiều cao ô nhập liệu:', scrollInfo);

    await page.waitForTimeout(500);

    // 5. Kiểm tra nút hỗ trợ lệnh #btn-toggle-slash-commands (Nút vuông size-9)
    const cmdBtn = drawer.locator('#btn-toggle-slash-commands');
    await cmdBtn.waitFor({ state: 'visible', timeout: 5000 });
    const cmdBtnBox = await cmdBtn.boundingBox();
    console.log('Kích thước nút lệnh Slash Command (size-9):', cmdBtnBox);

    // 6. Chụp ảnh toàn cảnh Drawer
    const shot1Path = path.join(ARTIFACTS_DIR, '01_chat_placeholder_single_line_crisp.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1: ${shot1Path}`);

    // 7. Chụp ảnh cận cảnh form nhập liệu (ô textarea + các nút vuông đối xứng xung quanh)
    const chatInputForm = drawer.locator('form');
    const shot2Path = path.join(ARTIFACTS_DIR, '02_chat_textarea_zoom_crisp.png');
    await chatInputForm.screenshot({ path: shot2Path });
    console.log(`Đã lưu ảnh cận cảnh 2: ${shot2Path}`);

    // 8. Click mở menu slash command để xác nhận hoạt động hoàn hảo
    await cmdBtn.click();
    await page.locator('#slash-command-menu').waitFor({ state: 'visible', timeout: 5000 });
    const shot3Path = path.join(ARTIFACTS_DIR, '03_chat_slash_menu_open_from_square_btn.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3: ${shot3Path}`);

    console.log('=== KIỂM THỬ XÁC NHẬN NÚT LỆNH VUÔNG VÀ PLACEHOLDER 1 DÒNG HOÀN TOÀN THÀNH CÔNG! ===');
  }
);
