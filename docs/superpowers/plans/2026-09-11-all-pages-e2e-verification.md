# All Pages & Studios E2E Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Triển khai kiểm thử End-to-End toàn diện trên toàn bộ 9 pages/studios và Global AI Copilot của Declarative Data Platform, xác nhận mọi tab, component và prompt AI hoạt động 100% sau khi nâng cấp baseline docker-compose.

**Architecture:** Mỗi phase/page được kiểm thử bằng một kịch bản Playwright chuyên biệt sử dụng helper `withGuardedPage()` từ `frontend/scripts/playwright-guardrail.mjs`. Kịch bản thực hiện click từng tab, kích hoạt các form/modal, tương tác với AI Drawer, chụp ảnh màn hình lưu vào thư mục `docs/superpowers/evidence/` và chạy dưới sự giám sát của `frontend/scripts/run-ui-verify.sh`.

**Tech Stack:** Next.js 16, Playwright Core, FastAPI, Airflow 3, Postgres 18, Docker Compose.

**Spec:** [docs/superpowers/specs/2026-09-11-all-pages-e2e-verification.md](file:///home/cthuy/archetype/architype/docs/superpowers/specs/2026-09-11-all-pages-e2e-verification.md)

## Global Constraints

- Action timeout: tối đa 5000ms (`actionTimeout: 5000`).
- Navigation: dùng `safeGoto()` với `waitUntil: "domcontentloaded"` và `timeout: 10000`.
- Chống treo tiến trình: Bọc trong `withGuardedPage()` và thực thi qua `bash frontend/scripts/run-ui-verify.sh`.
- Real User Simulation: Click bằng `.click()`, gõ text bằng `.fill()` hoặc `.type()`, kiểm tra DOM state trước và sau thao tác.
- Visual Evidence: Mỗi phase chụp ít nhất 1-2 ảnh màn hình full hoặc viewport lưu vào `docs/superpowers/evidence/phase-<N>-<name>.png`.
- Không push git, commit local sau mỗi task.

---

### Task 1: Phase 1 — Home Dashboard (`/`) & Navigation Architecture

**Files:**
- Create: `frontend/scripts/e2e-phase-1-home.mjs`
- Test Output: `docs/superpowers/evidence/phase-1-home.png`

**Interfaces:**
- Consumes: `http://127.0.0.1:3010/`, `SidebarNav.tsx`, `GlobalAssistantDrawer.tsx`
- Produces: `docs/superpowers/evidence/phase-1-home.png`, verified navigation links & AI drawer toggle

- [ ] **Step 1: Viết kịch bản test Playwright cho Phase 1**
  Tạo `frontend/scripts/e2e-phase-1-home.mjs` kiểm tra:
  - Truy cập `http://127.0.0.1:3010/`.
  - Xác nhận tiêu đề "Declarative Data Platform" và badge "Declarative Data Platform v2.0".
  - Kiểm tra nút "Go to Workspace" có `href="/workspace"`.
  - Kiểm tra nút "Explore Sources" có `href="/dlt"`.
  - Kiểm tra sidebar chứa đủ 5 section ("INGESTION", "TRANSFORMATION", "DATA MANAGEMENT", "ORCHESTRATION", "WORKSPACE").
  - Mở Global Assistant Drawer bằng nút toggle trên header, xác nhận drawer hiển thị, sau đó đóng drawer.
  - Chụp ảnh màn hình lưu vào `docs/superpowers/evidence/phase-1-home.png`.

- [ ] **Step 2: Chạy kiểm thử qua Watchdog Runner**
  Chạy lệnh: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-1-home.mjs`
  Kỳ vọng: Exit code 0, không có lỗi timeout.

- [ ] **Step 3: Xác minh kết quả & screenshot**
  Kiểm tra file ảnh `docs/superpowers/evidence/phase-1-home.png` tồn tại và hiển thị đúng giao diện.

- [ ] **Step 4: Commit local**
  `git add frontend/scripts/e2e-phase-1-home.mjs docs/superpowers/evidence/phase-1-home.png`  
  `git commit -m "test(phase-1): verify home dashboard and global navigation"`

---

### Task 2: Phase 2 — Workspace Studio (`/workspace`) & Plan/Apply Engine

**Files:**
- Create: `frontend/scripts/e2e-phase-2-workspace.mjs`
- Test Output: `docs/superpowers/evidence/phase-2-workspace.png`

**Interfaces:**
- Consumes: `http://127.0.0.1:3010/workspace`, `WorkspacePageContent`, `WorkspaceOverview`, `WorkspacePlanReview`, `WorkspaceHistory`
- Produces: `docs/superpowers/evidence/phase-2-workspace.png`, verified 4 tabs, Monaco editor, zipper diff, and AI prompts

- [ ] **Step 1: Viết kịch bản test Playwright cho Phase 2**
  Tạo `frontend/scripts/e2e-phase-2-workspace.mjs` kiểm tra:
  - Truy cập `http://127.0.0.1:3010/workspace`.
  - **Tab Overview**: Click tab Overview, xác nhận các thẻ metrics (Sources, Models, DAGs, Seeds).
  - **Tab Editor**: Click tab Editor, mở rộng nhóm `models`, click chọn một model (ví dụ `mart_executive_daily_kpis.sql`), xác nhận Monaco Editor tải nội dung. Toggle giữa view mode "Code" và "Diff".
  - **Tab Plan**: Click tab Plan, click nút "Generate Plan", đợi spinner hoàn thành, xác nhận Zipper Diff hiển thị, click thử các filter (`ALL`, `SOURCES`, `MODELS`, `DAGS`).
  - **Tab History**: Click tab History, xác nhận bảng các lần Apply trước đó hiển thị.
  - **AI Copilot Drawer**: Mở drawer (domain `workspace`), gửi prompt `"Explain changes in the active declarative zipper diff"`, đợi response payload hiển thị Markdown hoặc Action card.
  - Chụp ảnh màn hình lưu vào `docs/superpowers/evidence/phase-2-workspace.png`.

- [ ] **Step 2: Chạy kiểm thử qua Watchdog Runner**
  Chạy lệnh: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-2-workspace.mjs`
  Kỳ vọng: Exit code 0, không có lỗi timeout.

- [ ] **Step 3: Xác minh kết quả & screenshot**
  Kiểm tra file ảnh `docs/superpowers/evidence/phase-2-workspace.png` tồn tại và rõ nét.

- [ ] **Step 4: Commit local**
  `git add frontend/scripts/e2e-phase-2-workspace.mjs docs/superpowers/evidence/phase-2-workspace.png`  
  `git commit -m "test(phase-2): verify workspace studio tabs and plan diff flow"`

---

### Task 3: Phase 3 — Database Ingestion Studio (`/dlt`) & Isolated Smoke Test

**Files:**
- Create: `frontend/scripts/e2e-phase-3-dlt.mjs`
- Test Output: `docs/superpowers/evidence/phase-3-dlt.png`

**Interfaces:**
- Consumes: `http://127.0.0.1:3010/dlt`, `IngestionStudioInner`, `IngestionTabs`, `SourceRunConfirmModal`
- Produces: `docs/superpowers/evidence/phase-3-dlt.png`, verified 5 tabs, lineage graph, and smoke test modal

- [ ] **Step 1: Viết kịch bản test Playwright cho Phase 3**
  Tạo `frontend/scripts/e2e-phase-3-dlt.mjs` kiểm tra:
  - Truy cập `http://127.0.0.1:3010/dlt`.
  - Chọn một nguồn dữ liệu có sẵn (ví dụ `postgres_orders_source` hoặc `mysql_customers_source`).
  - **Tab Overview**: Xác nhận thông tin kết nối, danh sách bảng (ví dụ `orders`, `order_items`), extraction mode.
  - **Tab Preview**: Click tab Preview, toggle giữa `raw` và `raw_smoke` schema, kiểm tra bảng dữ liệu preview.
  - **Tab YAML**: Click tab YAML, xác nhận nội dung YAML hiển thị.
  - **Tab Execution**: Click tab Execution, kiểm tra lịch sử DAG runs và logs.
  - **Tab Packages**: Click tab Packages, kiểm tra load packages list.
  - **Test Run Modal**: Click nút "Test Run" để mở `SourceRunConfirmModal`, xác nhận cảnh báo smoke test 100 dòng vào `raw_smoke`, sau đó đóng modal.
  - **AI Copilot Drawer**: Gửi prompt `"Fix composite primary key definition in dlt source"`, xác nhận response trả về.
  - Chụp ảnh màn hình lưu vào `docs/superpowers/evidence/phase-3-dlt.png`.

- [ ] **Step 2: Chạy kiểm thử qua Watchdog Runner**
  Chạy lệnh: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-3-dlt.mjs`
  Kỳ vọng: Exit code 0, không có lỗi timeout.

- [ ] **Step 3: Xác minh kết quả & screenshot**
  Kiểm tra file ảnh `docs/superpowers/evidence/phase-3-dlt.png` tồn tại.

- [ ] **Step 4: Commit local**
  `git add frontend/scripts/e2e-phase-3-dlt.mjs docs/superpowers/evidence/phase-3-dlt.png`  
  `git commit -m "test(phase-3): verify dlt database ingestion studio and tabs"`

---

### Task 4: Phase 4 — File Ingestion Studio (`/dlt/files`) & Schema Profiling

**Files:**
- Create: `frontend/scripts/e2e-phase-4-dlt-files.mjs`
- Test Output: `docs/superpowers/evidence/phase-4-dlt-files.png`

**Interfaces:**
- Consumes: `http://127.0.0.1:3010/dlt/files`, `FileIngestionTabs`, `FileDropzone`
- Produces: `docs/superpowers/evidence/phase-4-dlt-files.png`, verified 4 tabs and file landing zone

- [ ] **Step 1: Viết kịch bản test Playwright cho Phase 4**
  Tạo `frontend/scripts/e2e-phase-4-dlt-files.mjs` kiểm tra:
  - Truy cập `http://127.0.0.1:3010/dlt/files`.
  - Xác nhận landing zone header và danh sách file trong landing storage.
  - Chọn 1 file trong danh sách (ví dụ sample file nếu có) hoặc kiểm tra empty state dropzone.
  - **Tab Overview**: Kiểm tra trạng thái file, size, format (`csv`, `parquet`, `jsonl`).
  - **Tab Preview**: Click tab Preview, kiểm tra parser hiển thị các cột dữ liệu.
  - **Tab YAML**: Click tab YAML, kiểm tra mã cấu hình dlt source tương ứng.
  - **Tab Execution**: Click tab Execution, kiểm tra lịch sử import file.
  - Mở modal `LandingUploadModal` bằng nút upload, kiểm tra dropzone, sau đó đóng modal.
  - Chụp ảnh màn hình lưu vào `docs/superpowers/evidence/phase-4-dlt-files.png`.

- [ ] **Step 2: Chạy kiểm thử qua Watchdog Runner**
  Chạy lệnh: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-4-dlt-files.mjs`
  Kỳ vọng: Exit code 0.

- [ ] **Step 3: Xác minh kết quả & screenshot**
  Kiểm tra file ảnh `docs/superpowers/evidence/phase-4-dlt-files.png` tồn tại.

- [ ] **Step 4: Commit local**
  `git add frontend/scripts/e2e-phase-4-dlt-files.mjs docs/superpowers/evidence/phase-4-dlt-files.png`  
  `git commit -m "test(phase-4): verify dlt file ingestion studio and tabs"`

---

### Task 5: Phase 5 — dbt Transformation Studio (`/dbt`) & Model Lineage

**Files:**
- Create: `frontend/scripts/e2e-phase-5-dbt.mjs`
- Test Output: `docs/superpowers/evidence/phase-5-dbt.png`

**Interfaces:**
- Consumes: `http://127.0.0.1:3010/dbt`, `DbtDataPreviewGrid`, `DbtJinjaToolbar`, `LineageGraph`, `DbtExecutionModal`
- Produces: `docs/superpowers/evidence/phase-5-dbt.png`, verified 5 model tabs, preview run, and lineage

- [ ] **Step 1: Viết kịch bản test Playwright cho Phase 5**
  Tạo `frontend/scripts/e2e-phase-5-dbt.mjs` kiểm tra:
  - Truy cập `http://127.0.0.1:3010/dbt`.
  - Chọn một model trong danh sách (ví dụ `mart_executive_daily_kpis` hoặc `stg_orders`).
  - **Tab Preview**: Click tab Preview, xác nhận gọi `dbt show --limit 5` và render kết quả preview dữ liệu.
  - **Tab SQL**: Click tab SQL, kiểm tra Monaco Editor hiển thị mã SQL Jinja; kiểm tra thanh công cụ `DbtJinjaToolbar` (các nút insert macro `ref()`, `source()`, `config()`).
  - **Tab YAML**: Click tab YAML, kiểm tra cấu hình indexes (`btree`, `hash`, `brin`) và column descriptions.
  - **Tab Tests**: Click tab Tests, kiểm tra bảng tests (`unique`, `not_null`) và mức độ nghiêm trọng (severity).
  - **Tab Logs**: Click tab Logs, kiểm tra terminal log dbt.
  - **Lineage Graph**: Kiểm tra đồ thị Lineage trực quan hiển thị upstream / downstream nodes.
  - **Execution Modal**: Mở `DbtExecutionModal`, kiểm tra các lựa chọn Run, Build, Compile, Test, sau đó đóng modal.
  - **AI Copilot Drawer**: Gửi prompt `"Audit dbt model lineage dependencies"`, xác nhận response trả về.
  - Chụp ảnh màn hình lưu vào `docs/superpowers/evidence/phase-5-dbt.png`.

- [ ] **Step 2: Chạy kiểm thử qua Watchdog Runner**
  Chạy lệnh: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-5-dbt.mjs`
  Kỳ vọng: Exit code 0.

- [ ] **Step 3: Xác minh kết quả & screenshot**
  Kiểm tra file ảnh `docs/superpowers/evidence/phase-5-dbt.png` tồn tại.

- [ ] **Step 4: Commit local**
  `git add frontend/scripts/e2e-phase-5-dbt.mjs docs/superpowers/evidence/phase-5-dbt.png`  
  `git commit -m "test(phase-5): verify dbt transformation studio tabs and lineage"`

---

### Task 6: Phase 6 — PostgreSQL Catalog Explorer (`/postgres`) & Schema Inspector

**Files:**
- Create: `frontend/scripts/e2e-phase-6-postgres.mjs`
- Test Output: `docs/superpowers/evidence/phase-6-postgres.png`

**Interfaces:**
- Consumes: `http://127.0.0.1:3010/postgres`, `SchemaTree`, `OverviewTab`, `SchemaTab`, `PreviewTab`, `DdlTab`
- Produces: `docs/superpowers/evidence/phase-6-postgres.png`, verified 4 catalog tabs, vector cell, and DDL

- [ ] **Step 1: Viết kịch bản test Playwright cho Phase 6**
  Tạo `frontend/scripts/e2e-phase-6-postgres.mjs` kiểm tra:
  - Truy cập `http://127.0.0.1:3010/postgres`.
  - Trên Schema Tree bên trái, mở rộng schema (ví dụ `public` hoặc `mart` hoặc `staging`), chọn 1 bảng.
  - **Tab Overview**: Click tab Overview, kiểm tra các chỉ số thống kê (row count, total size, bloat percentage, dead tuples).
  - **Tab Schema**: Click tab Schema, kiểm tra bảng định nghĩa cột (tên cột, data type, nullable, primary key).
  - **Tab Preview**: Click tab Preview, kiểm tra grid dữ liệu live từ PostgreSQL, kiểm tra hiển thị cell dữ liệu.
  - **Tab DDL**: Click tab DDL, kiểm tra CREATE TABLE DDL được sinh tự động.
  - Mở thử `CreateTableDialog` hoặc `CreateSchemaDialog`, sau đó đóng.
  - Chụp ảnh màn hình lưu vào `docs/superpowers/evidence/phase-6-postgres.png`.

- [ ] **Step 2: Chạy kiểm thử qua Watchdog Runner**
  Chạy lệnh: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-6-postgres.mjs`
  Kỳ vọng: Exit code 0.

- [ ] **Step 3: Xác minh kết quả & screenshot**
  Kiểm tra file ảnh `docs/superpowers/evidence/phase-6-postgres.png` tồn tại.

- [ ] **Step 4: Commit local**
  `git add frontend/scripts/e2e-phase-6-postgres.mjs docs/superpowers/evidence/phase-6-postgres.png`  
  `git commit -m "test(phase-6): verify postgres catalog explorer and tabs"`

---

### Task 7: Phase 7 — PostgreSQL Access & Governance (`/postgres/access`) & RLS Engine

**Files:**
- Create: `frontend/scripts/e2e-phase-7-access.mjs`
- Test Output: `docs/superpowers/evidence/phase-7-access.png`

**Interfaces:**
- Consumes: `http://127.0.0.1:3010/postgres/access`, `CreateUserUnifiedModal`, `ActiveSessionsDialog`, `AccessStudioContent`
- Produces: `docs/superpowers/evidence/phase-7-access.png`, verified RLS tabs, user creation, and slash commands

- [ ] **Step 1: Viết kịch bản test Playwright cho Phase 7**
  Tạo `frontend/scripts/e2e-phase-7-access.mjs` kiểm tra:
  - Truy cập `http://127.0.0.1:3010/postgres/access`.
  - Chọn một user trong danh sách bên trái (ví dụ `bi_user` hoặc `dbt_user`).
  - **Tab RLS**: Click tab RLS (Row-Level Security), kiểm tra bảng phân quyền entity scopes, nút thêm RLS mapping.
  - **Tab Layers**: Click tab Layers, kiểm tra ma trận quyền truy cập trên 4 schemas (`raw`, `staging`, `dwh`, `mart`).
  - **Tab Lineage**: Click tab Lineage, kiểm tra đồ thị phân quyền từ User $\to$ Role $\to$ Scope.
  - **Tab Activity**: Click tab Activity, kiểm tra danh sách session đang kết nối.
  - **Active Sessions Dialog**: Mở modal Active Sessions, kiểm tra nút Terminate session, sau đó đóng.
  - **Create User Modal**: Mở `CreateUserUnifiedModal`, kiểm tra các trường username, base role (`bi_user`, `dbt_user`, `dlt_user`), sau đó đóng modal.
  - **AI Copilot Slash Commands**: Mở drawer (domain `access`), gõ slash command `/sessions`, kiểm tra trigger danh sách session; thử gõ `/create test_analyst` kiểm tra prefill modal.
  - Chụp ảnh màn hình lưu vào `docs/superpowers/evidence/phase-7-access.png`.

- [ ] **Step 2: Chạy kiểm thử qua Watchdog Runner**
  Chạy lệnh: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-7-access.mjs`
  Kỳ vọng: Exit code 0.

- [ ] **Step 3: Xác minh kết quả & screenshot**
  Kiểm tra file ảnh `docs/superpowers/evidence/phase-7-access.png` tồn tại.

- [ ] **Step 4: Commit local**
  `git add frontend/scripts/e2e-phase-7-access.mjs docs/superpowers/evidence/phase-7-access.png`  
  `git commit -m "test(phase-7): verify database access governance and rls flow"`

---

### Task 8: Phase 8 — Vector Search Studio (`/vectors`) & pgvector Search

**Files:**
- Create: `frontend/scripts/e2e-phase-8-vectors.mjs`
- Test Output: `docs/superpowers/evidence/phase-8-vectors.png`

**Interfaces:**
- Consumes: `http://127.0.0.1:3010/vectors`, `VectorSearchPlayground`, `VectorOverviewTab`, `VectorSchemaTab`, `VectorSyncHistoryTab`, `VectorYamlTab`
- Produces: `docs/superpowers/evidence/phase-8-vectors.png`, verified 5 vector tabs, semantic search playground, and AI prompt

- [ ] **Step 1: Viết kịch bản test Playwright cho Phase 8**
  Tạo `frontend/scripts/e2e-phase-8-vectors.mjs` kiểm tra:
  - Truy cập `http://127.0.0.1:3010/vectors`.
  - **Tab Search**: Click tab Search Playground, nhập query tìm kiếm vào prompt (ví dụ `"laptop computer"`), chuyển đổi distance metric (`cosine`, `l2`, `inner_product`), điều chỉnh Top-K slider, click nút Search (kiểm tra request tới vector API).
  - **Tab Overview**: Click tab Overview, kiểm tra thông tin collection, vector dimensions.
  - **Tab Schema**: Click tab Schema, kiểm tra trạng thái pgvector HNSW index.
  - **Tab History**: Click tab History, kiểm tra sync log.
  - **Tab YAML**: Click tab YAML, kiểm tra mã cấu hình vector profile YAML.
  - Mở `EnableVectorSearchModal`, kiểm tra form chọn bảng và cột embedding, sau đó đóng.
  - **AI Copilot Drawer**: Gửi prompt `"Check pgvector index status in PostgreSQL"`, kiểm tra phản hồi.
  - Chụp ảnh màn hình lưu vào `docs/superpowers/evidence/phase-8-vectors.png`.

- [ ] **Step 2: Chạy kiểm thử qua Watchdog Runner**
  Chạy lệnh: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-8-vectors.mjs`
  Kỳ vọng: Exit code 0.

- [ ] **Step 3: Xác minh kết quả & screenshot**
  Kiểm tra file ảnh `docs/superpowers/evidence/phase-8-vectors.png` tồn tại.

- [ ] **Step 4: Commit local**
  `git add frontend/scripts/e2e-phase-8-vectors.mjs docs/superpowers/evidence/phase-8-vectors.png`  
  `git commit -m "test(phase-8): verify vector search studio and pgvector integration"`

---

### Task 9: Phase 9 — Airflow Orchestration Pipelines (`/pipelines`) & Batch DAGs

**Files:**
- Create: `frontend/scripts/e2e-phase-9-pipelines.mjs`
- Test Output: `docs/superpowers/evidence/phase-9-pipelines.png`

**Interfaces:**
- Consumes: `http://127.0.0.1:3010/pipelines`, `PipelineFormModal`, `RunSummaryInline`
- Produces: `docs/superpowers/evidence/phase-9-pipelines.png`, verified 4 pipeline tabs, DAG runs, and lineage

- [ ] **Step 1: Viết kịch bản test Playwright cho Phase 9**
  Tạo `frontend/scripts/e2e-phase-9-pipelines.mjs` kiểm tra:
  - Truy cập `http://127.0.0.1:3010/pipelines`.
  - Chọn một DAG có sẵn trong danh sách (ví dụ `daily_analytics_dag` hoặc `ecommerce_pipeline`).
  - **Tab Composition**: Click tab Composition, kiểm tra đồ thị DAG (`[dlt_sources] >> dbt_build >> refresh_notify`).
  - **Tab Schedule**: Click tab Schedule, kiểm tra cron biểu thức, start_date, catchup, SLA monitor.
  - **Tab YAML**: Click tab YAML, kiểm tra DAG spec YAML và nút copy.
  - **Tab Runs**: Click tab Runs, kiểm tra bảng danh sách DAG Runs, badges trạng thái (`success`, `failed`), click xem log của một task.
  - Mở `PipelineFormModal` bằng nút "Edit DAG" hoặc "New DAG", kiểm tra form chọn sources & dbt models, sau đó đóng modal.
  - **AI Copilot Drawer**: Gửi prompt `"Explain DAG dependency between dlt sources and dbt models"`, kiểm tra phản hồi.
  - Chụp ảnh màn hình lưu vào `docs/superpowers/evidence/phase-9-pipelines.png`.

- [ ] **Step 2: Chạy kiểm thử qua Watchdog Runner**
  Chạy lệnh: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-9-pipelines.mjs`
  Kỳ vọng: Exit code 0.

- [ ] **Step 3: Xác minh kết quả & screenshot**
  Kiểm tra file ảnh `docs/superpowers/evidence/phase-9-pipelines.png` tồn tại.

- [ ] **Step 4: Commit local**
  `git add frontend/scripts/e2e-phase-9-pipelines.mjs docs/superpowers/evidence/phase-9-pipelines.png`  
  `git commit -m "test(phase-9): verify airflow pipelines studio tabs and dag execution"`

---

### Task 10: Phase 10 — Global AI Copilot & Cross-Studio Flow Deep Dive

**Files:**
- Create: `frontend/scripts/e2e-phase-10-copilot.mjs`
- Test Output: `docs/superpowers/evidence/phase-10-copilot.png`

**Interfaces:**
- Consumes: `http://127.0.0.1:3010/`, `GlobalAssistantDrawer.tsx`, `PlatformActionCard.tsx`
- Produces: `docs/superpowers/evidence/phase-10-copilot.png`, verified multi-turn chat, markdown rendering, action prefill, `/new` reset

- [ ] **Step 1: Viết kịch bản test Playwright cho Phase 10**
  Tạo `frontend/scripts/e2e-phase-10-copilot.mjs` kiểm tra:
  - Truy cập bất kỳ trang nào (ví dụ `/workspace`).
  - Mở Global Assistant Drawer.
  - Nhập lệnh `/new` để dọn dẹp lịch sử trò chuyện.
  - Gửi một câu hỏi truy vấn đa lượt (multi-turn) tới AI Platform Gateway.
  - Xác nhận:
    - Tin nhắn người dùng hiển thị đúng.
    - Phản hồi từ Assistant hiển thị đúng định dạng Markdown, code blocks có nút sao chép.
    - Action Card (nếu có) hiển thị nút tương tác hợp lệ.
  - Đóng Drawer và xác nhận drawer thu vào mượt mà.
  - Chụp ảnh màn hình lưu vào `docs/superpowers/evidence/phase-10-copilot.png`.

- [ ] **Step 2: Chạy kiểm thử qua Watchdog Runner**
  Chạy lệnh: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-10-copilot.mjs`
  Kỳ vọng: Exit code 0.

- [ ] **Step 3: Xác minh kết quả & screenshot**
  Kiểm tra file ảnh `docs/superpowers/evidence/phase-10-copilot.png` tồn tại.

- [ ] **Step 4: Commit local**
  `git add frontend/scripts/e2e-phase-10-copilot.mjs docs/superpowers/evidence/phase-10-copilot.png`  
  `git commit -m "test(phase-10): verify global ai copilot drawer and action card flows"`
