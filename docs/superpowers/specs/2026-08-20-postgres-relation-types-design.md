# Thiết Kế Chi Tiết: Hỗ Trợ 4 Dạng Đối Tượng trong Postgres Studio (Table, View, Materialized View, Partitioned Table)

**Ngày lập:** 2026-08-20  
**Trạng thái:** Approved by User  
**Mục tiêu:** Mở rộng Postgres Studio nhận diện chính xác và hiển thị tối ưu cho 4 dạng đối tượng cơ sở dữ liệu chính: Bảng vật lý (`TABLE`), Khung nhìn ảo (`VIEW`), Khung nhìn vật lý hóa (`MATERIALIZED VIEW`) và Bảng phân vùng (`PARTITIONED TABLE`).

---

## 1. Yêu Cầu Chi Tiết Từng Dạng Đối Tượng

### 1. TABLE (`relkind = 'r'`)
- **Icon:** `Table2` (màu chính).
- **Overview:**
  - Card 1: Row Count (Estimate / Count Exact).
  - Card 2: Storage Size (Data + Indexes).
  - Card 3: System Metadata (Type: TABLE, Schema, Name, Owner).

### 2. VIEW (`relkind = 'v'`)
- **Icon:** `Eye` (màu lam).
- **Overview:**
  - Card 1: Storage Size: `0 B (Virtual Query)`.
  - Card 2: System Metadata (Type: VIEW, Schema, Name, Owner).
  - Card 3: **SQL View Definition:** Trình xem câu lệnh `SELECT ...` định nghĩa view ngay trên Overview.
- **Ràng buộc an toàn:** Không hiển thị nút "Insert Data", "Delete All Rows", "Add Column".

### 3. MATERIALIZED VIEW (`relkind = 'm'`)
- **Icon:** `Sparkles` ⚡ (màu vàng/hổ phách).
- **Overview:**
  - Card 1: Row Count (Estimate / Count Exact).
  - Card 2: Storage Size (kích thước dữ liệu đã materialize trên đĩa).
  - Card 3: System Metadata (Type: MATERIALIZED VIEW, Schema, Name, Owner).
  - Card 4: **SQL View Definition:** Trình xem câu lệnh SQL định nghĩa.
  - Action: Nút **"Refresh View"** gọi lệnh `REFRESH MATERIALIZED VIEW`.

### 4. PARTITIONED TABLE (`relkind = 'p'`)
- **Icon:** `Split` 🔀 (màu tím/chàm).
- **Overview:**
  - Card 1: Tổng số dòng (ước lượng tổng tất cả partition).
  - Card 2: Tổng dung lượng đĩa của toàn bộ bảng mẹ + các partitions con.
  - Card 3: Chiến lược phân vùng (Partition Strategy: `RANGE`, `LIST`, hoặc `HASH`).
  - Card 4: **Danh sách các Partitions con** kèm dung lượng từng partition.

---

## 2. Thay Đổi Mã Nguồn Cần Thực Hiện

1. **Backend (`backend/platform/app/catalog.py`):**
   - `list_relations`: Phân loại `relkind` thành `"table"`, `"view"`, `"materialized_view"`, `"partitioned_table"`.
   - `overview`: Truy vấn metadata chuyên sâu cho từng loại (view definition cho view/matview, child partitions cho partitioned table).
   - Thêm endpoint `POST /api/pg/schemas/{schema}/materialized-views/{table}/refresh` để refresh materialized view.

2. **Frontend:**
   - `frontend/src/lib/pgApi.ts`: Mở rộng interface `PgRelation` và `PgOverview`.
   - `frontend/src/components/postgres/SchemaTree.tsx`: Cập nhật icon cho từng loại relation (`Table2`, `Eye`, `Sparkles`, `Split`, `Shield`).
   - `frontend/src/components/postgres/OverviewTab.tsx`: Render các card thông tin tương ứng cho từng loại.
   - `frontend/src/components/postgres/PreviewTab.tsx` & `SchemaTab.tsx`: Ẩn các thao tác ghi dữ liệu đối với `view` / `materialized_view`.
