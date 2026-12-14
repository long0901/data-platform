# Workspace Plan & Apply Critical / High Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all Critical and High issues on `/workspace` (Plan & Apply) across backend and frontend, including safe rollback flags, upload/zip bomb protection, TOCTOU locking, dbt parse on plan, shared dest_table warnings, atomic history persistence, CSRF protection, and improved UI confirm dialogs/tooltips/summary badges.

**Architecture:** 
- Backend: `store.py` tracks active versions with `can_rollback`, `zipper.py` enforces zip member and size limits, `api.py` reads upload streams in 1MB chunks and runs plan diff under non-reentrant `workspace_lock()`. `apply_engine.py` returns a 3-tuple `(lineage, errors, warnings)` for `_run_dbt_parse`, `validator.py` collects shared `dest_table` warnings, and `history.json` writes atomically via tempfile replacement.
- Frontend: Next.js API proxy validates `Sec-Fetch-Site` and `Origin` headers against CSRF. `ConfirmDangerDialog` handles async submission, `PlanApplyPanel` shows Apply confirmation with change counts, renders local datetime and summary badges, disables GC-pruned rollback buttons with tooltips, and displays non-blocking plan warnings.

**Tech Stack:** FastAPI, Python 3.11, Next.js 16, React 19, Tailwind CSS, Playwright Core.

## Global Constraints

- Response language: Vietnamese (tiếng Việt). Code symbols/tables/functions in English (snake_case / camelCase).
- Version pin: `dbt-core==1.11.12`, `dbt-postgres==1.11.0`.
- All backend tests must run in `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/`.
- UI changes must be verified using CDP/Playwright browser automation and screenshot evidence captured.
- Local commit after every task. DO NOT git push.

---

### Task 1: BE-1 Flag `can_rollback` on `GET /api/history`

**Files:**
- Modify: `backend/platform/app/store.py`
- Modify: `backend/platform/app/api.py`
- Test: `backend/platform/tests/test_api.py`

**Interfaces:**
- `store.rollbackable_apply_ids() -> set[str]`: returns set of directory names under `versions/` that contain `manifest.json`.
- `GET /api/history`: each record includes `can_rollback: bool`.

- [ ] **Step 1: Write failing test in `backend/platform/tests/test_api.py`**

```python
def test_history_annotates_can_rollback(client, tmp_path, monkeypatch):
    import json
    from app import store
    monkeypatch.setattr(store, "workspace_dir", lambda: tmp_path)
    
    # Create two versions: v1 complete (with manifest), v2 without manifest (or gc'd)
    v1 = tmp_path / "versions" / "apply_1"
    v1.mkdir(parents=True, exist_ok=True)
    (v1 / "manifest.json").write_text("{}")
    
    history_data = [
        {"action": "apply", "apply_id": "apply_1", "created_at": "2026-08-17T00:00:00Z"},
        {"action": "apply", "apply_id": "apply_old_gc", "created_at": "2026-08-16T00:00:00Z"},
        {"action": "rollback", "to_apply_id": "apply_1", "created_at": "2026-08-17T01:00:00Z"},
    ]
    (tmp_path / "history.json").write_text(json.dumps(history_data))
    
    res = client.get("/api/history")
    assert res.status_code == 200
    items = res.json()["items"]
    assert items[0]["can_rollback"] is True
    assert items[1]["can_rollback"] is False
    assert items[2]["can_rollback"] is True
```

- [ ] **Step 2: Run test to verify it fails**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_api.py -k test_history_annotates_can_rollback -v`

- [ ] **Step 3: Implement `rollbackable_apply_ids` and annotate in `api.py`**

In `backend/platform/app/store.py`:
```python
def rollbackable_apply_ids() -> set[str]:
    vdir = versions_dir()
    if not vdir.exists():
        return set()
    return {p.name for p in vdir.iterdir() if p.is_dir() and (p / "manifest.json").is_file()}
```

In `backend/platform/app/api.py`:
```python
@router.get("/history")
def history():
    records = store.list_history()
    valid_targets = store.rollbackable_apply_ids()
    annotated = []
    for r in records:
        target = r.get("apply_id") if r.get("action") == "apply" else r.get("to_apply_id")
        item = dict(r)
        item["can_rollback"] = bool(target and target in valid_targets)
        annotated.append(item)
    return {"items": annotated}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_api.py -k test_history_annotates_can_rollback -v`

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/store.py backend/platform/app/api.py backend/platform/tests/test_api.py
git commit -m "feat(store): add rollbackable_apply_ids and annotate history with can_rollback"
```

