import path from 'path';
import { withGuardedPage, safeGoto } from './playwright-guardrail.mjs';

const ARTIFACTS_DIR = '/home/cthuy/.gemini/antigravity-ide/brain/dca12833-7301-419c-b6d8-bcc55852d371';

async function humanClick(locator, delay = 200) {
  await locator.hover();
  await new Promise((r) => setTimeout(r, delay));
  await locator.click();
}

async function humanType(locator, text, delayMs = 40) {
  await locator.focus();
  for (const char of text) {
    await locator.pressSequentially(char, { delay: delayMs });
  }
}

withGuardedPage(
  {
    actionTimeout: 10000,
    navigationTimeout: 15000,
    artifactDir: ARTIFACTS_DIR,
  },
  async ({ page }) => {
    console.log('=== WORKSPACE STUDIO REFACTOR REAL-USER VERIFICATION ===');

    // 1. Overview & Navigator
    console.log('Navigating to Workspace Studio...');
    await safeGoto(page, 'http://127.0.0.1:3010/workspace?tab=overview');
    await page.waitForSelector('nav[aria-label="Bundle files"]', { timeout: 10000 });
    await page.waitForTimeout(1000);

    const shot1Path = path.join(ARTIFACTS_DIR, '01_workspace_studio_overview.png');
    await page.screenshot({ path: shot1Path, fullPage: false });
    console.log(`Saved screenshot 1: ${shot1Path}`);

    // 2. Open a file in the tree
    console.log('Finding and opening a file in the tree...');
    // Click Transformation group to expand
    const transformGroupBtn = page.locator('button:has-text("Transformation")').first();
    if (await transformGroupBtn.count() > 0) {
      await humanClick(transformGroupBtn);
      await page.waitForTimeout(500);
    }

    const fileButton = page.locator('button[id^="workspace-file-"]').first();
    if (await fileButton.count() > 0) {
      await humanClick(fileButton);
      await page.waitForSelector('.monaco-editor', { timeout: 10000 });
      await page.waitForTimeout(1000);

      const shot2Path = path.join(ARTIFACTS_DIR, '02_workspace_file_editor.png');
      await page.screenshot({ path: shot2Path, fullPage: false });
      console.log(`Saved screenshot 2: ${shot2Path}`);
    }

    // 3. Switch to History & rollback Tab
    console.log('Switching to History & Rollback tab...');
    const historyTabBtn = page.locator('button:has-text("History & rollback")');
    await humanClick(historyTabBtn);
    await page.waitForSelector('table', { timeout: 8000 });
    await page.waitForTimeout(800);

    // Search inside history
    const historySearch = page.locator('input[placeholder*="Search apply ID"]');
    if (await historySearch.count() > 0) {
      console.log('Typing in history search...');
      await humanType(historySearch, 'apply', 50);
      await page.waitForTimeout(500);
    }

    const shot3Path = path.join(ARTIFACTS_DIR, '03_workspace_history_tab.png');
    await page.screenshot({ path: shot3Path, fullPage: false });
    console.log(`Saved screenshot 3: ${shot3Path}`);

    // 4. Test Unsaved Changes Guardrail
    console.log('Testing Unsaved Changes Guardrail Dialog...');
    const editorTabBtn = page.locator('button:has-text("Editor:")').first();
    if (await editorTabBtn.count() > 0) {
      await humanClick(editorTabBtn);
      await page.waitForTimeout(800);

      // Trigger dirty state in Monaco Editor using model setValue
      await page.evaluate(() => {
        const models = window.monaco?.editor?.getModels();
        if (models && models.length > 0) {
          models[0].setValue(models[0].getValue() + '\n# Dirty state test comment');
        }
      });
      await page.waitForTimeout(500);

      // Try navigating to History tab to trigger unsaved dialog
      await humanClick(historyTabBtn);
      const guardrailDialog = page.locator('#workspace-unsaved-dialog');
      await guardrailDialog.waitFor({ state: 'visible', timeout: 5000 });
      console.log('Unsaved Changes Guardrail activated successfully!');

      const shot4Path = path.join(ARTIFACTS_DIR, '04_workspace_unsaved_dialog.png');
      await page.screenshot({ path: shot4Path, fullPage: false });
      console.log(`Saved screenshot 4: ${shot4Path}`);

      // Click Discard & Switch
      const discardBtn = page.locator('#btn-unsaved-discard');
      if (await discardBtn.count() > 0) {
        await humanClick(discardBtn);
        await page.waitForTimeout(500);
      }
    }

    console.log('=== WORKSPACE VERIFICATION COMPLETED SUCCESSFULLY ===');
  }
);
