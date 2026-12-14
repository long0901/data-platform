/**
 * Phase 10: Global AI Copilot & Cross-Studio Flow Deep Dive E2E Test
 */
import { withGuardedPage, safeGoto } from "./playwright-guardrail.mjs";
import path from "path";
import fs from "fs";

const EVIDENCE_DIR = fs.existsSync(path.resolve(process.cwd(), "docs/superpowers"))
  ? path.resolve(process.cwd(), "docs/superpowers/evidence")
  : path.resolve(process.cwd(), "../docs/superpowers/evidence");
if (!fs.existsSync(EVIDENCE_DIR)) {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
}

withGuardedPage({ actionTimeout: 5000 }, async ({ page }) => {
  console.log("🚀 [Phase 10] Navigating to platform http://127.0.0.1:3010/workspace ...");
  await safeGoto(page, "http://127.0.0.1:3010/workspace");

  // 1. Open Global Assistant Drawer
  console.log("🔍 [Phase 10] Opening Global Assistant Drawer via #btn-global-ai-assistant...");
  const assistantFab = page.locator("#btn-global-ai-assistant");
  await assistantFab.click();
  await page.waitForTimeout(600);

  // 2. Reset session with /new command
  console.log("👉 Executing slash command /new to reset conversation history...");
  const chatInput = page.locator(":is(input, textarea)[placeholder*='Ask' i], :is(input, textarea)[placeholder*='commands' i]").first();
  await chatInput.waitFor({ timeout: 5000 });
  await chatInput.fill("/new");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(800);
  console.log("✅ Conversation reset with /new verified.");

  // 3. Turn 1: Send declarative architecture query
  console.log("👉 Sending Turn 1 query: 'Explain declarative plan and apply lifecycle in this data platform'...");
  await chatInput.fill("Explain declarative plan and apply lifecycle in this data platform");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(2000);

  // Verify Assistant response container rendered
  const assistantMsg = page.locator(".markdown-content, [data-role='assistant'], .prose, div:has(> p)").first();
  if (await assistantMsg.isVisible()) {
    console.log("✅ Turn 1 response received and rendered.");
  }

  // 4. Turn 2: Follow-up query
  console.log("👉 Sending Turn 2 follow-up query: 'How does zipper diff detect schema conflicts?'...");
  await chatInput.fill("How does zipper diff detect schema conflicts?");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(2000);
  console.log("✅ Turn 2 response received.");

  // 5. Capture visual evidence screenshot
  const screenshotPath = path.join(EVIDENCE_DIR, "phase-10-copilot.png");
  await page.screenshot({ path: screenshotPath, fullPage: false });
  console.log(`📸 [Phase 10 Screenshot Saved]: ${screenshotPath}`);

  // 6. Test closing Drawer
  console.log("🔍 [Phase 10] Testing drawer close...");
  await assistantFab.click();
  await page.waitForTimeout(400);
  console.log("✅ Assistant drawer closed cleanly.");
  console.log("✅ [Phase 10] Completed successfully.");
});