---

### Task 2: BE-2 Upload Limits (50MB) and Zip Bomb Protection

**Files:**
- Modify: `backend/platform/app/bundle/zipper.py`
- Modify: `backend/platform/app/api.py`
- Test: `backend/platform/tests/test_zipper_diff.py`
- Test: `backend/platform/tests/test_api.py`

**Interfaces:**
- `MAX_PLAN_ZIP_BYTES = 50 * 1024 * 1024` (50MB)
- `MAX_ZIP_MEMBERS = 2000`
- `MAX_TOTAL_UNCOMPRESSED = 200 * 1024 * 1024` (200MB)

- [ ] **Step 1: Write failing tests for zipper limits and upload 413**

In `backend/platform/tests/test_zipper_diff.py`:
```python
import io
import zipfile
import pytest
from app.bundle.zipper import unzip_entries

def test_unzip_entries_rejects_excessive_member_count():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for i in range(2005):
            z.writestr(f"file_{i}.txt", b"x")
    with pytest.raises(ValueError, match="quá 2000 files"):
        unzip_entries(buf.getvalue())

def test_unzip_entries_rejects_excessive_uncompressed_size():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        # 1 zip entry with fake uncompressed size or large content
        z.writestr("large.txt", b"0" * 1024)
        # Manually alter infolist file_size if testing header or write 205MB sparse
```

In `backend/platform/tests/test_api.py`:
```python
def test_plan_upload_rejects_file_exceeding_50mb(client):
    # Send stream chunk > 50MB
    large_bytes = b"0" * (51 * 1024 * 1024)
    res = client.post("/api/plan", files={"file": ("bundle.zip", io.BytesIO(large_bytes), "application/zip")})
    assert res.status_code == 413
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_zipper_diff.py backend/platform/tests/test_api.py -k "excessive or exceeding_50mb" -v`

- [ ] **Step 3: Implement limits in `zipper.py` and `api.py`**

In `backend/platform/app/bundle/zipper.py`:
```python
MAX_ZIP_MEMBERS = 2000
MAX_TOTAL_UNCOMPRESSED = 200 * 1024 * 1024  # 200MB

def unzip_entries(data: bytes) -> dict[str, bytes]:
    out: dict[str, bytes] = {}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        infolist = z.infolist()
        if len(infolist) > MAX_ZIP_MEMBERS:
            raise ValueError(f"bundle chứa quá {MAX_ZIP_MEMBERS} files (nhận {len(infolist)})")
        total_size = sum(info.file_size for info in infolist)
        if total_size > MAX_TOTAL_UNCOMPRESSED:
            raise ValueError(f"tổng dung lượng giải nén ({total_size} bytes) vượt quá giới hạn {MAX_TOTAL_UNCOMPRESSED} bytes")
        for info in infolist:
            name = info.filename
            if name.endswith("/"):
                continue
            if not _is_safe_member(name):
                raise ValueError(
                    f"bundle chứa entry không an toàn (path traversal/zip-slip): {name!r}")
            out[name] = z.read(name)
    return out
```

In `backend/platform/app/api.py`:
```python
MAX_PLAN_ZIP_BYTES = 50 * 1024 * 1024  # 50MB

@router.post("/plan")
async def plan(file: UploadFile = File(...)):
    chunks = []
    total = 0
    while chunk := await file.read(1024 * 1024):  # 1MB chunk
        total += len(chunk)
        if total > MAX_PLAN_ZIP_BYTES:
            raise HTTPException(status_code=413, detail=f"Dung lượng file zip ({total} bytes) vượt quá giới hạn {MAX_PLAN_ZIP_BYTES} bytes (50MB)")
        chunks.append(chunk)
    zip_data = b"".join(chunks)
    ...
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_zipper_diff.py backend/platform/tests/test_api.py -v`

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/bundle/zipper.py backend/platform/app/api.py backend/platform/tests/test_zipper_diff.py backend/platform/tests/test_api.py
git commit -m "feat(security): enforce 50MB upload limit and zip bomb member/size guards"
```

---

### Task 3: BE-3 Fix TOCTOU Plan Locking & Refactor CRUD Endpoints

**Files:**
- Modify: `backend/platform/app/api.py`
- Test: `backend/platform/tests/test_api.py`

**Interfaces:**
- `_diff_and_save_plan_locked(ws: WorkspaceDoc, zip_data: bytes) -> dict`: runs inside `store.workspace_lock()`.

- [ ] **Step 1: Write test verifying base_apply_id matches active version under lock**

- [ ] **Step 2: Implement `_diff_and_save_plan_locked` and refactor `api.py`**

In `backend/platform/app/api.py`:
```python
from starlette.concurrency import run_in_threadpool

