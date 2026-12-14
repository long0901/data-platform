# Design Spec: Allow Shared RAW Table Ingestion & Combobox Suggestions for Form

## 1. Context & Motivation

Trong kiến trúc ELT của thư viện `dlt` (data load tool), nhiều resource hoặc source khác nhau có thể cùng đổ dữ liệu vào một bảng đích trong schema `raw` (`apply_hints(table_name=...)`). Bảng sẽ tự động được khởi tạo nếu chưa có, và các nguồn sau sẽ tiếp tục nạp vào theo cơ chế `write_disposition` đã chọn (tự động schema-evolution thêm cột mới nếu có).

Tuy nhiên, nền tảng hiện tại có quy tắc ở tầng validator chặn 2 source khác nhau dùng trùng `dest_table`. Ngoài ra, giao diện form hiện tại yêu cầu người dùng phải tự gõ tay các thông tin như `Source Schema`, `Source Table`, `Incremental Column`, `RAW Destination Table`, `Primary Key`.

Tài liệu thiết kế này giải quyết 2 vấn đề:
1. Cho phép nhiều source cùng đổ vào 1 RAW table bằng cách loại bỏ quy tắc chặn trùng `dest_table` trong `validator.py`.
2. Chuyển đổi các trường trong `SourceFormModal.tsx` thành dạng Combobox (chọn gợi ý từ hệ thống hoặc tự do gõ giá trị mới) thông qua native `<input list="...">` + `<datalist>`.

---

## 2. Detailed Technical Design

### 2.1. Backend Validator: `backend/platform/app/bundle/validator.py`
- Xóa bỏ việc tích lũy và kiểm tra trùng `dest_table` trong hàm `validate_workspace`:
  - Xóa `dest_tables: dict[str, str] = {}`.
  - Xóa bỏ các block kiểm tra `if dest in dest_tables:` cho cả 3 nhóm source (`sql/database`, `filesystem`, `python`).

### 2.2. Backend dbt Compiler: `backend/platform/app/compiler/dbt_compiler.py`
- Hàm `compile_sources_yml` đã sử dụng `set[str]` để gom các `dest_names` và render danh sách `tables = sorted(dest_names)`.
- Đảm bảo khi nhiều source cùng ghi vào 1 `dest_table`, file `sources.yml` của dbt chỉ sinh ra đúng 1 entry bảng duy nhất dưới schema `raw`.

### 2.3. Frontend UI: `SourceFormModal.tsx`

1. **Data Fetching khi mở Modal**:
   - Khi modal mở ra, fetch đồng thời dữ liệu từ 2 API có sẵn:
     - `apiGet<{ sources: any[] }>("/api/workspace/sources")`
     - `pgListTables("raw")` từ `frontend/src/lib/pgApi.ts` (nếu lỗi hoặc chưa có schema raw, bắt lỗi im lặng và fallback về danh sách rỗng).

2. **Xây dựng danh sách gợi ý cho từng `<datalist>`**:
   - **`RAW Destination Table`** (`#dlt-dest-tables-list`):
     - Gom tất cả `spec.dest_table || spec.table || name` từ workspace sources + danh sách table từ `pgListTables("raw")` + `spec.dest_tables` của python sources.
     - Lọc bỏ trùng lặp (`Array.from(new Set(...)).sort()`).
   - **`Source Table Name`** (`#dlt-source-tables-list`):
     - Gom `spec.table` từ các source trong workspace, ưu tiên lọc theo connection hiện tại nếu connection đã được chọn.
   - **`Source Schema`** (`#dlt-source-schemas-list`):
     - Gom `spec.source_schema` từ các source trong workspace + các giá trị phổ biến (`public`, `dbo`, `sales`, `crm`).
   - **`Incremental Column`** (`#dlt-incremental-keys-list`):
     - Gom `spec.incremental_key` distinct từ các source trong workspace (`updated_at`, `occurred_at`, `created_at`, `id`, ...).
   - **`Primary Key`** (`#dlt-primary-keys-list`):
     - Gom `spec.primary_key` distinct từ các source trong workspace (chuyển đổi thành chuỗi format `"id"`, `"id, _legal_entity"` để hiển thị trong gợi ý).

3. **Gắn thuộc tính `list` vào `<Input>`**:
   - Gắn `list="dlt-dest-tables-list"` vào ô RAW Destination Table (áp dụng cho cả nhánh Database, Navision, Filesystem).
   - Gắn `list="dlt-source-tables-list"` vào ô Source Table Name.
   - Gắn `list="dlt-source-schemas-list"` vào ô Source Schema.
   - Gắn `list="dlt-incremental-keys-list"` vào ô Incremental Column.
   - Gắn `list="dlt-primary-keys-list"` vào ô Primary Key.

---

## 3. Test & Verification Plan

1. **Backend Tests (`pytest backend/platform/tests/`)**:
   - `test_bundle_schema.py`: Test nộp bundle chứa 2 source cùng `dest_table` (ví dụ `mysql_src` và `pg_src` cùng ghi vào `dest_table: "shared_orders"`) ➔ `validate_workspace` trả về 0 lỗi.
   - `test_compilers.py`: Test `compile_sources_yml` với 2 source cùng `dest_table` ➔ sinh ra đúng 1 entry `shared_orders` trong `sources.yml`.
2. **Frontend Build & UI Testing**:
   - Chạy `npm run build` xác nhận không có lỗi TypeScript.
   - Rebuild container `platform-web` và chạy kịch bản kiểm thử trình duyệt CDP:
     - Mở modal Create Ingestion Source.
     - Kiểm tra các phần tử `<datalist>` tồn tại và gắn đúng `list` ID.
     - Nhập và chọn thử từ gợi ý.
     - Chụp screenshot bằng chứng trực quan.
