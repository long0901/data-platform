import path from 'path';
import { withGuardedPage, safeGoto, resolveInput } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/dca12833-7301-419c-b6d8-bcc55852d371';

withGuardedPage(
  {
    actionTimeout: 10000,
    navigationTimeout: 15000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('--- Bắt đầu kiểm thử E2E Playwright CDP: PostgreSQL Studio AI Copilot & Guardrails ---');

    // 1. Mở trang PostgreSQL Studio
    console.log('1. Điều hướng tới http://127.0.0.1:3010/postgres ...');
    await safeGoto(page, 'http://127.0.0.1:3010/postgres');
    await page.waitForSelector('#btn-global-ai-assistant', { timeout: 10000 });
    console.log('Đã tải xong trang PostgreSQL Studio.');

    // 2. Mở Global Assistant Drawer
    console.log('2. Mở Global Assistant Drawer...');
    const assistantBtn = page.locator('#btn-global-ai-assistant');
    await assistantBtn.click();
    await page.waitForTimeout(600);

    const inputArea = resolveInput(page, 'Ask anything');
    await inputArea.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Global Assistant Drawer đã mở.');

    // 3. Gửi lệnh /vacuum raw.crm_customers
    console.log('3. Gửi lệnh "/vacuum raw.crm_customers" qua Assistant Drawer...');
    await inputArea.fill('/vacuum raw.crm_customers');
    await page.locator('#btn-send-query').click();

    // Chờ Action Card SAFE VACUUM MAINTENANCE PLAN xuất hiện
    console.log('Chờ Action Card SAFE VACUUM MAINTENANCE PLAN hiển thị...');
    const vacuumBtn = page.locator('#btn-recommend-pg-vacuum');
    await vacuumBtn.waitFor({ state: 'visible', timeout: 8000 });
    console.log('Action Card SAFE VACUUM MAINTENANCE PLAN đã xuất hiện.');

    const shot1Path = path.join(ARTIFACTS_DIR, 'postgres_01_relation_spotlight_action.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1: ${shot1Path}`);

    // 4. Click "Review VACUUM SQL" để switch sang tab DDL và focus relation
    console.log('Click "Review VACUUM SQL"...');
    await vacuumBtn.click();
    await page.waitForTimeout(1000);

    // Xác nhận đã chuyển sang tab DDL hoặc Overview
    console.log('Kiểm tra tab DDL / Relation focus...');
    const ddlTabIndicator = page.locator('button').filter({ hasText: /DDL/i }).first();
    await ddlTabIndicator.waitFor({ state: 'visible', timeout: 5000 });

    const shot2Path = path.join(ARTIFACTS_DIR, 'postgres_02_ddl_tab_inspected.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2: ${shot2Path}`);

    // 5. Kiểm thử Fail-Fast Guardrail: Bắn action cho Relation không tồn tại `ghost_schema.secret_table`
    console.log('5. Kiểm thử Fail-Fast Entity Guardrail với Relation ảo "ghost_schema.secret_table"...');
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('dp:platform-action:spotlight_pg_relation', {
          detail: { schema: 'ghost_schema', table: 'secret_table', targetTab: 'overview' },
        })
      );
    });
    await page.waitForTimeout(800);

    // Xác nhận Toast lỗi hiển thị
    console.log('Kiểm tra Toast thông báo lỗi...');
    const toastNotice = page.locator('div[role="alert"]').filter({ hasText: 'not found in database' }).first();
    await toastNotice.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Toast lỗi đã kích hoạt thành công: Relation không tồn tại trong database!');

    const shot3Path = path.join(ARTIFACTS_DIR, 'postgres_03_wrong_relation_blocked_safe.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3: ${shot3Path}`);

    console.log('--- Hoàn thành xuất sắc toàn bộ kịch bản kiểm thử E2E Phase 4 PostgreSQL Studio ---');
  }
);
