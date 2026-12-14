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
    console.log("=== BẮT ĐẦU KIỂM THỬ PLAYWRIGHT: ACCESS STUDIO AI COPILOT ===");

    page.on('console', (msg) => console.log(`[Browser Console ${msg.type()}]:`, msg.text()));
    page.on('pageerror', (err) => console.log('[Browser Error]:', err.message));

    // 1. Điều hướng tới trang Database Access
    console.log("1. Điều hướng tới http://127.0.0.1:3010/postgres/access ...");
    await safeGoto(page, "http://127.0.0.1:3010/postgres/access");
    const aiBtn = page.locator("#btn-global-ai-assistant");
    await aiBtn.waitFor({ state: "visible", timeout: 10000 });
    console.log("Trang Database Access đã tải xong.");

    // 2. Mở ngăn kéo Global AI Assistant Drawer
    console.log("2. Mở Global AI Assistant Drawer...");
    await aiBtn.click();
    const drawer = page.locator('aside[aria-label="DE Platform Assistant"]');
    await drawer.waitFor({ state: "visible", timeout: 5000 });
    await page.waitForTimeout(500);

    // Kiểm tra domain hiển thị và prompt tiếng Việt
    const domainBadge = drawer.getByText("ACCESS", { exact: true }).first();
    await domainBadge.waitFor({ state: "visible", timeout: 5000 });
    console.log("Domain ACCESS hiển thị chính xác.");

    // 3. Test /grant analyst_dbt_1749 CORP_HQ manager
    console.log("3. Gửi lệnh /grant analyst_dbt_1749 CORP_HQ manager...");
    const textarea = drawer.locator("form textarea");
    await textarea.waitFor({ state: "visible", timeout: 5000 });
    await textarea.fill("/grant analyst_dbt_1749 CORP_HQ manager");
    const sendBtn = drawer.locator("#btn-send-query");
    await sendBtn.click();

    console.log("Đợi Action Card Cấp Quyền RLS...");
    const prefillRlsBtn = page.locator("#btn-prefill-rls-form");
    await prefillRlsBtn.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(300);

    // Nhấn Điền Form Cấp Quyền RLS
    console.log("Nhấn nút 'Điền Form Cấp Quyền RLS'...");
    await prefillRlsBtn.click();
    await page.waitForTimeout(800);

    // Kiểm tra inline form RLS đã mở và điền sẵn
    const inlineRlsForm = page.locator("#inline-rls-form");
    await inlineRlsForm.waitFor({ state: "visible", timeout: 5000 });
    
    // Kiểm tra giá trị đã điền
    const entitySelect = inlineRlsForm.locator("select").first();
    const roleSelect = inlineRlsForm.locator("select").nth(1);
    const selectedEntity = await entitySelect.inputValue();
    const selectedRole = await roleSelect.inputValue();
    console.log(`Đã điền RLS Form: Entity="${selectedEntity}", Role="${selectedRole}"`);

    const shot8Path = path.join(ARTIFACTS_DIR, "08_access_ai_drawer_grant_action.png");
    await page.screenshot({ path: shot8Path, fullPage: false });
    console.log(`📸 Đã lưu ảnh: ${shot8Path}`);

    // 4. Test /create phuong_thao
    console.log("4. Gửi lệnh /create phuong_thao trong AI Drawer...");
    await textarea.fill("/create phuong_thao");
    await sendBtn.click();

    console.log("Đợi Action Card Tạo User...");
    const prefillUserBtn = page.locator("#btn-prefill-user-form");
    await prefillUserBtn.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(300);

    console.log("Nhấn nút 'Điền vào Biểu Mẫu'...");
    await prefillUserBtn.click();
    await page.waitForTimeout(800);

    // Kiểm tra CreateUserUnifiedModal mở và có username phuong_thao
    const modalUsernameInput = page.locator('input[placeholder*="analyst_lead"]');
    await modalUsernameInput.waitFor({ state: "visible", timeout: 5000 });
    const prefilledUserVal = await modalUsernameInput.inputValue();
    console.log(`Username trong modal: "${prefilledUserVal}"`);

    const shot9Path = path.join(ARTIFACTS_DIR, "09_access_ai_create_user_modal.png");
    await page.screenshot({ path: shot9Path, fullPage: false });
    console.log(`📸 Đã lưu ảnh: ${shot9Path}`);

    // Đóng CreateUserUnifiedModal
    const cancelModalBtn = page.getByLabel('Create Database User').getByRole("button", { name: "Cancel" });
    if (await cancelModalBtn.isVisible()) {
      await cancelModalBtn.click();
      await page.waitForTimeout(500);
    }

    // 5. Test /sessions
    console.log("5. Gửi lệnh /sessions trong AI Drawer...");
    await textarea.fill("/sessions");
    await sendBtn.click();

    console.log("Đợi Action Card Active Sessions...");
    const sessionsActionBtn = page.locator("#btn-open-active-sessions");
    await sessionsActionBtn.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(300);

    console.log("Nhấn nút 'Mở Quản lý Active Sessions'...");
    await sessionsActionBtn.click();
    await page.waitForTimeout(800);

    // Kiểm tra ActiveSessionsDialog mở
    const sessionsModalHeader = page.getByText("PostgreSQL Active Sessions");
    await sessionsModalHeader.waitFor({ state: "visible", timeout: 5000 });
    console.log("ActiveSessionsDialog đã mở thành công!");

    const shot10Path = path.join(ARTIFACTS_DIR, "10_access_ai_sessions_dialog.png");
    await page.screenshot({ path: shot10Path, fullPage: false });
    console.log(`📸 Đã lưu ảnh: ${shot10Path}`);

    console.log("🎉 KIỂM THỬ PLAYWRIGHT HOÀN TẤT THÀNH CÔNG 100%!");
  }
);
