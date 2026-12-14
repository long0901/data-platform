# Airflow Reliability & Operability Improvements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khắc phục 4 lỗi tiềm ẩn và hoàn thiện cơ chế điều phối của Apache Airflow 3: fix silent failure ở task notify (đổi sang `trigger_rule="all_done"` kèm upstream status check), hỗ trợ `start_date` tùy biến cho Backfill trong `DagSpec`, bảo vệ hàm dọn dẹp `gc_run_dirs`, và chuẩn hóa cấu hình FastAPI JWT trong `docker-compose.yml`.

**Architecture:** Mở rộng `DagSpec` với `start_date` ➔ Cập nhật `dag_compiler.py` để sinh `start_date` động và task `refresh_notify` chạy với `trigger_rule="all_done"` ➔ Nâng cấp `make_notify_callable` trong `platform_runtime` để tự động phát hiện task fail và đính kèm trạng thái lỗi vào log/webhook ➔ Tinh chỉnh `gc_run_dirs` và làm sạch `docker-compose.yml`.

**Tech Stack:** Apache Airflow 3.3.0, Pydantic v2, Python 3.12, Pytest.

## Global Constraints

- Tuân thủ nghiêm ngặt `AGENTS.md`: commit local sau mỗi task, không push, trả lời tiếng Việt, giữ tên hàm/biến tiếng Anh `snake_case`.
- Không phá vỡ các DAG hiện có (`demo_customer_sales`, `preflight_check`).
- Version pin: `apache/airflow:3.3.0`.

---

### Task 1: Hỗ trợ `start_date` tùy biến trong `DagSpec` và `dag_compiler.py`

**Files:**
- Modify: `backend/platform/app/bundle/schema.py:90-110`
- Modify: `backend/platform/app/bundle/validator.py:175-226`
- Modify: `backend/platform/app/compiler/dag_compiler.py:130-145`
- Test: `backend/platform/tests/test_dag_compiler_targeted.py`

**Interfaces:**
- `DagSpec.start_date: str | None = None` (chuỗi định dạng `YYYY-MM-DD` hoặc ISO 8601)
- `compile_dag(spec: DagSpec, default_dag_id: str, ...)` render `start_date=datetime(YYYY, M, D, tzinfo=timezone.utc)` khi có `spec.start_date`, fallback về `datetime(2026, 1, 1, tzinfo=timezone.utc)` khi `None`.

- [ ] **Step 1: Viết failing test cho `spec.start_date`**

```python
def test_compile_dag_with_custom_start_date():
    spec = DagSpec(dag_id="backfill_dag", dlt_sources=["orders"], start_date="2024-01-01")
    code = compile_dag(spec, "backfill_dag")
    assert "start_date=datetime(2024, 1, 1, tzinfo=timezone.utc)" in code

def test_validator_rejects_invalid_start_date():
    from app.bundle.validator import validate_workspace
    from app.bundle.schema import WorkspaceDoc, ResourceDoc, SystemSpec, DocMetadata
    doc = WorkspaceDoc(
        system=SystemSpec(name="test"),
        resources=[
            ResourceDoc(
                kind="dag",
                version=1,
                metadata=DocMetadata(name="invalid_dag"),
                path="dags/invalid.yaml",
                spec={"dag_id": "invalid_dag", "dlt_sources": ["orders"], "start_date": "invalid-date"}
            )
        ]
    )
    errors = validate_workspace(doc)
    assert any("start_date" in err.lower() for err in errors)
```

- [ ] **Step 2: Chạy test để xác nhận FAIL**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_dag_compiler_targeted.py -v`

- [ ] **Step 3: Cập nhật `schema.py`, `validator.py` và `dag_compiler.py`**

Thêm `start_date: str | None = None` vào `DagSpec`.
Validate định dạng `YYYY-MM-DD` trong `validator.py`.
Parse và render `start_date` trong `compile_dag()`.

- [ ] **Step 4: Chạy test để xác nhận PASS**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_dag_compiler_targeted.py -v`

- [ ] **Step 5: Commit Git**

```bash
git add backend/platform/app/bundle/schema.py backend/platform/app/bundle/validator.py backend/platform/app/compiler/dag_compiler.py backend/platform/tests/test_dag_compiler_targeted.py
git commit -m "feat(dag): add customizable start_date to DagSpec for historical backfills"
```

---

### Task 2: Khắc phục Silent Failure ở Task Notify (`trigger_rule="all_done"` + Failure Inspection)

**Files:**
- Modify: `backend/platform/app/compiler/dag_compiler.py:145-154`
- Modify: `backend/airflow/dags/platform_runtime/__init__.py:258-287`
- Test: `backend/platform/tests/test_platform_runtime.py`
- Test: `backend/platform/tests/test_dag_compiler_targeted.py`