def _diff_and_save_plan_locked(ws: WorkspaceDoc, zip_data: bytes) -> dict:
    with store.workspace_lock():
        diff = plan_diff(ws.resources, store.get_workspace_docs())
        plan_id = save_plan(zip_data, diff, base_apply_id=store.get_active_apply_id())
        return {"plan_id": plan_id, **diff}

def _plan_from_edited_entries(updated_entries: dict[str, bytes]) -> dict:
    ws = WorkspaceDoc.load_from_entries(updated_entries)
    errors = validate_workspace(ws, get_settings().known_connections())
    warnings = collect_workspace_warnings(ws)
    if errors:
        return {"plan_id": None, "errors": errors, "warnings": warnings, "summary": {}, "details": []}
    zip_data = zip_entries(updated_entries)
    res = _diff_and_save_plan_locked(ws, zip_data)
    return {"errors": [], "warnings": warnings, **res}
```

- [ ] **Step 3: Run all api tests**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_api.py -v`

- [ ] **Step 4: Commit**

```bash
git add backend/platform/app/api.py backend/platform/tests/test_api.py
git commit -m "fix(api): execute plan diff and save_plan under workspace lock to eliminate TOCTOU race"
```

---

### Task 4: BE-4 dbt Parse during Plan & 3-tuple `_run_dbt_parse`

**Files:**
- Modify: `backend/platform/app/apply_engine.py`
- Modify: `backend/platform/app/api.py`
- Create/Modify: `backend/platform/tests/conftest.py`
- Modify: `backend/platform/tests/test_apply_dbt_parse.py`

**Interfaces:**
- `_run_dbt_parse(compiled: dict[str, str], parse_mode: str) -> tuple[dict | None, list[str], list[str]]`: returns `(lineage, errors, warnings)`.

- [ ] **Step 1: Update `backend/platform/tests/conftest.py` with `PLATFORM_DBT_PARSE=off` fixture**

In `backend/platform/tests/conftest.py`:
```python
import os
import pytest

@pytest.fixture(autouse=True)
def default_dbt_parse_mode(monkeypatch):
    monkeypatch.setenv("PLATFORM_DBT_PARSE", "off")
```

- [ ] **Step 2: Update `_run_dbt_parse` to return 3-tuple in `apply_engine.py`**

In `backend/platform/app/apply_engine.py`:
```python
def _run_dbt_parse(compiled: dict[str, str], parse_mode: str = "strict") -> tuple[dict | None, list[str], list[str]]:
    dbt_files = {k: v for k, v in compiled.items() if k.startswith("dbt/")}
    if not dbt_files:
        return None, [], []

    if parse_mode == "off":
        return None, [], ["dbt validation disabled (PLATFORM_DBT_PARSE=off)"]

    dbt_bin = shutil.which("dbt")
    if not dbt_bin:
        if parse_mode == "strict":
            return None, ["dbt binary không tìm thấy trong PATH — vui lòng cài dbt hoặc set PLATFORM_DBT_PARSE=warn"], []
        return None, [], ["dbt validation skipped: dbt binary không tìm thấy trong PATH"]
    ...
```

- [ ] **Step 3: Integrate dbt parse into `plan()` in `api.py`**

In `backend/platform/app/api.py` `plan()`:
```python
        # Compile workspace để check collisions và chạy dbt parse
        try:
            compiled = compile_workspace(ws, entries=entries)
        except ValueError as e:
            return {"plan_id": None, "errors": [str(e)], "warnings": warnings, "summary": {}, "details": []}

        _, parse_errors, parse_warnings = _run_dbt_parse(compiled, parse_mode=get_settings().dbt_parse)
        warnings.extend(parse_warnings)
        if parse_errors:
            return {"plan_id": None, "errors": parse_errors, "warnings": warnings, "summary": {}, "details": []}
```

- [ ] **Step 4: Update and run `test_apply_dbt_parse.py`**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_apply_dbt_parse.py -v`

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/apply_engine.py backend/platform/app/api.py backend/platform/tests/conftest.py backend/platform/tests/test_apply_dbt_parse.py
git commit -m "feat(apply): return 3-tuple from dbt parse and execute validation during plan"
```

