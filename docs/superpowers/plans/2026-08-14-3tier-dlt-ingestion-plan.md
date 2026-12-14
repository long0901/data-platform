# Plan: Mở rộng Ingestion 3 Tầng & Redesign Ingestion Hub (`/dlt`)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mở rộng toàn diện hệ thống Ingestion 3 tầng (Tầng 1: Declarative YAML gồm Navision 15 entity & Filesystem CSV/Excel; Tầng 2: Python Escape Hatch; Tầng 3: dbt Transform SQL) và nâng cấp giao diện `/dlt` thành **Ingestion Hub 2 Tab** khớp 100% với 2 bản thiết kế giao diện (Mockup).

**Architecture:**
- **Control Plane**: FastAPI (`backend/platform/`) + Pydantic schema + dlt compiler dispatch + Landing Zone Local Volume API.
- **Data Engine**: dlt (`sql_database`, `filesystem`, `openpyxl`, `pymssql`, `pymysql`) trên Celery worker (`airflow-worker`) đổ vào PostgreSQL 18 `raw` schema.
- **Frontend**: Next.js App Router + Tailwind CSS (Token-only, Full-width fluid) + Tabs + Drag-and-drop Dropzone + Multi-entity chip breakdown + inline RunTerminal.

---

## Danh sách các Task Thực thi

### Task 1: Runtime Dependencies & Docker Compose Landing Volume

**Files:**
- Modify: `backend/dlt/requirements.txt`
- Modify: `docker-compose.yml`
- Modify: `.gitignore`

- [ ] **Step 1: Cập nhật `backend/dlt/requirements.txt`**
Thêm các thư viện pin exact:
```text
dlt[sql_database,postgres]==1.29.1
psycopg2-binary==2.9.10
pymysql==1.1.1
pymssql==2.3.2
openpyxl==3.1.5
pandas==2.2.*
python-dotenv==1.0.*
pytest==8.3.*
```

- [ ] **Step 2: Cập nhật `docker-compose.yml`**
- Thêm volume `landing_data`.
- Mount `landing_data:/opt/landing` vào `platform-api` và `airflow-worker`.
- Bổ sung env vars:
  - `platform-api`: `PLATFORM_LANDING_DIR: /opt/landing`
  - `airflow-worker`: `LANDING_DIR: /opt/landing`

- [ ] **Step 3: Cập nhật `.gitignore`**
Thêm `/landing/` để tránh commit nhầm file upload thử nghiệm.

- [ ] **Step 4: Commit**
```bash
git add backend/dlt/requirements.txt docker-compose.yml .gitignore
git commit -m "feat(infra): add dlt database/excel drivers and landing volume mount"
```

---

### Task 2: Backend Bundle Schema, Validator & Compiler Dispatch

**Files:**
- Modify: `backend/platform/app/bundle/schema.py`
- Modify: `backend/platform/app/bundle/validator.py`
- Modify: `backend/platform/app/compiler/dlt_compiler.py`
- Modify: `backend/platform/app/compiler/dbt_compiler.py`
- Create/Modify: `backend/platform/tests/test_dlt_compiler_3tier.py`

- [ ] **Step 1: Mở rộng `SourceSpec` trong `schema.py`**
- Hỗ trợ `source_type: Literal["navision", "mysql", "postgres", "sql", "filesystem", "python"]`.
- Thêm `EntitySpec` (`code: str`, `connection: str`).
- Thêm các trường:
  - `entities: Optional[list[EntitySpec]] = None`
  - `file_format: Optional[Literal["csv", "excel", "parquet"]] = None`
  - `file_glob: Optional[str] = None`
  - `sheet: Optional[str] = None`
  - `encoding: Optional[str] = None`
  - `code_file: Optional[str] = None`
  - `primary_key: Optional[str | list[str]] = None`

- [ ] **Step 2: Mở rộng `validator.py`**
- Phân luồng validation theo `source_type`:
  - `sql-family`: Kiểm tra kết nối trong registry (kể cả trong `entities[*]`), kiểm tra composite primary key chứa `_legal_entity` khi có multi-entity và merge.
  - `filesystem`: Bắt buộc `file_format` + `file_glob`, chặn path traversal (`..` hoặc `/`).
  - `python`: Bắt buộc `code_file` tồn tại trong bundle zip, quét regex chống lộ secret.
- Cross-check `DagSpec.dlt_sources` khớp với danh sách source đã compile.

- [ ] **Step 3: Cập nhật `dlt_compiler.py` Dispatch**
- `_compile_sql(...)`: Xử lý đơn lẻ hoặc loop tạo N resources cho N legal entities, inject `_legal_entity` qua `add_map`.
- `_compile_filesystem(...)`: Template đọc `LANDING_DIR` + `file_glob`, chunked stream qua pandas/openpyxl, incremental theo mtime.
- `_compile_python(...)`: Sao chép nguyên vẹn `code_file` vào build destination.

- [ ] **Step 4: Cập nhật `dbt_compiler.py`**
Đảm bảo `sources.yml` sinh đầy đủ các bảng raw cho cả multi-entity và python sources.

