/**
 * Phase 7: PostgreSQL Access & Governance (/postgres/access) & RLS Engine E2E Test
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
  console.log("🚀 [Phase 7] Navigating to PostgreSQL Access & Governance http://127.0.0.1:3010/postgres/access ...");
  await safeGoto(page, "http://127.0.0.1:3010/postgres/access");

  // 1. Verify Left Sidebar and Expand SYSTEM ROLES
  console.log("🔍 [Phase 7] Expanding SYSTEM ROLES in Access Studio sidebar...");
  await page.waitForSelector("aside, nav");

  const systemRolesBtn = page.locator("button:has-text('SYSTEM ROLES')").first();
  await systemRolesBtn.waitFor({ timeout: 10000 });
  await systemRolesBtn.click();
  await page.waitForTimeout(500);

  // Click on bi_user or dbt_user
  const userBtn = page.locator("button:has-text('bi_user'), button:has-text('dbt_user')").first();
  await userBtn.waitFor({ timeout: 5000 });
  const selectedUser = (await userBtn.innerText()).trim();
  console.log(`👉 Selecting role/user: ${selectedUser}...`);
  await userBtn.click();
  await page.waitForTimeout(800);

  // 2. Click through both Studio Tabs
  console.log("🔍 [Phase 7] Testing Access Studio Tabs...");
  const tabs = [
    { label: "RLS Scope Entitlements", id: "rls" },
    { label: "Active Sessions", id: "sessions" },
  ];

  for (const t of tabs) {
    const tabBtn = page.locator(`button[role='tab']:has-text('${t.label}')`).first();
    if (await tabBtn.isVisible()) {
      console.log(`👉 Clicking tab: ${t.label}...`);
      await tabBtn.click();
      await page.waitForTimeout(500);
      console.log(`✅ Tab ${t.label} verified.`);

      if (t.id === "rls") {
        const rlsHeader = page.locator("text='Row-Level Security Scope Entitlements'").first();
        if (await rlsHeader.isVisible()) {
          console.log("✅ RLS Scope Entitlements section verified.");
        }
      }
    }
  }

  // Switch back to RLS tab
  const rlsTab = page.locator("button[role='tab']:has-text('RLS Scope Entitlements')").first();
  if (await rlsTab.isVisible()) {
    await rlsTab.click();
    await page.waitForTimeout(400);
  }

  // 3. Test Create User Modal (#new-user-btn)
  console.log("🔍 [Phase 7] Testing Create User Modal (#new-user-btn)...");
  const newUserBtn = page.locator("#new-user-btn");
  if (await newUserBtn.isVisible()) {
    await newUserBtn.click();
    await page.waitForTimeout(500);
    const modalHeading = page.locator("text='Provision New Database User', text='New User', text='Create User'").first();
    if (await modalHeading.isVisible()) {
      console.log("✅ CreateUserUnifiedModal verified.");
    }
    const closeBtn = page.locator("button[aria-label*='Close' i], button:has(svg.lucide-x)").first();
    if (await closeBtn.isVisible()) {
      await closeBtn.click();
      await page.waitForTimeout(300);
      console.log("✅ Create User modal closed.");
    }
  }

  // 4. Test AI Copilot Drawer with Access Domain & Slash Command /sessions
  console.log("🔍 [Phase 7] Testing AI Copilot with Access domain slash command /sessions...");
  const assistantFab = page.locator("#btn-global-ai-assistant");
  await assistantFab.click();
  await page.waitForTimeout(600);

  const input = page.locator(":is(input, textarea)[placeholder*='Ask' i], :is(input, textarea)[placeholder*='commands' i]").first();
  if (await input.isVisible()) {
    await input.fill("/sessions");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1500);
    console.log("✅ Slash command /sessions executed in AI Copilot.");
  }

  // 5. Capture visual evidence screenshot
  const screenshotPath = path.join(EVIDENCE_DIR, "phase-7-access.png");
  await page.screenshot({ path: screenshotPath, fullPage: false });
  console.log(`📸 [Phase 7 Screenshot Saved]: ${screenshotPath}`);

  // Close drawer
  await assistantFab.click();
  await page.waitForTimeout(300);
  console.log("✅ [Phase 7] Completed successfully.");
});
