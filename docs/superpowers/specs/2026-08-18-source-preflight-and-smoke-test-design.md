# Design Spec: Source Preflight Check & Smoke Test Run

**Mục tiêu**: Xây dựng cơ chế kiểm thử 2 tầng toàn diện cho các Ingestion Source (dlt):
1. **Tầng A — Preflight Check (Trước Apply)**: Kiểm tra tính hợp lệ của cấu hình (kết nối DB, sự tồn tại của bảng, kiểu dữ liệu cột `incremental_key`, `primary_key`) ngay khi điền form tạo/sửa source mà **hoàn toàn không nạp dữ liệu**, phát hiện lỗi trong vài giây.
2. **Tầng B — Smoke Test Run (Sau Apply)**: Nút "Test Run" thực hiện nạp thử tối đa 100 dòng vào schema cách ly `raw_smoke` với pipeline name riêng (`<source>__smoke`), đồng thời bỏ qua bước dbt transform để không làm bẩn dữ liệu `raw` và `mart`.

---

## 1. Kiến Trúc Tổng Thể

```mermaid
flowchart TD
    subgraph UI ["Frontend Web UI"]
        SFM["SourceFormModal (Tạo/Sửa Source)"]
        TR_BTN["Nút 'Test Run' trên Hub & Details"]
    end

    subgraph API ["Platform Control Plane API (FastAPI)"]
        PRE_API["POST /api/trigger/preflight"]
        SMOKE_API["POST /api/trigger/test-run (conf: test=true)"]
    end

    subgraph AIRFLOW ["Airflow 3 Worker Runtime (Celery)"]
        DAG_PRE["Static DAG: preflight_check.py"]
        DAG_ELT["Compiled DAG: {dag_id}.py"]
        DLT_RUN["dlt Ingestion Runtime"]
    end

    subgraph DWH ["PostgreSQL 18 DWH"]
        RAW_SMOKE["Schema: raw_smoke (Test Isolation)"]
        RAW_PROD["Schema: raw (Production)"]
    end

    SFM -->|1. Bấm Test Source| PRE_API -->|Trigger| DAG_PRE
    DAG_PRE -->|Inspect Table & Columns| SFM

    TR_BTN -->|2. Bấm Test Run| SMOKE_API -->|Trigger conf test=true| DAG_ELT
    DAG_ELT -->|test_mode=True| DLT_RUN
    DLT_RUN -->|Limit 100 rows| RAW_SMOKE
    DAG_ELT -.->|Skip dbt build| RAW_PROD
```

---

## 2. Tầng A: Preflight Check (Trước Apply)

### 2.1 Static Airflow DAG: `backend/airflow/dags/preflight_check.py`
- Vị trí: `backend/airflow/dags/preflight_check.py` (nằm trong thư mục DAGS_FOLDER mount vào Airflow, không bị ghi đè bởi bundle).
- Cấu hình:
  - `dag_id = "preflight_check"`
  - `schedule = None`
  - `max_active_runs = 16`
  - `tags = ["platform", "preflight"]`
- Logic Task (`PythonOperator`):
  1. Đọc cấu hình từ `dag_run.conf`: `{connection, table, source_schema?, incremental_key?, primary_key?}`.
  2. Lấy SQLAlchemy URL từ `os.environ[f"PLATFORM_CONN_{connection.upper()}"]`.
  3. Thực hiện lần lượt 5 bước kiểm tra:
     - **Bước 1 (Connect)**: Thực thi `SELECT 1` kiểm tra kết nối DB nguồn.
     - **Bước 2 (Table Existence)**: Dùng `sqlalchemy.inspect(engine).has_table(table, schema=source_schema)`.
     - **Bước 3 (Incremental Column)**: Kiểm tra cột `incremental_key` có tồn tại trong bảng và thuộc kiểu `datetime/date/timestamp/int/numeric`.
     - **Bước 4 (Primary Key Columns)**: Kiểm tra toàn bộ các cột trong `primary_key` (dù là chuỗi đơn hay mảng).
     - **Bước 5 (Sample Inspection)**: Thực thi truy vấn `SELECT * FROM ... LIMIT 5` in số lượng cột và danh sách tên cột.
  4. Nếu có bất kỳ bước nào thất bại, in log chi tiết `[FAIL] ...` và raise Exception để task chuyển sang trạng thái `failed`.