- [ ] **Step 5: Chạy Platform Unit Tests**
```bash
pytest backend/platform/tests/
```

- [ ] **Step 6: Commit**
```bash
git add backend/platform/app/ backend/platform/tests/
git commit -m "feat(compiler): support multi-entity sql, filesystem, and python dlt sources"
```

---

### Task 3: Backend Landing Zone API (Upload, List, Delete)

**Files:**
- Create: `backend/platform/app/landing.py`
- Modify: `backend/platform/app/api.py`
- Create: `backend/platform/tests/test_landing_api.py`

- [ ] **Step 1: Xây dựng `landing.py`**
- Các hàm tiện ích:
  - `save_landing_file(pipeline: str, filename: str, content: bytes) -> dict`
  - `list_landing_files(pipeline: Optional[str] = None) -> list[dict]`
  - `delete_landing_file(pipeline: str, filename: str) -> bool`
- Chống path traversal, chuẩn hóa tên file an toàn.

- [ ] **Step 2: Thêm Endpoints vào `api.py`**
- `POST /api/landing/upload` (Multipart form: `file`, `pipeline`).
- `GET /api/landing/files` (Query param: `pipeline`).
- `DELETE /api/landing/files/{pipeline}/{filename}`.

- [ ] **Step 3: Chạy Unit Test API**
```bash
pytest backend/platform/tests/test_landing_api.py
```

- [ ] **Step 4: Commit**
```bash
git add backend/platform/app/landing.py backend/platform/app/api.py backend/platform/tests/test_landing_api.py
git commit -m "feat(api): add landing zone file upload, list, and delete endpoints"
```

---

### Task 4: Frontend UI Kit Tabs, File Dropzone & Ingestion Hub (`/dlt`)

**Files:**
- Create: `frontend/src/components/ui/Tabs.tsx`
- Create: `frontend/src/components/ui/FileDropzone.tsx`
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/app/dlt/page.tsx`

- [ ] **Step 1: Tạo `Tabs.tsx`**
Component Tab chuyển đổi mượt mà, token-only, accessible (`role="tablist"`).

- [ ] **Step 2: Tạo `FileDropzone.tsx`**
Khu vực kéo-thả file bo viền đứt đoạn kèm dropdown chọn target pipeline và nút Upload.

- [ ] **Step 3: Cập nhật `frontend/src/lib/api.ts`**
Thêm `apiUploadLandingFile`, `apiListLandingFiles`, `apiDeleteLandingFile`.

- [ ] **Step 4: Nâng cấp `frontend/src/app/dlt/page.tsx` thành Ingestion Hub 2 Tab**
- **Header & 3 StatCards**: `TỔNG SOURCES`, `NAVISION ENTITIES`, `LANDING FILES`.
- **Tab Navigation**:
  - `📦 Ingestion Sources (5)`:
    - Badge hiển thị loại nguồn phong phú (`Navision (15 entities)`, `MySQL 5.7`, `PostgreSQL 18`, `Filesystem (.xlsx)`, `Custom Python (@dlt)`).
    - Accordion Row mở rộng: Hiển thị danh sách 15 chips pháp nhân (`vn01` - `vn15`) kèm dark code block YAML/Python spec và inline `RunTerminal`.
  - `📁 File Landing Zone (8)`:
    - Dropzone Upload Card phía trên.
    - SectionTableCard danh sách file với format, dung lượng, ngày tải, Ingest Status pill (`Đã nạp RAW` / `Chờ xử lý`), nút `Trigger Ingest` và nút `Xóa`.

- [ ] **Step 5: Lint & Typecheck**
```bash
cd frontend && npm run lint && npm run typecheck
```

- [ ] **Step 6: Commit**
```bash
git add frontend/src/components/ui/Tabs.tsx frontend/src/components/ui/FileDropzone.tsx frontend/src/lib/api.ts frontend/src/app/dlt/page.tsx
git commit -m "feat(ui): implement tabbed Ingestion Hub with multi-entity cards and file landing zone"
```

---

### Task 5: Kiểm thử Tích hợp & Real User Simulation (CDP Browser Verification)

**Files:**
- Create: `scratch/cdp_ingestion_hub_verification.mjs`

- [ ] **Step 1: Rebuild Docker Stack**
```bash
docker compose up -d --build platform-api platform-web airflow-worker
```

- [ ] **Step 2: Chạy CDP Real User Simulation**
- Mở `http://localhost:3010/dlt`.
- Kiểm tra Tab 1: Mở rộng hàng Navision, xem 15 chips pháp nhân và YAML spec.
- Chuyển sang Tab 2: Kéo-thả/upload file mẫu `sales_monthly.xlsx`, kiểm tra xuất hiện trong bảng.
- Chụp ảnh màn hình làm bằng chứng trực quan.

- [ ] **Step 3: Cập nhật Walkthrough & Docs**
- Cập nhật `walkthrough.md` với đầy đủ ảnh chụp thực tế.
- Cập nhật `docs/CONFIG.md`.
