/**
 * Playwright Guardrail Utility for Archetype DP
 * 
 * Provides fail-fast execution, auto-closing browser lifecycle,
 * and resilient selectors to prevent hangs and zombie processes.
 */

import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const KNOWN_CHROME_PATHS = [
  process.env.CHROME_PATH,
  "/home/cthuy/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome",
  "/home/cthuy/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome",
  "/home/cthuy/.cache/ms-playwright/chromium-1194/chrome-linux64/chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium-browser",
  "/usr/bin/chromium",
].filter(Boolean);

export function getChromiumExecutablePath() {
  for (const p of KNOWN_CHROME_PATHS) {
    if (fs.existsSync(p)) {
      return p;
    }
  }
  return undefined;
}

/**
 * Executes a Playwright test scenario with strict timeouts, fail-fast protection,
 * and deterministic browser process disposal.
 * 
 * @param {Object} options
 * @param {number} [options.actionTimeout=5000] - Default action timeout in ms (default: 5s, prevents 30s hangs)
 * @param {number} [options.navigationTimeout=10000] - Navigation timeout in ms (default: 10s)
 * @param {Object} [options.viewport={ width: 1440, height: 900 }]
 * @param {string} [options.artifactDir] - Optional directory to save error screenshots
 * @param {Function} testFn - async ({ browser, context, page }) => Promise<void>
 */
export async function withGuardedPage(options = {}, testFn) {
  if (typeof options === "function") {
    testFn = options;
    options = {};
  }

  const {
    actionTimeout = 5000,
    navigationTimeout = 10000,
    viewport = { width: 1440, height: 900 },
    artifactDir = null,
    headless = true,
  } = options;

  const executablePath = getChromiumExecutablePath();
  const launchOptions = {
    headless,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
    ],
  };

  if (executablePath) {
    launchOptions.executablePath = executablePath;
  }

  let browser = null;
  let isCleanedUp = false;

  const cleanup = async (reason = "normal") => {
    if (isCleanedUp) return;
    isCleanedUp = true;
    if (browser) {
      try {
        await browser.close();
      } catch (err) {
        // Ignore close error on exit
      }
    }
  };

  // Register signal listeners to kill browser even on SIGINT/SIGTERM
  const handleSignal = async (sig) => {
    console.warn(`\n⚠️  Received ${sig}. Performing emergency browser cleanup...`);
    await cleanup(sig);
    process.exit(130);
  };

  process.once("SIGINT", handleSignal);
  process.once("SIGTERM", handleSignal);

  try {
    browser = await chromium.launch(launchOptions);
    const context = await browser.newContext({ viewport });

    // Guardrail: Set strict action & navigation timeouts so misconfigured selectors fail fast in 5s!
    context.setDefaultTimeout(actionTimeout);
    context.setDefaultNavigationTimeout(navigationTimeout);

    const page = await context.newPage();
    page.setDefaultTimeout(actionTimeout);
    page.setDefaultNavigationTimeout(navigationTimeout);

    await testFn({ browser, context, page });
    console.log("✅ Playwright guarded execution finished successfully.");
    await cleanup();
    process.exit(0);
  } catch (error) {
    console.error(`\n❌ [Playwright Guardrail Error]: ${error.message}`);
    if (artifactDir && fs.existsSync(artifactDir)) {
      try {
        const errorPath = path.join(artifactDir, "error_guardrail_failure.png");
        const pages = browser ? browser.contexts()[0]?.pages() : [];
        if (pages && pages[0]) {
          await pages[0].screenshot({ path: errorPath, fullPage: false });
          console.error(`📸 Error screenshot saved to: ${errorPath}`);
        }
      } catch (e) {
        // Ignore screenshot error
      }
    }
    await cleanup("error");
    process.exit(1);
  }
}

/**
 * Resilient navigation: defaults to 'domcontentloaded' to avoid hangs on WebSocket/SSE.
 */
export async function safeGoto(page, url, options = {}) {
  const finalOptions = {
    waitUntil: "domcontentloaded",
    timeout: 10000,
    ...options,
  };
  console.log(`🌐 Navigating to ${url} (waitUntil: ${finalOptions.waitUntil})...`);
  return await page.goto(url, finalOptions);
}

/**
 * Resilient selector that catches either <input> or <textarea> with placeholder or title.
 */
export function resolveInput(page, placeholderSubstring) {
  const selector = `:is(input, textarea)[placeholder*="${placeholderSubstring}" i], :is(input, textarea)[aria-label*="${placeholderSubstring}" i]`;
  return page.locator(selector);
}
