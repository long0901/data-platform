# File Ingestion Logs, Interactive Column Mapping & 5-Step Ingestion Flow

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng luồng File Ingestion thông minh 5 bước (Kéo thả Landing Zone $\to$ Destination Config $\to$ Column Mapping $\to$ Entity Tagging $\to$ Downstream dbt Execution) và chuyển đổi tab Landing Staging thành **File Ingestion Logs** (Audit Trail, Preview 50 dòng, Download, Re-run).

**Architecture:** 
1. **5-Step Ingestion Modal**:
   - **Bước 1**: Kéo thả file (.csv, .parquet, .jsonl) $\to$ lưu Landing Zone $\to$ tự nhận diện format.
   - **Bước 2**: Destination Configuration (`raw.<dest_table>`, `primary_key`, `write_disposition: merge/append/replace`).
   - **Bước 3**: Column Mapping trực quan (PyArrow đọc header trong 5ms $\to$ đối chiếu Cột File $\leftrightarrow$ Cột Bảng Đích).
   - **Bước 4**: Entity Tagging (`Entity Code: HN`, `Entity Column: branch_id`).
   - **Bước 5**: Downstream dbt Transformations (Đọc `manifest.json` $\to$ hiển thị cây downstream $\to$ toggle `Run downstream dbt models`).
2. **Backend**:
   - `SourceSpec` hỗ trợ `columns_map: dict[str, str]` và `dlt_compiler.py` sinh code đổi tên cột.
   - API `POST /api/landing/inspect-upload`: Lưu file vào Landing Zone + đọc header/sample rows bằng PyArrow.
   - API `GET /api/landing/preview/{file_path}`: Xem trước 50 dòng dữ liệu.
   - API `GET /api/landing/download/{file_path}`: Tải file gốc về máy.
   - API `GET /api/landing/logs` & `POST /api/landing/logs`: Quản lý audit log nạp file (`raw._file_import_logs`).
3. **Tab "File Ingestion Logs"**:
   - Quản lý toàn bộ lịch sử: File Info, Format/Size, Destination, Column Map, Entity Tag, Status, Rows, Actions (Preview, Download, Run Now, Delete).

**Tech Stack:** FastAPI (Python 3.13), PyArrow, dlt (v1.30.0), PostgreSQL 18, Next.js 16 (React 19, Tailwind CSS, Lucide icons).

## Global Constraints

- Không cài thêm DuckDB, sử dụng `pyarrow` có sẵn trong môi trường.
- Chỉ hỗ trợ format: `csv`, `parquet`, `jsonl`.
- Thay đổi bundle qua Plan/Apply engine (`POST /api/plan` $\to$ `POST /api/apply`).
- Bắt buộc kiểm thử giao diện bằng Browser Automation Playwright và chụp ảnh chứng minh.

---

### Task 1: Backend Data Contract & Compiler Support for Column Mapping

**Files:**
- Modify: `backend/platform/app/bundle/schema.py:40-60`
- Modify: `backend/platform/app/compiler/dlt_compiler.py:335-410`
- Test: `backend/platform/tests/test_file_column_mapping.py`

**Interfaces:**
- `SourceSpec.columns_map: Optional[dict[str, str]] = None`
- `dlt_compiler._compile_filesystem()`: Sinh code `_rename_columns(item, columns_map)`.

- [ ] **Step 1: Write unit tests for Column Mapping in `SourceSpec` and `dlt_compiler`**
- [ ] **Step 2: Run pytest to verify test fails**
- [ ] **Step 3: Update `schema.py` and `dlt_compiler.py`**
- [ ] **Step 4: Run pytest to verify tests pass**
- [ ] **Step 5: Local commit**

---

### Task 2: Backend File Inspection, Preview, Download & Import Logs APIs

**Files:**
- Modify: `backend/platform/app/landing.py`
- Modify: `backend/platform/app/api.py`
- Test: `backend/platform/tests/test_landing_inspect_api.py`

