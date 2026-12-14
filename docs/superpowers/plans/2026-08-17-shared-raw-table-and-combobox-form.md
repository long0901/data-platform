# Shared RAW Table Ingestion & Combobox Form Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cho phép nhiều nguồn trích xuất (dlt sources) đổ chung vào 1 bảng đích RAW (loại bỏ rule chặn duplicate `dest_table` trong validator) và nâng cấp các trường trong modal Create Ingestion Source thành Combobox (gợi ý giá trị đã có hoặc tự do gõ mới).

**Architecture:**
- Backend: Xóa bỏ kiểm tra trùng lặp `dest_table` trong `validator.py`. Hàm `compile_sources_yml` trong `dbt_compiler.py` đã dùng `set[str]` để gom bảng nên tự động deduplicate các bảng cùng tên trong `sources.yml`.
- Frontend: `SourceFormModal.tsx` fetch danh sách source hiện có và bảng trong schema `raw`, tạo các `<datalist>` gắn vào `<Input list="...">` cho 5 trường: `Source Schema`, `Source Table Name`, `Incremental Column`, `RAW Destination Table`, `Primary Key`.

**Tech Stack:** React 19, TypeScript, Next.js 16, Python 3.13, pytest, Playwright / CDP Browser Automation.

## Global Constraints

- Backend tests chạy với `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/`.
- Frontend build chạy với `npm --prefix frontend run build`.
- BẮT BUỘC chụp ảnh màn hình (Screenshot) qua CDP / Browser Automation làm bằng chứng sau khi hoàn thành code UI.
- Giữ nguyên convention commit, KHÔNG git push.

---

### Task 1: Backend - Bỏ rule chặn trùng `dest_table` & Thêm Unit Tests

**Files:**
- Modify: `backend/platform/app/bundle/validator.py`
- Test: `backend/platform/tests/test_bundle_schema.py`
- Test: `backend/platform/tests/test_compilers.py`

**Interfaces:**
- Consumes: `WorkspaceDoc` chứa nhiều `dlt_source` có cùng `dest_table`
- Produces: `validate_workspace` trả về 0 lỗi; `compile_sources_yml` sinh danh sách bảng duy nhất.

- [ ] **Step 1: Viết failing test trong `test_bundle_schema.py` và `test_compilers.py`**

Trong `backend/platform/tests/test_bundle_schema.py`:
```python
def test_validate_allows_multiple_sources_sharing_same_dest_table():
    ws = WorkspaceDoc.load_from_entries({
        "system.yaml": _entries()["system.yaml"],
        "pipelines/sales/sources/orders_mysql.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "orders_mysql", "pipeline": "sales"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": "orders", "dest_table": "raw_orders",
                     "primary_key": "id", "write_disposition": "merge"}}).encode(),
        "pipelines/sales/sources/orders_pg.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "orders_pg", "pipeline": "sales"},
            "spec": {"source_type": "postgres", "connection": "mysql_orders",
                     "table": "orders_alt", "dest_table": "raw_orders",
                     "primary_key": "id", "write_disposition": "merge"}}).encode(),
    })
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert errors == []
```

Trong `backend/platform/tests/test_compilers.py`:
```python
def test_compile_sources_yml_deduplicates_shared_dest_tables():
    from app.compiler.dbt_compiler import compile_sources_yml
    from app.bundle.schema import SourceSpec
    specs = [
        ("src1", SourceSpec(source_type="mysql", table="orders", dest_table="shared_orders")),
        ("src2", SourceSpec(source_type="postgres", table="orders_pg", dest_table="shared_orders")),
    ]
    yml_str = compile_sources_yml(specs)
    raw_doc = yaml.safe_load(yml_str)
    tables = [t["name"] for t in raw_doc["sources"][0]["tables"]]
    assert tables == ["shared_orders"]
```

- [ ] **Step 2: Chạy test để xác nhận test fail do validator chặn trùng**

Chạy: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_schema.py -k test_validate_allows_multiple_sources_sharing_same_dest_table`
Kết quả mong đợi: FAIL (do validator hiện tại báo lỗi trùng `dest_table`).

- [ ] **Step 3: Sửa `backend/platform/app/bundle/validator.py`**

Xóa bỏ `dest_tables` tracking dict và các đoạn kiểm tra `if dest in dest_tables:` cho `sql`, `filesystem`, `python`.

- [ ] **Step 4: Chạy lại test để xác nhận test pass 100%**

Chạy: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_schema.py backend/platform/tests/test_compilers.py`
Kết quả mong đợi: PASS 100%.

