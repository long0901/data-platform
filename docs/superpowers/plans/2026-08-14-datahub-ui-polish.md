# Polish UI App Shell & /postgres theo Chuẩn Data Hub (`bitex_refactor`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hoàn thiện giao diện App Shell và trang `/postgres` của Archetype theo đúng 1:1 phong cách và tokens của Data Hub (`bitex_refactor`), sử dụng font Inter, tokens Tailwind hợp lệ và bộ icon Lucide.

**Architecture:** Bổ sung CSS variables và Tailwind tokens (`bg-app`, `primary-light`, `2xs`, `13`, `sidebar: 250px`, `tree-panel: 250px`), tạo component `pgTypeIcon.tsx` tách biệt, cập nhật `layout.tsx` với font Inter và Top Bar brand `Hexagon`, chuẩn hóa cây thư mục `SchemaTree.tsx` và bảng dữ liệu `PreviewTab.tsx` theo mẫu.

**Tech Stack:** Next.js 14/15, Tailwind CSS, Lucide React, TypeScript, Chrome DevTools Protocol (Playwright).

## Global Constraints

- Không dùng arbitrary values trong TSX (mọi giá trị font/color/spacing/size dùng token scale).
- Đảm bảo WCAG 2.2 target sizes và JSX-A11y (mọi icon `aria-hidden="true"`, icon-only button có `aria-label`).
- Tích hợp font Inter qua `next/font/google`.
- House pattern fetch giữ nguyên (`useEffect` + `cancelled` guard).
- Cam kết local git commit sau mỗi task hoàn thành, không push, không amend.
- Bắt buộc kiểm thử trực quan bằng CDP và chụp ảnh màn hình làm bằng chứng.

---

### Task 1: Design Tokens & Font Inter Configuration

**Files:**
- Modify: `frontend/src/app/globals.css`
- Modify: `frontend/tailwind.config.ts`
- Modify: `frontend/src/app/layout.tsx`

- [ ] **Step 1: Cập nhật CSS variables trong `globals.css`**
Thêm `--color-bg-app: #F8FAFC;`, `--color-primary-light: #EFF6FF;`, `--color-primary-border: #BFDBFE;`, `--color-info-text: #0369A1;`, `--size-sidebar: 250px;`, `--size-tree-panel: 250px;`.

- [ ] **Step 2: Cập nhật `tailwind.config.ts`**
Thêm các màu mới, kích thước `sidebar: "var(--size-sidebar)"`, `tree-panel: "var(--size-tree-panel)"`, font sizes `2xs: ["0.6875rem", {lineHeight: "1rem"}]` (11px) và `13: ["0.8125rem", {lineHeight: "1.25rem"}]` (13px), và fontFamily Inter `["var(--font-inter)", "sans-serif"]`.

- [ ] **Step 3: Cập nhật `layout.tsx` để nhúng `Inter` từ `next/font/google`**
Nhúng `const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });` vào `<html>` hoặc `<body>`.