**Interfaces:**
- `POST /api/landing/inspect-upload`: Lưu file Landing Zone + PyArrow trả về danh sách cột và sample data.
- `GET /api/landing/preview/{file_path:path}`: Trả về 50 dòng dữ liệu đầu tiên.
- `GET /api/landing/download/{file_path:path}`: Download file gốc.
- `GET /api/landing/logs`: Trả về danh sách file import audit logs.

- [ ] **Step 1: Write failing tests for inspect, preview, download, and logs APIs**
- [ ] **Step 2: Run pytest to verify test fails**
- [ ] **Step 3: Implement PyArrow inspector, preview, download, and audit log endpoints**
- [ ] **Step 4: Run pytest to verify all landing API tests pass**
- [ ] **Step 5: Local commit**

---

### Task 3: Frontend 5-Step Ingestion Modal (Drag & Drop, Column Map, Entity Tag, Downstream dbt)

**Files:**
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`
- Create: `frontend/src/components/ui/ColumnMappingTable.tsx`
- Modify: `frontend/src/lib/api.ts`

**Interfaces:**
- Bước 1: Drag & Drop Dropzone + Auto-detect format.
- Bước 2: Destination Table & PK & Write Disposition selector.
- Bước 3: `ColumnMappingTable`: Bảng ánh xạ 2 chiều (`File Column` $\leftrightarrow$ `Destination Column`).
- Bước 4: Entity Tagging input (`Entity Code: HN`, `Entity Column: branch_id`).
- Bước 5: Downstream dbt preview tree từ `manifest.json` + Checkbox `Run downstream dbt models`.
- Nút `[▶ Save & Run Ingestion]` (kích hoạt nạp + build dbt ngay) và `[Preview Changes (Plan)]`.

- [ ] **Step 1: Create `ColumnMappingTable.tsx` component**
- [ ] **Step 2: Update `SourceFormModal.tsx` to implement 5-Step Ingestion Flow**
- [ ] **Step 3: Run TypeScript build test (`npm --prefix frontend run build`)**
- [ ] **Step 4: Local commit**

---

### Task 4: Frontend Tab "File Ingestion Logs" (Audit Trail, Preview, Download, Re-run)

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`
- Create: `frontend/src/components/ui/FilePreviewModal.tsx`
- Create: `frontend/src/components/ui/FileMappingDetailModal.tsx`

**Interfaces:**
- Đổi Tab 2 `/dlt`: `Landing Staging (Files)` $\longrightarrow$ **`File Ingestion Logs`**.
- Table: File Info, Format/Size, Uploaded At, Destination, Column Map Badge, Entity Tag, Status, Rows.
- Actions: 👁️ Preview 50 rows modal, ⬇️ Download file, 🗺️ View Column Map, ▶️ Re-run (with Downstream dbt toggle), 🗑️ Delete.

- [ ] **Step 1: Create `FilePreviewModal.tsx` and `FileMappingDetailModal.tsx`**
- [ ] **Step 2: Update `frontend/src/app/dlt/page.tsx` with File Ingestion Logs table**
- [ ] **Step 3: Run TypeScript build test (`npm --prefix frontend run build`)**
- [ ] **Step 4: Local commit**

---

### Task 5: End-to-End Verification & Browser Proof Gate (Mandatory)

**Files:**
- Create: `scratch/test_file_ingestion_logs_e2e.mjs`

- [ ] **Step 1: Write Puppeteer automated scenario script for 5-Step Flow**
  - Upload CSV with non-matching headers (`CustName, OrderDate, Total, Product, Qty`).
  - Auto-inspect $\to$ map `CustName -> customer_name`, `Total -> revenue`.
  - Set Entity: `HN`, `branch_id`.
  - Step 5: Check `Run downstream dbt models`.
  - Apply & Run.
  - Verify PostgreSQL tables across layers + verify File Ingestion Logs tab (Preview, Download).
  - Chụp 6 ảnh chứng minh trực quan.
- [ ] **Step 2: Execute script & verify output**
- [ ] **Step 3: Update `walkthrough.md` with visual evidence & Local commit**
