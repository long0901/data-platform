import { expect, test, type Page, type Request, type Route, type TestInfo } from "@playwright/test";

const baseUrl = process.env.WORKSPACE_E2E_WEB_URL ?? "http://127.0.0.1:3110";
const sourceName = "mysql_orders";
const destTable = "orders_raw";
const policyReason = "Airflow queue is cooling down after a recent ingestion trigger.";

type PolicyFixture = {
  can_run: boolean;
  retry_after_seconds: number;
  reason: string | null;
};

const allowRunPolicy: PolicyFixture = {
  can_run: true,
  retry_after_seconds: 0,
  reason: null,
};

const blockedRunPolicy: PolicyFixture = {
  can_run: false,
  retry_after_seconds: 29,
  reason: policyReason,
};

const sourceFixture = {
  name: sourceName,
  dag_id: "daily_elt",
  source_type: "mysql",
  connection: {
    name: "mysql_core",
    type: "mysql",
    is_multi_entity: false,
  },
  table: "orders",
  dest_table: destTable,
  primary_key: "id",
  incremental_key: "updated_at",
  write_disposition: "merge",
  downstream_models: ["stg_orders", "fact_orders"],
  task_state: "failed",
  task_details: null,
  dag_run: null,
  last_load: {
    load_id: "load_20260909",
    status: 0,
    inserted_at: "2026-09-09T08:30:00Z",
  },
  incremental_cursor: null,
  raw_table: {
    exists: true,
    row_count: 1240,
  },
  spec: {
    source_type: "mysql",
    table: "orders",
    dest_table: destTable,
    primary_key: "id",
    incremental_key: "updated_at",
  },
};

function statusFixture() {
  return {
    sources: [sourceFixture],
    summary: {
      total_sources: 1,
      active_sources: 1,
      total_rows_raw: 1240,
      last_run_at: "2026-09-09T08:30:00Z",
    },
    airflow_connected: true,
    airflow_error: null,
  };
}

function activityFixture(policy: PolicyFixture = allowRunPolicy) {
  return {
    sources: [
      {
        name: sourceName,
        connection: {
          name: "mysql_core",
          display_name: "MySQL Core",
        },
        task_state: "failed",
      },
    ],
    recent_runs: [
      {
        dag_id: "adhoc_ingest",
        dag_run_id: "manual__2026-09-09T08:40:00+00:00",
        source_name: sourceName,
        state: "failed",
        started_at: "2026-09-09T08:40:00Z",
        duration_seconds: 18,
      },
    ],
    source_status_history: {
      [sourceName]: [
        {
          dag_run_id: "manual__2026-09-09T08:40:00+00:00",
          state: "failed",
          started_at: "2026-09-09T08:40:00Z",
          duration_seconds: 18,
        },
      ],
    },
    selected_source_runs: [
      {
        dag_id: "adhoc_ingest",
        dag_run_id: "manual__2026-09-09T08:40:00+00:00",
        source_name: sourceName,
        state: "failed",
        started_at: "2026-09-09T08:40:00Z",
        duration_seconds: 18,
      },
    ],
    execution_policy: policy,
    generated_at: "2026-09-09T08:41:00Z",
  };
}

function sourceDetailFixture() {
  return {
    source: {
      name: sourceName,
      dag_id: "daily_elt",
      source_type: "mysql",
      connection: {
        name: "mysql_core",
        type: "mysql",
        is_multi_entity: false,
      },
      table: "orders",
      dest_table: destTable,
      primary_key: "id",
      incremental_key: "updated_at",
      write_disposition: "merge",
      downstream_models: ["stg_orders", "fact_orders"],
      spec: sourceFixture.spec,
    },
    kpi: {
      task_state: "failed",
      last_run_at: "2026-09-09T08:40:00Z",
      total_rows: 1240,
      last_load_rows: 100,
      cursor: "2026-09-09T08:39:00Z",
      table_size: "256 kB",
    },
    loads: [
      {
        load_id: "load_20260909",
        schema_name: "raw",
        status: 0,
        status_label: "Success",
        inserted_at: "2026-09-09T08:30:00Z",
        rows: 100,
      },
    ],
    runs: [],
    schema: {
      columns: [
        { name: "id", data_type: "integer", is_nullable: "NO", is_system: false },
        { name: "updated_at", data_type: "timestamp", is_nullable: "NO", is_system: false },
        { name: "_dlt_load_id", data_type: "text", is_nullable: "YES", is_system: true },
      ],
      versions: [],
    },
    files: [],
  };
}

