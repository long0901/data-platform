# Thiết Kế Chi Tiết: Tối Ưu Hiệu Năng Trang `/postgres` (Backend & Frontend)

**Ngày tạo**: 2026-08-14  
**Trạng thái**: Approved  
**Phạm vi**: Backend `platform-api` (`catalog.py`, `api.py`, `main.py`) & Frontend `platform-web` (`@tanstack/react-query`, `providers.tsx`, dynamic Monaco, response compression).

---

## 1. Bối Cảnh & Vấn Đề

Khi chuyển từ môi trường demo sang quy mô dữ liệu thực tế (300GB – 700GB), kiến trúc hiện tại gặp 3 điểm nghẽn nghiêm trọng:

1. **`SELECT COUNT(*)` chạy không điều kiện trên Overview tab**:
   - Do kiến trúc MVCC của PostgreSQL, `COUNT(*)` luôn phải quét toàn bộ bảng (Seq Scan).
   - Với bảng hàng triệu dòng, câu lệnh sẽ chạm trần `statement_timeout = 10000ms` (10s) rồi trả về null, gây lãng phí kết nối và CPU.
2. **Không có Connection Pool**:
   - Mỗi hàm trong `catalog.py` tự mở kết nối mới qua `psycopg2.connect()`.
   - `build_ddl()` và `insert_row()` còn mở kết nối lồng.
   - Khi có tải đồng thời từ FastAPI (40 worker threads), số kết nối có thể vượt quá `max_connections = 100`, tranh chấp tài nguyên với Airflow, Celery Workers, dlt và dbt.
3. **Frontend thiếu cơ chế Cache & Deduplication**:
   - Chuyển đổi qua lại giữa các tab (Preview ↔ Overview ↔ Schema ↔ DDL) khiến component bị unmount và fetch lại từ đầu.
   - `pgColumns` bị gọi độc lập ở nhiều nơi.
   - Mutation (tạo/xóa bảng, insert row) không tự động làm mới cache quan hệ và dữ liệu.
4. **Kích thước Bundle & Payload mạng**:
   - Chưa nén gzip ở cả tầng API và Proxy.
   - Monaco Editor bị import tĩnh, làm tăng 621KB initial bundle của trang `/postgres`.

---

## 2. Kiến Trúc Giải Pháp Kỹ Thuật

### 2.1 Backend: `COUNT(*)` Có Điều Kiện (`catalog.py`)
- Định nghĩa ngưỡng `COUNT_EXACT_THRESHOLD = 100_000`.
- Trong hàm `overview(schema: str, table: str, exact: bool = False)`:
  - Lấy `reltuples` (ước tính ~0ms từ `pg_class`) và `pg_total_relation_size`.
  - Chỉ thực hiện `SELECT COUNT(*)` khi `exact=True` HOẶC `row_estimate < COUNT_EXACT_THRESHOLD`.
  - Nếu không thỏa mãn, gán `exact_row_count = None`.
- Endpoint `GET /api/pg/schemas/{schema}/tables/{table}/overview` nhận query parameter `exact: bool = False`.

### 2.2 Backend: Connection Pool An Toàn (`catalog.py`)
- Khởi tạo pool cấp module:
  ```python
  _POOL = psycopg2.pool.ThreadedConnectionPool(
      minconn=1,
      maxconn=10,
      options="-c statement_timeout=10000",
      connect_timeout=5,
      ...
  )
  ```
- Hàm `get_connection()` được viết lại bằng `@contextmanager`:
  - `getconn()` từ pool → `yield conn` → trong block `finally`: `conn.rollback()` và `putconn(conn)`.
  - Xử lý `psycopg2.OperationalError`: nếu connection bị đóng (ví dụ Postgres restart), loại bỏ connection hỏng và retry 1 lần.
  - Tách hàm con nội bộ `_list_columns(conn, schema, table)` để `build_ddl` và `insert_row` tái sử dụng connection hiện có, xóa bỏ hoàn toàn connection lồng.
  - Giữ nguyên chữ ký và cách dùng `with get_connection() as conn:` để tương thích 100% với các bài test mock hiện tại.

### 2.3 Frontend: React Query & Quản Lý Trạng Thái (`@tanstack/react-query`)
- Cài đặt `@tanstack/react-query`.
- Tạo `frontend/src/app/providers.tsx` chứa `QueryClientProvider` với cấu hình:
  - `staleTime: 30_000` (30 giây).
  - `retry: 1`.
  - Bọc `{children}` trong `frontend/src/app/layout.tsx`.
- Chuyển các hàm fetch trong `pgApi.ts` sang hỗ trợ `signal?: AbortSignal`.
- Cấu hình Query Keys:
  - `['pg', 'schemas']`
  - `['pg', 'tables', schema]` (enabled khi schema được mở rộng)
  - `['pg', 'columns', schema, table]`
  - `['pg', 'preview', schema, table, limit]`
  - `['pg', 'overview', schema, table, exact]`
  - `['pg', 'ddl', schema, table]`
- Xử lý Mutations & Invalidation:
  - Tạo/xóa bảng hoặc view → invalidate `['pg', 'tables', schema]`.
  - Tạo/xóa schema → invalidate `['pg', 'schemas']` và `['pg', 'tables', schema]`.
  - Insert dòng mới → invalidate `['pg', 'preview', schema, table]` và `['pg', 'overview', schema, table]`.
- Giảm giới hạn Preview mặc định từ 100 dòng về **50 dòng** (`DEFAULT_PREVIEW_LIMIT = 50`).

### 2.4 Nén Payload Mạng (Response Compression)
- Backend: Thêm `GZipMiddleware(minimum_size=1024)` vào FastAPI `main.py`.
- Next.js Proxy Route: Trong `src/app/api/[...path]/route.ts`, nếu client gửi `Accept-Encoding: gzip`, áp dụng nén qua `CompressionStream("gzip")`.

### 2.5 Dynamic Monaco & Prune Locale
- Tạo `frontend/src/components/LazyMonaco.tsx` sử dụng `next/dynamic` với `ssr: false` và fallback loader.
- Thay thế import tĩnh của `MonacoYaml` trong `DdlTab.tsx` và `CreateViewDialog.tsx`.
- Cập nhật script `scripts/copy-monaco-assets.mjs` để loại bỏ các gói ngôn ngữ thừa `nls.messages.*.js` nhằm tiết kiệm dung lượng assets.

---

## 3. Kế Hoạch Kiểm Thử & Nghiệm Thu

1. **Backend Tests**:
   - Kiểm tra `test_catalog.py`: bảng có estimate lớn không kích hoạt count, gọi với `exact=True` thì có count.
   - Kiểm tra connection pool: bắn 40 requests song song và xác nhận số kết nối trong PostgreSQL không vượt quá 10.
   - Kiểm tra restart PostgreSQL và xác nhận retry hoạt động trơn tru.
2. **Frontend Quality Gates**:
   - `npm run lint` & `npm run typecheck` đạt 0 lỗi.
3. **CDP Real-User Verification**:
   - Chuyển tab Preview ↔ Schema ↔ Overview ↔ DDL: xác nhận không bị fetch lại từ đầu.
   - Bảng Overview có nút "Đếm chính xác".
   - Thao tác Insert row: tab Preview tự động cập nhật dòng mới tức thì.
   - Chụp ảnh màn hình nghiệm thu đầy đủ vào `walkthrough.md`.
