# Collapsible Sidebar Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuyển đổi thanh điều hướng chính (`SidebarNav`) sang chế độ mặc định thu hẹp (Collapsed/Mini Sidebar 64px, Icon-Only) với Tooltip khi hover và nút Toggle mở rộng (Expanded 250px), lưu trạng thái vào `localStorage`.

**Architecture:** Tạo `SidebarContext` quản lý trạng thái đóng/mở sidebar và đồng bộ `localStorage`. Đổi icon phân biệt cho `Database Sources` (tránh trùng với `Postgres`). Xây dựng component `Tooltip` tuân thủ WCAG 2.2. Tích hợp hiệu ứng trượt êm ái giữa 64px và 250px, có nút Toggle ở chân sidebar. Kiểm thử tự động bằng Playwright mô phỏng người dùng thật và chụp ảnh màn hình bằng chứng.

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind CSS, Lucide React, Playwright Core.

## Global Constraints

- Tuân thủ WCAG 2.2 target size: Vùng bấm icon tối thiểu 40x40px (`min-h-target-md`).
- Semantic Design Tokens: Không dùng mã màu hex hay arbitrary CSS ngoài design system (`--size-sidebar`, `--z-tooltip: 1500`, `--duration-base: 150ms`).
- Tránh Hydration Mismatch giữa SSR và `localStorage` trên Next.js 16.
- BẮT BUỘC kiểm thử trình duyệt CDP/Playwright và nhúng ảnh chụp màn hình bằng chứng trước khi hoàn thành (Quy tắc bắt buộc AGENTS.md).

---

### Task 1: Tạo SidebarContext & Quản lý trạng thái Collapsed

**Files:**
- Create: `frontend/src/lib/context/SidebarContext.tsx`
- Modify: `frontend/src/app/providers.tsx`

**Interfaces:**
- Consumes: `React.createContext`, `useState`, `useEffect`, `localStorage`
- Produces: `SidebarProvider`, `useSidebar(): { isCollapsed: boolean, toggleSidebar: () => void, setCollapsed: (val: boolean) => void }`

- [ ] **Step 1: Tạo SidebarContext với mặc định `isCollapsed = true`**
  Khởi tạo state `isCollapsed = true`. Khi mount trên client (`useEffect`), đọc từ `localStorage.getItem("archetype_sidebar_collapsed")`. Nếu đã lưu thì cập nhật, nếu chưa thì giữ nguyên `true`. Khi toggle, lưu lại giá trị vào `localStorage`.
- [ ] **Step 2: Đăng ký SidebarProvider vào Providers**
  Bọc `SidebarProvider` bên trong `frontend/src/app/providers.tsx`.
- [ ] **Step 3: Kiểm tra TypeScript build**
  Chạy `npm run typecheck` trong thư mục `frontend` để đảm bảo không lỗi kiểu.

---

### Task 2: Component Tooltip & Phân biệt Icon Ingestion

**Files:**
- Create: `frontend/src/components/ui/Tooltip.tsx`
- Modify: `frontend/src/components/SidebarNav.tsx`

**Interfaces:**
- Consumes: Lucide React (`FolderInput`, `ChevronLeft`, `ChevronRight`, `PanelLeftClose`, `PanelLeftOpen`)
- Produces: `<Tooltip content="..." side="right">{children}</Tooltip>`

- [ ] **Step 1: Xây dựng Tooltip component**
  Tạo component Tooltip nhẹ, hiển thị bên phải phần tử khi hover hoặc focus, z-index `--z-tooltip: 1500`, nền `gray-900`, chữ trắng, bo góc `rounded-md`, kèm mũi tên trỏ nhẹ và animation fade-in `100ms`.
- [ ] **Step 2: Đổi icon `Database Sources` trong `SidebarNav.tsx`**
  Đổi icon của `Database Sources` từ `Database` sang `FolderInput` để tách biệt hoàn toàn với `Postgres` (`Database`).
- [ ] **Step 3: Kiểm tra hiển thị icon**
  Đảm bảo icon hiển thị đúng và không còn sự trùng lặp thị giác.

---

### Task 3: Cập nhật SidebarNav & AppShell với chế độ Collapsed/Expanded

**Files:**
- Modify: `frontend/src/components/SidebarNav.tsx`
- Modify: `frontend/src/app/layout.tsx`

**Interfaces:**
- Consumes: `useSidebar()` từ `SidebarContext`
- Produces: Giao diện Sidebar co giãn mượt mà giữa 64px và 250px kèm nút Toggle

- [ ] **Step 1: Cập nhật Aside container trong `layout.tsx`**
  Điều chỉnh layout aside hỗ trợ transition chiều rộng `transition-[width] duration-base ease-standard`, rộng `w-16` (64px) khi collapsed và `w-sidebar` (250px) khi expanded.
- [ ] **Step 2: Cập nhật SidebarNav render theo 2 trạng thái**
  - Khi `isCollapsed`:
    - Tiêu đề Section ẩn đi, thay bằng đường kẻ mảnh chia nhóm (`border-t border-border`).
    - Nút link căn giữa icon (`justify-center px-0 w-11 h-11 mx-auto rounded-lg`).
    - Bọc link trong `<Tooltip>` hiển thị tên trang + section khi rê chuột.
    - Chân trang hiển thị nút Toggle icon `ChevronRight` / `PanelLeftOpen`.
  - Khi `expanded`:
    - Hiển thị đầy đủ tiêu đề Section, icon, chữ và badge `Control Plane v2.0`.
    - Chân trang hiển thị nút Toggle icon `ChevronLeft` / `PanelLeftClose`.
- [ ] **Step 3: Build & Lint kiểm tra code**
  Chạy `npm run typecheck` và `npm run build` trong `frontend/`.

---

### Task 4: Kiểm thử E2E Playwright & Bằng chứng trực quan (Mandatory Gate)

**Files:**
- Create: `scripts/e2e_verify_collapsible_sidebar.mjs`

- [ ] **Step 1: Viết script Playwright test đầy đủ kịch bản**
  1. Mở trang `http://localhost:3010`.
  2. Xác nhận mặc định thanh Sidebar đang ở dạng thu hẹp (độ rộng ~64px), chỉ hiện các icon.
  3. Chụp ảnh màn hình `01_sidebar_default_collapsed.png`.
  4. Rê chuột vào icon `dbt Models` hoặc `Database Sources`: xác nhận Tooltip xuất hiện đúng text. Chụp ảnh `02_sidebar_tooltip_hover.png`.
  5. Click vào nút Toggle mở rộng: xác nhận Sidebar mở rộng ra 250px, các chữ hiển thị đầy đủ. Chụp ảnh `03_sidebar_expanded.png`.
  6. Click chuyển trang sang `/dbt`: xác nhận chuyển trang trơn tru khi ở cả 2 trạng thái.
  7. Click thu hẹp lại: xác nhận Sidebar co về 64px.
  8. Reload trang: kiểm tra trạng thái lưu trong `localStorage`.
- [ ] **Step 2: Thực thi script và chụp ảnh bằng chứng**
  Chạy `node scripts/e2e_verify_collapsible_sidebar.mjs`.
- [ ] **Step 3: Tổng hợp kết quả và hình ảnh vào Walkthrough**
