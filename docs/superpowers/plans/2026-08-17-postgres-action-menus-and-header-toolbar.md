# PostgreSQL Catalog Action Menus & Header Toolbar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hiển thị rõ ràng menu 3 chấm (NodeMenu) ở Sidebar Tree và bổ sung Action Toolbar / 3-dots Menu trên Main Content Header của trang `/postgres` để người dùng dễ dàng thực hiện các thao tác DDL/DML.

**Architecture:** Cập nhật CSS hiển thị cho `NodeMenu` trong `SchemaTree.tsx` và thêm cụm Toolbar (nút tạo bảng/view, xóa schema, chèn dòng, xóa bảng/view) vào thanh tiêu đề chính trong `page.tsx` của Postgres catalog, kết nối với các Dialog handlers có sẵn.

**Tech Stack:** Next.js 16, React 19, Tailwind CSS, Lucide React, React Query, Chrome DevTools Protocol (CDP).

## Global Constraints

- Tuân thủ token thiết kế giao diện hiện tại của dự án (WCAG 2.2 tokens, light mode).
- Giữ nguyên các Dialog handlers và state trong `page.tsx`.
- Type safety với TypeScript (`npm run typecheck` 0 lỗi).
- Kiểm thử tự động bằng CDP real user simulation và chụp ảnh màn hình làm bằng chứng.

---

### Task 1: Cải tiến hiển thị 3-dots menu trong SchemaTree

**Files:**
- Modify: `frontend/src/components/postgres/SchemaTree.tsx:105-127,174-203`

**Interfaces:**
- Consumes: `NodeMenu` from `./NodeMenu`, `PgSchema` from `@/lib/pgApi`.
- Produces: `SchemaTreeNode` với `NodeMenu` luôn hiển thị ở mức `opacity-70`, khi hover hoặc focus lên `opacity-100`.

- [ ] **Step 1: Cập nhật CSS wrapper của `NodeMenu` trong `SchemaTreeNode`**

Thay thế `opacity-0 focus-within:opacity-100 group-hover:opacity-100` bằng `opacity-70 transition-opacity hover:opacity-100 focus-within:opacity-100` cho cả mục Schema và mục Relation (Table/View).

- [ ] **Step 2: Chạy typecheck và lint**

Run: `npm --prefix frontend run typecheck`
Expected: PASS (0 errors)

- [ ] **Step 3: Commit**

```bash
git add frontend/src/components/postgres/SchemaTree.tsx
git commit -m "feat(web): ensure 3-dots menu is visibly accessible in schema tree"
```

---

### Task 2: Thêm Action Toolbar trên Main Content Header

**Files:**
- Modify: `frontend/src/app/postgres/page.tsx:88-145`

**Interfaces:**
- Consumes: `NodeMenu` from `@/components/postgres/NodeMenu`, `Button` from `@/components/ui/Button`, Lucide icons (`Plus`, `Trash2`, `Table2`, `Eye`, `Layers`).
- Produces: Main Content Header với breadcrumb, tên đối tượng, badge loại đối tượng, và cụm nút thao tác (Thêm dữ liệu, Tạo bảng, Tạo view, Xóa bảng/view/schema).

- [ ] **Step 1: Import thêm `NodeMenu`, `Plus`, `Trash2`, `Table2`, `Eye`, `Layers` trong `page.tsx`**

- [ ] **Step 2: Cập nhật Main Content Header khi chọn Table/View**
  - Hiển thị badge `TABLE` hoặc `VIEW`.
  - Cụm Action Toolbar:
    - Nếu là `table`: Nút `+ Thêm Dữ Liệu` (mở `InsertRowDialog`).
    - Nút 3 chấm `NodeMenu`: `Xóa bảng` (hoặc `Xóa view`).

- [ ] **Step 3: Cập nhật Main Content Header khi chọn Schema (chưa chọn bảng)**
  - Hiển thị tiêu đề Schema và cụm Toolbar bên phải:
    - Nút `+ Tạo Bảng Mới` (Primary).
    - Nút `+ Tạo View Mới` (Secondary).
    - Nút 3 chấm `NodeMenu`: `Xóa schema` (disabled nếu `is_protected`).

- [ ] **Step 4: Chạy typecheck và lint**

Run: `npm --prefix frontend run typecheck`
Expected: PASS (0 errors)

- [ ] **Step 5: Commit**

```bash
git add frontend/src/app/postgres/page.tsx
git commit -m "feat(web): add action toolbar and 3-dots menu to postgres header"
```

---

### Task 3: Build lại Container và Kiểm thử CDP Web UI

**Files:**
- Modify: `scratch/cdp_verify_tabs.mjs` (bổ sung kịch bản test tương tác 3-dots menu và action toolbar).
- Artifact: `walkthrough.md` (cập nhật kết quả và ảnh chụp màn hình).

- [ ] **Step 1: Rebuild container `platform-web`**

Run: `docker compose build platform-web && docker compose up -d platform-web`
Expected: Container `archetype-dp-platform-web-1` khởi động lại thành công.

- [ ] **Step 2: Chạy kiểm thử tự động CDP mô phỏng người dùng thật**

Run: `node --experimental-websocket scratch/cdp_verify_tabs.mjs`
Expected: Kiểm thử hover, click mở menu 3 chấm trên Sidebar Tree và click Action Toolbar trên Main Header, chụp ảnh màn hình lưu vào artifact directory.

- [ ] **Step 3: Cập nhật walkthrough.md với hình ảnh bằng chứng trực quan**

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/plans/2026-08-17-postgres-action-menus-and-header-toolbar.md
git commit -m "docs: add implementation plan for postgres action menus and header toolbar"
```
