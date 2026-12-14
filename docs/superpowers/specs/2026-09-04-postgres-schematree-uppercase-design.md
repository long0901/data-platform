# Đặc Tả Thiết Kế: Hiển Thị In Hoa Tên Schema Trên Sidebar Cây Thư Mục Postgres

## 1. Mục Tiêu (Goals)
- Tối ưu hóa phân cấp thị giác trên thanh Sidebar cây thư mục PostgreSQL (`/postgres`):
  - Hiển thị tên các schema/layer (`raw`, `staging`, `dwh`, `mart`, `ai`, `public`, v.v.) bằng chữ in hoa (**RAW**, **STAGING**, **DWH**, **MART**, **AI**, **PUBLIC**) với typography sắc nét (`uppercase tracking-wider font-semibold text-xs`).
  - Đồng bộ phong cách trực quan với tiêu đề nhóm `SCHEMAS` ngay phía trên.
  - Tuyệt đối an toàn cho hệ thống: Chỉ thay đổi lớp hiển thị CSS trên thanh Sidebar, giữ nguyên giá trị chuỗi gốc (`schema.name` dạng lowercase) cho toàn bộ API calls, logic selection, routing URL, cũng như tiêu đề Header / Breadcrumb.

---

## 2. Chi Tiết Kỹ Thuật (Technical Design)

### 2.1. Tệp Mục Tiêu
- `frontend/src/components/postgres/SchemaTree.tsx`

### 2.2. Điều Chỉnh Giao Diện (UI Styling)
Tại thành phần hiển thị node schema trong `SchemaTree.tsx`:
```tsx
// Trước:
<span className="truncate text-13 font-medium text-text-secondary">{schema.name}</span>

// Sau:
<span className="truncate text-xs font-semibold uppercase tracking-wider text-text-secondary">
  {schema.name}
</span>
```

### 2.3. Đảm Bảo Tính Toàn Vẹn Hệ Thống (Integrity & Non-functional Requirements)
- **Data & Selection Integrity**: Giá trị `schema.name` khi click toggle node hoặc chọn schema (`onSelect({ schema: schema.name })`), mở dropdown action menu (`onOpenCreateTable(schema.name)`, `onOpenDropSchema(schema.name)`), query cache (`queryKey: ["pg", "tables", schema.name]`) hoàn toàn không bị biến đổi chuỗi, giữ nguyên dạng chuỗi thật từ database PostgreSQL.
- **Search & Filter**: Logic tìm kiếm `filteredRels` và lọc schema theo `query` vẫn dùng `schema.name.toLowerCase().includes(query)` hoạt động chính xác không phân biệt hoa thường.
- **Visual Consistency**:
  - Trạng thái `isSchemaSelected`: Tiếp tục thừa hưởng `text-primary` với nền `bg-primary-light` khi schema đang được chọn.
  - Trạng thái hover: Giữ nguyên `hover:bg-bg`.
  - Icon `Lock` (cho schema hệ thống/bảo vệ) và icon `ChevronDown`/`ChevronRight` giữ nguyên tỷ lệ và căn lề.

---

## 3. Kế Hoạch Xác Minh & Kiểm Thử (Verification Plan)

### 3.1. Build & Lint Check
- Chạy `npm run build` trong thư mục `frontend/` để đảm bảo không có lỗi type hoặc cú pháp.

### 3.2. Browser Automation & Visual Evidence (MANDATORY GATE per AGENTS.md)
- Khởi chạy subagent kiểm thử trình duyệt CDP/Playwright hoặc script Puppeteer truy cập `http://localhost:3000/postgres`.
- Thao tác mô phỏng người dùng thật:
  - Kiểm tra thanh sidebar hiển thị đầy đủ các schema `RAW`, `STAGING`, `DWH`, `MART`, `AI`, `PUBLIC`.
  - Click mở rộng một schema (ví dụ `raw` hoặc `mart`) để bung danh sách bảng/view.
  - Chọn một bảng để xác nhận Header và Breadcrumb vẫn hiển thị chính xác tên bảng/schema.
- Chụp ảnh màn hình bằng chứng thực tế và nhúng vào báo cáo nghiệm thu `walkthrough.md`.
