# Page-Driven Architecture Documentation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Triển khai toàn bộ hệ thống tài liệu kiến trúc trực quan theo từng trang (Page-Driven Architecture Documentation) cho dự án `architype`, bao gồm 11 sơ đồ tương tác phủ kín 5 loại diagram (Architecture, Workflow, Sequence, Data Flow, Lifecycle) biên dịch qua Archify.

**Architecture:** Sử dụng Node.js CLI của Archify (`.agents/skills/archify/bin/archify.mjs deliver`) để compile các typed JSON IR sang standalone interactive HTML files được sắp xếp theo cấu trúc thư mục đại diện cho các trang của Web UI (`docs/architecture/00-overview/` đến `06-serving-and-ai/`).

**Tech Stack:** Archify 2.16 (Node.js engine), Typed JSON IR Schemas, Bash, NPM.

## Global Constraints

- Mọi sơ đồ phải tuân thủ nghiêm ngặt schema tương ứng của Archify (`architecture`, `workflow`, `sequence`, `dataflow`, `lifecycle`).
- Biên dịch với flag `--quality showcase` đảm bảo không có layout collision, label truncation hay overlapping edges.
- Mọi file `.html` phải là standalone không phụ thuộc server bên ngoài.
- Commit local sau mỗi task hoàn thành, không push.

---

### Task 1: Package.json Scripts & Validation Harness

**Files:**
- Modify: `package.json`
- Create: `scripts/build_docs.mjs`

**Interfaces:**
- Consumes: `.agents/skills/archify/bin/archify.mjs`
- Produces: `npm run docs:build` script to batch compile all diagrams in `docs/architecture`

- [ ] **Step 1: Create build script `scripts/build_docs.mjs`**
- [ ] **Step 2: Update `package.json` with `docs:build` and `docs:doctor` commands**
- [ ] **Step 3: Test running `npm run docs:doctor`**
- [ ] **Step 4: Commit task changes**

---

### Task 2: 00-overview Architecture Diagram

**Files:**
- Create: `docs/architecture/00-overview/system-hla.architecture.json`
- Create: `docs/architecture/00-overview/system-hla.architecture.html`

**Content:**
- Hệ thống Docker: Frontend (3010), FastAPI Platform API (8010), Airflow 3 Task SDK / Scheduler (8080), Metabase (3000), PostgreSQL 18. Mạng `dwh-net` và volume mounts (`workspace/`, `mock_sources/`).

- [ ] **Step 1: Write `docs/architecture/00-overview/system-hla.architecture.json`**
- [ ] **Step 2: Run `node .agents/skills/archify/bin/archify.mjs deliver architecture docs/architecture/00-overview/system-hla.architecture.json docs/architecture/00-overview/system-hla.architecture.html --quality showcase`**
- [ ] **Step 3: Verify `.html` file is generated and contains valid interactive SVG canvas**
- [ ] **Step 4: Commit task changes**

---

### Task 3: 01-workspace Sequence & Lifecycle Diagrams

**Files:**
- Create: `docs/architecture/01-workspace/plan-apply-flow.sequence.json`
- Create: `docs/architecture/01-workspace/plan-apply-flow.sequence.html`
- Create: `docs/architecture/01-workspace/bundle-version.lifecycle.json`
- Create: `docs/architecture/01-workspace/bundle-version.lifecycle.html`

**Content:**
- `plan-apply-flow.sequence`: Web UI $\to$ Platform API $\to$ Zipper Diff $\to$ Plan artifact $\to$ Apply symlink `current` $\to$ Rollback.
- `bundle-version.lifecycle`: Draft $\to$ Planned $\to$ Active Version $\to$ History (20 bản) $\to$ GC Purged.

- [ ] **Step 1: Write `plan-apply-flow.sequence.json` and `bundle-version.lifecycle.json`**
- [ ] **Step 2: Deliver both diagrams with Archify showcase quality**
- [ ] **Step 3: Verify compilation output**
- [ ] **Step 4: Commit task changes**

---

### Task 4: 02-ingestion Data Flow & Sequence Diagrams

**Files:**
- Create: `docs/architecture/02-ingestion/dlt-ingest-lineage.dataflow.json`
- Create: `docs/architecture/02-ingestion/dlt-ingest-lineage.dataflow.html`
- Create: `docs/architecture/02-ingestion/smoke-test-run.sequence.json`
- Create: `docs/architecture/02-ingestion/smoke-test-run.sequence.html`

**Content:**
- `dlt-ingest-lineage.dataflow`: Production Ingest (`raw` schema, composite PK, incremental cursor) vs Smoke Test Isolation (`raw_smoke`, isolated `pipelines_dir`).
- `smoke-test-run.sequence`: UI Test Run button $\to$ API $\to$ Airflow `adhoc_ingest` DAG $\to$ dlt runner $\to$ `raw_smoke` query $\to$ cleanup $\to$ UI preview.

