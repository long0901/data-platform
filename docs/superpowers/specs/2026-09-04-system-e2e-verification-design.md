# System End-to-End Verification Specification

- **Date:** 2026-09-04
- **Objective:** Xác minh toàn diện năng lực vận hành thực tế (End-to-End Live Verification) của hệ thống Declarative Data Platform trên cả 7 tầng kiến trúc: PostgreSQL 18, dbt 1.11, dlt 1.30, Airflow 3.3.0, FastAPI Platform API, Metabase BI và Next.js 16 Web UI.

---

## 1. Scope & Verification Layers

### Layer 1: PostgreSQL 18 Warehouse & Security
- **Goal:** Đảm bảo 1 instance, 2 DB (`dwh` và `airflow`) hoạt động chuẩn xác; 9 schemas (`raw`, `raw_staging`, `raw_smoke`, `raw_smoke_staging`, `staging`, `dwh`, `mart`, `public`, `ai`) tồn tại với đúng quyền hạn sở hữu (`dlt_user`, `dbt_user`, `platform_user`).
- **Success Criteria:** 
  - Truy vấn record count từ cả 4 schema data layers (`raw`, `staging`, `dwh`, `mart`) thành công.
  - Phân quyền user kiểm tra đạt yêu cầu (`bi_user` chỉ đọc `mart`, `dlt_user` ghi `raw`, `dbt_user` quản lý `staging`/`dwh`/`mart`).

### Layer 2: dbt 1.11 Transformation Engine
- **Goal:** Xác minh dbt project parse thành công 20 models, 54 data tests, 9 sources; thực thi lệnh `dbt show --limit 5` live trên các tầng dữ liệu mà không làm rỗng bảng.
- **Success Criteria:**
  - `dbt show` thành công trên staging model (`stg_categories`).
  - `dbt show` thành công trên dwh model (`dim_products` / `fct_orders`).
  - `dbt show` thành công trên mart model (`mart_executive_daily_kpis`).
  - Đọc lineage từ `manifest.json` trả về quan hệ upstream/downstream chính xác.

### Layer 3: dlt 1.30 Ingestion Engine (Smoke Test Isolation)
- **Goal:** Kích hoạt một tiến trình ingestion ad-hoc (smoke test) nạp 100 dòng vào schema biệt lập `raw_smoke`.
- **Success Criteria:**
  - Kết nối nạp thành công, exit code 0.
  - Dữ liệu được ghi vào `raw_smoke` mà không ảnh hưởng tới schema `raw` production.
  - Dọn dẹp runtime package an toàn.

### Layer 4: Airflow 3.3.0 Orchestration Engine
- **Goal:** Xác minh `airflow-scheduler`, `airflow-dag-processor`, và `airflow-api-server` kết nối metadata DB và heartbeat đều đặn.
- **Success Criteria:**
  - Endpoint `/api/v2/monitor/health` trả về `healthy` cho cả metadatabase, scheduler, và dag_processor.
  - Danh sách 7 DAGs chính + 3 adhoc DAGs được parse không có lỗi import.
  - Kiểm tra trạng thái DAG runs gần nhất.

### Layer 5: Platform Control Plane API (FastAPI)
- **Goal:** Xác minh các REST endpoints của Backend hoạt động đúng token bảo mật `x-api-token: admin`.
- **Success Criteria:**
  - `GET /api/health` trả về active apply id.
  - `GET /api/workspace/tree` trả về cấu trúc file bundle.
  - `GET /api/workspace/lineage` trả về đồ thị phụ thuộc.
  - `GET /api/workspace/models/{name}/preview-data` trả về JSON dữ liệu thật.

### Layer 6: Metabase BI Integration
- **Goal:** Xác minh Metabase đã đồng bộ với schema `mart` trong PostgreSQL và các dashboard cards query thành công.
- **Success Criteria:**
  - Metabase container healthy trên cổng `:3020`.
  - API query card trả về dữ liệu số liệu kinh doanh.

### Layer 7: Frontend Web UI (MANDATORY BROWSER TESTING)
- **Goal:** Kiểm tra giao diện người dùng trên cổng `:3010` qua trình duyệt thực tế (CDP Browser Automation).
- **Success Criteria:**
  - Chụp ảnh màn hình các trang:
    1. Workspace Studio (File Tree & Monaco YAML Editor)
    2. Transformation Studio (Model list, SQL View, Data Preview)
    3. Data Pipelines (DAG list & Run history)
    4. BI Dashboards (Metabase Embedded Analytics & Stat Cards)
  - Không có console crash hay blank page.
