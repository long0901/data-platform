# 4-Layer Architecture Refactor & Intermediate Removal Design

## 1. Tổng Quan & Mục Tiêu

Theo High-Level Architecture (HLA) chuẩn của dự án Archetype Data Warehouse, Data Plane chỉ bao gồm đúng **4 layer dữ liệu**:
1. **`RAW`** (Landing Zone nạp từ dlt)
2. **`STAGING`** (Làm sạch, ép kiểu, deduplicate 1-1 từ raw bằng dbt)
3. **`DWH`** (Kho dữ liệu tập trung: Dimensions & Facts bằng dbt)
4. **`MART`** (Data Marts phục vụ nghiệp vụ, BI & Power BI bằng dbt)

Hệ thống hiện tại trước đây có khai báo thêm schema/layer `intermediate` và phân tách model thành `dimensions` / `facts` / `marts`. Thiết kế này cần được chuẩn hóa đồng bộ về đúng 4 layer trên toàn bộ hệ thống từ Database, Backend Compiler, Bundle Validation cho đến Frontend UI.

---

## 2. Kiến Trúc Data Plane & Ánh Xạ Schema (4 Layers)

| Layer | Chủ sở hữu (Owner) | Schema PostgreSQL | Mục đích & Materialization |
| :--- | :--- | :--- | :--- |
| **`RAW`** | `dlt_user` | `raw` | Dữ liệu gốc nguyên bản được nạp từ các nguồn (Navision, MySQL, Postgres, Files). *(Kèm các schema kỹ thuật nội bộ của dlt: `raw_staging`, `raw_smoke`, `raw_smoke_staging`)* |
| **`STAGING`** | `dbt_user` | `staging` | Transform 1-1 từ `raw`, chuẩn hóa tên cột, kiểu dữ liệu (`view`). |
| **`DWH`** | `dbt_user` | `dwh` | Toàn bộ bảng Core Data Warehouse: Dimensions & Facts (`table`). |
| **`MART`** | `dbt_user` | `mart` | Các bảng tổng hợp dữ liệu phục vụ báo cáo BI (`table`, cấp quyền `SELECT` cho `bi_user`). |

---

## 3. Chi Tiết Thay Đổi Kỹ Thuật