**Interfaces:**
- `refresh_notify` có `trigger_rule="all_done"` (luôn chạy cuối DAG bất kể upstream thành công, thất bại hay bị skip).
- `make_notify_callable(notify: dict)` kiểm tra trạng thái các task instance trong DAG run để gắn `status="success" | "failed"` và chi tiết lỗi vào log hoặc payload webhook.

- [ ] **Step 1: Viết failing test cho `refresh_notify` trigger_rule và upstream failure reporting**

```python
def test_compile_dag_uses_all_done_for_notify():
    spec = DagSpec(dag_id="test_notify_dag", dlt_sources=["orders"])
    code = compile_dag(spec, "test_notify_dag")
    assert 'task_id="refresh_notify"' in code
    assert 'trigger_rule="all_done"' in code

def test_notify_callable_reports_upstream_failure(capsys):
    class FakeTI:
        def __init__(self, task_id, state):
            self.task_id = task_id
            self.state = state

    class FakeDagRun:
        def get_task_instances(self):
            return [FakeTI("dlt_orders", "failed"), FakeTI("refresh_notify", "running")]

    callable_fn = make_notify_callable({"type": "log", "message": "pipeline completed"})
    callable_fn(dag_run=FakeDagRun(), run_id="manual__1", dag=type("Dag", (), {"dag_id": "test"})())
    out = capsys.readouterr().out
    assert "[notify] [FAILED]" in out
```

- [ ] **Step 2: Chạy test để xác nhận FAIL**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_platform_runtime.py -v`

- [ ] **Step 3: Cập nhật `dag_compiler.py` và `platform_runtime/__init__.py`**

Thay `trigger_rule="none_failed_min_one_success"` thành `trigger_rule="all_done"`.
Trong `make_notify_callable`, duyệt `context["dag_run"].get_task_instances()` để phát hiện task bị `failed`/`upstream_failed`.

- [ ] **Step 4: Chạy test để xác nhận PASS**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_platform_runtime.py backend/platform/tests/test_dag_compiler_targeted.py -v`

- [ ] **Step 5: Commit Git**

```bash
git add backend/platform/app/compiler/dag_compiler.py backend/airflow/dags/platform_runtime/__init__.py backend/platform/tests/test_platform_runtime.py backend/platform/tests/test_dag_compiler_targeted.py
git commit -m "fix(notify): ensure notify runs on failure with trigger_rule=all_done and reports error status"
```

---

### Task 3: An toàn Dọn dẹp Thư mục `gc_run_dirs` & Làm sạch `docker-compose.yml`

**Files:**
- Modify: `backend/airflow/dags/platform_runtime/__init__.py:61-77`
- Modify: `docker-compose.yml:25-35`
- Test: `backend/platform/tests/test_platform_runtime.py`

**Interfaces:**
- `gc_run_dirs(dag_runs_dir: Path, keep: int = DBT_RUN_DIRS_KEEP)`: Chỉ dọn dẹp các thư mục con an toàn, bắt mọi ngoại lệ I/O mà không làm gián đoạn task chính.
- `docker-compose.yml`: Loại bỏ dòng cấu hình thừa `AIRFLOW__API__AUTH_BACKENDS`.

- [ ] **Step 1: Viết test cho `gc_run_dirs` an toàn khi thư mục bị khóa / đang ghi**

```python
def test_gc_run_dirs_handles_permission_or_busy_dir(tmp_path, monkeypatch):
    run_dir = tmp_path / "runs" / "dag1"
    run_dir.mkdir(parents=True)
    for i in range(10):
        (run_dir / f"run_{i}").mkdir()
    # Chạy gc giữ 5 thư mục mà không raise error
    gc_run_dirs(run_dir, keep=5)
    assert len(list(run_dir.iterdir())) == 5
```

- [ ] **Step 2: Chạy test để xác nhận**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_platform_runtime.py -k gc_run_dirs -v`

- [ ] **Step 3: Cập nhật `docker-compose.yml` và `platform_runtime/__init__.py`**

Xóa `AIRFLOW__API__AUTH_BACKENDS: 'airflow.api.auth.backend.session'`.
Cải tiến exception handling trong `gc_run_dirs`.

- [ ] **Step 4: Chạy toàn bộ test suite backend**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/ -v`

- [ ] **Step 5: Commit Git**

```bash
git add backend/airflow/dags/platform_runtime/__init__.py docker-compose.yml backend/platform/tests/test_platform_runtime.py
git commit -m "fix(runtime): enhance gc_run_dirs safety and clean up legacy Airflow auth config"
```

---

## Verification Plan

### Automated Tests
1. **Full Platform Pytest**:
   ```bash
   PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/ -v
   ```
2. **DAG Compilation & Airflow Parser Validation**:
   ```bash
   docker compose exec -T platform-api python -c "from app.airflow_client import list_dags; print(list_dags())"
   ```

### Manual Verification
1. Trigger một DAG run với kịch bản cố ý fail để xác nhận `refresh_notify` vẫn chạy và log rõ ràng trạng thái `[FAILED]`.
2. Kiểm tra danh sách DAG trên giao diện Web UI.
