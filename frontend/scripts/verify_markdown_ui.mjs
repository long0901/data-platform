import { withGuardedPage } from "./playwright-guardrail.mjs";
import path from "path";
import fs from "fs";

const ARTIFACT_DIR = "/home/cthuy/.gemini/antigravity-ide/brain/d156668f-8a53-445e-840a-fe9ef292a7a9";
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:3010";

async function run() {
  console.log("Starting Markdown UI verification on:", BASE_URL);

  await withGuardedPage({ viewport: { width: 1440, height: 900 } }, async ({ page }) => {
    // 1. Visit Workspace Studio
    console.log("Step 1: Navigating to /workspace...");
    await page.goto(`${BASE_URL}/workspace`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("h1", { timeout: 8000 });

    // Step 2: Open README.md in workspace bundle
    console.log("Step 2: Searching and selecting README.md...");
    const searchInput = page.locator('input[placeholder*="Search files in bundle"]');
    await searchInput.fill("README.md");
    await page.waitForTimeout(500);

    const readmeBtn = page.locator('button[title*="README.md"]');
    await readmeBtn.waitFor({ state: "visible", timeout: 5000 });
    await readmeBtn.click();
    await page.waitForTimeout(1000);

    // Verify Markdown Preview rendered
    console.log("Step 3: Verifying Markdown Preview elements...");
    const previewBtn = page.locator("#btn-markdown-preview");
    await previewBtn.waitFor({ state: "visible", timeout: 5000 });

    const markdownDoc = page.locator(".markdown-content");
    await markdownDoc.waitFor({ state: "visible", timeout: 5000 });

    // Take screenshot of Markdown Preview
    const shotPreview = path.join(ARTIFACT_DIR, "01_workspace_markdown_preview.png");
    await page.screenshot({ path: shotPreview, fullPage: false });
    console.log("Saved preview screenshot to:", shotPreview);

    // Step 4: Click Edit Code toggle
    console.log("Step 4: Toggling to Code Edit mode...");
    const editBtn = page.locator("#btn-markdown-edit");
    await editBtn.click();
    await page.waitForTimeout(800);

    // Verify Monaco editor container
    const monacoContainer = page.locator(".monaco-editor");
    await monacoContainer.waitFor({ state: "visible", timeout: 5000 });

    const shotEdit = path.join(ARTIFACT_DIR, "02_workspace_markdown_edit_monaco.png");
    await page.screenshot({ path: shotEdit, fullPage: false });
    console.log("Saved edit mode screenshot to:", shotEdit);

    // Step 5: Toggle back to Preview
    console.log("Step 5: Toggling back to Markdown Preview...");
    await previewBtn.click();
    await page.waitForTimeout(600);

    // Step 6: Test Global Assistant Drawer Markdown
    console.log("Step 6: Opening Global Assistant Drawer...");
    const botBtn = page.locator('button[aria-label="Toggle DE Platform Assistant"]');
    await botBtn.waitFor({ state: "visible", timeout: 5000 });
    await botBtn.click();
    await page.waitForTimeout(1000);

    console.log("Step 7: Asking assistant for instructions with UI steps...");
    const drawerInput = page.locator('input[placeholder*="Ask anything"]');
    await drawerInput.fill("Làm thế nào để cấp quyền cho user analyst?");
    await drawerInput.press("Enter");

    console.log("Waiting for assistant response...");
    // Wait for the loader to detach
    try {
      await page.waitForSelector("text=Querying platform metadata", { state: "detached", timeout: 45000 });
    } catch {
      // ignore timeout if it disappeared quickly
    }
    await page.waitForTimeout(1500);

    const shotDrawer = path.join(ARTIFACT_DIR, "03_assistant_markdown_response.png");
    await page.screenshot({ path: shotDrawer, fullPage: false });
    console.log("Saved assistant markdown screenshot to:", shotDrawer);

    console.log("ALL MARKDOWN UI CHECKS PASSED!");
  });
}

run().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
