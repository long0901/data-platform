# Design Document: dlt Native Postgres & Connection-Model Ingestion Hub (Zero Mock)

**Date**: 2026-08-15  
**Status**: Approved  
**Author**: Antigravity  

---

## 1. Overview & Business Objectives

Hệ thống Data Warehouse Phase 1 (PostgreSQL 18, 1 instance 2 DB: `dwh` + `airflow`, CeleryExecutor trên Airflow 3.3.0) cần vận hành ingestion theo đúng kiến trúc native và connection model chuẩn xác:
1. **Nâng cấp runtime dlt lên 1.30.0 (latest)**, hỗ trợ native Postgres load path (extract $\rightarrow$ local volume $\rightarrow$ direct COPY/INSERT raw Postgres).
2. **Sửa lỗi nghiêm trọng (Critical Bug) trong template multi-entity Navision**: Gán resource name riêng biệt (`.with_name(f"{table}__{code}")`) để cô lập slot state incremental cursor, tránh mất dữ liệu âm thầm khi 15 entity chia sẻ cùng 1 pipeline.
3. **Chuẩn hóa Ingestion Filesystem**: Sử dụng `dlt.sources.filesystem` với `incremental("modification_date")` để tự động skip file đã nạp, tránh trùng lặp dữ liệu mỗi run.
4. **Backend Ingestion Runtime Status API (`GET /api/ingestion/status`)**: Tổng hợp 3 nguồn sự thật (Airflow task instance state, Postgres RAW meta `_dlt_loads` + `_dlt_pipeline_state`, và Catalog row count).
5. **Tái cấu trúc giao diện Ingestion Hub (`/dlt`) theo Connection Model (Zero Mock)**: Gom nhóm theo Connection thật từ registry, hiển thị trạng thái thực tế, loại bỏ hoàn toàn các hằng số và chuỗi giả lập.

---

## 2. Architecture & Data Flow

```
+-----------------------------------------------------------------------------------+
| FRONTEND (/dlt Ingestion Hub)                                                     |
| - Grouped by Connection (mysql_orders, navision_vn01, landing filesystem)        |
| - Live Badges (Airflow Task state, DAG pause status, RAW row counts, Last Load ID)|
| - Zero Mock: Dropdown connections from /api/connections                           |
+-----------------------------------------------------------------------------------+
                                         |
                                         | REST API
                                         v
+-----------------------------+             +---------------------------------------+
| FASTAPI CONTROL PLANE (platform-api)                                              |
| - GET /api/ingestion/status (Aggregates Airflow REST + PG raw._dlt_loads)         |
| - POST /api/workspace/sources & DELETE (Bidirectional DAG sync via _iter_dag_doc) |
| - GET /api/landing/files (matched_source calculation)                              |
+-----------------------------+             +---------------------------------------+
                      |                                       |
        Airflow REST  |                         Postgres Pool | (dbt_user)
                      v                                       v
+-----------------------------+             +---------------------------------------+
| AIRFLOW (CeleryExecutor)    |             | POSTGRES 18 (dwh DB)                  |
| - DAG: daily_elt_<pipeline> |             | - raw._dlt_loads (status=0 verified)  |
| - Task: dlt_<source_name>   |             | - raw._dlt_pipeline_state (cursors)   |
|                             |             | - raw.<dest_table> (data + load_id)   |
+-----------------------------+             +---------------------------------------+
```

---

## 3. Detailed Component Designs

### A. Runtime dlt (Worker Engine)
1. **Dependency Pin & Env**:
   - `backend/dlt/requirements.txt`: `dlt[sql_database,postgres,filesystem]==1.30.0`, `fsspec>=2024.2.0`, `pymysql==1.4.6`, `pyodbc==5.1.0`.
   - `Dockerfile`: Cài đặt `unixodbc`, `unixodbc-dev`, `msodbcsql17` cho pyodbc kết nối MS SQL 2008.
   - `docker-compose.yml`: Set `LOAD__AUTO_ABORT_ON_TERMINAL_ERROR="true"` cho `airflow-worker`.