---

### Task 5: BE-5 Warning on Shared `dest_table`

**Files:**
- Modify: `backend/platform/app/bundle/validator.py`
- Modify: `backend/platform/app/api.py`
- Create: `backend/platform/tests/test_validator_warnings.py`

**Interfaces:**
- `collect_workspace_warnings(ws: WorkspaceDoc) -> list[str]`: returns warnings for dangerous shared dest tables.

- [ ] **Step 1: Write tests in `backend/platform/tests/test_validator_warnings.py`**

```python
from app.bundle.schema import ResourceDoc, WorkspaceDoc
from app.bundle.validator import collect_workspace_warnings

def test_shared_dest_table_replace_mode_emits_warning():
    ws = WorkspaceDoc(resources=[
        ResourceDoc(kind="dlt_source", path="a.yaml", metadata={"name": "s1", "pipeline": "p1"},
                    spec={"source_type": "mysql", "dest_table": "raw_orders", "write_disposition": "replace"}),
        ResourceDoc(kind="dlt_source", path="b.yaml", metadata={"name": "s2", "pipeline": "p1"},
                    spec={"source_type": "postgres", "dest_table": "raw_orders", "write_disposition": "merge", "primary_key": "id"}),
    ])
    warnings = collect_workspace_warnings(ws)
    assert any("raw_orders" in w and "replace" in w for w in warnings)

def test_shared_dest_table_all_merge_same_pk_no_warning():
    ws = WorkspaceDoc(resources=[
        ResourceDoc(kind="dlt_source", path="a.yaml", metadata={"name": "s1", "pipeline": "p1"},
                    spec={"source_type": "mysql", "dest_table": "raw_orders", "write_disposition": "merge", "primary_key": "id"}),
        ResourceDoc(kind="dlt_source", path="b.yaml", metadata={"name": "s2", "pipeline": "p1"},
                    spec={"source_type": "postgres", "dest_table": "raw_orders", "write_disposition": "merge", "primary_key": "id"}),
    ])
    warnings = collect_workspace_warnings(ws)
    assert warnings == []
```

- [ ] **Step 2: Implement `collect_workspace_warnings` in `validator.py`**

- [ ] **Step 3: Run test to verify it passes**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_validator_warnings.py -v`

- [ ] **Step 4: Commit**

```bash
git add backend/platform/app/bundle/validator.py backend/platform/app/api.py backend/platform/tests/test_validator_warnings.py
git commit -m "feat(validator): add collect_workspace_warnings for unsafe shared dest_tables"
```

---

### Task 6: BE-6 Microseconds in `plan_id` & Robust `_gc`

**Files:**
- Modify: `backend/platform/app/plan_store.py`
- Test: `backend/platform/tests/test_plan_store.py`

**Interfaces:**
- `plan_id`: `f"plan_{datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d_%H%M%S_%f')}_{uuid.uuid4().hex[:6]}"`
- `_gc`: uses `shutil.rmtree(ignore_errors=True)`.

- [ ] **Step 1: Update `plan_store.py` and `test_plan_store.py`**

- [ ] **Step 2: Run test to verify it passes**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_plan_store.py -v`

- [ ] **Step 3: Commit**

```bash
git add backend/platform/app/plan_store.py backend/platform/tests/test_plan_store.py
git commit -m "feat(plan_store): add microsecond resolution to plan_id and make _gc robust with rmtree"
```

---

### Task 7: BE-7 Atomic `history.json` & Logging Corrupt File

**Files:**
- Modify: `backend/platform/app/store.py`
- Test: `backend/platform/tests/test_store_apply.py`

**Interfaces:**
- `save_history(record: dict)`: atomic tempfile mkstemp + os.replace.
- `list_history()`: logs warning on JSONDecodeError.

- [ ] **Step 1: Write test for corrupt history.json in `test_store_apply.py`**

- [ ] **Step 2: Implement atomic save_history and logged list_history in `store.py`**

