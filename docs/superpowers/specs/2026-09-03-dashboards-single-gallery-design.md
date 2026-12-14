# Specification: Tối Giản Hóa /dashboards Thành Single-View Dashboard Gallery (0 Tab, Zero-Fluff)

## 1. Mục Tiêu
Loại bỏ hoàn toàn kiến trúc 3 tab phân mảnh và các thông tin kỹ thuật dư thừa (bảng schema duplicate, thông số host/port/user connection string, card gateway rườm rà). Đưa trang `/dashboards` về đúng một màn hình duy nhất: **Dashboard Gallery** trực quan, gọn gàng, vào là thấy ngay danh sách báo cáo kinh doanh và nút mở Metabase Studio.

---

## 2. Thiết Kế Giao Diện (Single Screen, 0 Tab)

### 2.1 Header
- **Icon**: `BarChart3`
- **Tiêu đề**: `Dashboards`
- **Mô tả ngắn**: `Curated analytical dashboards powered by PostgreSQL data marts.`
- **Bên phải**:
  - Badge trạng thái: `🟢 Metabase Live (:3020)` (nếu healthy) hoặc `🟠 Initializing...`
  - Nút Primary: `Open Metabase Studio ↗` (mở trang chủ Metabase Studio port 3020)

### 2.2 Thanh Công Cụ (Search & Quick Filter)
- Ô tìm kiếm: `Search dashboards by name or tag...`
- Tag lọc nhanh: `All`, `Executive`, `Sales`, `Operations`.

### 2.3 Lưới Thẻ Dashboard (Cards Grid)
- **Thẻ Dashboard Báo Cáo**:
  - Tiêu đề: Tên Dashboard (ví dụ: *E-commerce & Regional Revenue Insights*)
  - Badge danh mục: *Executive & Revenue*
  - Mô tả nghiệp vụ ngắn gọn
  - Nguồn dữ liệu (Source Model): Tag nhỏ `mart.mart_regional_sales`
  - Trạng thái: `dbt fresh sync`
  - Hành động chính: Nút `Open in Metabase Studio ↗` (mở thẳng dashboard đó trên tab mới).
- **Thẻ Tạo Mới (`+ Create New Dashboard`)**:
  - Khung viền nét đứt nhẹ nhàng, icon tạo mới.
  - Mô tả: Mở trình soạn thảo trực quan của Metabase để tạo câu hỏi và lắp ghép dashboard mới.
  - Nút hành động: `Launch Studio Designer ↗`.

---

## 3. Loại Bỏ Các Thành Phần Thừa
- Xóa bỏ hệ thống 3 Tab (`marts`, `dashboards`, `gateway`).
- Xóa bỏ bảng danh mục `mart` (đã có ở `/postgres` và `/dbt`).
- Xóa bỏ bảng thông số kết nối Postgres (`host, port, db, user, copy buttons`).
- Xóa bỏ các card giải thích kiến trúc gateway.

---

## 4. Kế Hoạch Xác Thực (Verification Plan)
1. Cập nhật `frontend/src/app/dashboards/page.tsx`.
2. Kiểm tra `npm --prefix frontend run build` đạt 0 lỗi.
3. Chạy Playwright chụp ảnh giao diện mới trên cổng 3010, lưu bằng chứng vào artifact directory.