function deletePlanFixture() {
  return {
    plan_id: "plan_delete_mysql_orders",
    errors: [],
    warnings: ["Deleting mysql_orders also removes its generated runtime source file."],
    summary: {
      insert: 0,
      update: 0,
      delete: 1,
      no_change: 4,
    },
    details: [
      {
        key: `dlt_source:${sourceName}`,
        kind: "dlt_source",
        name: sourceName,
        action: "delete",
        reason: "Source removed by operator request",
      },
    ],
    file_changes: [
      {
        path: `ingestion/${sourceName}.yaml`,
        action: "DELETE",
        kind: "python_source",
      },
    ],
  };
}

function runLogsFixture() {
  return {
    lines: [
      "Connecting to mysql_core with credentials redacted",
      "Extracting metadata for orders",
      "ERROR: duplicate key value violates unique constraint orders_raw_pkey",
    ],
    next_offset: 3,
    state: "failed",
    task_id: "dlt_ingest",
    tasks: ["dlt_ingest"],
    error_summary: "ERROR: duplicate key value violates unique constraint orders_raw_pkey",
    success_summary: null,
  };
}

function aiResponseFixture() {
  return {
    answer: "The failure is consistent with duplicate primary keys in the staged orders batch; zero raw table data accessed.",
    explanation: {
      confidence: 0.86,
      evidence: [
        {
          reference: "log:error_summary",
          fact: "Duplicate primary key violation was emitted by the ingestion task.",
        },
      ],
      assumptions: ["The run used metadata-only logs supplied by the UI."],
      limitations: ["No sample rows or file paths were provided to the AI gateway."],
    },
    usage: {
      prompt_tokens: 120,
      completion_tokens: 48,
      total_tokens: 168,
    },
  };
}

async function screenshot(page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({ path: testInfo.outputPath(name), fullPage: true });
}

async function fulfillJson(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

async function installDltFixtures(
  page: Page,
  options: {
    policy?: PolicyFixture;
    aiRequests?: unknown[];
    dagRunRequests?: string[];
    deletePlanRequests?: string[];
    applyRequests?: string[];
  } = {},
) {
  const policy = options.policy ?? allowRunPolicy;

  await page.route("**/api/**", async (route, request) => {
    const url = new URL(request.url());
    const path = url.pathname;

    if (/\/api\/dags\/[^/]+\/runs/.test(path)) {
      options.dagRunRequests?.push(request.url());
      await fulfillJson(route, { error: "Per-DAG DAG-run fanout is forbidden in DLT E2E fixtures." }, 500);
      return;
    }

    if (path === "/api/ingestion/status") {
      await fulfillJson(route, statusFixture());
      return;
    }

    if (path === "/api/ingestion/activity") {
      await fulfillJson(route, activityFixture(policy));
      return;
    }

    if (path === `/api/ingestion/sources/${sourceName}/detail`) {
      await fulfillJson(route, sourceDetailFixture());
      return;
    }

    if (path === "/api/workspace/lineage") {
      await fulfillJson(route, {
        origin: "manifest",
        nodes: [
          { id: `source.${sourceName}`, label: sourceName, type: "source" },
          { id: `raw.${destTable}`, label: `raw.${destTable}`, type: "raw" },
          { id: "model.stg_orders", label: "stg_orders", type: "model" },
        ],
        edges: [
          { source: `source.${sourceName}`, target: `raw.${destTable}` },
          { source: `raw.${destTable}`, target: "model.stg_orders" },
        ],
      });
      return;
    }

    if (path === `/api/workspace/sources/${sourceName}` && request.method() === "DELETE") {
      options.deletePlanRequests?.push(request.url());
      await fulfillJson(route, deletePlanFixture());
      return;
    }

    if (path === "/api/apply") {
      options.applyRequests?.push(request.url());
      throw new Error("The delete review E2E must stop before applying a real source deletion.");
    }

    if (path.startsWith("/api/dag-run/adhoc_ingest/") && path.endsWith("/logs")) {
      await fulfillJson(route, runLogsFixture());
      return;
    }

    if (path === "/api/ai/gateway/diagnose") {
      options.aiRequests?.push(await request.postDataJSON());
      await fulfillJson(route, aiResponseFixture());
      return;
    }

    throw new Error(`Unexpected DLT API request: ${request.method()} ${path}`);
  });
}

async function openDltSource(page: Page) {
  await page.goto(`${baseUrl}/dlt?source=${sourceName}&tab=overview`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: sourceName })).toBeVisible();
}

