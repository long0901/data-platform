# Spec: E2E Verification & Interactive Testing Across All Studios and Pages

- **Date:** 2026-09-11
- **Status:** Approved
- **Scope:** Complete E2E testing of all 9 frontend studios/pages + Global AI Copilot Drawer, covering every tab, modal, component action, and AI prompt.

## 1. Mục tiêu & Nguyên tắc

Hệ thống vừa cập nhật baseline docker-compose image mới (Airflow 3.3.1, Postgres 18 with pgvector 0.8.6, Node 24, Metabase, Prometheus, Loki, Alloy, Grafana 13.2.1). Cần kiểm thử toàn diện giao diện Web UI (Next.js 16) và API backend (FastAPI) để xác nhận tất cả các chức năng đã hoạt động chuẩn xác 100%.

### Nguyên tắc bắt buộc (theo AGENTS.md):
1. **Auto-trigger on UI changes & Verification Gate**: Mỗi phase phải có kịch bản chạy tự động bằng Playwright CDP và chụp ảnh màn hình bằng chứng trực quan (`.png`) lưu vào artifacts directory.
2. **Anti-Hang Guardrail**:
   - Tất cả test script sử dụng `withGuardedPage()` từ `frontend/scripts/playwright-guardrail.mjs`.
   - Timeout cho action tối đa 5000ms (5s).
   - Navigation sử dụng `safeGoto()` với `domcontentloaded` (tránh nghẽn trên WebSocket/SSE).
   - Chạy thông qua watchdog runner: `bash frontend/scripts/run-ui-verify.sh <script.mjs>` (hard timeout 60s).
   - Dọn dẹp tiến trình Chromium bằng deterministic cleanup.
3. **Real User Simulation**: Click từng tab, nhập text vào prompt AI, chờ phản hồi, tương tác mở modal.

---

## 2. Kiến trúc 10 Phase Kiểm thử

### Phase 1: Home Dashboard (`/`)
- URL: `http://127.0.0.1:3010/`
- Kiểm tra hiển thị:
  - Header, Welcome banner "Declarative Data Platform v2.0".
  - Nút điều hướng chính: "Go to Workspace" (link tới `/workspace`), "Explore Sources" (link tới `/dlt`).
  - Sidebar navigation collapse/expand và lưu trạng thái vào localStorage.
  - Global Assistant Drawer toggle button, mở drawer và đóng drawer.

### Phase 2: Workspace Studio (`/workspace`)
- URL: `http://127.0.0.1:3010/workspace`
- 4 Tabs chính:
  1. `overview`: Thống kê manifest, số lượng sources, models, DAGs, seeds.
  2. `editor`: Cây thư mục (WorkspaceNavigator), tìm kiếm file, toggle Monaco Editor (`sources/`, `models/`, `pipelines/`), Markdown preview, Diff view mode.
  3. `plan`: Nút "Run Plan", Zipper Diff Viewer, bộ lọc diff (`ALL`, `SOURCES`, `MODELS`, `DAGS`, `SEEDS`), Modal xác nhận "Apply Plan".
  4. `history`: Lịch sử các lần Apply, nút Rollback, xem chi tiết rollback target.
- Modals & Actions:
  - `CreateResourceDialog`: Mở modal tạo resource mới.
- AI Copilot Drawer (Domain `workspace`):
  - Prompt 1: `"Explain changes in the active declarative zipper diff"`
  - Prompt 2: `"Validate resource definitions in bundle manifest"`
  - Prompt 3: `"Suggest optimizations for sources and model specs"`
  - Lệnh `/new` để reset session.

### Phase 3: Database Ingestion Studio (`/dlt` & `/dlt/[source]`)
- URL: `http://127.0.0.1:3010/dlt`
- 5 Tabs chính:
  1. `overview`: Danh sách kết nối (Postgres, MySQL, MSSQL mock), danh sách bảng nguồn, extraction modes.
  2. `preview`: Bảng dữ liệu preview, chuyển đổi giữa schema `raw` và `raw_smoke`.
  3. `yaml`: Trình xem dlt source spec YAML.
  4. `execution`: Lịch sử các lần chạy ingestion DAGs, trạng thái badge, log execution.
  5. `packages`: Modal chi tiết dlt load package.
