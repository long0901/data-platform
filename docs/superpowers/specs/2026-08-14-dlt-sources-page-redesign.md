# Design Spec: Redesign Trang `/dlt` (Ingestion Sources) & UI Kit Dùng Chung

- **Ngày**: 2026-08-14
- **Trạng thái**: Chờ duyệt (Pending Review)
- **Mục tiêu**: Redesign trang `/dlt` (Ingestion Sources) theo layout chuẩn `bitex_refactor` (Stack 1 cột: PageHeader $\rightarrow$ 3 StatCards $\rightarrow$ SectionTableCard với Accordion data-table), đồng thời khởi tạo bộ UI Kit dùng chung (`PageHeader`, `StatCard`, `SectionTableCard`, `TableToolbar`, `StatusBadge`) cho các trang tiếp theo (`/pipelines`, `/dbt`, `/workspace`).

---

## 1. Triết lý Thiết kế & Yêu cầu Kỹ thuật

1. **Light-Mode & Token-Only Design System**:
   - Tuyệt đối không dùng arbitrary hex class trong mã nguồn TSX. Tất cả màu sắc và hiệu ứng phải được định nghĩa qua biến CSS trong `globals.css` và map vào `tailwind.config.ts`.
2. **Layout Stack 1 Cột Tối ưu**:
   - Chuyển từ layout master-detail (2 cột chật chội) sang layout 1 cột chuẩn enterprise:
     - **Header**: Tiêu đề trang + mô tả ngắn + Quick Action (Link tới `/workspace`).
     - **KPI Band (3 StatCards)**: TỔNG SOURCES · PIPELINES · TEST RUN (dữ liệu thật từ state/API).
     - **SectionTableCard**: Data-table tích hợp Accordion row, cho phép mở rộng xem chi tiết spec và RunTerminal inline.
3. **Spec Viewer Tối ưu (Dark Pre Block)**:
   - Thay thế `MonacoYaml` nặng nề bằng dark code block `<pre>` nhẹ, render tức thì, phong cách tương thích tự nhiên với `RunTerminal`.
4. **Thông báo Hiện đại (Toast Integration)**:
   - Thay thế banner lỗi cố định bằng `useToast` (danger toast) khi trigger run thất bại.
5. **UI Kit Khả dụng Tái sử dụng**:
   - Các components `PageHeader`, `StatCard`, `SectionTableCard`, `TableToolbar`, `StatusBadge` được xây dựng độc lập trong `src/components/ui/` để dùng lại cho `/pipelines`, `/dbt`, `/workspace`.

---

## 2. Chi tiết Thiết kế Các Thành phần

### 2.1. Bổ sung Design Tokens

#### `frontend/src/app/globals.css`
```css
/* Surface & Table Hover Tokens */
--color-surface-hover: #F9FAFB;
--color-surface-light: #F3F4F6;
--color-border-subtle: #F1F5F9;

/* Success / Danger / Warning Light Tokens */
--color-success-light: #ECFDF5;
--color-success-border: #A7F3D0;
--color-danger-light: #FEF2F2;
--color-danger-border: #FECACA;
--color-warning-light: #FEF3C7;
--color-warning-border: #FDE68A;

/* Code Block (Spec Viewer) */
--color-code-bg: #0d1117;
--color-code-fg: #e6edf3;

/* Card Shadow */
--shadow-card: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1);
```

#### `frontend/tailwind.config.ts`
- Bổ sung colors: `surface-hover`, `surface-light`, `border-subtle`, `success.light`, `success.border`, `danger.light`, `danger.border`, `warning.light`, `warning.border`, `code.bg`, `code.fg`.
- Bổ sung boxShadow: `card`.

---

### 2.2. Bộ UI Kit Dùng Chung (`frontend/src/components/ui/`)

1. **`PageHeader.tsx`**:
   - Layout: `flex items-center justify-between pb-2`.
   - Title: `h1` `text-xl font-semibold tracking-tight text-text-primary`.
   - Subtitle: `p` `text-sm text-text-secondary mt-1`.
   - Action slot: Nút hành động nhanh bên phải (e.g. Link tới Workspace).
