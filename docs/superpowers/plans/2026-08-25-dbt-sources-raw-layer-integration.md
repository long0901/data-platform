# Tích Hợp SOURCES (RAW) Vào dbt Studio & Đồng Bộ Toàn Cảnh Lineage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tích hợp tầng `SOURCES (RAW)` vào cây danh mục bên trái của trang dbt Studio (`/dbt`), kết nối đồng bộ 2 chiều với Lineage Graph, hiển thị Data Preview từ bảng `raw.<dest_table>` và quản trị toàn cảnh luồng nạp dlt Ingestion $\to$ dbt Models.

**Architecture:** 
- Nạp danh sách sources từ `/api/workspace/sources` và nodes `layer: "raw"` từ `/api/workspace/lineage`.
- Render nhóm `▼ SOURCES (RAW)` ở đầu cây danh mục bên trái với icon `Database` chuẩn `/postgres`.
- Khi chọn Raw Source: hiển thị breadcrumb `dbt / raw / {dest_table}`, header đầy đủ actions (`Run Ingestion`, `Build Downstream`), và 3 tab (`Preview`, `Ingestion Config`, `Downstream Models`).
- Đồng bộ chọn node trên Lineage Graph và cây danh mục.

**Tech Stack:** Next.js 16 (App Router), React Query, Lucide Icons, Tailwind CSS, dlt 1.30, dbt 1.11, PostgreSQL 18.

## Global Constraints

- Tuân thủ ngôn ngữ thiết kế tối giản, sạch sẽ 100% của `/postgres` (không dùng badge to/màu mè, chỉ dùng tag xám viền mỏng).
- Tái sử dụng component `DataTablePreview` để xem trước bảng `raw.<dest_table>`.
- Mọi thay đổi UI phải được kiểm thử tự động bằng Puppeteer và chụp ảnh màn hình làm bằng chứng trước khi hoàn thành.

---

### Task 1: Bổ sung nhóm SOURCES (RAW) vào Cây Danh Mục bên trái (`frontend/src/app/dbt/page.tsx`)

**Files:**
- Modify: `frontend/src/app/dbt/page.tsx`

- [ ] **Step 1: Khai báo types và state quản lý Raw Sources**
  - Mở rộng type `Selection` để hỗ trợ cả `model` và `source` (ví dụ `selectedTarget: { type: 'model' | 'source', name: string }`).
  - Lấy danh sách raw sources từ `sourcesData` và `lineage.nodes.filter(n => n.layer === "raw")`.
- [ ] **Step 2: Render nhóm collapsible `▼ SOURCES (RAW)`**
  - Đặt ở đầu cây danh mục trước nhóm `STAGING`.
  - Icon `Database` chuẩn (màu xám / primary khi active).
  - Tên hiển thị font mono: `raw.<dest_table>` (hoặc tên source tương ứng).
- [ ] **Step 3: Hỗ trợ tìm kiếm**
  - Ô search `Search models...` lọc được cả tên model và tên raw source.

---

### Task 2: Xây dựng Vùng Làm Việc (Main Workspace) cho Raw Source

**Files:**
- Modify: `frontend/src/app/dbt/page.tsx`
- Create/Reuse: `frontend/src/components/dbt/DbtRawSourceDetail.tsx` (hoặc inline logic sạch sẽ trong `page.tsx`)

- [ ] **Step 1: Breadcrumb & Header cho Raw Source**
  - Breadcrumb: `dbt / raw / {dest_table}`
  - Title: Icon `Database` + `raw.{dest_table}` + Tag `RAW SOURCE` + Tag phương thức nạp (`dlt: postgres`, `dlt: mysql`, `file_import: parquet`, ...).
  - Action buttons: `[ ⛁ Run Ingestion ]`, `[ ▷ Build Downstream ]`.
- [ ] **Step 2: Tab Preview cho Raw Source**
  - Đọc dữ liệu từ endpoint `/api/pg/schemas/raw/tables/{dest_table}/preview` (hoặc tương đương).
  - Render dữ liệu vào component chuẩn `DataTablePreview`.
- [ ] **Step 3: Tab Ingestion Config & Downstream Models**
  - Tab `Ingestion Config`: Hiển thị bảng cấu hình dlt (Source connection, Mode merge/append/replace, Primary Key, Incremental Cursor).
  - Tab `Downstream Models`: Liệt kê các model dbt phụ thuộc vào source này từ lineage graph.

---

### Task 3: Đồng Bộ Tương Tác 2 Chiều Với Lineage Graph

**Files:**
- Modify: `frontend/src/app/dbt/page.tsx`
- Modify: `frontend/src/components/LineageGraph.tsx`

- [ ] **Step 1: Highlight node RAW khi chọn source**
  - Truyền `selectedNodeId` khớp với ID node raw trong lineage graph (`raw.<dest_table>`).
- [ ] **Step 2: Bấm vào node RAW trên graph thì chọn source tương ứng**
  - Khi click vào node `raw.*` trên Lineage Graph, tự động chuyển view sang xem chi tiết Raw Source đó.

---

### Task 4: Build, Kiểm Thử Tự Động & Chụp Ảnh Bằng Chứng Trực Quan

**Files:**
- Create: `scripts/verify_raw_sources_integration.js`
- Modify: `walkthrough.md`

- [ ] **Step 1: Build lại container `platform-web`**
  - `docker compose build platform-web && docker compose up -d --no-deps --force-recreate platform-web`
- [ ] **Step 2: Chạy script kiểm thử Puppeteer**
  - Click vào `raw.mysql_sales_orders` trong cây sidebar.
  - Chụp ảnh màn hình Preview bảng `raw.mysql_sales_orders` và Lineage highlight.
  - Chuyển sang model `fact_unified_sales` và chụp ảnh xác nhận luồng mượt mà.
- [ ] **Step 3: Cập nhật `walkthrough.md` & Commit local**
  - Nhúng ảnh chụp màn hình vào báo cáo `walkthrough.md`.
  - Commit git local.