- Modals & Actions:
  - `SourceFormModal`: Mở form thêm/sửa database source.
  - `SourceRunConfirmModal`: Modal chạy Test Run (smoke test 100 dòng vào schema `raw_smoke`).
  - `LineageGraph`: Hiển thị đồ thị quan hệ nguồn dữ liệu tới raw schema.
- AI Copilot Drawer (Domain `ingestion`):
  - Prompt 1: `"Validate schema contract for source files"`
  - Prompt 2: `"Fix composite primary key definition in dlt source"`
  - Prompt 3: `"Explain difference between raw and raw_smoke schema"`

### Phase 4: File Ingestion Studio (`/dlt/files` & `/dlt/files/[file]`)
- URL: `http://127.0.0.1:3010/dlt/files`
- 4 Tabs chính:
  1. `overview`: Thông tin landing zone, danh sách file (CSV, Parquet, JSONL).
  2. `preview`: Xem trước nội dung dữ liệu file đã upload, suy luận schema.
  3. `yaml`: Mã YAML nguồn dữ liệu tạo tự động cho file.
  4. `execution`: Lịch sử các đợt import file.
- Modals & Actions:
  - `LandingUploadModal` & `FileDropzone`.
- AI Copilot Drawer (Domain `ingestion`):
  - Kiểm tra gợi ý phân tích schema tự động cho file landing.

### Phase 5: dbt Transformation Studio (`/dbt`)
- URL: `http://127.0.0.1:3010/dbt`
- 5 Tabs chính cho Model:
  1. `preview`: Data Preview Grid gọi `dbt show --limit 5`.
  2. `sql`: Trình soạn thảo SQL Monaco + Jinja Toolbar (`ref`, `source`, `config`) + Tab Compiled SQL.
  3. `yaml`: Trình xem/sửa cấu hình YAML kèm indexes (`btree`, `hash`, `brin`).
  4. `tests`: Danh sách kết quả test dbt (`unique`, `not_null`), mức độ cảnh báo (warn/error).
  5. `logs`: Terminal log thực thi dbt với màu ANSI.
- 3 Tabs cho Source: `preview`, `config`, `downstream`.
- 3 Tabs cho Seed: `preview`, `csv`, `downstream`.
- Modals & Actions:
  - `LineageGraph`: Đồ thị phụ thuộc từ `staging` $\to$ `dwh` $\to$ `mart`.
  - `ModelFormModal` & `SeedFormModal`.
  - `DbtExecutionModal`: Hộp thoại chọn chế độ chạy (Run, Build, Compile, Test, Full Refresh).
- AI Copilot Drawer (Domain `dbt`):
  - Prompt 1: `"Audit dbt model lineage dependencies"`
  - Prompt 2: `"Add Postgres btree index to dwh model"`
  - Prompt 3: `"Fix incremental model unique key configuration"`

### Phase 6: PostgreSQL Catalog Explorer (`/postgres`)
- URL: `http://127.0.0.1:3010/postgres`
- 4 Tabs chính:
  1. `overview`: Thống kê bảng và schema (bloat, size, số dòng, dead tuples).
  2. `schema`: Chi tiết các cột (kiểu dữ liệu, constraints, nullability, default values).
  3. `preview`: Xem dữ liệu trực tiếp, phân trang, hiển thị ô vector (`VectorCell`).
  4. `ddl`: Mã CREATE TABLE / CREATE VIEW DDL tự động sinh.
- Dialogs & Actions:
  - Cây schema bên trái (`raw`, `staging`, `dwh`, `mart`, `public`).
  - Dialogs: Tạo schema, Tạo bảng, Tạo view, Thêm dòng dữ liệu, Xoá schema.
- AI Copilot Drawer:
  - Kiểm tra phân tích bloat và đề xuất tối ưu index / VACUUM.

### Phase 7: PostgreSQL Access & Governance (`/postgres/access` & `.../[username]`)
- URL: `http://127.0.0.1:3010/postgres/access`
- 4 Tabs chính:
  1. `rls`: Bảng phân quyền Row-Level Security theo chi nhánh/entity, form gán entity inline.
  2. `layers`: Ma trận quyền theo schema layer (`raw`, `staging`, `dwh`, `mart`).
  3. `lineage`: Đồ thị truy cập người dùng (User $\to$ Role $\to$ Entity Scope $\to$ Table).
  4. `activity`: Danh sách các session kết nối đang hoạt động, nút terminate session.
