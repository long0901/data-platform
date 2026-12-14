# Thiết kế Kỹ thuật: Đồng bộ Giao diện Trang Pipelines (`/pipelines`) với Ingestion Hub (`/dlt`) & Tối ưu DRY

- **Mục tiêu**: Nâng cấp giao diện trang danh sách Pipelines (`/pipelines`) đồng bộ hoàn toàn với phong cách trực quan, hiện đại của trang Ingestion Hub (`/dlt`), bổ sung hàng 4 thẻ KPI Metrics, thanh tìm kiếm `TableToolbar`, bọc bảng danh sách trong `SectionTableCard`, và trích xuất các hàm/tiện ích dùng chung giữa 2 trang.

---

## 1. Thiết kế Giao diện Trang Pipelines (`/pipelines`)

### 1.1. Hàng 4 Thẻ KPI Metrics (Top Stat Cards)
- **Thẻ 1 — TOTAL PIPELINES**:
  - Giá trị: Tổng số pipeline DAGs trong workspace (ví dụ: `1 Pipeline`).
  - Icon: `Network` (màu xanh dương).
- **Thẻ 2 — ACTIVE PIPELINES**:
  - Giá trị: Số lượng DAG đang ở trạng thái Active (ví dụ: `1 Active` / `0 Paused`).
  - Icon: `Activity` (màu xanh lá).
- **Thẻ 3 — SOURCES ASSIGNED**:
  - Giá trị: Tổng số DLT Ingestion sources được gán vào các pipeline (ví dụ: `2 Sources`).
  - Icon: `Database` (màu xanh dương).
- **Thẻ 4 — DBT MODELS MANAGED**:
  - Giá trị: Tổng số dbt models được các pipeline quản lý & build (ví dụ: `3 Models`).
  - Icon: `Layers` (màu hổ phách).

### 1.2. Thanh Công cụ Tìm kiếm & Lọc (`TableToolbar`)
- Sử dụng component dùng chung `TableToolbar`:
  - Ô input tìm kiếm nhanh theo: Tên DAG/Pipeline, Lịch chạy (Schedule cron), Tên Source phụ thuộc, hoặc thẻ dbt selector tag (`tag:sales`).
  - Nút **Refresh** có icon xoay và trạng thái loading mượt mà.

### 1.3. Bảng Danh sách Bọc trong `SectionTableCard`
- Bọc toàn bộ bảng trong `SectionTableCard` với tiêu đề `Configured Orchestration Pipelines` và badge hiển thị số lượng pipeline sau khi filter.
- Các cột dữ liệu:
  1. **PIPELINE / DAG**: Tên pipeline kèm link trực tiếp đến trang chi tiết `/pipelines/[dag]`.
  2. **SCHEDULE**: Hiển thị cron biểu diễn trực quan (ví dụ: `Every 5 minutes` kèm badge cron `*/5 * * * *`).
  3. **COMPOSITION**: Thẻ badge tóm tắt số nguồn DLT (`2 sources`) và dbt selector (`dbt: tag:sales`).
  4. **STATUS**: `StatusBadge` rõ ràng (`Active` xanh lá, `Paused` xám, `Running` xanh dương).
  5. **NEXT RUN**: Thời gian lần chạy kế tiếp hoặc `Manual Trigger`.
  6. **ACTIONS**: Cụm nút hành động chuẩn hóa (`Detail`, `Trigger`, `Pause/Resume`, `Edit`, `Delete`).

---

## 2. Tiện ích Dùng Chung (Shared Utilities)

1. **`frontend/src/lib/search.ts`**:
   - Hàm tiện ích `filterItems<T>(items: T[], query: string, extractText: (item: T) => (string | null | undefined)[]): T[]`
   - Dùng chung cho cả `/dlt` và `/pipelines` để lọc dữ liệu client-side chuẩn xác.
2. **`frontend/src/lib/format.ts`**:
   - Hàm diễn giải cron human-friendly `humanizeCron(cron: string): string`.

---

## 3. Kế hoạch Kiểm thử (Verification Plan)
- Typecheck (`tsc --noEmit`) và Lint: 0 errors.
- Build frontend và Rebuild Docker container.
- Chạy kiểm thử trình duyệt CDP Playwright và chụp ảnh màn hình nghiệm thu `/pipelines` với đầy đủ KPI Cards, Search Toolbar và TableCard.
