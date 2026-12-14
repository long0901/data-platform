# Thiết Kế Chi Tiết (Design Spec): Polish Giao Diện App Shell & Trang `/postgres` theo Chuẩn Data Hub (`bitex_refactor`)

**Ngày tạo**: 2026-08-14  
**Trạng thái**: Approved  
**Nguồn tham chiếu**: `/home/cthuy/bitex_refactor/frontend/` (Design tokens, components, layouts)

---

## 1. Mục Tiêu & Phạm Vi

Nâng cấp và tinh chỉnh toàn diện giao diện Frontend (App Shell và trang `/postgres`) của dự án Archetype để khớp chính xác 1:1 với hệ thống thiết kế Data Hub trong `bitex_refactor`, chuyển toàn bộ inline styles sang Design Tokens và Tailwind CSS hợp lệ, không gây lỗi lint arbitrary value.

### Phạm vi:
- **Frontend only**: Không thay đổi API hay cấu trúc backend.
- **Tuân thủ quy tắc**:
  - Không dùng arbitrary values trong TSX (mọi size/color/font đều dùng token từ `globals.css` và `tailwind.config.ts`).
  - Hỗ trợ WCAG 2.2 target sizes và JSX-A11y (mọi icon có `aria-hidden="true"`, các nút icon-only có `aria-label`).
  - Sử dụng phông chữ Inter chính thức từ `next/font/google`.
  - Giữ nguyên house pattern fetch (`useEffect` + `cancelled` guard).

---

## 2. Kiến Trúc Design Tokens & Cấu Hình

### 2.1 CSS Variables (`frontend/src/app/globals.css`)
Bổ sung các tokens lấy chuẩn từ `bitex_refactor`:
```css
/* Color tokens */
--color-bg-app: #F8FAFC;        /* Nền main panel & thead (slate-50) */
--color-primary-light: #EFF6FF; /* Nền selected/pill badge (blue-50) */
--color-primary-border: #BFDBFE;/* Viền type badge (blue-200) */
--color-info-text: #0369A1;     /* Icon section header */

/* Size tokens */
--size-topbar: 56px;
--size-sidebar: 250px;          /* Đồng bộ 250px theo bitex */
--size-tree-panel: 250px;       /* Cột tree trong page postgres */
```

### 2.2 Tailwind Configuration (`frontend/tailwind.config.ts`)
- **Colors**: Thêm `bg-app`, `primary-light`, `primary-border`, `info-text`.
- **Width**: `sidebar: "var(--size-sidebar)"`, `tree-panel: "var(--size-tree-panel)"`.
- **Height / Inset / Spacing**: `topbar: "var(--size-topbar)"`, `"screen-minus-topbar": "calc(100vh - var(--size-topbar))"`.
- **Font Sizes**:
  - `"2xs"`: `["0.6875rem", { lineHeight: "1rem" }]` (11px — dùng cho label `SCHEMAS`, thead, footer).
  - `"13"`: `["0.8125rem", { lineHeight: "1.25rem" }]` (13px — dùng cho tree rows, breadcrumbs, table cells).
- **Font Family**: Tích hợp font Inter qua `var(--font-inter)`.

---

## 3. Cấu Trúc App Shell & Top Bar

### 3.1 `frontend/src/app/layout.tsx`
- Tải font Inter:
  ```tsx
  import { Inter } from "next/font/google";
  const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
  ```
- **Top Bar (Brand-only)**:
  - Header cố định `fixed inset-x-0 top-0 h-topbar z-sticky-header border-b border-border bg-surface flex items-center px-6`.
  - Brand block: Icon `Hexagon` (size 18, fill color) đặt trong ô vuông bo góc nền xám `bg-bg` + Text `"Archetype"` `text-xl font-bold tracking-tight`.
- **Body Layout**:
  - `div.flex.min-h-screen.pt-topbar`.
  - `aside` có `sticky top-topbar h-screen-minus-topbar w-sidebar shrink-0 overflow-y-auto border-r border-border bg-surface`.

### 3.2 `frontend/src/components/SidebarNav.tsx`
- Bỏ phần Brand header cũ (vì đã chuyển lên Top Bar).
- Group label: `text-xs font-semibold text-text-secondary pl-6 mb-2`.
- Navigation items (theo spec bitex: góc vuông, không viền trái, icon size 18):
  - Workspace: `<FileJson size={18} />`
  - dlt Sources: `<Layers size={18} />`
  - dbt Models: `<Workflow size={18} />`
  - Pipelines: `<Network size={18} />`
  - Postgres: `<Database size={18} />`
- Trạng thái Active: `bg-primary-light text-primary font-semibold`. Trạng thái Idle: `text-text-secondary font-normal`.

---

## 4. Tree Panel (`SchemaTree.tsx`, `NodeMenu.tsx`)

