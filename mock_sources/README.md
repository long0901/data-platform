# Mock Data Sources Environment (Test Ingestion Sources)

Thư mục này chứa môi trường Docker biệt lập cung cấp 3 cơ sở dữ liệu nguồn giả lập (**MySQL**, **MS SQL Server**, **PostgreSQL**) dùng để kiểm thử tính năng Ingestion (dlt) và Data Pipeline trong Archetype.

---

## 🚀 Khởi Động & Dừng Môi Trường

### 1. Khởi động nhanh (1-click)
```bash
./mock_sources/start.sh
# Hoặc:
cd mock_sources && docker compose up -d
```

### 2. Dừng môi trường
```bash
./mock_sources/stop.sh
# Hoặc:
cd mock_sources && docker compose down
```

---

## 🗄️ Thông Tin Kết Nối & Dữ Liệu Mẫu

### 1. MySQL (`mysql_mock`)
- **Host (ngoài máy thật / WSL)**: `localhost:3306`
- **Host (nội bộ Docker / Airflow worker)**: `mysql_mock:3306`
- **User / Password**: `dataplatform` / `123456`
- **Database**: `analytics`
- **Các bảng có sẵn**:
  - `sales_orders`: (`order_id`, `customer_name`, `order_date`, `amount`, `status`, `branch_id`, `created_at`, `updated_at`)
  - `customers`: (`customer_id`, `full_name`, `email`, `phone`, `city`, `created_at`, `updated_at`)
  - `products`: (`product_id`, `product_name`, `category`, `unit_price`, `stock_quantity`, `updated_at`)
  - TimeSheet dataset: `employees`, `projects`, `project_assignments`, `timesheets`
- **Connection URI (Airflow / dlt worker)**:
  ```env
  PLATFORM_CONN_MYSQL_ANALYTICS=mysql+pymysql://dataplatform:123456@mysql_mock:3306/analytics
  ```

---

### 2. MS SQL Server (`mssql_mock`)
- **Host (ngoài máy thật / WSL)**: `localhost:1433`
- **Host (nội bộ Docker / Airflow worker)**: `mssql_mock:1433`
- **User / Password**: `sa` / `Archetype123!`
- **Database**: `analytics`
- **Các bảng có sẵn**:
  - `dbo.sales_orders`: (`order_id`, `customer_name`, `order_date`, `amount`, `region`, `branch_id`, `created_at`, `updated_at`)
  - `dbo.hcm_orders`: (`order_id`, `customer_name`, `order_date`, `amount`, `branch_id`, `updated_at`)
  - `dbo.users`: (`user_id`, `username`, `email`, `department`, `created_at`, `updated_at`)
  - TimeSheet dataset: `employees`, `projects`, `project_assignments`, `timesheets`
- **Connection URI (Airflow / dlt worker)**:
  ```env
  PLATFORM_CONN_MSSQL_ANALYTICS=mssql+pymssql://sa:Archetype123!@mssql_mock:1433/analytics
  ```

---

### 3. PostgreSQL Source (`postgres_mock`)
- **Host (ngoài máy thật / WSL)**: `localhost:25432`
- **Host (nội bộ Docker / Airflow worker)**: `postgres_mock:5432`
- **User / Password**: `platform_user` / `platform`
- **Database**: `dwh`
- **Các bảng có sẵn**:
  - `public.analytics_users`: (`id`, `username`, `email`, `role`, `is_active`, `created_at`, `updated_at`)
  - `public.app_events`: (`event_id`, `user_id`, `event_type`, `metadata`, `occurred_at`)
  - TimeSheet dataset: `public.employees`, `public.projects`, `public.project_assignments`, `public.timesheets`
- **Connection URI (Airflow / dlt worker)**:
  ```env
  PLATFORM_CONN_PG_ANALYTICS=postgresql+psycopg2://platform_user:platform@postgres_mock:5432/dwh
  ```

---

## 🔒 Cấu Hình `platform-connections.env`
Trong thư mục gốc dự án, file `platform-connections.env` cấu hình như sau:

```env
# Platform Connections (Secret-by-Reference for worker)
PLATFORM_CONN_MYSQL_ANALYTICS=mysql+pymysql://dataplatform:123456@mysql_mock:3306/analytics
PLATFORM_CONN_MSSQL_ANALYTICS=mssql+pymssql://sa:Archetype123!@mssql_mock:1433/analytics
PLATFORM_CONN_PG_ANALYTICS=postgresql+psycopg2://platform_user:platform@postgres_mock:5432/dwh
```
