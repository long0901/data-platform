import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { createWorkspaceFixtureZip } from "./workspace.fixture.zip";

const workspaceUrl = `${process.env.WORKSPACE_E2E_WEB_URL ?? "http://127.0.0.1:3110"}/workspace`;

async function screenshot(page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });
}

async function openWorkspaceOverview(page: Page) {
  await page.goto(`${workspaceUrl}?tab=overview`);
  await expect(page.getByRole("heading", { name: "Upload workspace bundle" })).toBeVisible();
  await expect(page).toHaveURL(/\/workspace\?tab=overview$/);
}

async function uploadFixtureAndGeneratePlan(page: Page, testInfo: TestInfo) {
  await page.getByLabel("Upload workspace bundle").setInputFiles({
    name: "workspace-e2e.zip",
    mimeType: "application/zip",
    buffer: await createWorkspaceFixtureZip(),
  });
  await expect(page.getByRole("button", { name: "Review changes" })).toBeEnabled();
  await page.mouse.move(720, 630, { steps: 8 });
  await page.getByRole("button", { name: "Review changes" }).hover();
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(page.getByRole("heading", { name: "Review proposed changes" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Resource changes" })).toBeVisible();
  const sourceDiff = page.getByRole("row").filter({
    has: page.getByRole("cell", { name: "example_files", exact: true }),
  });
  await expect(sourceDiff).toContainText("dlt_source");
  await expect(sourceDiff).toContainText(/INSERT|NO-CHANGE/);
  const modelDiff = page.getByRole("row").filter({
    has: page.getByRole("cell", { name: "stg_example", exact: true }),
  });
  await expect(modelDiff).toContainText("dbt_model");
  await expect(modelDiff).toContainText(/INSERT|NO-CHANGE/);
  await expect(page.getByText("Runtime file changes (1)")).toBeVisible();
  await expect(page.getByText("ADD tests/assert_example_positive.sql (dbt_test)")).toBeVisible();
  await screenshot(page, testInfo, "plan-ready");
}

async function confirmAndApply(page: Page, testInfo: TestInfo) {
  const applyButton = page.getByRole("button", { name: /Apply/ }).filter({ hasText: "Apply" }).last();
  await expect(applyButton).toBeEnabled();
  await applyButton.click();
  const confirmation = page.getByRole("dialog", { name: "Confirm Workspace Apply" });
  await expect(confirmation).toBeVisible();
  await screenshot(page, testInfo, "apply-confirmation");
  await confirmation.getByRole("button", { name: "Confirm & Apply" }).click();
  await expect(page.getByText(/Apply succeeded:/)).toBeVisible();
  await expect(page.getByRole("button", { name: /DATA FILES/i })).toBeVisible();
  await screenshot(page, testInfo, "applied");
}

async function openSystemEditor(page: Page) {
  const systemFile = page.getByRole("button", { name: "system.yaml" });
  if (!(await systemFile.isVisible())) {
    await page.getByRole("button", { name: /Other resources/i }).click();
  }
  await expect(systemFile).toBeVisible();
  await systemFile.click();
  await expect(page).toHaveURL(/\/workspace\?tab=overview&file=system\.yaml$/);
  await expect(page.getByRole("tab", { name: "Editor: system.yaml", selected: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Editor content" })).toBeVisible();
}

async function appendEditorText(page: Page, text: string) {
  await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text, { delay: 45 });
  await expect(page.getByText("UNSAVED")).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test("plans and applies a fixture bundle without touching production ports", async ({ page }, testInfo) => {
  await openWorkspaceOverview(page);
  await expect(page.getByText("Ingestion Sources", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Empty bundle", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply plan" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review changes" })).toBeDisabled();
  await uploadFixtureAndGeneratePlan(page, testInfo);
  await confirmAndApply(page, testInfo);
  await expect(page.getByRole("navigation", { name: "Bundle files" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh bundle files" })).toBeVisible();
  await expect(page.getByRole("button", { name: /VECTOR PROFILES/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /DASHBOARDS/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /SEEDS\s+2/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /DATA FILES\s+1/i })).toBeVisible();

  const activeApplyId = (await page.getByText(/^Active:/).textContent())?.replace("Active: ", "").trim();
  expect(activeApplyId).toBeTruthy();
  await page.getByRole("tab", { name: "History & rollback" }).click();
  await expect(page).toHaveURL(/\/workspace\?tab=history$/);
  const initialHistoryRow = page.getByRole("row").filter({ hasText: activeApplyId! });
  await expect(initialHistoryRow).toContainText("apply");
  await expect(initialHistoryRow).toContainText("ACTIVE");

  await page.getByRole("tab", { name: "Overview & Plan" }).click();
  await openSystemEditor(page);
  await expect(page.locator(".monaco-editor")).toContainText("workspace_e2e");
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.getByRole("button", { name: "Copied!" })).toBeVisible();

  const dataFile = page.getByRole("button", { name: "example.csv" });
  if (!(await dataFile.isVisible())) {
    await page.getByRole("button", { name: /DATA FILES\s+1/i }).click();
  }
  await expect(dataFile).toBeVisible();
  await dataFile.click();
  await expect(page).toHaveURL(/\/workspace\?tab=overview&file=data%2Fexample\.csv$/);
  await expect(page.getByRole("tab", { name: "Editor: example.csv", selected: true })).toBeVisible();
  await expect(page.locator(".monaco-editor")).toContainText("id,region,amount");
  await screenshot(page, testInfo, "applied-files-and-history-verified");
});

test("preserves or discards a dirty editor draft by explicit choice", async ({ page }, testInfo) => {
  await openWorkspaceOverview(page);
  await openSystemEditor(page);
  await appendEditorText(page, "\n# preserved e2e draft");
  await screenshot(page, testInfo, "dirty-draft");

  const historyTab = page.getByRole("tab", { name: "History & rollback" });
  await historyTab.hover();
  await historyTab.click();
  const discardDialog = page.getByRole("dialog", { name: "Discard unsaved editor changes?" });
  await expect(discardDialog).toBeVisible();
  await discardDialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByRole("tab", { name: "Editor: system.yaml", selected: true })).toBeVisible();

  await historyTab.click();
  await expect(discardDialog).toBeVisible();
  await discardDialog.getByRole("button", { name: "Discard changes" }).click();
  await expect(page).toHaveURL(/\/workspace\?tab=history&file=system\.yaml$/);
  await expect(page.getByRole("tab", { name: "History & rollback", selected: true })).toBeVisible();
  await screenshot(page, testInfo, "draft-discarded");
});

test("saves a file through Plan and returns to a clean editor", async ({ page }, testInfo) => {
  await openWorkspaceOverview(page);
  await openSystemEditor(page);
  await appendEditorText(page, "\n# saved through e2e plan");
  await page.getByRole("button", { name: "Save & Plan Apply (Ctrl+S)" }).click();
  await expect(page.getByRole("heading", { name: "Review proposed changes" })).toBeVisible();
  await screenshot(page, testInfo, "file-plan-ready");
  await confirmAndApply(page, testInfo);

  await openSystemEditor(page);
  await expect(page.getByText("UNSAVED")).toHaveCount(0);
  await screenshot(page, testInfo, "clean-editor-after-apply");
});

test("searches history and rolls back the newest apply", async ({ page }, testInfo) => {
  await openWorkspaceOverview(page);
  await page.getByRole("tab", { name: "History & rollback" }).click();
  await expect(page).toHaveURL(/\/workspace\?tab=history$/);
  const activeVersion = page.getByText(/^Active:/);
  const activeApplyId = (await activeVersion.textContent())?.replace("Active: ", "").trim();
  expect(activeApplyId).toBeTruthy();

  const search = page.getByPlaceholder("Search apply ID...");
  await search.click();
  await page.keyboard.type(activeApplyId!, { delay: 45 });
  await expect(page.getByText("ACTIVE", { exact: true })).toBeVisible();
  await screenshot(page, testInfo, "history-search-active-apply");
  await search.fill("");

  const rollback = page.getByRole("button", { name: "Rollback" }).first();
  await expect(rollback).toBeEnabled();
  await rollback.hover();
  await rollback.click();
  const rollbackDialog = page.getByRole("dialog", { name: "Confirm Workspace Rollback" });
  await expect(rollbackDialog).toBeVisible();
  await rollbackDialog.getByRole("button", { name: "Confirm Rollback" }).click();
  await expect(page.getByText(/Rollback succeeded:/)).toBeVisible();
  await expect(page.getByText("rollback", { exact: true })).toBeVisible();
  await expect(activeVersion).not.toHaveText(activeApplyId!);
  await screenshot(page, testInfo, "history-rollback-complete");
});

test("rejects invalid upload and keeps Apply disabled without a valid plan", async ({ page }, testInfo) => {
  await openWorkspaceOverview(page);
  await page.getByLabel("Upload workspace bundle").setInputFiles({
    name: "invalid-workspace.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a zip archive"),
  });
  await page.mouse.move(720, 630, { steps: 8 });
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(page.getByText(/Plan failed|Plan Validation Failed/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Apply/ })).toHaveCount(0);
  await screenshot(page, testInfo, "invalid-upload-rejected");
});
