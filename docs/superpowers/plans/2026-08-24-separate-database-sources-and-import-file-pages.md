# Tách Biệt 2 Trang Riêng Biệt trong INGESTION: Database Sources & Import File

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tách phân hệ INGESTION thành 2 trang độc lập trong Sidebar Navigation: `/dlt` (Database Sources) chuyên quản lý kết nối CSDL (MySQL, PostgreSQL, MSSQL) và `/dlt/files` (Import File) chuyên nạp file kéo thả, mapping cột, entity tagging và lưu trữ lịch sử audit trail.

**Architecture:** Cập nhật `SidebarNav.tsx` với 2 navigation links riêng biệt dưới nhóm `INGESTION`. Giữ trang `/dlt` tinh gọn chỉ phục vụ Database Connections (loại bỏ nhóm filesystem). Tạo mới trang `/dlt/files/page.tsx` làm trung tâm Audit Trail cho File Ingestion với đầy đủ 8 cột nghiệp vụ, KPI Strip, công cụ xem trước 50 dòng, tải file gốc, xem mapping và kích hoạt nạp kèm downstream dbt.

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind CSS, Lucide React, FastAPI platform-api, PyArrow, dlt.

## Global Constraints

- **Language:** UI text hỗ trợ tiếng Anh & tiếng Việt thân thiện, rõ nghĩa.
- **Navigation:** Không dùng tabs gộp lẫn lộn, mỗi tính năng có URL riêng biệt (`/dlt` và `/dlt/files`).
- **Data Isolation:** Database Sources chỉ hiển thị nguồn CSDL; Import File chỉ quản lý lịch sử file và landing zone.
- **Testing Gate:** Bắt buộc kiểm thử browser tự động và chụp ảnh giao diện thực tế của cả 2 trang trước khi hoàn tất.

---

### Task 1: Cập nhật Sidebar Navigation
**Files:**
- Modify: `frontend/src/components/SidebarNav.tsx`

- [ ] **Step 1:** Cập nhật danh sách links trong section `INGESTION`:
  ```tsx
  {
    label: "INGESTION",
    links: [
      { href: "/dlt", label: "Database Sources", icon: Database },
      { href: "/dlt/files", label: "Import File", icon: FileSpreadsheet },
    ],
  }
  ```
- [ ] **Step 2:** Kiểm tra active state của link để `/dlt` và `/dlt/files` nhận diện chính xác đường dẫn URL con.

---

### Task 2: Chuẩn hoá Trang `/dlt` (Database Sources)
**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`

- [ ] **Step 1:** Cập nhật PageHeader:
  - Title: `Database Sources (dlt)`
  - Subtitle: `Manage database connections (MySQL, PostgreSQL, Navision MS SQL) and orchestrate automated data ingestion to PostgreSQL RAW layer.`
  - Button text: `Create Database Source`
- [ ] **Step 2:** Lọc `statusData.sources` chỉ lấy `source_type !== "filesystem"`.
- [ ] **Step 3:** Bỏ Tab Navigation khỏi trang này để giao diện tập trung 100% vào Database Connection Groups.
- [ ] **Step 4:** Cập nhật 4 KPI Stat Cards: `DATABASE CONNECTIONS`, `INGESTION TABLES`, `SYNC HEALTH`, `SCHEDULED PIPELINES`.

---

### Task 3: Xây dựng Trang Mới `/dlt/files/page.tsx` (Import File)
**Files:**
- Create: `frontend/src/app/dlt/files/page.tsx`

- [ ] **Step 1:** Tạo PageHeader:
  - Title: `Import File (Landing & Audit Trail)`
  - Subtitle: `Theo dõi toàn bộ lịch sử upload, mapping cột, entity tagging và trạng thái nạp file vào PostgreSQL DWH RAW.`
  - Button chính: `[+ Upload & Import New File]`
- [ ] **Step 2:** Xây dựng KPI Stat Strip 4 cards:
  - `TOTAL FILES` (Tổng số file đã nạp)
  - `TOTAL ROWS LOADED` (Tổng số dòng đã ghi vào DWH)
  - `DESTINATION TABLES` (Số bảng RAW đích)
  - `SYNC STATUS` (Trạng thái nạp file gần nhất)
- [ ] **Step 3:** Xây dựng Bảng Data Table Audit Trail 8 cột chuẩn:
  - `FILE INFO` (Tên file, đường dẫn)
  - `FORMAT & SIZE` (CSV / Parquet / JSONL kèm dung lượng)
  - `UPLOADED AT` (Thời gian upload)
  - `DESTINATION (RAW)` (Tên bảng `raw.<table_name>` kèm badge `MERGE`/`APPEND`)
  - `COLUMN MAPPING` (Badge số cột đã map, bấm xem chi tiết)
  - `ENTITY TAG` (Badge chi nhánh `HN`, `HCM`...)
  - `STATUS` (Badge `Success` kèm số dòng, `Running`, `Pending`, `Failed`)
  - `ACTIONS` (`[👁 Xem 50 dòng]`, `[⬇ Tải file gốc]`, `[🗺 Xem Mapping]`, `[▶ Run/Re-run]`, `[🗑 Xoá]`)
- [ ] **Step 4:** Tích hợp các Modals:
  - `SourceFormModal` (mở kéo thả 5 bước)
  - `FilePreviewModal` (xem trước 50 dòng kèm kiểu dữ liệu)
  - `FileMappingDetailModal` (xem chi tiết ánh xạ cột)
  - `SourceRunConfirmModal` (chạy nạp lại dữ liệu)

---

### Task 4: Kiểm thử Tự động & Bằng chứng Trực quan
**Files:**
- Create: `brain/16db1913-ca58-4d39-ae35-3c762c0c2bee/scratch/test_separate_pages.mjs`

- [ ] **Step 1:** Build frontend `npm --prefix frontend run build` kiểm tra 0 lỗi Type/Lint.
- [ ] **Step 2:** Chạy Puppeteer truy cập `/dlt` (Database Sources) $\to$ Chụp ảnh bằng chứng.
- [ ] **Step 3:** Chạy Puppeteer truy cập `/dlt/files` (Import File) $\to$ Chụp ảnh bằng chứng.
- [ ] **Step 4:** Tương tác mở Modal Preview 50 dòng và Modal Mapping trên trang mới $\to$ Chụp ảnh bằng chứng.
- [ ] **Step 5:** Cập nhật `walkthrough.md` và commit local.