### 2.2 Endpoint Backend: `POST /api/trigger/preflight`
- Request Body (`PreflightBody`):
  ```python
  class PreflightBody(BaseModel):
      connection: str
      table: str
      source_schema: str | None = None
      incremental_key: str | None = None
      primary_key: str | list[str] | None = None
  ```
- Validation & Security:
  - Kiểm tra `connection` có thuộc danh sách `get_settings().known_connections()`.
  - Validate identifier regex (`^[A-Za-z_][A-Za-z0-9_$]*$`) cho `table`, `source_schema`, `incremental_key`, `primary_key`.
- Kích hoạt Airflow DAG:
  - Gọi `trigger_dag_run("preflight_check", conf=body.model_dump())`.
  - Trả về: `{"dag_id": "preflight_check", "dag_run_id": dag_run_id}`.

### 2.3 Giao Diện UI (`SourceFormModal.tsx`)
- Thêm nút **"Test Source"** trong form tạo/sửa nguồn Database/Navision (nút kích hoạt khi đã chọn `connection` và nhập `table`).
- Khi bấm:
  - Gọi `apiTriggerPreflight(...)`.
  - Hiển thị component `RunTerminal` ngay trong modal (hoặc accordion mở rộng) để stream real-time log từ task `preflight`.
  - Hiển thị badge kết quả rõ ràng: `PASS (5/5 checks)` hoặc `FAIL: [Lý do]`.

---

## 3. Tầng B: Smoke Test Run (Sau Apply)

### 3.1 Cập Nhật `compiler/dlt_compiler.py`
Tất cả 4 biến thể sinh code (`_compile_sql`, `_compile_multi_entity`, `_compile_filesystem`, `_compile_python`) đều cập nhật hàm `ingest` nhận tham số `test_mode: bool = False`:
- Khi `test_mode=True`:
  1. Thêm `.add_limit(100)` vào từng resource dlt.
  2. Đổi `pipeline_name = f"{name}__smoke"` để tách biệt hoàn toàn state/cursor watermark trên worker (`/home/airflow/.dlt`), tránh làm sai lệch run thật.
  3. Đổi `dataset_name = "raw_smoke"` thay vì `"raw"`.

### 3.2 Cập Nhật `compiler/dag_compiler.py`
1. `make_dlt_callable`:
   ```python
   def callable_func(**context) -> None:
       test_mode = bool((context["dag_run"].conf or {}).get("test"))
       mod.ingest(test_mode=test_mode)
   ```
2. `dbt_build` & `dbt_test` BashOperator:
   - Sử dụng Jinja conditional trong `bash_command`:
     `{% if dag_run.conf.get("test") %}echo "[smoke] skip dbt"{% else %}<dbt build / test command>{% endif %}`
3. `refresh_notify`:
   - Vẫn chạy bình thường để thông báo chu trình test hoàn tất.

### 3.3 Backend & Frontend Polish
- `POST /api/trigger/test-run`: Giữ `conf={"test": true}`.
- UI nút "Test Run":
  - Tooltip: *"Nạp thử tối đa 100 dòng vào schema raw_smoke, bỏ qua dbt — không ảnh hưởng dữ liệu production"*.
  - Disable khi source chưa được gán vào DAG nào (kèm tooltip hướng dẫn gán DAG tại trang Pipelines).

---

## 4. Kế Hoạch Kiểm Thử Tự Động (TDD)

1. **Unit Tests Backend**:
   - `test_compilers.py`: Kiểm tra code sinh ra khi có `test_mode=True` chứa `.add_limit(100)`, `__smoke`, `raw_smoke`, và DAG chứa Jinja skip dbt.
   - `test_api.py`: Test endpoint `POST /api/trigger/preflight` với connection hợp lệ/không hợp lệ, table name chứa ký tự độc hại.
2. **E2E Playwright Tests**:
   - Mở modal Create Source $\rightarrow$ Điền connection `mysql_orders` + table `orders` $\rightarrow$ Bấm "Test Source" $\rightarrow$ Kiểm tra log trả về 5/5 PASS.
   - Thử điền table `orders_invalid` $\rightarrow$ Kiểm tra log trả về FAIL ở bước 2.
   - Bấm "Test Run" trên source đã Apply $\rightarrow$ Xác nhận dữ liệu nạp vào schema `raw_smoke` $\le 100$ dòng và log dbt hiển thị `[smoke] skip dbt`.