- [ ] **Step 3: Run tests**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_store_apply.py -v`

- [ ] **Step 4: Commit**

```bash
git add backend/platform/app/store.py backend/platform/tests/test_store_apply.py
git commit -m "feat(store): atomic history.json persistence and warning log on corrupt JSON"
```

---

### Task 8: BE-8 CSRF Protection on Next.js Proxy & Startup Token Warning

**Files:**
- Modify: `frontend/src/app/api/[...path]/route.ts`
- Modify: `backend/platform/app/main.py`

**Interfaces:**
- Next.js proxy route handler blocks cross-site state-changing requests.
- `main.py` logs token warning once on lifespan startup.

- [ ] **Step 1: Implement CSRF checks in `frontend/src/app/api/[...path]/route.ts`**

```typescript
  // CSRF Guard for state-changing requests
  if (!["GET", "HEAD"].includes(req.method)) {
    const secFetchSite = req.headers.get("sec-fetch-site");
    if (secFetchSite && !["same-origin", "none"].includes(secFetchSite)) {
      return new Response("CSRF check failed: cross-site request forbidden", {
        status: 403,
        headers: { "content-type": "text/plain" },
      });
    }
    if (!secFetchSite) {
      const origin = req.headers.get("origin");
      const host = req.headers.get("host");
      if (origin && host) {
        try {
          const originHost = new URL(origin).host;
          if (originHost !== host) {
            return new Response("CSRF check failed: origin mismatch", {
              status: 403,
              headers: { "content-type": "text/plain" },
            });
          }
        } catch {
          return new Response("CSRF check failed: invalid origin", {
            status: 403,
            headers: { "content-type": "text/plain" },
          });
        }
      }
    }
  }
```

- [ ] **Step 2: Update `backend/platform/app/main.py` lifespan**

- [ ] **Step 3: Run backend pytest suite**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/ -v`

- [ ] **Step 4: Commit**

```bash
git add frontend/src/app/api/[...path]/route.ts backend/platform/app/main.py
git commit -m "security(proxy): add CSRF protection headers validation and log token warning at startup"
```

---

### Task 9: FE-10 & FE-9 ConfirmDangerDialog Improvements & Apply/Rollback Modals

**Files:**
- Modify: `frontend/src/components/ui/ConfirmDangerDialog.tsx`
- Modify: `frontend/src/components/PlanApplyPanel.tsx`

**Interfaces:**
- `ConfirmDangerDialog`: accepts async `onConfirm`, `cancelLabel?: string`, manages `submitting` state.
- `PlanApplyPanel`: Apply button opens confirmation dialog before executing.

- [ ] **Step 1: Update `ConfirmDangerDialog.tsx`**

```typescript
export interface ConfirmDangerProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: string;
  expectedInput?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}
```

- [ ] **Step 2: Update `PlanApplyPanel.tsx` with Apply Confirm Dialog & Rollback labels**

- [ ] **Step 3: Run typecheck and lint**

Run: `cd frontend && npm run typecheck && npm run lint`

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/ui/ConfirmDangerDialog.tsx frontend/src/components/PlanApplyPanel.tsx
git commit -m "feat(ui): add async support to ConfirmDangerDialog and confirmation modal for apply action"
```

---

### Task 10: FE-11 to FE-17 Plan Lifecycle, History Errors, Formats, Badges & Tooltips

**Files:**
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/components/ui/Button.tsx`
- Modify: `frontend/src/components/PlanApplyPanel.tsx`

**Interfaces:**
- `HistoryItem`: includes `can_rollback?: boolean`.
- `PlanResult`: includes `warnings?: string[]`.
- `Button.tsx`: native tooltip works when disabled.

- [ ] **Step 1: Update `lib/api.ts` types**

- [ ] **Step 2: Update `Button.tsx` disabled styling and `enabled:hover:...`**

- [ ] **Step 3: Update `PlanApplyPanel.tsx` (historyError, formatDateTime, summary badges, disabled rollback, plan warnings)**

- [ ] **Step 4: Run typecheck, lint, build**

Run: `cd frontend && npm run typecheck && npm run lint && npm run build`

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/api.ts frontend/src/components/ui/Button.tsx frontend/src/components/PlanApplyPanel.tsx
git commit -m "feat(workspace): enhance plan lifecycle, history error handling, format datetime, summary badges and warnings display"
```

---

### Task 11: Rebuild Docker Containers & E2E Browser Verification

**Files:**
- Create/Run: `scripts/e2e_workspace_test.mjs`

- [ ] **Step 1: Rebuild containers**

Run: `docker compose up -d --build platform-api platform-web`

- [ ] **Step 2: Execute E2E Playwright verification script**

Run: `node scripts/e2e_workspace_test.mjs`

- [ ] **Step 3: Verify and capture screenshots in walkthrough**

- [ ] **Step 4: Commit E2E test script**

```bash
git add scripts/e2e_workspace_test.mjs
git commit -m "test(e2e): verify workspace plan and apply UI improvements and modal confirmations"
```