2. **`StatCard.tsx`**:
   - Layout: `rounded-lg border border-border bg-surface shadow-card flex items-center justify-between px-7 py-6 transition-shadow hover:shadow-md`.
   - Cột trái: Title (`text-xs font-bold uppercase tracking-wider text-text-secondary`) + Value (`text-3xl font-bold text-text-primary mt-1`).
   - Cột phải: Icon chip `size-12 rounded-lg flex items-center justify-center` với các variant:
     - `total`: `bg-primary-light text-primary`
     - `active`: `bg-success-light text-success`
     - `error`: `bg-danger-light text-danger`
     - `warning`: `bg-warning-light text-warning`
3. **`SectionTableCard.tsx`**:
   - Layout: `rounded-lg border border-border bg-surface shadow-card overflow-hidden flex flex-col`.
   - Header band: `flex flex-wrap items-center justify-between gap-3 border-b border-border bg-bg-app px-5 py-3.5`.
   - Title: `<h3 className="text-sm font-bold text-text-primary">{title} ({count})</h3>`.
   - Toolbar slot: Chứa bộ lọc tìm kiếm & refresh.
   - Body slot: Bảng dữ liệu có scroll ngang responsive.
4. **`TableToolbar.tsx`**:
   - Ô tìm kiếm: Input bo góc kèm icon `Search` size 14, filter tức thì theo tên và pipeline.
   - Nút refresh: Nút outline kèm icon `RefreshCw` size 14 (`animate-spin` khi loading).
5. **`StatusBadge.tsx`**:
   - Pill badge bo tròn kèm dot màu: `inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium`.
   - Variants: `success`, `warning`, `danger`, `info`, `default`.

---

### 2.3. Cấu trúc Trang `frontend/src/app/dlt/page.tsx`

```
┌────────────────────────────────────────────────────────────────────────┐
│ PageHeader: "dlt — Ingestion Sources"              [ Nút Workspace → ]│
├────────────────────────────────────────────────────────────────────────┤
│ [ TỔNG SOURCES: 2 ]   [ PIPELINES: 2 ]   [ TEST RUN: — / OK / Lỗi ]    │
├────────────────────────────────────────────────────────────────────────┤
│ SectionTableCard: "Danh sách Sources (2)"                              │
│   Toolbar: [ 🔍 Tìm kiếm source... ]                   [ 🔄 Làm mới ] │
│ ────────────────────────────────────────────────────────────────────── │
│   SOURCE         │ PIPELINE │ PATH          │ STATUS  │ ACTIONS        │
│ ────────────────────────────────────────────────────────────────────── │
│ ▼ navision_orders│ navision │ sources/nav.. │ Active  │ [ ▶ Test Run ] │
│   ┌────────────────────────────────────────────────────────────────┐   │
│   │ [dlt Source Spec]                                 [navision]   │   │
│   │ <pre dark code block JSON>                                     │   │
│   │                                                                │   │
│   │ [RunTerminal: Task dlt_navision_orders Log Stream]             │   │
│   └────────────────────────────────────────────────────────────────┘   │
│ ▶ mysql_orders   │ mysql    │ sources/my... │ Active  │ [ ▶ Test Run ] │
└────────────────────────────────────────────────────────────────────────┘
```

- **Accordion Row**: Click vào row để đóng/mở Spec. Bấm "Test Run" sẽ tự động mở row của source đó và hiển thị `RunTerminal` ngay bên dưới.
- **Empty State**: Khi không có source nào, hiển thị card thông báo tinh tế kèm nút điều hướng tới `/workspace`.
- **Loading State**: Trạng thái skeleton/loading nhẹ nhàng trong lúc fetch dữ liệu.

---

## 3. Kế hoạch Kiểm thử & Xác minh

1. **Static Analysis**:
   - `npm run lint` & `npm run typecheck` (zero TypeScript errors, zero arbitrary hex warnings).
2. **Real User Simulation (CDP Browser Automation)**:
   - Mô phỏng người dùng thật truy cập `http://localhost:3010/dlt`.
   - Kiểm tra hiển thị PageHeader, 3 StatCards, SectionTableCard.
   - Thao tác gõ vào ô search $\rightarrow$ kiểm tra filter real-time.
   - Thao tác click vào row $\rightarrow$ kiểm tra mở rộng Accordion spec viewer.
   - Thao tác click nút "Test Run" $\rightarrow$ kiểm tra hiển thị `RunTerminal` và toast notification.
   - Chụp ảnh màn hình screenshot làm bằng chứng trực quan.
3. **Container Build Verification**:
   - `docker compose up -d --build platform-web` $\rightarrow$ đảm bảo production build thành công.
