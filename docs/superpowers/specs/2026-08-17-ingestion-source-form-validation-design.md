# Design Spec: Ingestion Source Form & Validation Enhancements

## 1. Context & Motivation

Form "Create Ingestion Source" cho phép người dùng khai báo các nguồn dữ liệu trích xuất (MySQL, PostgreSQL, Navision MS SQL, Filesystem, Custom Python) qua giao diện Web UI Declarative Platform. Nguồn sau đó được biên dịch thành mã Python sử dụng thư viện `dlt` (data load tool) và điều phối bởi Airflow.

Để hoàn thiện đối chiếu 1:1 với thư viện `dlt` và ngăn chặn các rủi ro vận hành dữ liệu, tài liệu này thiết kế các cải tiến:
1. Thêm trường `Source Schema` trên UI cho nhánh Database (MySQL / PostgreSQL).
2. Chặn lỗi logic trong validator khi kết hợp `write_disposition: "replace"` cùng `incremental_key`.
3. Chuẩn hóa format `primary_key` thành `list[str]` đồng nhất để tránh diff giả mạo khi tính hash plan.
4. Bảo toàn thuộc tính `source_type: "sql"` khi chỉnh sửa các resource khai báo thủ công.

---

## 2. Detailed Technical Design

### 2.1. Frontend UI: `SourceFormModal.tsx`

1. **Source Schema Input**:
   - Vị trí: Đặt trong khối `Database Configuration` (`sourceType === "database"`).
   - Layout: Bổ sung `<FormField label="Source Schema (optional)">`.
   - Placeholder:
     - Khi `dbEngine === "postgres"`: `e.g. public, crm, sales`
     - Khi `dbEngine === "mysql"`: `e.g. database_name / schema (optional)`
   - State binding: Gắn vào `sourceSchema` state sẵn có.
   - Initial data: Đảm bảo khi edit source, giá trị `initialData.spec.source_schema` được load chính xác vào state.

2. **Primary Key Normalization**:
   - Hiện tại: `primaryKey.includes(",") ? primaryKey.split(",").map(...) : primaryKey.trim()` khiến single key thành `str` và composite key thành `list[str]`.
   - Cải tiến: Đồng nhất convert sang `list[str]`:
     ```ts
     const normalizedPk = primaryKey
       .split(",")
       .map((k) => k.trim())
       .filter(Boolean);
     if (normalizedPk.length > 0) {
       spec.primary_key = normalizedPk;
     }
     ```
   - Áp dụng đồng bộ cho cả 3 nhánh: `database`, `navision`, `filesystem`.

3. **Preserve `source_type: "sql"`**:
   - Khi submit nhánh database: Nếu `initialData?.spec?.source_type === "sql"` và người dùng không đổi engine, giữ nguyên `spec.source_type = "sql"`, ngược lại dùng `dbEngine` (`mysql` | `postgres`).

---

### 2.2. Backend Validation: `backend/platform/app/bundle/validator.py`

1. **Chặn `replace` + `incremental_key`**:
   - Khi `write_disposition == "replace"` và `spec.get("incremental_key")` có giá trị:
     ```python
     if write_disposition == "replace" and spec.get("incremental_key"):
         errors.append(
             f"{r.path}: write_disposition=replace không thể kết hợp với incremental_key "
             f"(replace sẽ xoá toàn bộ bảng đích và chỉ nạp delta mới, gây mất dữ liệu cũ; "
             f"hãy đổi write_disposition sang 'append' hoặc 'merge')"
         )
     ```
   - Quy tắc áp dụng cho mọi source type có hỗ trợ incremental (`navision`, `mysql`, `postgres`, `sql`).

---

### 2.3. Test Plan & Verification

1. **Unit Tests (Backend `pytest`)**:
   - Vị trí: `backend/platform/tests/test_validator.py` (hoặc test suite validator tương ứng).
   - Test cases:
     - `test_validator_rejects_replace_with_incremental`: Nộp bundle chứa source `write_disposition: replace` và `incremental_key: updated_at` -> Validator trả lỗi chính xác.
     - `test_validator_allows_merge_with_incremental_and_pk`: Nộp bundle chứa `write_disposition: merge`, `incremental_key: updated_at`, `primary_key: ["id"]` -> Validator pass (0 lỗi).
     - `test_validator_allows_replace_without_incremental`: Nộp bundle chứa `write_disposition: replace` không có `incremental_key` -> Validator pass.

2. **Frontend & Manual Verification**:
   - Kiểm tra UI render đúng trường `Source Schema`.
   - Tạo source Postgres với schema `crm` -> Plan -> Kiểm tra compiled source có `schema='crm'`.
   - Tạo source với `primary_key: "id"` -> Kiểm tra YAML bundle sinh ra `primary_key: ["id"]`.
