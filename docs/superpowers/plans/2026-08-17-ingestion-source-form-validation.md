# Ingestion Source Form & Validation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cải thiện form khai báo nguồn dữ liệu Ingestion Source trên UI (thêm Source Schema, chuẩn hóa Primary Key sang mảng, giữ nguyên source_type: sql) và chặn lỗi logic `replace` + `incremental_key` trong validator backend.

**Architecture:** 
- Frontend (`SourceFormModal.tsx`): Bổ sung input field `Source Schema` trong Database config, convert `primaryKey` string sang mảng chuỗi `list[str]` nhất quán, bảo toàn `source_type: "sql"`.
- Backend (`validator.py`): Bổ sung validation rule kiểm tra nếu `write_disposition == "replace"` và có `incremental_key` thì trả lỗi reject plan.

**Tech Stack:** React, TypeScript, TailwindCSS, Python 3.13, Pydantic, pytest.

## Global Constraints

- Backend tests chạy trong virtualenv: `source backend/platform/.venv/bin/activate` hoặc `backend/platform/.venv/bin/pytest backend/platform/tests`.
- Giữ nguyên convention commit: `feat(...)` hoặc `fix(...)`. KHÔNG git push.

---

### Task 1: Backend Validation - Chặn `replace` kết hợp `incremental_key`

**Files:**
- Modify: `backend/platform/app/bundle/validator.py`
- Test: `backend/platform/tests/test_bundle_schema.py`

**Interfaces:**
- Consumes: `SourceSpec` dictionary trong `ResourceDoc.spec`
- Produces: ValidationError message khi `write_disposition == "replace"` và `incremental_key` không rỗng.

- [ ] **Step 1: Viết failing test trong `test_bundle_schema.py`**

```python
def test_validate_rejects_replace_with_incremental_key():
    ws = WorkspaceDoc.load_from_entries({
        "system.yaml": _entries()["system.yaml"],
        "pipelines/sales/sources/bad_source.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "bad_src", "pipeline": "sales"},
            "spec": {
                "source_type": "mysql",
                "connection": "mysql_orders",
                "table": "orders",
                "incremental_key": "updated_at",
                "write_disposition": "replace"
            }
        }).encode(),
    })
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert any("write_disposition=replace không thể kết hợp với incremental_key" in e for e in errors)
```

- [ ] **Step 2: Chạy test để xác nhận test fail**

Chạy lệnh: `backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_schema.py -k test_validate_rejects_replace_with_incremental_key`
Kết quả mong đợi: FAIL (do validator chưa có rule này)

- [ ] **Step 3: Thêm logic kiểm tra vào `backend/platform/app/bundle/validator.py`**

Trong hàm `validate_workspace`, tại khối kiểm tra `source_type in ("navision", "mysql", "postgres", "sql")` và khối chung:
```python
if write_disposition == "replace" and spec.get("incremental_key"):
    errors.append(
        f"{r.path}: write_disposition=replace không thể kết hợp với incremental_key "
        f"(replace sẽ xoá toàn bộ bảng đích và chỉ nạp delta mới, gây mất dữ liệu cũ; "
        f"hãy đổi write_disposition sang 'append' hoặc 'merge')"
    )
```

- [ ] **Step 4: Chạy lại test để xác nhận test pass**

Chạy lệnh: `backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_schema.py`
Kết quả mong đợi: PASS 100%

- [ ] **Step 5: Commit task 1**

```bash
git add backend/platform/app/bundle/validator.py backend/platform/tests/test_bundle_schema.py
git commit -m "fix(validator): reject replace write_disposition with incremental_key"
```

---

### Task 2: Frontend UI - Bổ sung Source Schema, Chuẩn hoá Primary Key & Preserve SQL Type

**Files:**
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`

**Interfaces:**
- Consumes: `SourceFormModalProps`, `registryConnections`, `initialData`
- Produces: Cập nhật JSON manifest nộp tới API `POST /api/plan`

- [ ] **Step 1: Thêm trường `Source Schema` vào giao diện Database Configuration**

Trong `frontend/src/components/ui/SourceFormModal.tsx` tại block `sourceType === "database"`:
- Điều chỉnh grid layout thành `grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4` (hoặc cấu trúc 2 hàng rõ ràng).
- Thêm trường `<FormField label="Source Schema (optional)">` với Input bind vào `sourceSchema`, placeholder:
  `dbEngine === "postgres" ? "e.g. public, sales, crm" : "e.g. database_name / schema (optional)"`

- [ ] **Step 2: Chuẩn hoá `primary_key` thành `list[str]` trong `handleSubmit`**

Trong `handleSubmit` cho cả 3 nhánh `database`, `navision`, `filesystem`:
```ts
if (primaryKey.trim()) {
  const pkList = primaryKey
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  if (pkList.length > 0) {
    spec.primary_key = pkList;
  }
}
```

- [ ] **Step 3: Bảo toàn `source_type: "sql"` khi edit**

Trong `handleSubmit` cho nhánh `database`:
```ts
if (initialData?.spec?.source_type === "sql" && dbEngine === "mysql") {
  spec.source_type = "sql";
} else {
  spec.source_type = dbEngine;
}
```

- [ ] **Step 4: Kiểm tra build TypeScript / Frontend**

Chạy kiểm tra lint & build frontend:
```bash
npm --prefix frontend run build
```
Kết quả mong đợi: Build thành công không có lỗi type error.

- [ ] **Step 5: Commit task 2**

```bash
git add frontend/src/components/ui/SourceFormModal.tsx
git commit -m "feat(ui): add source schema input, normalize primary_key to list, preserve sql source_type"
```

---

### Task 3: Verification & Integration Testing

**Files:**
- Test: `backend/platform/tests/`

- [ ] **Step 1: Chạy toàn bộ backend test suite**

```bash
backend/platform/.venv/bin/pytest backend/platform/tests/
```
Kết quả mong đợi: Tất cả test case trong backend platform đều PASSED.

- [ ] **Step 2: Commit và hoàn tất tài liệu walkthrough**

Tạo walkthrough summary ghi nhận các thay đổi đã hoàn thành.