- [ ] **Step 1: Write `dlt-ingest-lineage.dataflow.json` and `smoke-test-run.sequence.json`**
- [ ] **Step 2: Deliver both diagrams with Archify showcase quality**
- [ ] **Step 3: Verify compilation output**
- [ ] **Step 4: Commit task changes**

---

### Task 5: 03-transformation Data Flow & Sequence Diagrams

**Files:**
- Create: `docs/architecture/03-transformation/dbt-4layers-lineage.dataflow.json`
- Create: `docs/architecture/03-transformation/dbt-4layers-lineage.dataflow.html`
- Create: `docs/architecture/03-transformation/safe-model-preview.sequence.json`
- Create: `docs/architecture/03-transformation/safe-model-preview.sequence.html`

**Content:**
- `dbt-4layers-lineage.dataflow`: 4 layer `raw` $\to$ `staging` $\to$ `dwh` $\to$ `mart`, index declarations (`btree`, `brin`), `manifest.json` lineage.
- `safe-model-preview.sequence`: UI Preview Model $\to$ API $\to$ `dbt show --limit 5` (an toàn, không làm rỗng dữ liệu prod) $\to$ Table preview.

- [ ] **Step 1: Write `dbt-4layers-lineage.dataflow.json` and `safe-model-preview.sequence.json`**
- [ ] **Step 2: Deliver both diagrams with Archify showcase quality**
- [ ] **Step 3: Verify compilation output**
- [ ] **Step 4: Commit task changes**

---

### Task 6: 04-orchestration Lifecycle & Workflow Diagrams

**Files:**
- Create: `docs/architecture/04-orchestration/dag-task-state.lifecycle.json`
- Create: `docs/architecture/04-orchestration/dag-task-state.lifecycle.html`
- Create: `docs/architecture/04-orchestration/batch-pipeline-run.workflow.json`
- Create: `docs/architecture/04-orchestration/batch-pipeline-run.workflow.html`

**Content:**
- `dag-task-state.lifecycle`: Airflow 3 Task states: None $\to$ Scheduled $\to$ Queued $\to$ Running $\to$ Retry / Upstream_Failed $\to$ Success / Failed.
- `batch-pipeline-run.workflow`: `[dlt_sources] >> dbt_build >> refresh_notify (all_done)`.

- [ ] **Step 1: Write `dag-task-state.lifecycle.json` and `batch-pipeline-run.workflow.json`**
- [ ] **Step 2: Deliver both diagrams with Archify showcase quality**
- [ ] **Step 3: Verify compilation output**
- [ ] **Step 4: Commit task changes**

---

### Task 7: 05-data-management Architecture Diagram

**Files:**
- Create: `docs/architecture/05-data-management/postgres-security.architecture.json`
- Create: `docs/architecture/05-data-management/postgres-security.architecture.html`

**Content:**
- 1 Postgres instance, 2 DBs (`dwh` và `airflow`), 5 Schemas (`raw`, `staging`, `dwh`, `mart`, `raw_smoke`), 4 Roles (`airflow_user`, `dlt_user`, `dbt_user`, `bi_user`).

- [ ] **Step 1: Write `postgres-security.architecture.json`**
- [ ] **Step 2: Deliver diagram with Archify showcase quality**
- [ ] **Step 3: Verify compilation output**
- [ ] **Step 4: Commit task changes**

---

### Task 8: 06-serving-and-ai Data Flow & Sequence Diagrams

**Files:**
- Create: `docs/architecture/06-serving-and-ai/bi-mart-serving.dataflow.json`
- Create: `docs/architecture/06-serving-and-ai/bi-mart-serving.dataflow.html`
- Create: `docs/architecture/06-serving-and-ai/assistant-rag-flow.sequence.json`
- Create: `docs/architecture/06-serving-and-ai/assistant-rag-flow.sequence.html`

**Content:**
- `bi-mart-serving.dataflow`: Mart schema $\to$ Metabase Dashboards (`bi_user` read-only).
- `assistant-rag-flow.sequence`: User Query $\to$ AI Assistant $\to$ Metadata Catalog & Lineage $\to$ Text-to-SQL $\to$ Response.

- [ ] **Step 1: Write `bi-mart-serving.dataflow.json` and `assistant-rag-flow.sequence.json`**
- [ ] **Step 2: Deliver both diagrams with Archify showcase quality**
- [ ] **Step 3: Verify compilation output**
- [ ] **Step 4: Commit task changes**

---

### Task 9: Portal README Hub & Verification

**Files:**
- Create: `docs/architecture/README.md`
- Test: Full batch build via `npm run docs:build`

- [ ] **Step 1: Write `docs/architecture/README.md` portal with full page-by-page index, descriptions, and file links**
- [ ] **Step 2: Run `npm run docs:build` and verify 100% diagrams pass validation**
- [ ] **Step 3: Commit all final artifacts**