- [ ] **Step 4: Chạy typecheck kiểm tra config**
Run: `cd frontend && npm run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**
```bash
git add frontend/src/app/globals.css frontend/tailwind.config.ts frontend/src/app/layout.tsx
git commit -m "feat(web): configure Data Hub design tokens and Inter font"
```

---

### Task 2: App Shell Top Bar & Global Sidebar

**Files:**
- Modify: `frontend/src/app/layout.tsx`
- Modify: `frontend/src/components/SidebarNav.tsx`

- [ ] **Step 1: Cập nhật Top Bar trong `layout.tsx`**
Cấu hình Header cố định `fixed inset-x-0 top-0 h-topbar z-sticky-header border-b border-border bg-surface flex items-center px-6`. Brand chứa ô vuông 32px rounded-md bg-bg có icon `Hexagon` size 18 fill currentColor + chữ "Archetype" text-xl font-bold tracking-tight.

- [ ] **Step 2: Cập nhật `SidebarNav.tsx` theo spec bitex**
Bỏ brand block cũ. Sử dụng width `w-sidebar` (250px). Group label: `text-xs font-semibold text-text-secondary pl-6 mb-2`. Item navigation với icon size 18 (Workspace → `FileJson`, dlt Sources → `Layers`, dbt Models → `Workflow`, Pipelines → `Network`, Postgres → `Database`). Active: `bg-primary-light text-primary font-semibold`.

- [ ] **Step 3: Kiểm tra lint & typecheck**
Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS 0 error.

- [ ] **Step 4: Commit**
```bash
git add frontend/src/app/layout.tsx frontend/src/components/SidebarNav.tsx
git commit -m "feat(web): update AppShell topbar and GlobalSidebar to bitex spec"
```

---

### Task 3: Component Helper `pgTypeIcon.tsx`

**Files:**
- Create: `frontend/src/components/postgres/pgTypeIcon.tsx`

- [ ] **Step 1: Tạo `pgTypeIcon.tsx`**
Hàm `PgTypeIcon({ type }: { type: string })` phân loại kiểu PostgreSQL và trả về icon Lucide chuẩn:
`INT` / `DECIMAL` / `FLOAT` / `DOUBLE` / `NUMERIC` / `REAL` → `<Hash size={14} className="text-text-secondary" aria-hidden="true" />`
`DATE` / `TIME` / `TIMESTAMP` → `<Calendar size={14} className="text-text-secondary" aria-hidden="true" />`
`BOOL` → `<ToggleLeft size={14} className="text-text-secondary" aria-hidden="true" />`
`VARCHAR` / `TEXT` / `STRING` / `CHAR` → `<Type size={14} className="text-text-secondary" aria-hidden="true" />`
Fallback → `<AlignLeft size={14} className="text-text-secondary" aria-hidden="true" />`

- [ ] **Step 2: Kiểm tra typecheck**
Run: `cd frontend && npm run typecheck`
Expected: PASS

- [ ] **Step 3: Commit**
```bash
git add frontend/src/components/postgres/pgTypeIcon.tsx
git commit -m "feat(web): add PgTypeIcon helper component"
```

---

### Task 4: SchemaTree & NodeMenu Polish

**Files:**
- Modify: `frontend/src/components/postgres/SchemaTree.tsx`
- Modify: `frontend/src/components/postgres/NodeMenu.tsx`

- [ ] **Step 1: Cập nhật `SchemaTree.tsx`**
Bố cục `w-tree-panel shrink-0 border-r border-border bg-surface flex flex-col gap-4 p-4 overflow-y-auto`. Search box bo góc với `<Search size={14} />`, nền `bg-bg-app`, font `text-13`. Section header với `<Server size={18} className="text-info-text" />` + `"Postgres"` + `<RefreshCw size={14} />`. Header `SCHEMAS` (`text-2xs font-bold uppercase tracking-wider text-text-secondary`) + action `New` (`FolderPlus` size 16). Relation row với `<Table2 size={14} />` / `<Eye size={14} />`, active: `bg-primary-light border-l-2 border-primary text-primary font-semibold`.

- [ ] **Step 2: Cập nhật `NodeMenu.tsx`**
Trigger `<MoreVertical size={14} />`. Menu popup có các icon tương ứng cho tạo bảng (`Plus`), tạo view (`Table2`), xóa (`Trash2`).

- [ ] **Step 3: Kiểm tra lint & typecheck**
Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS

- [ ] **Step 4: Commit**
```bash
git add frontend/src/components/postgres/SchemaTree.tsx frontend/src/components/postgres/NodeMenu.tsx
git commit -m "feat(web): polish SchemaTree and NodeMenu to match bitex DataHub"
```

---

### Task 5: Page Shell & Catalog Tabs

**Files:**
- Modify: `frontend/src/app/postgres/page.tsx`
- Modify: `frontend/src/components/postgres/CatalogTabs.tsx`

- [ ] **Step 1: Cập nhật `page.tsx`**
Nền main `bg-bg-app p-6 flex flex-col gap-6 overflow-y-auto`. Breadcrumb `text-13 text-text-secondary` dạng `postgres / {schema} / {table}`. Tiêu đề `<h2 className="text-xl font-semibold text-text-primary">Postgres Storage & Catalog</h2>`. Empty state sử dụng icon `<LayoutGrid size={32} className="text-primary" />`.

- [ ] **Step 2: Cập nhật `CatalogTabs.tsx`**
Tabs underline style: `border-b border-border flex items-center gap-1`. Tab active có `border-b-2 border-primary text-primary font-medium`. Tab Import CSV disabled có `text-text-disabled cursor-not-allowed opacity-60`.

- [ ] **Step 3: Kiểm tra lint & typecheck**
Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS

- [ ] **Step 4: Commit**
```bash
git add frontend/src/app/postgres/page.tsx frontend/src/components/postgres/CatalogTabs.tsx
git commit -m "feat(web): update postgres page shell and CatalogTabs"
```

---

### Task 6: Data Grid PreviewTab

**Files:**
- Modify: `frontend/src/components/postgres/PreviewTab.tsx`

- [ ] **Step 1: Cập nhật `PreviewTab.tsx`**
Card: `flex flex-col rounded-md border border-border bg-surface shadow-sm overflow-hidden`. Header bar: `bg-bg-app px-4 py-2.5 border-b border-border` với icon `Table2`, tên bảng, pill badge `{formatNumber(n)} rows` (`bg-primary-light text-primary`), nút `+ Insert Data` và Refresh outline. Thead: `sticky top-0 bg-bg-app border-b border-border` với `text-2xs font-semibold uppercase tracking-wider text-text-secondary` chứa `<PgTypeIcon type={colType} />` + tên cột. Td: `font-mono text-xs text-text-primary px-3 py-2`. Footer bar: `bg-bg-app px-4 py-1.5 text-2xs text-text-secondary`.

- [ ] **Step 2: Kiểm tra lint & typecheck**
Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS

- [ ] **Step 3: Commit**
```bash
git add frontend/src/components/postgres/PreviewTab.tsx
git commit -m "feat(web): polish PreviewTab grid to bitex PreviewTable spec"
```

---

### Task 7: SchemaTab, OverviewTab, DdlTab Polish

**Files:**
- Modify: `frontend/src/components/postgres/SchemaTab.tsx`
- Modify: `frontend/src/components/postgres/OverviewTab.tsx`
- Modify: `frontend/src/components/postgres/DdlTab.tsx`

- [ ] **Step 1: Cập nhật `SchemaTab.tsx`**
Type badge bo góc: `bg-primary-light text-primary border border-primary-border font-mono text-xs lowercase px-2 py-0.5 rounded`. Icon kiểu trước tên cột. Cột PK dùng icon `<Key size={11} />` trong badge xanh. Cột `#` số thứ tự giữ nguyên.

