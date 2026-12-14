# Design Spec: Live E2E Data Pipeline — MySQL to PostgreSQL DWH with 5-Minute Schedule

**Mục tiêu**: Chứng minh dòng dữ liệu nghiệp vụ thật (Real Data Flow) chảy xuyên suốt nền tảng:
- Nguồn MySQL (`customers`, `orders`) $\rightarrow$ 2 dlt pipelines (Incremental Merge theo `updated_at`) $\rightarrow$ PostgreSQL 18 `raw` $\rightarrow$ dbt models (`stg` $\rightarrow$ `mart`) $\rightarrow$ DAG `demo_customer_sales` lặp mỗi 5 phút (`*/5 * * * *`).
- Tự động sinh dữ liệu mới giữa các chu kỳ để chứng minh tính năng Incremental Ingestion và Data Refresh trong Data Mart.

---

## 1. Kiến Trúc Dữ Liệu Thực Nghiệm

```mermaid
flowchart LR
    subgraph MySQL ["MySQL (source-mysql: orders_db)"]
        MC["customers (8+ rows)"]
        MO["orders (20+ rows)"]
    end

    subgraph DLT ["dlt Ingestion (Celery Worker)"]
        DC["dlt_customers_src"]
        DO["dlt_orders_src"]
    end

    subgraph RAW ["PostgreSQL DWH: raw"]
        RC["raw.customers"]
        RO["raw.orders"]
    end

    subgraph DBT ["dbt Transformations (archetype)"]
        SC["staging.stg_customers"]
        SO["staging.stg_orders"]
        MC_MART["marts.mart_customer_orders"]
    end

    MC -->|merge on updated_at| DC --> RC
    MO -->|merge on updated_at| DO --> RO
    RC --> SC
    RO --> SO
    SC --> MC_MART
    SO --> MC_MART
```

---

## 2. Các Thành Phần Triển Khai

### 2.1 MySQL Source Seed & Generator
- `scripts/e2e_customer_seed.sql`: Tạo và nạp 8 khách hàng (`VN`, `US`, `JP`) và 20 đơn hàng mẫu ban đầu.
- `scripts/e2e_gen_orders.sh [N]`: Script sinh $N$ đơn hàng mới kèm thời gian `NOW()` để kiểm tra incremental.

### 2.2 Declarative Demo Bundle (`examples/e2e_demo_bundle/`)
- `system.yaml`: Hệ thống khai báo chuẩn.
- `sources/customers_src.yaml`: Ingestion source cho bảng `customers` (`write_disposition: merge`, `incremental_key: updated_at`, `primary_key: customer_id`).
- `sources/orders_src.yaml`: Ingestion source cho bảng `orders` (`write_disposition: merge`, `incremental_key: updated_at`, `primary_key: order_id`).
- `models/staging/stg_customers.yaml`: Staging model đọc từ `{{ source('raw', 'customers') }}` (tag: `sales`).
- `models/staging/stg_orders.yaml`: Staging model đọc từ `{{ source('raw', 'orders') }}` (tag: `sales`).
- `models/marts/mart_customer_orders.yaml`: Data Mart tổng hợp doanh thu và số lượng đơn hàng theo quốc gia (tag: `sales`).
- `dag.yaml`: Airflow DAG `demo_customer_sales` với `schedule: '*/5 * * * *'`, `dlt_sources: [customers_src, orders_src]`, `dbt_selector: 'tag:sales'`.

### 2.3 Orchestrator & Live Validation (`scripts/e2e_real.sh`)
- Nạp dữ liệu seed vào MySQL.
- Nén và nộp bundle qua `POST /api/plan` $\rightarrow$ `POST /api/apply`.
- Chạy $\ge 3$ chu kỳ (Chu kỳ 1: Initial Load; Chu kỳ 2: +5 orders; Chu kỳ 3: +10 orders).
- Ghi nhận và so sánh số dòng giữa MySQL, `raw.orders`, và `mart.mart_customer_orders`.

### 2.4 Bằng Chứng Trực Quan & Báo Cáo (`scripts/e2e_real_ui.mjs`)
Chụp 9 ảnh màn hình Playwright chuẩn độ phân giải $1440 \times 900$:
- `s01_mysql_source.png`: Dữ liệu nguồn MySQL.
- `s02_workspace_plan_diff.png`: Bảng Diff trước khi Apply.
- `s03_workspace_apply_history.png`: Lịch sử Apply phiên bản demo.
- `s04_pipelines_dag_schedule.png`: DAG `demo_customer_sales` với lịch 5 phút.
- `s05_dlt_task_logs.png`: Logs dlt trích xuất số dòng nạp.
- `s06_dbt_build_results.png`: Kết quả build dbt per-node.
- `s07_postgres_mart_data.png`: Bảng `mart.mart_customer_orders` hiển thị số liệu.
- `s08_dbt_lineage_graph.png`: Biểu đồ Lineage Graph từ raw $\rightarrow$ staging $\rightarrow$ mart.
- `s09_pipelines_incremental_runs.png`: Danh sách các runs hoàn thành liên tiếp.
- `REPORT.md`: Bảng dữ liệu delta thực nghiệm qua 3 chu kỳ.
