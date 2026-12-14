# Source to Raw Ingestion Enterprise Standard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nâng cấp toàn diện tầng SOURCE $\to$ RAW theo chuẩn Enterprise Data Platform: bổ sung row-level ingestion timestamp (`_ingested_at`), dlt schema contract an toàn (`data_types: freeze`), dbt `sources.yml` tự động sinh Source Tests (`not_null`, `unique`) & Freshness SLA, đưa file landing zone CSV vào DAG ingest định kỳ, và kế thừa audit field vào tầng Staging.

**Architecture:** Mở rộng `dlt_compiler.py` inject `_ingested_at` cho cả PyArrow streaming và Python dict; mở rộng `compile_sources_yml` trong `dbt_compiler.py` đọc metadata `primary_key` và SLA để sinh tests + freshness; tạo DAG `retail_ingest_landing_daily.yaml` cho filesystem; và chuẩn hoá 9 staging models với `COALESCE(_ingested_at, current_timestamp) AS ingested_at`.

**Tech Stack:** Python 3.12, dlt 1.30, PyArrow, dbt-core 1.11, PostgreSQL 18, Apache Airflow 3.3.0, Playwright.

**Spec:** Review Kiến trúc Tầng Ingestion SOURCE $\to$ RAW (Phương án 1 approved).

## Global Constraints

- Trả lời và tài liệu bằng tiếng Việt; tên model, bảng, cột giữ chuẩn tiếng Anh (snake_case).
- Tuyệt đối KHÔNG push git remote; chỉ commit git local sau mỗi task hoàn thành.
- Không sửa schema phá vỡ dữ liệu cũ: dùng `COALESCE(_ingested_at, current_timestamp)` trong staging để tương thích ngược.
- Bắt buộc kiểm thử giao diện bằng Playwright và Agent Visual Self-Review (Agent tự mở ảnh xem bằng `view_file`).

---

### Task 1: Bổ sung Row-Level Audit Timestamp (`_ingested_at`) & Schema Contract trong `dlt_compiler.py`

**Files:**
- Modify: `backend/platform/app/compiler/dlt_compiler.py:200-300, 400-470`
- Test: `backend/platform/tests/test_compilers.py`

**Interfaces:**
- Consumes: `SourceSpec` từ `app.bundle.schema`
- Produces: Mã nguồn dlt compiled tự động gắn cột `_ingested_at` (PyArrow string/timestamp UTC) và `schema_contract={"data_types": "freeze"}` cho mọi source SQL và Filesystem.

- [ ] **Step 1: Viết failing test cho `_ingested_at` trong compiled dlt source**
Thêm test case `test_dlt_compiler_injects_ingested_at_and_schema_contract()` vào `backend/platform/tests/test_compilers.py` kiểm tra compiled code có chứa hàm `_tag_ingested_at` và `apply_hints(..., schema_contract=...)`.

- [ ] **Step 2: Chạy test để xác nhận FAIL**
Chạy `pytest backend/platform/tests/test_compilers.py -k test_dlt_compiler_injects_ingested_at` và kỳ vọng test fail.

- [ ] **Step 3: Triển khai `_tag_ingested_at` và `schema_contract` trong `dlt_compiler.py`**
Cập nhật `_compile_sql` và `_compile_filesystem`:
  - Thêm helper function `_tag_ingested_at(item)` xử lý cả `dict`, `list[dict]` và `pa.Table`.
  - Gọi `resource.add_map(_tag_ingested_at)` trên resource.
  - Thêm `schema_contract={"data_types": "freeze"}` vào `apply_hints()`.

- [ ] **Step 4: Chạy test để xác nhận PASS**
Chạy lại `pytest backend/platform/tests/test_compilers.py` đảm bảo 100% tests pass.

- [ ] **Step 5: Commit local**
`git commit -m "feat(ingest): add _ingested_at row audit column and schema contract in dlt compiler"`

---

### Task 2: Nâng cấp dbt `sources.yml` Compiler (Data Quality & Freshness Gate)

**Files:**
- Modify: `backend/platform/app/compiler/dbt_compiler.py:115-135`
- Test: `backend/platform/tests/test_compilers.py`

**Interfaces:**
- Consumes: `source_specs: list[tuple[str, SourceSpec]]`
- Produces: `dbt/models/sources.yml` chứa:
  - `loaded_at_field: updated_at`
  - `freshness`: warn/error SLA theo tần suất DAG
  - `columns`: tests `not_null` và `unique` trên `primary_key` của từng source table.

- [ ] **Step 1: Viết failing test cho `compile_sources_yml` có tests & freshness**
Thêm test case kiểm tra `compile_sources_yml` sinh ra cấu trúc đầy đủ `loaded_at_field`, `columns: [{name: pk, tests: [not_null, unique]}]`.

- [ ] **Step 2: Chạy test để xác nhận FAIL**
Chạy `pytest backend/platform/tests/test_compilers.py -k test_compile_sources_yml` xác nhận fail.

- [ ] **Step 3: Triển khai nâng cấp `compile_sources_yml`**
Cập nhật `compile_sources_yml` để duyệt qua `source_specs`, trích xuất `primary_key`, gán `loaded_at_field: updated_at`, và gán freshness & tests tương ứng.

- [ ] **Step 4: Chạy test để xác nhận PASS**
Chạy `pytest backend/platform/tests/test_compilers.py` xác nhận pass.

- [ ] **Step 5: Commit local**
`git commit -m "feat(dbt): enrich sources.yml with source data tests and freshness configs"`

---

### Task 3: Bổ sung Pipeline Định Kỳ cho Landing Zone Filesystem (`sales_targets`)