2. **Multi-Entity Compiler Template**:
   ```python
   r = sql_table(credentials=os.environ[conn_env], table=spec.table, schema=spec.source_schema, incremental=incremental_expr, chunk_size=spec.chunk_size)
   r = r.with_name(f"{spec.table}__{ent.code}")
   r.add_map(lambda doc: {**doc, "_legal_entity": ent.code})
   r.apply_hints(table_name=dest_table, primary_key=pk_repr, write_disposition=spec.write_disposition)
   resources.append(r)
   ```
3. **Filesystem Compiler Template**:
   - Dùng `dlt.sources.filesystem(bucket_url="file://" + base_dir, file_glob=pattern)` với `incremental=dlt.sources.incremental("modification_date")`.
   - Áp dụng transformers `read_csv`, `read_parquet`, hoặc custom excel streaming transformer.

### B. Backend Ingestion Status Service
1. **Module `backend/platform/app/ingestion_status.py`**:
   - `get_ingestion_status()`:
     - Lấy danh sách sources từ active workspace bundle.
     - Lấy thông tin DAG runs và task instances từ `airflow_client.py`.
     - Lấy metadata từ `raw._dlt_loads` và `raw._dlt_pipeline_state` từ PostgreSQL.
     - Lấy row count và table existence từ `catalog.py`.
     - Trả về cấu trúc JSON hợp nhất theo source name.
2. **Airflow Client Enhancements (`backend/platform/app/airflow_client.py`)**:
   - `list_dag_runs(dag_id: str, limit: int = 1)`
   - `list_task_instances(dag_id: str, dag_run_id: str)`
   - `get_dag_details(dag_id: str)` (lấy `is_paused`)
3. **Workspace Edit Helper Refactoring**:
   - Tạo hàm `_iter_dag_entries(entries: dict[str, bytes])` xử lý cả root `dag.yaml` và `pipelines/*/dag.yaml` cho cả `upsert_source_to_bundle` và `delete_source_from_bundle`.

### C. Frontend Zero-Mock Refactoring
1. **Data Source & Grouping**:
   - Fetch đồng thời `GET /api/workspace/sources` và `GET /api/ingestion/status`.
   - Nhóm các source theo `connection` (hoặc từng sub-entity connection cho multi-entity).
2. **UI Rendering**:
   - Badge trạng thái thật từ Airflow: `Success` (xanh lá), `Running` (xanh dương hoạt ảnh), `Failed` (đỏ), `Queued` (vàng), `Paused` (xám), `Chưa chạy` (xám nhạt).
   - Hiển thị số dòng thật trong Postgres RAW, timestamp lần nạp gần nhất, con trỏ incremental thực tế.
   - Accordion chi tiết mở rộng: Hiển thị Load ID, Spec YAML thật, và liên kết trực tiếp sang bảng RAW trong `/postgres`.
3. **Source Creation Modal**:
   - Dropdown Connection load động từ `GET /api/connections` (cảnh báo nếu registry chưa có connection).
   - Form field rõ ràng, không hardcode fallback `dbo.` hay `15 Công ty`.

---

## 4. Verification Plan

1. **Pytest Unit Tests**:
   - `test_dlt_compiler_3tier.py`: Verify multi-entity resource naming `.with_name()` và filesystem incremental transformer template.
   - `test_workspace_edit_api.py`: Verify root `dag.yaml` deletion và upsert sync.
   - `test_ingestion_status.py`: Verify status join logic với mock Airflow + PG.
2. **Typecheck & Lint**:
   - `npx tsc --noEmit` và `npx eslint .` 0 error.
3. **CDP Real-User Browser Automation**:
   - Upload file $\rightarrow$ Tạo source từ file $\rightarrow$ Plan review $\rightarrow$ Apply $\rightarrow$ Test Run $\rightarrow$ Bảng cập nhật trạng thái và số dòng RAW thật $\rightarrow$ Chụp ảnh màn hình báo cáo.