### 3.1. Database Schemas (PostgreSQL 18)
- **File khởi tạo** [002_schemas.sql](file:///home/cthuy/archetype/architype/backend/postgres/init/002_schemas.sql):
  - Xóa bỏ câu lệnh `CREATE SCHEMA IF NOT EXISTS intermediate AUTHORIZATION dbt_user;`.
  - Giữ nguyên các schema: `raw`, `raw_staging`, `raw_smoke`, `raw_smoke_staging`, `staging`, `dwh`, `mart`.
- **Database runtime**: Thực hiện migration/dọn dẹp schema `intermediate` (nếu đang tồn tại trong instance dev).

### 3.2. Backend Platform Engine & Compiler
1. **Pydantic Bundle Schema ([schema.py](file:///home/cthuy/archetype/architype/backend/platform/app/bundle/schema.py))**:
   - Cập nhật định nghĩa:
     ```python
     class ModelSpec(BaseModel):
         layer: Literal["staging", "dwh", "mart"]
         materialized: Literal["view", "table"] = "view"
         sql: str = ""
         ...
     ```
2. **Validator & Model Editor ([validator.py](file:///home/cthuy/archetype/architype/backend/platform/app/bundle/validator.py), [model_edit.py](file:///home/cthuy/archetype/architype/backend/platform/app/bundle/model_edit.py))**:
   - `_VALID_LAYERS = {"staging", "dwh", "mart"}`.
   - Thêm cơ chế tự động normalize/backward-compatibility khi parse bundle cũ:
     - `dimensions` $\to$ `dwh`
     - `facts` $\to$ `dwh`
     - `marts` $\to$ `mart`
     - `intermediate` $\to$ `dwh` (hoặc cảnh báo migrate).
3. **dbt Project Configuration ([dbt_project.yml](file:///home/cthuy/archetype/architype/backend/dbt/dbt_project.yml), [dbt_compiler.py](file:///home/cthuy/archetype/architype/backend/platform/app/compiler/dbt_compiler.py))**:
   - Cấu hình dbt project tinh giản:
     ```yaml
     models:
       archetype_dwh:
         staging:
           +schema: staging
           +materialized: view
         dwh:
           +schema: dwh
           +materialized: table
         mart:
           +schema: mart
           +materialized: table
     ```
   - Cập nhật ánh xạ compiler `_LAYER_SCHEMA = {"staging": "staging", "dwh": "dwh", "mart": "mart"}`.
4. **PostgreSQL Catalog & Lineage API ([catalog.py](file:///home/cthuy/archetype/architype/backend/platform/app/catalog.py), [dbt_manifest_lineage.py](file:///home/cthuy/archetype/architype/backend/platform/app/compiler/dbt_manifest_lineage.py))**:
   - `PROTECTED_SCHEMAS = {"raw", "raw_staging", "staging", "dwh", "mart"}` (xóa `intermediate`).
   - Cập nhật hàm lấy danh sách schema trong Catalog API: Mặc định lọc bỏ các schema kỹ thuật nội bộ của dlt (`raw_staging`, `raw_smoke`, `raw_smoke_staging`) để UI chỉ hiển thị 4 business layers sạch sẽ.

### 3.3. Frontend UI
1. **Model Form Modal ([ModelFormModal.tsx](file:///home/cthuy/archetype/architype/frontend/src/components/ui/ModelFormModal.tsx))**:
   - `const LAYERS = ["staging", "dwh", "mart"] as const;`
2. **Trang Quản lý Model dbt ([dbt/page.tsx](file:///home/cthuy/archetype/architype/frontend/src/app/dbt/page.tsx))**:
   - `const ORDERED_LAYERS = ["staging", "dwh", "mart"];`
   - Filter chips và phân nhóm danh sách model hiển thị đúng 3 nhóm: Staging, DWH, Mart.
3. **Lineage Graph ([LineageGraph.tsx](file:///home/cthuy/archetype/architype/frontend/src/components/LineageGraph.tsx))**:
   - Cập nhật bảng style cho các layer: `raw`, `staging`, `dwh`, `mart`.
4. **Cây Thư mục Schema ([SchemaTree.tsx](file:///home/cthuy/archetype/architype/frontend/src/components/postgres/SchemaTree.tsx), [postgres/page.tsx](file:///home/cthuy/archetype/architype/frontend/src/app/postgres/page.tsx))**:
   - Thứ tự hiển thị: `raw: 1`, `staging: 2`, `dwh: 3`, `mart: 4`, `public: 99`.
   - Ẩn `raw_staging` và `raw_smoke*` khỏi cây hiển thị mặc định.

### 3.4. Cấu Trúc Thư Mục Workspace Models & Seed Data
- Cấu trúc thư mục bundle model trong workspace sẽ được chuẩn hóa:
  ```text
  bundle/models/
  ├── staging/
  │   ├── stg_customers.yaml
  │   └── stg_orders.yaml
  ├── dwh/
  │   └── fact_orders_perf.yaml
  └── mart/
      └── mart_customer_orders.yaml
  ```
- Cập nhật các file model mẫu và ví dụ trong `examples/` và `workspace/`.

---

## 4. Kế Hoạch Kiểm Thử & Xác Thực (Verification Plan)

### 4.1. Automated Backend Tests
- Chạy toàn bộ test suite: `pytest backend/platform/tests/ -v`
- Kiểm tra các test liên quan đến bundle validation, dbt compile, manifest lineage, và catalog schema filtering.

### 4.2. Frontend Build
- Chạy lệnh build: `npm --prefix frontend run build`

### 4.3. Browser Automation & Visual Evidence (Playwright/CDP)
- Mở trình duyệt CDP kiểm tra thực tế:
  - Trang `/dbt`: Kiểm tra filter chips (Staging, DWH, Mart), mở Modal tạo Model mới kiểm tra dropdown Layer.
  - Trang `/postgres`: Kiểm tra cây SchemaTree hiển thị đúng thứ tự 4 layer và đã ẩn `raw_staging`/`raw_smoke`.
  - Chụp ảnh màn hình làm bằng chứng trực quan.
