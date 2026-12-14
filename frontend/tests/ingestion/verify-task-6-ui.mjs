import {
  safeGoto,
  withGuardedPage,
} from "../../scripts/playwright-guardrail.mjs";

const baseUrl = process.env.UI_BASE_URL || "http://127.0.0.1:3099";
const screenshotPath =
  process.env.UI_SCREENSHOT_PATH || "/tmp/task-6-metadata-profiler.png";

async function humanClick(page, locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Target is not visible for user interaction");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
    steps: 12,
  });
  await page.waitForTimeout(120);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.up();
}

await withGuardedPage(
  {
    actionTimeout: 5000,
    navigationTimeout: 10000,
    viewport: { width: 1440, height: 960 },
    artifactDir: "/tmp",
  },
  async ({ page }) => {
    let profilePayload = null;
    page.on("request", (request) => {
      if (request.url().includes("/api/ai/gateway/profile-stats")) {
        profilePayload = request.postDataJSON();
      }
    });

    await safeGoto(page, `${baseUrl}/dlt/files`);
    await page.waitForSelector("text=File Ingestion Studio");

    const fileButton = page
      .locator("button")
      .filter({ hasText: "stream_test.csv" })
      .first();
    await humanClick(page, fileButton);
    await page.waitForSelector("text=Metadata Profiler");

    const profileButton = page.getByRole("button", {
      name: "Quét Metadata Cột",
    });
    await humanClick(page, profileButton);
    const applyButton = page.getByRole("button", { name: "Áp dụng cấu hình" });
    await applyButton.waitFor();

    if (!profilePayload) throw new Error("Profile request was not observed");
    const serializedPayload = JSON.stringify(profilePayload);
    if (serializedPayload.includes("sample_rows") || serializedPayload.includes("file_path")) {
      throw new Error("Profile request leaked raw rows or a file path");
    }
    if (
      !profilePayload.column_stats?.every(
        (column) =>
          Object.hasOwn(column, "non_null_count") &&
          Object.hasOwn(column, "distinct_count") &&
          Object.hasOwn(column, "uniqueness_ratio") &&
          Object.hasOwn(column, "is_candidate_key") &&
          Object.hasOwn(column, "is_datetime")
      )
    ) {
      throw new Error("Profile request omitted locally derived aggregate statistics");
    }

    await applyButton.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.screenshot({ path: screenshotPath, fullPage: false });
    console.log(`Task 6 UI verified; screenshot: ${screenshotPath}`);
  }
);
