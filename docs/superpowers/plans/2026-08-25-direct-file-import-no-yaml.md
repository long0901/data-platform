# Kế Hoạch Chuẩn Hóa Direct File Import (Nạp Trực Tiếp Không Sinh File YAML)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng luồng **Direct File Import** cho trang `/dlt/files` để nạp file trực tiếp từ Landing Zone vào PostgreSQL RAW layer mà **KHÔNG sinh bất kỳ file YAML nào vào Workspace**, giữ cho repository declarative luôn sạch sẽ và chỉ quản lý các Scheduled Database Pipelines.

**Architecture:**
- **Backend**: Cung cấp endpoint `POST /api/landing/import-direct` sử dụng `dlt` (hoặc pyarrow + dlt load) chạy trực tiếp trong container `platform-api` / `airflow-scheduler` để nạp file vào PostgreSQL schema `raw.<dest_table>` (có hỗ trợ composite PK, column rename, và tag `_entity_code`). Tùy chọn kích hoạt `dbt build` downstream dựa trên manifest lineage.
- **Audit Trail**: Ghi nhận toàn bộ thông tin nạp (file, số dòng đã nạp, bảng đích, thời gian, trạng thái) vào `.import_logs.json` để hiển thị trên `/dlt/files`.
- **Frontend**: Điều chỉnh modal upload & import trên trang `/dlt/files` để gọi trực tiếp `POST /api/landing/import-direct` thay vì gọi `POST /api/plan` $\to$ `POST /api/apply`. Trang Database Sources (`/dlt`) vẫn giữ nguyên luồng Declarative YAML cho scheduled sync.

**Tech Stack:** FastAPI, dlt 1.30, dbt-core 1.11, Next.js 16, PostgreSQL 18.

---

## Proposed Changes

### Backend (`backend/platform/app/`)

#### [MODIFY] [backend/platform/app/landing.py](file:///home/cthuy/archetype/architype/backend/platform/app/landing.py)
- Thêm hàm `execute_direct_file_import(file_path, dest_table, write_disposition, primary_key, columns_map, entity_code, entity_column, with_dbt)`:
  - Đọc file từ `LANDING_DIR` (hỗ trợ CSV, Parquet, JSONL).
  - Tự động transform thêm cột `_entity_code` và rename cột theo `columns_map`.
  - Khởi tạo pipeline dlt ad-hoc nạp trực tiếp vào PostgreSQL `dwh.raw.<dest_table>`.
  - Nếu `with_dbt=True`, kích hoạt dbt build cho các downstream models phụ thuộc vào `source:raw.<dest_table>+`.
  - Tự động cập nhật bản ghi trong `.import_logs.json` với trạng thái `success`, số dòng nạp `rows_loaded`, và thời gian `last_run_at`.

#### [MODIFY] [backend/platform/app/api.py](file:///home/cthuy/archetype/architype/backend/platform/app/api.py)
- Thêm endpoint `POST /api/landing/import-direct` nhận payload `DirectFileImportPayload` và gọi `execute_direct_file_import`.

---

### Frontend (`frontend/src/`)

#### [MODIFY] [frontend/src/lib/api.ts](file:///home/cthuy/archetype/architype/frontend/src/lib/api.ts)
- Khai báo hàm `apiDirectFileImport(payload)` gọi endpoint `POST /api/landing/import-direct`.

#### [MODIFY] [frontend/src/components/ui/SourceFormModal.tsx](file:///home/cthuy/archetype/architype/frontend/src/components/ui/SourceFormModal.tsx)
- Khi `defaultType === "filesystem"`, chuyển nút hành động thành **"Import Directly to RAW Layer"**:
  - Không gọi `apiCreateSourcePlan` và `apiApply`.
  - Gọi trực tiếp `apiDirectFileImport` để nạp dữ liệu tức thì.
  - Hiển thị thông báo thành công và cập nhật lại bảng lịch sử nạp `/dlt/files`.

---

## Verification Plan

### Automated / Terminal Tests
1. Chạy test script Python nạp trực tiếp 1 file CSV (`sample_danang_orders.csv`) vào bảng `raw.sales_orders_shared` với `entity_code="DN"`.
2. Kiểm tra dữ liệu trong PostgreSQL:
   ```bash
   docker compose exec -T postgres psql -U postgres -d dwh -c "SELECT _entity_code, count(*) FROM raw.sales_orders_shared GROUP BY _entity_code;"
   ```
3. Kiểm tra thư mục `workspace/bundle/sources/` để đảm bảo **0 file YAML mới nào được tạo ra**:
   ```bash
   docker compose exec -T platform-api ls /opt/platform/workspace/current/bundle/sources/
   ```

### Browser Verification (Playwright / Puppeteer)
1. Truy cập `http://localhost:3010/dlt/files`.
2. Mở modal **Upload & Import New File**, chọn file CSV và thiết lập bảng đích `sales_orders_shared`, entity `DN`.
3. Bấm **Import Directly to RAW Layer**.
4. Chụp ảnh màn hình:
   - `/dlt/files`: Bảng Audit Trail hiển thị file đã nạp thành công với số dòng và bảng đích.
   - `/dlt`: Bảng Database Sources giữ nguyên 4 sources sạch, không bị thêm file YAML rác.
   - `/workspace`: Không có version diff hoặc plan rác.
