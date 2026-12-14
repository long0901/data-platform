import { chromium } from "playwright";
import path from "path";

const ARTIFACTS_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/dca12833-7301-419c-b6d8-bcc55852d371";

(async () => {
  let browser;
  try {
    console.log("=== BẮT ĐẦU E2E LIVE TEST TAB MODEL YAML ===");
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

    // 1. Mở trang /dbt với model stg_orders và tab yaml
    console.log("1. Đang mở http://127.0.0.1:3010/dbt?model=stg_orders&tab=yaml ...");
    await page.goto("http://127.0.0.1:3010/dbt?model=stg_orders&tab=yaml", {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });

    await page.waitForSelector("text=Declarative YAML Spec", { timeout: 10000 });
    await page.waitForSelector("text=transformation/staging/stg_orders.yaml", { timeout: 10000 });
    console.log("-> Đã load Declarative YAML Spec cho stg_orders!");

    // Chờ Monaco load xong
    await page.waitForTimeout(2500);

    // Lấy nội dung ban đầu
    const originalContent = await page.evaluate(() => {
      const models = window.monaco?.editor?.getModels?.() || [];
      return models.length > 0 ? models[models.length - 1].getValue() : null;
    });

    if (!originalContent) {
      throw new Error("Không lấy được nội dung YAML từ Monaco Editor!");
    }
    console.log("-> Đã đọc nội dung YAML ban đầu, độ dài:", originalContent.length, "ký tự");

    // 2. Chỉnh sửa nội dung: thêm comment kiểm thử
    console.log("2. Đang sửa nội dung YAML (thêm comment xác thực)...");
    const testTag = "\n# E2E_LIVE_TEST_VERIFIED\n";
    await page.evaluate((tag) => {
      const models = window.monaco?.editor?.getModels?.() || [];
      if (models.length > 0) {
        const model = models[models.length - 1];
        model.setValue(model.getValue() + tag);
      }
    }, testTag);

    await page.waitForTimeout(1000);

    // Kiểm tra badge Unsaved changes
    const unsavedBadge = page.locator("text=Unsaved changes");
    await unsavedBadge.waitFor({ state: "visible", timeout: 5000 });
    console.log("-> Badge 'Unsaved changes' xuất hiện chính xác!");

    // 3. Bấm nút Save Changes
    console.log("3. Đang bấm nút 'Save Changes (Ctrl+S)'...");
    const saveBtn = page.locator("button:has-text('Save Changes')");
    await saveBtn.click();

    // 4. Chờ Toast thông báo thành công
    console.log("4. Đang chờ Toast thông báo lưu thành công...");
    const toastSuccess = page.locator("text=YAML saved successfully");
    await toastSuccess.waitFor({ state: "visible", timeout: 15000 });
    console.log("-> Đã bắt được Toast thông báo thành công!");

    // Chụp screenshot bằng chứng Toast thành công
    const toastScreenshotPath = path.join(ARTIFACTS_DIR, "37_dbt_yaml_saved_toast.png");
    await page.screenshot({ path: toastScreenshotPath, fullPage: false });
    console.log(`-> Đã lưu ảnh bằng chứng Toast vào: ${toastScreenshotPath}`);

    // 5. Kiểm tra API backend xác nhận comment đã được ghi vào bundle thật
    console.log("5. Đang kiểm tra API backend xem comment đã được ghi vào bundle thật hay chưa...");
    const checkRes = await page.evaluate(async () => {
      const res = await fetch("/api/workspace/file?path=transformation/staging/stg_orders.yaml");
      return res.json();
    });

    const isPersisted = checkRes?.content?.includes("# E2E_LIVE_TEST_VERIFIED");
    console.log("-> Kết quả kiểm tra Backend Bundle: đã ghi nhận comment thật sự?", isPersisted);
    if (!isPersisted) {
      throw new Error("LỖI: Nội dung sửa đổi chưa được áp dụng vào Backend bundle!");
    }

    // 6. Hoàn tác lại (Revert) nội dung gốc để không làm bẩn workspace
    console.log("6. Đang hoàn tác lại nội dung gốc và lưu...");
    await page.evaluate((orig) => {
      const models = window.monaco?.editor?.getModels?.() || [];
      if (models.length > 0) {
        const model = models[models.length - 1];
        model.setValue(orig);
      }
    }, originalContent);

    await page.waitForTimeout(1000);
    await saveBtn.click();
    await toastSuccess.waitFor({ state: "visible", timeout: 15000 });
    console.log("-> Đã hoàn tác nội dung gốc về sạch sẽ!");

    // 7. Kiểm tra chuyển đổi sang model khác: fct_orders
    console.log("7. Đang kiểm tra chuyển đổi sang model 'fct_orders'...");
    // Mở rộng layer DWH nếu cần
    await page.goto("http://127.0.0.1:3010/dbt?model=fct_orders&tab=yaml", {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });

    await page.waitForSelector("text=transformation/dwh/fct_orders.yaml", { timeout: 10000 });
    console.log("-> Đã chuyển model thành công! Badge hiển thị: transformation/dwh/fct_orders.yaml");

    await page.waitForTimeout(2000);

    // Chụp screenshot bằng chứng model fct_orders
    const switchScreenshotPath = path.join(ARTIFACTS_DIR, "38_dbt_yaml_fct_orders_switch.png");
    await page.screenshot({ path: switchScreenshotPath, fullPage: false });
    console.log(`-> Đã lưu ảnh bằng chứng chuyển đổi model vào: ${switchScreenshotPath}`);

    console.log("=== HOÀN TẤT KIỂM THỬ TOÀN DIỆN THÀNH CÔNG 100% ===");
  } catch (err) {
    console.error("LỖI KIỂM THỬ:", err);
    process.exitCode = 1;
  } finally {
    if (browser) {
      await browser.close();
    }
  }
})();
