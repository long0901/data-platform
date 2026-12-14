# Ingestion Studio (`/dlt`) Refactor Specification

- **Date:** 2026-09-04
- **Topic:** Tái cấu trúc trang Database Sources (`/dlt`) sang chuẩn Master-Detail Studio đồng bộ với Pipelines Studio (`/pipelines`) và Transformation Studio (`/dbt`).

---

## 1. Mục tiêu & Vấn đề Cần Giải Quyết

### Vấn đề hiện tại
- Trang `/dlt` hiện tại sử dụng giao diện danh sách bảng và accordion đơn điệu, không có sơ đồ phụ thuộc (Lineage Graph), không có thanh sidebar cây nguồn dữ liệu (Sources Tree).
- Người dùng khi muốn xem chi tiết phải chuyển sang trang con `/dlt/[source]`, gây đứt đoạn luồng làm việc và thiếu tính đồng nhất với 2 phân hệ Studio cốt lõi của nền tảng là `/pipelines` và `/dbt`.

### Mục tiêu thiết kế mới
- Xây dựng lại `/dlt` thành **Ingestion Studio** hoàn chỉnh theo mô hình **Master-Detail Layout**:
  1. **Cột trái (Master Sidebar)**:
     - Search bar lọc nhanh sources/tables.
     - Nút "+ New Source" và nút Refresh đồng bộ.
     - Cây danh mục phân nhóm theo từng **Database Connection** (`mssql_analytics`, `mysql_analytics`, `pg_analytics`...), hỗ trợ đóng/mở (collapsible) và ghi nhớ trạng thái.
     - Bên trong mỗi Connection hiển thị danh sách các **Table Sources** kèm trạng thái nạp (`success`, `running`, `ready`).
     - Khối **Run History** ở chân sidebar hiển thị lịch sử các lần chạy nạp liệu gần nhất.
  2. **Khung chính bên phải (Detail Studio Panel)**:
     - **Header**: Breadcrumb điều hướng, tên Source, Destination Table (`raw.<table_name>`), trạng thái, cùng bộ nút hành động chuẩn: `Show/Hide Lineage`, `Test Run (Smoke)`, `Trigger Run (Production)`, `Edit`, `Delete`.
     - **Khu vực trên (Lineage Graph)**: Tích hợp trực tiếp `<LineageGraph />`, hiển thị dòng chảy dữ liệu từ Connector Nguồn $\to$ Bảng `raw` $\to$ Mô hình `staging` downstream $\to$ `dwh` $\to$ `mart`.
     - **Khu vực dưới (4 Studio Tabs)**:
       - **Tab 1: Overview & Mapping**: Cấu hình source table, dest table, primary key, incremental key, write disposition (`merge`/`append`/`replace`).
       - **Tab 2: Data Preview**: Truy vấn và hiển thị bảng dữ liệu thực tế từ schema `raw` (hoặc `raw_smoke` khi test).
       - **Tab 3: Source YAML**: Trình soạn thảo Monaco Editor hiển thị và hỗ trợ xem file cấu hình YAML chuẩn.
       - **Tab 4: Execution & Logs**: Nhật ký các gói nạp liệu dlt (`_dlt_loads`), số lượng bản ghi nạp, thời gian chạy và Drawer xem log chi tiết.

---

## 2. Kiến Trúc & Component Tái Sử Dụng (Shared Components)

Để đảm bảo nguyên tắc *"dùng chung chuẩn theo page pipeline, sau này chỉnh gì thì các page khác cũng đồng bộ theo"*, Ingestion Studio sẽ tái sử dụng trực tiếp các core components:

1. `<LineageGraph />` (`frontend/src/components/LineageGraph.tsx`): Đồ thị Interactive DAG có pan, zoom, expand, highlight node và lọc upstream/downstream.
2. `<LazyMonaco />` (`frontend/src/components/LazyMonaco.tsx`): Monaco YAML Editor với block indentation và syntax highlight.
3. `<ExecutionRunsDrawer />` (`frontend/src/components/ExecutionRunsDrawer.tsx`): Drawer trượt từ cạnh phải xem log execution thời gian thực.
4. `<StatusBadge />` (`frontend/src/components/ui/StatusBadge.tsx`): Hiển thị trạng thái màu sắc chuẩn (`success`, `running`, `warning`, `danger`).
5. `<SourceFormModal />` & `<SourceRunConfirmModal />`: Modal thêm/sửa source và modal xác nhận chạy Test Run (Smoke) / Production Run.
6. `<ConfirmDangerDialog />`: Modal xác nhận xóa source an toàn thông qua Declarative Plan/Apply zipper engine.

---

## 3. Điều Hướng & Trạng Thái (URL State Synchronization)

- Cập nhật URL search param: `/dlt?source=<source_name>&tab=<tab_key>`
- Khi click chọn một Table Source trên Sidebar:
  - Cập nhật query URL mà không làm tải lại trang (shallow routing).
  - Tự động highlight node tương ứng trên Lineage Graph và nạp dữ liệu chi tiết cho 4 Tabs.
  - Hỗ trợ back/forward của trình duyệt và bookmark trực tiếp vào source mong muốn.

---

## 4. Kế Hoạch Xác Minh (Verification Gate)
- **Code validation**: `npm run build` không có lỗi TypeScript hay Linting.
- **Browser Automation (MANDATORY GATE)**: Dùng Puppeteer tự động duyệt `/dlt`, tương tác mở đóng Connection group, chọn Table Source, chuyển các tabs (Overview, Data Preview, Source YAML, Execution & Logs) và chụp ảnh màn hình làm bằng chứng trực quan.
