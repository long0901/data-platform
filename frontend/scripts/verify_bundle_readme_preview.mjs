import { withGuardedPage } from "./playwright-guardrail.mjs";
import path from "node:path";
import fs from "node:fs";

const evidenceDir = path.resolve("docs/e2e-evidence");
fs.mkdirSync(evidenceDir, { recursive: true });

async function run() {
  await withGuardedPage(
    {
      actionTimeout: 5000,
      navigationTimeout: 10000,
      viewport: { width: 1440, height: 960 },
    },
    async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem("platform_api_token", "admin");
        localStorage.setItem("PLATFORM_API_TOKEN", "admin");
      });

      console.log("Navigating to Workspace Studio...");
      await page.goto("http://127.0.0.1:3010/workspace", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);

      // Expand Other resources
      const otherBtn = page.locator('button[aria-controls="workspace-group-other"]');
      if (await otherBtn.count()) {
        await otherBtn.click();
        await page.waitForTimeout(600);
      }

      // Click on README.md
      const readmeItem = page.locator('#workspace-group-other button, #workspace-group-other a, #workspace-group-other div')
        .filter({ hasText: /^README\.md$/i })
        .first();

      if (await readmeItem.count()) {
        await readmeItem.click();
        await page.waitForTimeout(1500);
      }

      // Click Preview tab
      const previewBtn = page.getByRole("button", { name: /preview/i });
      if (await previewBtn.count()) {
        await previewBtn.click();
        await page.waitForTimeout(1000);
      }

      // Scroll to top of preview (Diagram section) - Step 1 is outside viewport
      const diagramHeading = page.getByRole("heading", { name: /1\. Sơ đồ Luồng Dữ liệu Toàn diện/i });
      if (await diagramHeading.count()) {
        await diagramHeading.scrollIntoViewIfNeeded();
        await page.waitForTimeout(600);
      }
      const diagramShotPath = path.join(evidenceDir, "bundle_readme_preview_diagram.png");
      await page.screenshot({ path: diagramShotPath, fullPage: false });
      console.log(`Saved diagram screenshot to ${diagramShotPath}`);

      // Scroll smoothly into view of "Bước 1: Khám phá Bundle" so IntersectionObserver triggers
      const step1 = page.getByRole("heading", { name: /Bước 1: Khám phá Bundle/i });
      if (await step1.count()) {
        await step1.scrollIntoViewIfNeeded();
        await page.waitForTimeout(1000); // Allow IntersectionObserver and image load
      }

      const shotPath = path.join(evidenceDir, "bundle_readme_preview_step1.png");
      await page.screenshot({ path: shotPath, fullPage: false });
      console.log(`Saved step 1 view to ${shotPath}`);

      // Scroll into view of "Bước 2: Ingestion & Upload File Sales Targets"
      const step2 = page.getByRole("heading", { name: /Bước 2: Ingestion/i });
      if (await step2.count()) {
        await step2.scrollIntoViewIfNeeded();
        await page.waitForTimeout(1500);
      }

      const shotPath2 = path.join(evidenceDir, "bundle_readme_preview_step2.png");
      await page.screenshot({ path: shotPath2, fullPage: false });
      console.log(`Saved step 2 view to ${shotPath2}`);
    }
  );
}

run().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
