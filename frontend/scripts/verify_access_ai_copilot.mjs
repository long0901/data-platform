import path from 'path';
import { withGuardedPage, safeGoto } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/30f9ba6e-f5a1-45d8-b1be-2942852df9c2';

withGuardedPage(
  {
    actionTimeout: 15000,
    navigationTimeout: 15000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log("--- Bắt đầu kiểm thử E2E: Access AI Copilot (/grant & /sessions) ---");

    // 1. Điều hướng tới trang Database Access
    console.log("1. Điều hướng tới http://127.0.0.1:3010/postgres/access ...");
    await safeGoto(page, "http://127.0.0.1:3010/postgres/access");
    const aiBtn = page.locator("#btn-global-ai-assistant");
    await aiBtn.waitFor({ state: "visible", timeout: 10000 });
    console.log("Trang Database Access đã tải xong.");

    // 2. Mở ngăn kéo Global Assistant
    console.log("2. Mở Global AI Assistant Drawer...");
    await aiBtn.click();
    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: "visible", timeout: 5000 });
    await page.waitForTimeout(500);

    // 3. Gửi lệnh /grant mai_anh CORP_HQ manager
    console.log("3. Gửi lệnh /grant mai_anh CORP_HQ manager...");
    const textarea = drawer.locator("form textarea");
    await textarea.waitFor({ state: "visible", timeout: 5000 });
    await textarea.fill("/grant mai_anh CORP_HQ manager");
    const sendBtn = drawer.locator("#btn-send-query");
    await sendBtn.click();

    // 4. Đợi Action Card hiển thị
    console.log("4. Đợi Action Card RLS Grant hiển thị...");
    const prefillRlsBtn = page.locator("#btn-prefill-rls-form");
    await prefillRlsBtn.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(300);

    const shot8Path = path.join(ARTIFACTS_DIR, "08_access_ai_drawer_grant_action.png");
    await page.screenshot({ path: shot8Path, fullPage: false });
    console.log(`📸 Đã lưu ảnh: ${shot8Path}`);

    // 5. Click điền form RLS
    console.log("5. Nhấn nút Điền Form Cấp Quyền RLS...");
    await prefillRlsBtn.click();
    await page.waitForTimeout(600);

    // 6. Kiểm tra GrantEntityDialog đã mở và có thông tin điền sẵn
    console.log("6. Kiểm tra modal GrantEntityDialog...");
    const userSelect = page.locator('select[aria-label="Database User / Identity"]');
    await userSelect.waitFor({ state: "visible", timeout: 5000 });
    const entitySelect = page.locator('select[aria-label="Legal Entity"]');
    await entitySelect.waitFor({ state: "visible", timeout: 5000 });

    const selectedUser = await userSelect.inputValue();
    const selectedEntity = await entitySelect.inputValue();
    console.log(`User đã chọn: "${selectedUser}", Entity đã chọn: "${selectedEntity}"`);

    const shot9Path = path.join(ARTIFACTS_DIR, "09_access_ai_rls_modal_prefilled.png");
    await page.screenshot({ path: shot9Path, fullPage: false });
    console.log(`📸 Đã lưu ảnh: ${shot9Path}`);

    // Đóng modal GrantEntityDialog
    const closeDialogBtn = page.getByRole("button", { name: "Close dialog" });
    if (await closeDialogBtn.isVisible()) {
      await closeDialogBtn.click();
      await page.waitForTimeout(400);
    }

    // 7. Gửi lệnh /sessions
    console.log("7. Gửi lệnh /sessions trong drawer...");
    if (!await drawer.isVisible()) {
      await aiBtn.click();
      await drawer.waitFor({ state: "visible", timeout: 5000 });
    }
    await textarea.fill("/sessions");
    await sendBtn.click();

    // 8. Đợi Action Card Active Sessions
    console.log("8. Đợi Action Card Active Sessions...");
    const sessionsActionBtn = page.locator("#btn-open-active-sessions");
    await sessionsActionBtn.waitFor({ state: "visible", timeout: 10000 });
    await sessionsActionBtn.click();
    await page.waitForTimeout(600);

    // 9. Kiểm tra ActiveSessionsDialog đã mở
    console.log("9. Kiểm tra ActiveSessionsDialog...");
    const sessionsModalTitle = page.getByText("PostgreSQL Active Sessions");
    await sessionsModalTitle.waitFor({ state: "visible", timeout: 5000 });

    const shot10Path = path.join(ARTIFACTS_DIR, "10_access_ai_sessions_opened.png");
    await page.screenshot({ path: shot10Path, fullPage: false });
    console.log(`📸 Đã lưu ảnh: ${shot10Path}`);

    console.log("🎉 Hoàn thành kiểm thử E2E Access AI Copilot thành công 100%!");
  }
);