- **Bố cục**: `w-tree-panel shrink-0 border-r border-border bg-surface flex flex-col gap-4 p-4 overflow-y-auto`.
- **Search Box**: `Input` bo góc, icon `<Search size={14} />` nằm bên trái, placeholder `"Tìm schema, bảng..."`, font `text-13`, nền `bg-bg-app`.
- **Section Header**: Icon `<Server size={18} className="text-info-text" />` + tiêu đề `"Postgres"` `text-sm font-semibold` + nút làm mới icon-only `<RefreshCw size={14} />`.
- **SCHEMAS Header**: `flex items-center justify-between px-2 pb-2 border-b border-border mb-1.5`, nhãn `text-2xs font-bold uppercase tracking-wider text-text-secondary`, nút `New` với icon `<FolderPlus size={16} />` + chữ `text-xs font-medium`.
- **Schema Item**: Icon `<ChevronDown size={14} />` / `<ChevronRight size={14} />` + `<Layers size={14} />` + tên `text-13 font-medium text-text-secondary`. Nếu schema hệ thống có icon `<Lock size={12} />` mờ kèm tooltip.
- **Relation Item**: Icon `<Table2 size={14} />` (bảng) / `<Eye size={14} />` (view). Khi active: `bg-primary-light border-l-2 border-primary text-primary font-semibold`. Khi idle: `text-13 text-text-primary`.
- **Menu ⋮ (`NodeMenu.tsx`)**: Trigger `<MoreVertical size={14} />`, menu popup nhỏ gọn với các action có icon tương ứng (`+ Tạo bảng`, `+ Tạo view`, `Xóa`).

---

## 5. Main Panel & Data Grid (`page.tsx`, `PreviewTab.tsx`, `pgTypeIcon.tsx`)

### 5.1 `frontend/src/app/postgres/page.tsx`
- Nền panel: `bg-bg-app p-6 flex flex-col gap-6 overflow-y-auto`.
- Breadcrumb: `postgres / {schema} / {table}` (phông `text-13 text-text-secondary`, tên đối tượng cuối `font-semibold text-text-primary`).
- Tiêu đề: `<h2 className="text-xl font-semibold text-text-primary">Postgres Storage & Catalog</h2>`.
- Tabs ra ngoài Card: Các nút tab có viền dưới `border-b-2 border-primary` khi active, `text-text-disabled` cho Import CSV.

### 5.2 Helper Component `frontend/src/components/postgres/pgTypeIcon.tsx`
Component phân loại và trả về icon chính xác:
- `INT` / `DECIMAL` / `FLOAT` / `DOUBLE` / `NUMERIC` / `REAL` → `<Hash size={14} />`
- `DATE` / `TIME` / `TIMESTAMP` → `<Calendar size={14} />`
- `BOOL` → `<ToggleLeft size={14} />`
- `VARCHAR` / `TEXT` / `STRING` / `CHAR` → `<Type size={14} />`
- Mặc định: `<AlignLeft size={14} />`

### 5.3 `frontend/src/components/postgres/PreviewTab.tsx`
- **Card Wrapper**: `flex flex-col rounded-md border border-border bg-surface shadow-sm overflow-hidden`.
- **Card Header**:
  - Nền `bg-bg-app px-4 py-2.5 border-b border-border`.
  - Trái: `<Table2 size={16} className="text-primary" />` + `{schema}.{table}` `text-sm font-semibold` + pill badge `{formatNumber(n)} rows` (`bg-primary-light text-primary text-xs font-medium px-2 py-0.5 rounded-full`).
  - Phải: Nút `+ Insert Data` (variant primary, icon `<Plus size={14} />`) + nút Làm mới outline icon-only.
- **Table Grid**:
  - `thead sticky top-0 bg-bg-app border-b border-border`.
  - `th`: `text-2xs font-semibold uppercase tracking-wider text-text-secondary px-3 py-2`, hiển thị icon phân loại kiểu dữ liệu + tên cột.
  - `td`: `px-3 py-2 font-mono text-xs text-text-primary whitespace-nowrap`.
  - Giá trị `NULL`: hiển thị chữ *"NULL"* in nghiêng `text-text-secondary text-2xs`.
  - Giá trị Boolean: `true` hiển thị `text-success font-semibold`, `false` hiển thị `text-danger font-semibold`.
- **Card Footer**: `border-t border-border bg-bg-app px-4 py-1.5 text-2xs text-text-secondary` — hiển thị `"Showing top {n} preview rows (limit 100)"`.

### 5.4 Các Tab Còn Lại (`SchemaTab.tsx`, `OverviewTab.tsx`, `DdlTab.tsx`)
- **SchemaTab**: Kiểu dữ liệu hiển thị dạng badge bo góc `bg-primary-light text-primary border border-primary-border text-xs font-mono lowercase px-2 py-0.5`. Cột PK có chip icon `<Key size={11} />`.
- **OverviewTab**: 2 thẻ thống kê số dòng và dung lượng, nhãn `text-2xs uppercase tracking-wider text-text-secondary`.
- **DdlTab**: Trình soạn thảo Monaco SQL sáng, viền bo góc đồng bộ.

---

## 6. Kế Hoạch Kiểm Thử & Nghiệm Thu

1. **Static Analysis & Lint Gates**:
   - `npm run lint` — Đảm bảo 0 error, không có arbitrary value, không lỗi jsx-a11y.
   - `npm run typecheck` — TypeScript kiểm tra toàn bộ types hợp lệ.
2. **Docker Rebuild**:
   - `docker compose up -d --build platform-web`.
3. **CDP Real-User Testing**:
   - Chạy script Playwright CDP kiểm thử các tương tác thực tế và chụp lại toàn bộ màn hình nghiệm thu để đính kèm vào `walkthrough.md`.