- [ ] **Step 5: Commit task 1**

```bash
git add backend/platform/app/bundle/validator.py backend/platform/tests/test_bundle_schema.py backend/platform/tests/test_compilers.py
git commit -m "feat(validator): allow multiple dlt sources to share same dest_table in raw schema"
```

---

### Task 2: Frontend UI - Nâng cấp Form Comboboxes với `<datalist>`

**Files:**
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`

**Interfaces:**
- Consumes: `GET /api/workspace/sources` và `pgListTables("raw")`
- Produces: `<Input list="...">` và các `<datalist>` gợi ý cho 5 trường form.

- [ ] **Step 1: Fetch danh sách workspace sources và raw tables khi modal mount**

Trong `SourceFormModalContent`:
- State `workspaceSources: any[]`
- State `rawTables: string[]`
- `useEffect`: Gọi song song `apiGet<{ sources: any[] }>("/api/workspace/sources")` và `pgListTables("raw").catch(() => [])`.

- [ ] **Step 2: Tính toán danh sách gợi ý (memoized/derived lists)**

- `destTableSuggestions`: Union của `rawTables` và `workspaceSources.map(s => s.spec?.dest_table || s.spec?.table || s.name)` + `spec.dest_tables`.
- `sourceTableSuggestions`: `workspaceSources.filter(s => !connection || s.spec?.connection === connection).map(s => s.spec?.table).filter(Boolean)`.
- `sourceSchemaSuggestions`: `workspaceSources.filter(s => !connection || s.spec?.connection === connection).map(s => s.spec?.source_schema).concat(["public", "dbo", "crm", "sales"])`.
- `incrementalKeySuggestions`: Distinct `s.spec?.incremental_key` từ `workspaceSources`.
- `primaryKeySuggestions`: Distinct `s.spec?.primary_key` (formatted) từ `workspaceSources`.

- [ ] **Step 3: Render các `<datalist>` và gán thuộc tính `list` vào `<Input>`**

Gán `list` vào các `Input`:
- `list="dlt-dest-tables-list"` cho RAW Destination Table (Database, Navision, Filesystem).
- `list="dlt-source-tables-list"` cho Source Table Name.
- `list="dlt-source-schemas-list"` cho Source Schema.
- `list="dlt-incremental-keys-list"` cho Incremental Column.
- `list="dlt-primary-keys-list"` cho Primary Key.

- [ ] **Step 4: Kiểm tra build TypeScript / Frontend**

Chạy lệnh: `npm --prefix frontend run build`
Kết quả mong đợi: Build thành công không có lỗi type error.

- [ ] **Step 5: Commit task 2**

```bash
git add frontend/src/components/ui/SourceFormModal.tsx
git commit -m "feat(ui): add datalist combobox suggestions to ingestion source form fields"
```

---

### Task 3: Rebuild Container, Browser Automation Test & Visual Evidence

**Files:**
- Test: `scripts/e2e_dbt_ui_test.mjs` (hoặc tạo script kiểm thử form `scripts/e2e_source_form_test.mjs`)

- [ ] **Step 1: Rebuild container `platform-web`**

```bash
docker compose build platform-web && docker compose up -d --no-deps platform-web
```

- [ ] **Step 2: Chạy kiểm thử Playwright / CDP và chụp ảnh màn hình**

Tạo script `scripts/e2e_source_combobox_test.mjs` mở trang `http://localhost:3010/dlt`, mở modal, tương tác với các trường combobox, kiểm tra gợi ý, và lưu ảnh màn hình vào artifact directory `/home/cthuy/.gemini/antigravity-ide/brain/57368f76-94b3-4ba9-a3b9-4dee55cd8b29/combobox_form_evidence.png`.

- [ ] **Step 3: Chạy toàn bộ backend test suite**

```bash
PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/
```

- [ ] **Step 4: Cập nhật walkthrough.md với bằng chứng trực quan**

Nhúng screenshot vào `walkthrough.md` và commit hoàn tất.
