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
    console.log('--- Bắt đầu kiểm thử E2E Playwright CDP: pgvector Knowledge Studio AI Copilot & Guardrails ---');

    // 1. Mở trang Vectors Studio
    console.log('1. Điều hướng tới http://127.0.0.1:3010/vectors ...');
    await safeGoto(page, 'http://127.0.0.1:3010/vectors');
    await page.waitForSelector('#btn-global-ai-assistant', { timeout: 10000 });
    console.log('Đã tải xong trang Vectors Studio.');

    // 2. Mở Global Assistant Drawer
    console.log('2. Mở Global Assistant Drawer...');
    const assistantBtn = page.locator('#btn-global-ai-assistant');
    await assistantBtn.click();
    await page.waitForTimeout(600);

    const inputArea = resolveInput(page, 'Ask anything');
    await inputArea.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Global Assistant Drawer đã mở.');

    // 3. Gửi lệnh /search ai.schema_metadata_embeddings revenue metrics
    console.log('3. Gửi lệnh "/search ai.schema_metadata_embeddings revenue metrics" qua Assistant Drawer...');
    await inputArea.fill('/search ai.schema_metadata_embeddings revenue metrics');
    await page.locator('#btn-send-query').click();

    // Chờ Action Card SEMANTIC SEARCH QUERY xuất hiện
    console.log('Chờ Action Card SEMANTIC SEARCH QUERY hiển thị...');
    const searchBtn = page.locator('#btn-execute-vector-search');
    await searchBtn.waitFor({ state: 'visible', timeout: 8000 });
    console.log('Action Card SEMANTIC SEARCH QUERY đã xuất hiện.');

    const shot1Path = path.join(ARTIFACTS_DIR, 'vectors_01_profile_spotlight_action.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Đã lưu ảnh 1: ${shot1Path}`);

    // 4. Click "Run Query on Playground" để tự động focus target và chạy semantic search
    console.log('Click "Run Query on Playground"...');
    await searchBtn.click();
    await page.waitForTimeout(1200);

    // Xác nhận Search Playground đã tải
    console.log('Kiểm tra tab Search Playground...');
    const searchTabHeader = page.locator('button').filter({ hasText: /Search Playground/i }).first();
    await searchTabHeader.waitFor({ state: 'visible', timeout: 5000 });

    const shot2Path = path.join(ARTIFACTS_DIR, 'vectors_02_search_playground_results.png');
    await page.screenshot({ path: shot2Path, fullPage: false });
    console.log(`Đã lưu ảnh 2: ${shot2Path}`);

    // 5. Kiểm thử Fail-Fast Guardrail: Bắn action cho Vector target không tồn tại `ghost_vector_collection`
    console.log('5. Kiểm thử Fail-Fast Entity Guardrail với Vector Relation ảo "ghost_vector_collection"...');
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('dp:platform-action:spotlight_vector_target', {
          detail: { target: 'ghost_vector_collection', targetTab: 'search' },
        })
      );
    });
    await page.waitForTimeout(800);

    // Xác nhận Toast lỗi hiển thị
    console.log('Kiểm tra Toast thông báo lỗi...');
    const toastNotice = page.locator('div[role="alert"]').filter({ hasText: 'Vector relation \'ghost_vector_collection\' not found' }).first();
    await toastNotice.waitFor({ state: 'visible', timeout: 5000 });
    console.log('Toast lỗi đã kích hoạt thành công: Vector relation không tồn tại trong catalog!');

    const shot3Path = path.join(ARTIFACTS_DIR, 'vectors_03_wrong_target_blocked_safe.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Đã lưu ảnh 3: ${shot3Path}`);

    console.log('--- Hoàn thành xuất sắc toàn bộ kịch bản kiểm thử E2E Phase 5 pgvector Knowledge Studio ---');
  }
);