**Files:**
- Create: `examples/retail_analytics_bundle/pipelines/retail_ingest_landing_daily.yaml`
- Test: `backend/platform/tests/test_compilers.py`

**Interfaces:**
- Consumes: `filesystem_sales_targets` từ `ingestion/filesystem_sales_targets.yaml`
- Produces: Airflow DAG `retail_ingest_landing_daily` chạy hàng ngày lúc 01:00 UTC nạp tệp sales target từ landing zone.

- [ ] **Step 1: Tạo pipeline definition file**
Tạo file `examples/retail_analytics_bundle/pipelines/retail_ingest_landing_daily.yaml`:
  - `schedule: '0 1 * * *'`
  - `dlt_sources: [filesystem_sales_targets]`
  - `no_dbt: true`

- [ ] **Step 2: Validate bundle schema và compiler**
Chạy `pytest backend/platform/tests/test_bundle_validator.py` và `test_compilers.py`.

- [ ] **Step 3: Commit local**
`git commit -m "feat(pipelines): add retail_ingest_landing_daily DAG for filesystem sales targets"`

---

### Task 4: Kế thừa Audit Column `_ingested_at` vào 9 Staging Models

**Files:**
- Modify: Cả 9 file `examples/retail_analytics_bundle/models/staging/stg_*.yaml`
  - `stg_orders.yaml`
  - `stg_order_items.yaml`
  - `stg_payments.yaml`
  - `stg_customers.yaml`
  - `stg_stores.yaml`
  - `stg_categories.yaml`
  - `stg_products.yaml`
  - `stg_product_reviews.yaml`
  - `stg_sales_targets.yaml`

**Interfaces:**
- Consumes: Cột `_ingested_at` từ `source('raw', ...)`
- Produces: Cột `COALESCE(_ingested_at, current_timestamp) AS ingested_at` ở output của 9 staging views.

- [ ] **Step 1: Cập nhật SQL và columns spec của 9 staging models**
Thêm `COALESCE(_ingested_at, current_timestamp) AS ingested_at` vào SQL select list của từng staging model và khai báo description cho cột `ingested_at` trong model spec.

- [ ] **Step 2: Validate bundle bằng bundle validator**
Chạy test validate bundle để đảm bảo cú pháp YAML và model spec hợp lệ.

- [ ] **Step 3: Commit local**
`git commit -m "feat(staging): propagate _ingested_at as ingested_at in all 9 staging models"`

---

### Task 5: Re-Compile Bundle, Plan & Apply Vào Nền Tảng

**Files:**
- Modify: Bundle artifacts trong `examples/retail_analytics_bundle/`

**Interfaces:**
- Consumes: Toàn bộ cấu hình bundle đã cập nhật.
- Produces: Bundle version mới active trong Platform qua `POST /api/plan` và `POST /api/apply`.

- [ ] **Step 1: Chạy toàn bộ backend test suite**
Chạy `pytest backend/platform/tests` để kiểm tra độ ổn định của toàn bộ 330+ tests.

- [ ] **Step 2: Gói bundle zip và submit POST /api/plan**
Kiểm tra plan response: không có lỗi cú pháp, tóm tắt các thay đổi đúng với kỳ vọng.

- [ ] **Step 3: Gọi POST /api/apply để kích hoạt bundle version mới**
Xác nhận trạng thái apply thành công (HTTP 200).

- [ ] **Step 4: Commit local**
`git commit -m "chore(platform): apply updated bundle with ingestion audit and quality gate"`

---

### Task 6: Re-Ingest Dữ Liệu, Verify Schema RAW và dbt Build

**Files:**
- Database: PostgreSQL DB `dwh` (schemas `raw`, `staging`, `dwh`, `mart`)

**Interfaces:**
- Consumes: DAG runs Airflow / Ingestion runner
- Produces: Dữ liệu raw có cột `_ingested_at`, dbt build 100% test pass bao gồm source tests.

- [ ] **Step 1: Kích hoạt Ingestion để nạp dữ liệu có `_ingested_at`**
Chạy ingest các sources (ví dụ qua adhoc_ingest hoặc trigger DAG `retail_ingest_oms_15m`, `retail_ingest_master_daily`, `retail_ingest_product_6h`).

- [ ] **Step 2: Kiểm tra cấu trúc cột và dữ liệu trong PostgreSQL schema `raw`**
Query `information_schema.columns` và select mẫu từ các bảng `raw.*` xác nhận cột `_ingested_at` có giá trị timestamp hợp lệ.

- [ ] **Step 3: Chạy dbt build và dbt test**
Thực thi `dbt build` trong container để kiểm tra toàn bộ models và data tests (kể cả source tests mới trong `sources.yml`). Kỳ vọng PASS 100%.

- [ ] **Step 4: Commit local**
`git commit -m "test(ingest): verify raw _ingested_at propagation and 100% dbt build passing"`

---

### Task 7: Playwright Verification & Agent Visual Self-Review

**Files:**
- Script: `scratch/capture_live_verification.mjs`
- Media Outputs: Artifacts `.png` chụp Metabase Dashboard và Platform UI.

**Interfaces:**
- Consumes: Headless Chromium via Playwright
- Produces: Ảnh chụp màn hình chất lượng cao xác nhận toàn bộ hệ thống hoạt động hoàn hảo.

- [ ] **Step 1: Chạy Playwright script chụp ảnh màn hình**
Chụp Metabase Dashboard các tab và Platform Web UI.

- [ ] **Step 2: Agent Visual Self-Review**
Agent bắt buộc dùng `view_file` mở trực tiếp các file ảnh PNG vừa chụp để kiểm tra trực quan.

- [ ] **Step 3: Báo cáo kết quả và commit local**
Cập nhật `walkthrough.md`, nhúng ảnh và tạo commit local cuối cùng.
