# Design Spec: PostgreSQL Native RLS & Multi-Entity Entitlement Engine

- **Author**: Antigravity & User
- **Status**: Approved in Brainstorming / Ready for Implementation
- **Date**: 2026-08-20
- **Layer Impact**: `dwh`, `mart`, PostgreSQL 18 Security Engine, Declarative Bundle Schema, dbt Compiler, Frontend UI

---

## 1. Background & Problem Statement

Hệ thống Data Platform phục vụ dữ liệu đa pháp nhân (Multi-Legal Entity) đến từ nhiều nguồn khác nhau (Navision ERP, MySQL app, CRM, POS, E-commerce...). 
Trước đây, danh sách pháp nhân được định danh tĩnh trong các mô tả dự án ban đầu (15 Legal Entities của Navision). Tuy nhiên:
1. **Dynamic Scaling**: Doanh nghiệp liên tục mở rộng, thêm các chi nhánh/pháp nhân mới (thứ 16, 17...) hoặc sáp nhập các công ty con. Hệ thống **tuyệt đối không được hardcode số lượng hay danh sách enum pháp nhân**.
2. **Multi-Source Generalization**: Mỗi nguồn dữ liệu đặt tên mã đơn vị khác nhau (`company_name`, `branch_id`, `tenant_code`). Tầng Transform (`staging` $\to$ `dwh`) phải chuẩn hóa về một Canonical Entity Identifier duy nhất (`entity_code`).
3. **Enterprise Zero Data Leakage**: Khi người dùng hoặc BI Tool kết nối qua database role dùng chung (`bi_user`), PostgreSQL Native Row-Level Security (RLS) phải tự động cách ly dữ liệu theo đúng danh tính người dùng trong phiên làm việc (`app.current_user`) mà không làm ảnh hưởng đến quá trình ETL/ELT của `dbt_user` và `dlt_user`.

---

## 2. Core Architecture & Data Model

### 2.1. Dimension Models trong Schema `dwh`

1. **`dwh.dim_entity`** (Danh mục Pháp nhân / Đơn vị kinh doanh):
   ```sql
   CREATE TABLE IF NOT EXISTS dwh.dim_entity (
       entity_code VARCHAR(64) PRIMARY KEY,
       entity_name VARCHAR(255) NOT NULL,
       source_system VARCHAR(64) DEFAULT 'navision',
       is_active BOOLEAN DEFAULT TRUE,
       created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
   );
   ```

2. **`dwh.dim_user_entity_access`** (Ma trận Phân quyền Động - Dynamic Entitlement Matrix):
   ```sql
   CREATE TABLE IF NOT EXISTS dwh.dim_user_entity_access (
       user_id VARCHAR(128) NOT NULL,
       entity_code VARCHAR(64) NOT NULL REFERENCES dwh.dim_entity(entity_code) ON DELETE CASCADE,
       access_role VARCHAR(64) DEFAULT 'viewer',
       is_active BOOLEAN DEFAULT TRUE,
       valid_from TIMESTAMP WITH TIME ZONE,
       valid_to TIMESTAMP WITH TIME ZONE,
       created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
       PRIMARY KEY (user_id, entity_code)
   );

   CREATE INDEX IF NOT EXISTS idx_user_entity_access_lookup 
   ON dwh.dim_user_entity_access (user_id, entity_code) 
   WHERE is_active = TRUE;
   ```

### 2.2. Chuẩn Hóa Cột Canonical Entity trên Data Warehouse
Mọi bảng Fact và Mart phân tích (`dwh.fact_*`, `mart.*`) có chứa dữ liệu theo đơn vị/pháp nhân đều chuẩn hóa cột **`entity_code VARCHAR(64) NOT NULL`**. Tầng `staging` chịu trách nhiệm làm sạch và map từ các mã thô (`raw`) sang mã chuẩn này.

---

## 3. PostgreSQL 18 Native RLS & Session Context

### 3.1. Session Variable Context
Khi BI Gateway, REST API, hoặc User kết nối vào PostgreSQL:
```sql
SET LOCAL app.current_user = '<user_email_or_username>';
```
Biến `app.current_user` được gán cục bộ trong transaction và tự động reset khi connection trả về connection pool.

### 3.2. Helper Function: `dwh.get_current_user_entities()`
Hàm thực thi với quyền `SECURITY DEFINER` và đánh dấu `STABLE` để PostgreSQL tối ưu hóa kế hoạch thực thi câu lệnh và cache kết quả trong cùng một query execution plan:
```sql
CREATE OR REPLACE FUNCTION dwh.get_current_user_entities()
RETURNS TABLE (entity_code VARCHAR(64)) 
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = dwh, pg_temp
AS $$
  SELECT entity_code 
  FROM dwh.dim_user_entity_access
  WHERE user_id = NULLIF(current_setting('app.current_user', true), '')
    AND is_active = TRUE
    AND (valid_from IS NULL OR valid_from <= NOW())
    AND (valid_to IS NULL OR valid_to >= NOW());
$$;
```

