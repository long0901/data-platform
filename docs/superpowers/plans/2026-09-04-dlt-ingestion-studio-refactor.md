# Ingestion Studio (`/dlt`) Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or step-by-step execution to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tái cấu trúc trang Database Sources (`/dlt`) thành Ingestion Studio với kiến trúc Master-Detail 2 cột đồng bộ 100% với Pipelines Studio (`/pipelines`), bao gồm Sidebar Tree nhóm theo Database Connections, Interactive Lineage Graph ở trên và 4 Tabs chi tiết ở dưới.

**Architecture:** Sử dụng kiến trúc component module hóa: `IngestionSidebar` (Cột trái với cây kết nối, bảng nguồn và Run History), `IngestionHeader` (Header điều khiển và các action buttons), `LineageGraph` (Hiển thị luồng dữ liệu upstream/downstream), và `IngestionTabs` (4 Tabs: Overview, Data Preview, Source YAML, Execution Logs). Tích hợp đồng bộ trạng thái qua URL query parameters (`?source=<name>&tab=<tab>`).

**Tech Stack:** Next.js 16 (React 19), Tailwind CSS, Lucide React, Monaco Editor (`LazyMonaco`), React Flow (`LineageGraph`), TanStack Query / React Hooks.

## Global Constraints
- Tái sử dụng các core components: `<LineageGraph />`, `<LazyMonaco />`, `<ExecutionRunsDrawer />`, `<StatusBadge />`, `<SourceFormModal />`, `<SourceRunConfirmModal />`, `<ConfirmDangerDialog />`.
- Đảm bảo đầy đủ các chức năng cũ: Test Run (Smoke isolate `raw_smoke`), Production Run (`raw`), Edit Source, Delete Source, Data Preview, YAML Code view.
- Không phá vỡ route `/dlt/files` (Import File) và giữ nguyên khả năng điều hướng.
- Tuân thủ quy tắc bắt buộc: Sau khi build xong phải kích hoạt kiểm thử trình duyệt tự động (Puppeteer/CDP) và chụp ảnh màn hình bằng chứng trực quan.

---

### Task 1: Xây dựng Component `IngestionSidebar`
**Files:**
- Create: `frontend/src/components/dlt/IngestionSidebar.tsx`
- Consumes: Danh sách sources từ `apiGetIngestionStatus()`, danh sách runs từ `apiGetRecentDagRuns()`.
- Produces: Sidebar tương tác có tìm kiếm, accordion theo connection (`mysql_analytics`, `mssql_analytics`, `pg_analytics`), danh sách table sources có badge trạng thái, và khối Run History dưới đáy.

- [ ] **Step 1:** Tạo file `frontend/src/components/dlt/IngestionSidebar.tsx` với giao diện Accordion nhóm theo Connection.
- [ ] **Step 2:** Thêm logic lưu trạng thái đóng/mở Connection qua localStorage (`architype_dlt_expanded_connections`).
- [ ] **Step 3:** Tích hợp khối Run History ở chân sidebar hiển thị các run gần nhất kèm thời gian và trigger drawer.

---

### Task 2: Xây dựng Component `IngestionHeader` & `IngestionTabs`
**Files:**
- Create: `frontend/src/components/dlt/IngestionHeader.tsx`
- Create: `frontend/src/components/dlt/IngestionTabs.tsx`
- Consumes: Chi tiết source đang chọn (`SourceRuntimeStatus` hoặc `SourceDetailResponse`), dữ liệu preview từ Postgres (`pgPreview`).
- Produces:
  - Header: Breadcrumb, tên Source, nút `Toggle Lineage`, `Test Run (Smoke)`, `Trigger Run`, `Edit`, `Delete`.
  - 4 Tabs:
    * Tab 1: **Overview & Mapping** (Metadata kết nối, key mapping, sync status).
    * Tab 2: **Data Preview** (Truy vấn 50 dòng thực tế từ bảng đích `raw.*`).
    * Tab 3: **Source YAML** (Monaco Editor với cấu hình YAML chuẩn, có wordWrap).
    * Tab 4: **Execution & Logs** (Lịch sử các lần nạp `_dlt_loads`, run logs).

- [ ] **Step 1:** Tạo `IngestionHeader.tsx` với đầy đủ action buttons và badge trạng thái.
- [ ] **Step 2:** Tạo `IngestionTabs.tsx` hỗ trợ 4 tabs với nội dung trực quan và Monaco Editor.

---

### Task 3: Tái cấu trúc Trang Chính `frontend/src/app/dlt/page.tsx`
**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`
- Consumes: `IngestionSidebar`, `IngestionHeader`, `LineageGraph`, `IngestionTabs`, `SourceFormModal`, `SourceRunConfirmModal`, `ConfirmDangerDialog`, `ExecutionRunsDrawer`.
- Produces: Giao diện Ingestion Studio 2 cột hoàn chỉnh, đồng bộ URL `?source=...&tab=...`.

- [ ] **Step 1:** Tích hợp layout 2 cột: Sidebar bên trái (rộng ~320px) và Main Studio Panel bên phải.
- [ ] **Step 2:** Tích hợp `<LineageGraph />` ở nửa trên với chức năng lọc và highlight node source đang chọn.
- [ ] **Step 3:** Kết nối các sự kiện Run (Smoke Run / Production Run), Edit, Delete thông qua Plan/Apply.
- [ ] **Step 4:** Xử lý fallback khi chưa chọn source (hiển thị trang tổng quan hoặc tự động chọn source đầu tiên).

---

### Task 4: Kiểm tra Build & Lint Frontend
**Scope:** Đảm bảo toàn bộ mã nguồn frontend biên dịch thành công 100%.
- [ ] **Step 1:** Chạy `npm run build` trong thư mục `frontend` hoặc kiểm tra qua Docker container `platform-web`.
- [ ] **Step 2:** Khởi động lại container `platform-web` để áp dụng giao diện mới.

---

### Task 5: Browser Automation & Visual Evidence Verification (MANDATORY GATE)
**Scope:** Tự động hóa trình duyệt kiểm tra giao diện thực tế và chụp ảnh màn hình bằng chứng.
- [ ] **Step 1:** Chạy script Puppeteer tự động truy cập `http://localhost:3010/dlt`.
- [ ] **Step 2:** Thao tác chuyển đổi giữa các Connection groups và click chọn source `postgres_categories`.
- [ ] **Step 3:** Chuyển qua lại giữa các tabs (Overview, Data Preview, Source YAML, Execution & Logs).
- [ ] **Step 4:** Chụp ảnh màn hình lưu vào Artifacts và cập nhật Walkthrough.