- Modals & Actions:
  - `CreateUserUnifiedModal`: Tạo người dùng mới + hiển thị mật khẩu One-Time Credential.
  - `ActiveSessionsDialog`: Giám sát và ngắt session rò rỉ.
- AI Copilot Drawer (Domain `access`):
  - Prompt 1: `"How to configure Row-Level Security (RLS) for branch entities"`
  - Prompt 2: `"How to monitor active database connections and terminate leaks"`
  - Prompt 3: `"List all custom users and their schema layer permissions"`
  - Prompt 4: `"Step-by-step guide: How to provision a new BI reporting user"`
  - Slash command: `/create <username> [role]`
  - Slash command: `/grant <user> <entity> [role]`
  - Slash command: `/sessions`
  - Slash command: `/list`

### Phase 8: Vector Search Studio (`/vectors`)
- URL: `http://127.0.0.1:3010/vectors`
- 5 Tabs chính:
  1. `search`: Playground tìm kiếm ngữ nghĩa (nhập prompt truy vấn, chọn khoảng cách `cosine` / `l2` / `inner_product`, Top-K slider, nút Search, kết quả similarity).
  2. `overview`: Tổng quan profile vector, kích thước vector (dimensions), độ phủ dữ liệu.
  3. `schema`: Trạng thái index HNSW pgvector và cảnh báo tối ưu.
  4. `history`: Lịch sử đồng bộ vector embeddings.
  5. `yaml`: File cấu hình YAML của vector profile.
- Modals & Actions:
  - `EnableVectorSearchModal`: Bật vector hóa trên bảng dữ liệu.
- AI Copilot Drawer (Domain `vectors`):
  - Prompt 1: `"Evaluate embedding profile configurations"`
  - Prompt 2: `"Check pgvector index status in PostgreSQL"`
  - Prompt 3: `"Recommend vector embedding dimensions"`

### Phase 9: Airflow Orchestration Pipelines (`/pipelines` & `/pipelines/[dag]`)
- URL: `http://127.0.0.1:3010/pipelines`
- 4 Tabs chính:
  1. `composition`: Đồ thị DAG pipeline (`dlt_sources >> dbt_build >> refresh_notify`).
  2. `schedule`: Cấu hình lịch chạy (cron expression, catchup, SLA seconds, notify command).
  3. `yaml`: Trình xem DAG YAML spec.
  4. `runs`: Bảng lịch sử chạy DAG, badge trạng thái (`success`, `failed`, `running`), thời gian chạy, modal xem log task.
- Modals & Actions:
  - `PipelineFormModal`: Tạo/sửa DAG.
  - Nút Pause/Unpause DAG, nút Trigger Test Run, nút Stop DAG Run.
- AI Copilot Drawer (Domain `pipelines`):
  - Prompt 1: `"Check failed Airflow task logs for pipeline"`
  - Prompt 2: `"How to re-trigger a failed DAG run"`
  - Prompt 3: `"Explain DAG dependency between dlt sources and dbt models"`

### Phase 10: Global AI Copilot & Cross-Studio Flow
- Drawer slide-in/out từ mọi trang.
- Action Cards: Markdown hiển thị, nút sao chép mã nguồn, nút "Prefill into form" chuyển dữ liệu từ AI vào các modal của studio tương ứng.
- Lệnh `/new`: Xoá lịch sử hội thoại và đưa về trạng thái trắng sạch.
- Khả năng xử lý lỗi minh bạch: Báo lỗi provider rõ ràng, không fallback âm thầm.

---

## 3. Tiêu chí Nghiệm thu (Success Criteria)

1. 10/10 Phase đều có script kiểm thử thực tế hoàn thành exit code 0.
2. Tất cả các tabs trên từng trang được click và chuyển đổi nội dung mượt mà, không gặp lỗi JavaScript console (Zero unhandled exceptions).
3. Các form/modal chính trên mỗi trang mở được và hiển thị đúng các trường dữ liệu.
4. Mỗi prompt AI và slash command gửi đi đều kích hoạt request tới gateway, trả về response có cấu trúc hoặc action card hợp lệ.
5. Mỗi phase có ảnh chụp màn hình bằng chứng thực tế được lưu vào `docs/superpowers/evidence/` hoặc artifact directory.
