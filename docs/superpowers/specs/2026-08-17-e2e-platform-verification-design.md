# Design Spec: Comprehensive E2E Platform Verification & Scorecard

**Tài liệu thiết kế**: Bộ kịch bản kiểm thử End-to-End toàn diện đo lường mức độ hoàn thiện của Archetype Data Platform (Infra, Control Plane, Runtime, Data, Security, Web UI) và tự động sinh Scorecard % trung thực.

---

## 1. Mục Tiêu & Nguyên Tắc

1. **Minh bạch & Trung thực**: Chạy trực tiếp trên active bundle hiện tại, không fix trước để làm đẹp kết quả; task nào fail thì ghi nhận và phân tích root cause rõ ràng.
2. **Một lệnh duy nhất**: `bash scripts/e2e_platform.sh` tự động thực thi toàn bộ kịch bản, chạy qua 6 nhóm với 26 checkpoints và sinh báo cáo `docs/e2e-evidence/<date>/E2E_REPORT.md`.
3. **Bao phủ toàn diện**: Kiểm thử từ tầng hạ tầng (Docker, Postgres roles), Control Plane (Plan, Apply, Rollback), Runtime (Airflow DAG Run, task logs), Data (Postgres RAW, dbt models, Marts), Security (SQLi, RCE defense), đến Web UI (Playwright screenshots trên 5 trang nghiệp vụ).

---

## 2. Danh Sách 26 Checkpoints (6 Nhóm)

### G1 — Infra (2 checkpoints)
- **1.1 Compose Health**: Tất cả containers `postgres`, `redis`, `airflow-*`, `platform-api`, `platform-web` đang running & healthy.
- **1.2 Postgres Init**: `bash scripts/verify_pg_init.sh` exit 0 (xác nhận 2 DBs, 5 schemas, 4 roles và quyền hạn phân tầng).

### G2 — Control Plane Core (6 checkpoints)
- **2.1 API Auth**: Gọi `/api/history` không token $\rightarrow$ 401 Unauthorized; có token $\rightarrow$ 200 OK.
- **2.2 Bundle Builder**: Chạy `python scripts/make_seed_bundle.py --out /tmp/seed_bundle.zip` $\rightarrow$ sinh file zip hợp lệ.
- **2.3 Plan API**: `POST /api/plan` (multipart file) $\rightarrow$ trả `plan_id` hợp lệ kèm summary diff.
- **2.4 Apply API**: `POST /api/apply` $\rightarrow$ sinh `apply_id`, symlink `workspace/current` trỏ tới version mới.
- **2.5 Export & History**: `GET /api/export` trả zip bundle active; `GET /api/history` ghi nhận lịch sử apply.
- **2.6 Rollback API**: `POST /api/rollback/{apply_id}` $\rightarrow$ khôi phục version trước thành công.

### G3 — Runtime & Execution (5 checkpoints)
- **3.1 DAG Presence**: `GET /api/dags` chứa DAG `daily_elt_sales`.
- **3.2 Trigger DAG Run**: `POST /api/trigger/test-run` $\rightarrow$ trả về `dag_run_id`.
- **3.3 DAG Run Polling**: Poll `GET /api/dags/daily_elt_sales/runs` cho đến trạng thái terminal (success / failed) với timeout 5 phút.
- **3.4 Task Execution Logs**: Đọc log từng task qua `GET /api/dag-run/.../logs?task_id=<task>` (`dlt_*`, `dbt_build`, `refresh_notify`).
- **3.5 dbt Node Results**: `GET /api/dag-run/.../dbt-results` trả về cấu trúc kết quả per-model hợp lệ.

### G4 — Data Layer Verification (4 checkpoints)
- **4.1 Ingestion Metadata**: Bảng `raw._dlt_loads` có $\ge 1$ bản ghi load package.
- **4.2 RAW Tables**: Kiểm tra số dòng thực tế trong các bảng `raw.orders_navision`, `raw.customers_navision`, `raw.app_events_mysql`.
- **4.3 Transformation Models**: Kiểm tra sự tồn tại của các views/tables trong các schema `staging`, `intermediate`, `dwh`.
- **4.4 Canonical Mart Table**: `SELECT count(*) FROM mart.mart_order_totals` $\ge 1$ dòng.

### G5 — Security Defense (3 checkpoints)
- **5.1 Column DEFAULT SQLi**: `POST /api/pg/schemas/staging/tables/<t>/columns` với payload `'0; DROP SCHEMA mart CASCADE; --'` bị chặn (`400 Bad Request`).
- **5.2 `dest_table` Identifier SQLi**: `POST /api/workspace/sources` với `dest_table: 'evil"; --'` bị validator chặn (`NAME_RE`).
- **5.3 `notify_command` RCE**: `POST /api/workspace/dags` với lệnh chứa pipe `|`, subshell `$()` bị validator chặn.

### G6 — Web UI & Visual Evidence (6 checkpoints)
- **6.1 `/workspace`**: Tải bundle, xem bảng Plan Diff, xác nhận Apply thành công (screenshot: `s01_workspace.png`).
- **6.2 `/pipelines`**: Hiển thị DAGs, mở rộng Recent Execution Runs, xem Live Log Modal, xem dbt results (screenshot: `s02_pipelines.png`).
- **6.3 `/dbt`**: Hiển thị danh sách models, sơ đồ Lineage Graph tương tác (screenshot: `s03_dbt_models.png`).
- **6.4 `/postgres`**: Cây Schema Catalog 5 tầng (`raw` $\rightarrow$ `mart`), xem chi tiết bảng (screenshot: `s04_postgres.png`).
- **6.5 `/dlt`**: Ingestion Hub, danh sách kết nối và trang chi tiết nguồn (screenshot: `s05_dlt_hub.png`).
- **6.6 `/` Overview**: Trang chủ tải mượt mà với navigation đầy đủ (screenshot: `s06_home.png`).

---

## 3. Kiến Trúc File Deliverables

```
scripts/
├── e2e_platform.sh      # Bash Orchestrator (chạy G1-G5, gọi e2e_ui.mjs, sinh report)
└── e2e_ui.mjs           # Playwright script tham số hóa chụp ảnh UI
docs/e2e-evidence/<date>/
├── api_report.json      # Dữ liệu thô kết quả 26 checkpoints
├── s01_workspace.png    # Ảnh chụp minh chứng UI
├── s02_pipelines.png
├── s03_dbt_models.png
├── s04_postgres.png
├── s05_dlt_hub.png
├── s06_home.png
└── E2E_REPORT.md        # Báo cáo Scorecard % tổng thể & Root Cause Analysis
```