- [ ] **Step 2: Cập nhật `OverviewTab.tsx` và `DdlTab.tsx`**
OverviewTab: Stat cards bo góc `rounded-md`, nhãn `text-2xs uppercase tracking-wider text-text-secondary`. DdlTab: Monaco editor bo góc sạch sẽ.

- [ ] **Step 3: Kiểm tra lint & typecheck**
Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS

- [ ] **Step 4: Commit**
```bash
git add frontend/src/components/postgres/SchemaTab.tsx frontend/src/components/postgres/OverviewTab.tsx frontend/src/components/postgres/DdlTab.tsx
git commit -m "feat(web): polish SchemaTab, OverviewTab, and DdlTab"
```

---

### Task 8: Docker Rebuild & CDP Real-User Verification

**Files:**
- Modify: `walkthrough.md`

- [ ] **Step 1: Chạy lint và typecheck tổng thể**
Run: `cd frontend && npm run lint && npm run typecheck`
Expected: 0 error.

- [ ] **Step 2: Rebuild container `platform-web`**
Run: `docker compose up -d --build platform-web`
Expected: Container started and healthy.

- [ ] **Step 3: Chạy script CDP kiểm thử tự động và chụp ảnh màn hình**
Run: `node /home/cthuy/.gemini/antigravity-ide/brain/9d671ea4-783f-4e29-8aca-762e77a8519d/scratch/verify_ui_cdp.mjs`
Expected: 6 screenshots captured into artifact directory.

- [ ] **Step 4: Cập nhật walkthrough.md với đầy đủ bằng chứng trực quan**
Embedded carousel screenshots and verification details.

- [ ] **Step 5: Commit**
```bash
git commit -am "docs(walkthrough): update visual evidence for Data Hub UI polish"
```
