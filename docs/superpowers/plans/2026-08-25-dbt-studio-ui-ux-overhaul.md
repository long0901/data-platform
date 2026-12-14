# Implementation Plan: dbt Studio UI/UX Overhaul & Modern Master-Detail Redesign

**Goal:** Tái cấu trúc toàn diện trang `dbt — Transformation Models` (`/dbt`), khắc phục triệt để sự mất cân đối không gian, rối rắm phân cấp thông tin và tối ưu hóa không gian cho SQL Editor / Data Preview Grid / Tests.

## Proposed Changes

### 1. Collapsible Lineage Graph
- Thêm state `showLineage` (boolean, lưu vào localStorage hoặc mặc định true/false).
- Nút toggle trong PageHeader: `[ Ẩn Lineage Graph / Hiện Lineage Graph ]` với icon trực quan.
- Khi mở, đồ thị có chiều cao hợp lý (240px) thay vì chiếm 40-50% màn hình.

### 2. Master-Detail Layout (Fixed Sidebar + Flex Workspace)
- Sidebar bên trái: Chiều rộng cố định `w-72` (288px) hiển thị danh mục Model phân tầng (Staging, DWH, Mart), tìm kiếm và đếm số lượng.
- Main Workspace bên phải: Chiếm toàn bộ phần còn lại (`flex-1 min-w-0`), giúp Data Preview Grid hiển thị đủ 12 cột mà không bị bóp nghẹt.

### 3. Unified Model Header & Action Bar
- Đưa Header định danh lên đầu Main Workspace:
  - Tên Model lớn, rõ ràng kèm icon layer.
  - Layer Badge (`STAGING`, `DWH`, `MART`), Materialization Badge (`view`, `table`, `incremental`).
  - Đường dẫn file: `models/dwh/fact_unified_sales.sql`.
  - Cụm nút hành động chính góc phải: `[ Build ]`, `[ Run Test ]`, `[ Edit Model ]`, `[ Delete ]`.
- Loại bỏ nút `Preview` terminal gây nhầm lẫn với tab `Data Preview`.

### 4. Streamlined Tabs & Sleek Jinja Toolbar
- 4 Tabs chuyển đổi rõ ràng:
  - `📝 SQL Editor` (Definition SQL)
  - `⚡ Compiled SQL`
  - `📊 Data Preview`
  - `🛡️ Quality & Tests`
- `DbtJinjaToolbar`: Chuyển thành thanh bar 1 hàng siêu gọn nằm ngay trên editor.

## Verification Plan
- Chạy Puppeteer chụp ảnh toàn bộ các trạng thái sau khi cải tạo.
- Kiểm tra tính tương thích responsive trên 1440px và 1080px.
- Cập nhật báo cáo `walkthrough.md`.