### 3.3. Nguyên Tắc Bảo Mật & Phân Quyền Roles

1. **Nguyên tắc Fail-Secure**:
   - Nếu `app.current_user` chưa được thiết lập hoặc bằng chuỗi rỗng $\implies$ hàm trả về 0 dòng $\implies$ `bi_user` thấy 0 bản ghi, ngăn chặn hoàn toàn rò rỉ dữ liệu.
2. **Phân quyền Role Database**:
   - `bi_user`: Bắt buộc tuân thủ RLS Policy trên các bảng `dwh` và `mart`.
   - `dbt_user`, `dlt_user`, `airflow_user`, `postgres`: Bypass RLS để thực thi pipeline ETL/ELT toàn cục.
3. **Chính sách RLS Policy (PostgreSQL Native Policy)**:
   ```sql
   ALTER TABLE <schema>.<table> ENABLE ROW LEVEL SECURITY;

   CREATE POLICY p_entity_isolation ON <schema>.<table>
   FOR SELECT TO bi_user
   USING (
     entity_code IN (SELECT entity_code FROM dwh.get_current_user_entities())
   );
   ```

---

## 4. Declarative Bundle Schema & Compiler Integration

### 4.1. Cập Nhật ModelSpec (Pydantic Schema)
Trong `backend/platform/app/bundle/schema.py`:
```python
class ModelSpec(BaseModel):
    layer: Literal["staging", "dwh", "mart"]
    materialized: Literal["view", "table", "incremental"] | None = None
    sql: str
    indexes: list[IndexSpec] = Field(default_factory=list)
    rls: bool = False  # Bật RLS Multi-Entity Isolation
```

### 4.2. Tự Động Sinh dbt Post-Hooks trong dbt Compiler
Trong `backend/platform/app/compiler/dbt_compiler.py`:
Khi model có `spec.rls = True` và thuộc layer `dwh` hoặc `mart` (bảng `table` hoặc `incremental`), compiler tự động chèn dbt `post-hook`:
```sql
{{ config(
    materialized='table',
    post_hook=[
      "ALTER TABLE {{ this }} ENABLE ROW LEVEL SECURITY",
      "DROP POLICY IF EXISTS p_entity_isolation ON {{ this }}",
      "CREATE POLICY p_entity_isolation ON {{ this }} FOR SELECT TO bi_user USING (entity_code IN (SELECT entity_code FROM dwh.get_current_user_entities()))"
    ]
) }}
```

### 4.3. Cập Nhật Frontend UI
Trong `frontend/src/components/ui/ModelFormModal.tsx`:
- Bổ sung trường checkbox toggle: `Enable Row-Level Security (Multi-Entity RLS)`.
- Tự động hiển thị khi layer là `dwh` hoặc `mart`.

---

## 5. Kế Hoạch Khởi Tạo & Database Migration

1. **`backend/postgres/init/003_rls_init.sql`**:
   - Tạo các bảng `dwh.dim_entity` và `dwh.dim_user_entity_access`.
   - Tạo function `dwh.get_current_user_entities()`.
   - Cấp quyền `EXECUTE` function và `SELECT` các bảng mart cho `bi_user`.
   - Nạp các seed entity ban đầu (`LE_VN01`, `LE_SG01`, `LE_TH01`...) và test users (`alice_vn`, `bob_regional`, `charlie_all`).

---

## 6. Verification & Security Test Plan

1. **Unit Tests (Backend Platform)**:
   - `test_bundle_schema_rls.py`: Xác thực trường `rls: bool` trong ModelSpec, ngăn chặn `rls: true` trên layer `staging` (chỉ cho phép trên `dwh` và `mart`).
   - `test_dbt_compiler_rls.py`: Xác thực dbt compiler sinh chính xác post-hook RLS khi `rls: true`.

2. **Integration Security Tests (PostgreSQL 18 Engine)**:
   - **Test Case 1 (Fail-Secure)**: `bi_user` query khi chưa set session context $\implies$ 0 records.
   - **Test Case 2 (Single Entity)**: `alice_vn` (quyền `LE_VN01`) $\implies$ chỉ thấy dữ liệu `LE_VN01`.
   - **Test Case 3 (Multi-Entity)**: `bob_regional` (quyền `LE_VN01`, `LE_SG01`) $\implies$ thấy chính xác 2 entity.
   - **Test Case 4 (Pipeline Isolation)**: `dbt_user` chạy transform $\implies$ đọc ghi toàn bộ các entity bình thường.
   - **Test Case 5 (Dynamic Entity Addition)**: Thêm `LE_MY01` vào bảng entitlement $\implies$ User thấy ngay lập tức mà không cần migration DDL.

3. **E2E Browser Verification**:
   - Sử dụng Browser Automation Playwright kiểm tra Modal tạo/sửa model có checkbox RLS.
   - Chụp ảnh màn hình lưu vào artifact walkthrough.