async function openMoreActions(page: Page) {
  await page.getByRole("button", { name: "More source actions" }).hover();
  await page.getByRole("button", { name: "More source actions" }).click();
}

function payloadText(payload: unknown) {
  return JSON.stringify(payload);
}

test.describe("DLT control-plane performance flows", () => {
  test("does not fan out DAG-run requests from DLT", async ({ page }, testInfo) => {
    const dagRequests: string[] = [];
    page.on("request", (request: Request) => {
      if (/\/api\/dags\/[^/]+\/runs/.test(new URL(request.url()).pathname)) {
        dagRequests.push(request.url());
      }
    });
    await installDltFixtures(page, { dagRunRequests: dagRequests });

    await openDltSource(page);
    await expect(page.getByText("Ingestion Contract")).toBeVisible();
    await page.waitForTimeout(16_000);

    expect(dagRequests).toEqual([]);
    await screenshot(page, testInfo, "dlt-aggregate-activity.png");
  });

  test("reviews source deletion changes before applying", async ({ page }, testInfo) => {
    const deletePlanRequests: string[] = [];
    const applyRequests: string[] = [];
    await installDltFixtures(page, { deletePlanRequests, applyRequests });
    await openDltSource(page);

    await openMoreActions(page);
    await page.getByRole("button", { name: "Delete Source" }).click();
    const deleteDialog = page.getByRole("dialog", { name: "Delete Database Source" });
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByRole("button", { name: "Delete Source" }).click();

    const reviewDialog = page.getByRole("dialog", { name: "Review deletion changes" });
    await expect(reviewDialog).toBeVisible();
    await expect(reviewDialog.getByRole("button", { name: "Apply deletion" })).toBeVisible();
    await expect(reviewDialog.getByRole("row").filter({ hasText: sourceName })).toContainText("delete");
    expect(deletePlanRequests).toHaveLength(1);
    expect(applyRequests).toHaveLength(0);
    await screenshot(page, testInfo, "dlt-delete-plan-review.png");
  });

  test("disables Live Run with the authoritative server 429 policy reason", async ({ page }, testInfo) => {
    await installDltFixtures(page, { policy: blockedRunPolicy });
    await openDltSource(page);

    const liveRun = page.getByRole("button", { name: /Live Run/ });
    await expect(liveRun).toBeDisabled();
    await expect(liveRun).toContainText("Live Run (29s)");
    await expect(liveRun).toHaveAttribute("title", new RegExp(policyReason));
    await screenshot(page, testInfo, "dlt-run-policy.png");
  });

  test("diagnoses failed runs without sending sample rows or file paths", async ({ page }, testInfo) => {
    const aiRequests: unknown[] = [];
    await installDltFixtures(page, { aiRequests });
    await page.goto(
      `${baseUrl}/dlt?source=${sourceName}&tab=execution&expand=manual__2026-09-09T08%3A40%3A00%2B00%3A00`,
      { waitUntil: "domcontentloaded" },
    );

    await expect(page.getByRole("heading", { name: sourceName })).toBeVisible();
    await expect(
      page.getByText("ERROR: duplicate key value violates unique constraint orders_raw_pkey").first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "Diagnose failure" }).click();

    await expect(page.getByText("zero raw table data accessed")).toBeVisible();
    await expect(page.getByText("Evidence")).toBeVisible();
    await expect(page.getByText("Metadata-Only · Credentials Redacted")).toBeVisible();
    expect(aiRequests).toHaveLength(1);
    expect(payloadText(aiRequests[0])).not.toContain("sample_rows");
    expect(payloadText(aiRequests[0])).not.toContain("file_path");
    expect(aiRequests[0]).toMatchObject({
      domain: "ingestion",
      entity_id: "adhoc_ingest:manual__2026-09-09T08:40:00+00:00",
    });
    await screenshot(page, testInfo, "dlt-ai-diagnosis.png");
  });
});
