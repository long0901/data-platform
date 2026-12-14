# dbt Models Refactor & Graph Scalability (Stage 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor backend dbt pipeline (remove redundant `dbt_test` task, fix `sql_file` bundle loading, add lazy model endpoints & version-based disk cache, singular tests passthrough) and upgrade frontend `/dbt` page & lineage graph (Dagre LR auto-layout, 75-node threshold focus mode with BFS $\pm N$ hops, search/filter chips, ghost node warnings, lazy Monaco SQL viewer).

**Architecture:** 
1. Backend control plane stays lightweight: DAG compiler outputs `[dlt_*] >> dbt_build >> refresh_notify` (as `dbt build` executes run + test in dependency order).
2. Workspace store caches `get_workspace_docs()` by `(workspace_dir, active_apply_id)`.
3. Model list endpoint returns lightweight metadata without large SQL payloads; dedicated endpoints serve model detail and compiled SQL lazily.
4. Lineage graph auto-layouts via `@dagrejs/dagre`, uses focus mode for $>75$ nodes, highlights active node paths, and flags missing references as ghost nodes.

**Tech Stack:** Python 3.11, FastAPI, Pydantic, Apache Airflow 3.3.0, dbt-core 1.11.12, Next.js 16, React 19, TypeScript, TailwindCSS, `@xyflow/react` v12, `@dagrejs/dagre`, `@tanstack/react-query` v5.

## Global Constraints

- Executor remains `CeleryExecutor`; control plane (`platform-api`) does not run dbt queries.
- Version pins: `apache/airflow:3.3.0`, `dbt-core==1.11.12`, `dbt-postgres==1.11.0`, `@xyflow/react==12.11.3`.
- No new external heavy CSS or windowing libraries; use CSS `content-visibility: auto` and lightweight `@dagrejs/dagre`.
- Commit locally after each task. Do NOT force push or amend.

---

### Task 1: Chuẩn hoá DAG Airflow & DAG Compiler (Loại bỏ `dbt_test` thừa)

**Files:**
- Modify: `backend/platform/app/compiler/dag_compiler.py:90-115`
- Modify: `backend/airflow/dags/daily_elt.py:70-98`
- Test: `backend/platform/tests/test_compilers.py:220-295`
- Test: `backend/platform/tests/test_dbt_selector.py:35-50`
- Test: `backend/airflow/tests/test_daily_elt.py:20-65`

**Interfaces:**
- Consumes: `DagSpec`, `compile_dag(spec, pipeline)`
- Produces: Compiled Airflow DAG string without `dbt_test` task, chaining `[{dlt_ids}] >> dbt_build >> refresh_notify`

- [ ] **Step 1: Update the compiler & Airflow test assertions to reflect removal of `dbt_test`**

In `backend/platform/tests/test_compilers.py`:
```python
def test_compile_dag_emits_dbt_results_printer_and_preserves_exit_code():
    spec = DagSpec(dag_id="daily_sales", dlt_sources=["orders"])
    code = compile_dag(spec, "sales")
    # Only dbt_build has the print_run_results hook now (dbt_test removed)
    assert code.count("f'rc=$?; python3 print_run_results.py; exit $rc'") == 1

def test_compile_dag_ast_task_dependency_shape():
    spec = DagSpec(schedule="@daily", dlt_sources=["navision", "mysql"])
    code = compile_dag(spec, "sales")
    tree = ast.parse(code)
    with_stmt = next(n for n in ast.walk(tree) if isinstance(n, ast.With))
    last_stmt = with_stmt.body[-1]
    assert isinstance(last_stmt, ast.Expr) and isinstance(last_stmt.value, ast.BinOp)

    # [dlt_navision, dlt_mysql] >> dbt_build >> refresh_notify là 2 BinOp lồng trái
    node = last_stmt.value
    depth = 0
    while isinstance(node, ast.BinOp):
        depth += 1
        node = node.left
    assert depth == 2
    assert isinstance(node, ast.List)
    assert [elt.id for elt in node.elts] == ["dlt_navision", "dlt_mysql"]
```

In `backend/platform/tests/test_dbt_selector.py`:
```python
def test_compile_dag_with_selector_adds_select_flag_to_build():
    spec = DagSpec(dag_id="daily_sales", dlt_sources=["orders"], dbt_selector="tag:sales")
    code = compile_dag(spec, "sales")
    assert code.count('--select "tag:sales"') == 1  # only dbt build
    assert 'dbt build --profiles-dir /opt/dbt --target-path "$TARGET_DIR" --select "tag:sales"' in code
```

In `backend/airflow/tests/test_daily_elt.py`:
```python
def test_daily_elt_dag_loaded_and_valid():
    from dags.daily_elt import dag
    assert dag is not None
    assert dag.dag_id == "daily_elt_sales"
    task_ids = {t.task_id for t in dag.tasks}
    assert task_ids == {"dlt_navision", "dlt_mysql", "dbt_build", "refresh_notify"}

    dbt_build = dag.get_task("dbt_build")
    assert set(dbt_build.downstream_task_ids) == {"refresh_notify"}
```

- [ ] **Step 2: Run tests to verify failure**

Run:
```bash
pytest backend/platform/tests/test_compilers.py::test_compile_dag_ast_task_dependency_shape backend/platform/tests/test_dbt_selector.py::test_compile_dag_with_selector_adds_select_flag_to_build backend/airflow/tests/test_daily_elt.py -v
```
Expected: FAIL (because `dbt_test` is still present in compiler and DAG).

- [ ] **Step 3: Remove `dbt_test` from compiler and DAG file**

In `backend/platform/app/compiler/dag_compiler.py`:
Remove the `dbt_test` `BashOperator` block and update the task dependency string:
```python
    dbt_build = BashOperator(
        task_id="dbt_build",
        bash_command=(
            'TARGET_DIR="/tmp/dbt-target/$AIRFLOW_CTX_DAG_ID/$AIRFLOW_CTX_DAG_RUN_ID" && '
            'mkdir -p /tmp/dbt-logs "$TARGET_DIR" && cd /opt/dbt && '
            'DBT_LOG_PATH=/tmp/dbt-logs dbt build --profiles-dir /opt/dbt '
            f'--target-path "$TARGET_DIR"{select_flag}; '
            "rc=$?; python3 print_run_results.py; exit $rc"
        ),
    )
    refresh_notify = BashOperator(
        task_id="refresh_notify",
        bash_command={notify_command!r},
    )

    [{dlt_ids}] >> dbt_build >> refresh_notify
```

In `backend/airflow/dags/daily_elt.py`:
Remove `dbt_test` block and update bottom line to:
```python
    [dlt_navision, dlt_mysql] >> dbt_build >> refresh_notify
```

- [ ] **Step 4: Run tests to verify they pass**

Run:
```bash
pytest backend/platform/tests/test_compilers.py backend/platform/tests/test_dbt_selector.py backend/airflow/tests/test_daily_elt.py -v
```
Expected: All tests PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/compiler/dag_compiler.py backend/airflow/dags/daily_elt.py backend/platform/tests/test_compilers.py backend/platform/tests/test_dbt_selector.py backend/airflow/tests/test_daily_elt.py
git commit -m "refactor(compiler): remove redundant dbt_test task from dag compiler and daily_elt dag"
```

---

### Task 2: Sửa lỗi `ModelSpec.sql_file` không nạp nội dung trong Bundle Schema

**Files:**
- Modify: `backend/platform/app/bundle/schema.py:110-152`
- Test: `backend/platform/tests/test_bundle_schema.py`

**Interfaces:**
- Consumes: `entries: dict[str, bytes]` in `WorkspaceDoc.load_from_entries`
- Produces: Populated `spec["sql"]` in `ResourceDoc` when `spec.get("sql_file")` is specified

- [ ] **Step 1: Write failing tests for `sql_file` loading and path traversal guard**

In `backend/platform/tests/test_bundle_schema.py`:
```python
def test_load_resolves_sql_file_for_dbt_model():
    e = _entries()
    e["models/staging/stg_orders.yaml"] = yaml.safe_dump({
        "kind": "dbt_model", "version": 1,
        "metadata": {"name": "stg_orders", "pipeline": "sales"},
        "spec": {"layer": "staging", "sql_file": "models/staging/stg_orders.sql"}
    }).encode()
    e["models/staging/stg_orders.sql"] = b"select * from raw.orders"
    ws = WorkspaceDoc.load_from_entries(e)
    assert ws.parse_errors == []
    model_doc = next(r for r in ws.resources if r.metadata.name == "stg_orders")
    assert model_doc.spec["sql"] == "select * from raw.orders"
    assert model_doc.spec["sql_file"] == "models/staging/stg_orders.sql"


def test_load_reports_error_when_sql_file_missing():
    e = _entries()
    e["models/staging/stg_orders.yaml"] = yaml.safe_dump({
        "kind": "dbt_model", "version": 1,
        "metadata": {"name": "stg_orders", "pipeline": "sales"},
        "spec": {"layer": "staging", "sql_file": "models/staging/missing.sql"}
    }).encode()
    ws = WorkspaceDoc.load_from_entries(e)
    assert any("missing.sql" in err for err in ws.parse_errors)


def test_load_rejects_sql_file_path_traversal():
    e = _entries()
    e["models/staging/stg_orders.yaml"] = yaml.safe_dump({
        "kind": "dbt_model", "version": 1,
        "metadata": {"name": "stg_orders", "pipeline": "sales"},
        "spec": {"layer": "staging", "sql_file": "../../../etc/passwd"}
    }).encode()
    ws = WorkspaceDoc.load_from_entries(e)
    assert any("không an toàn" in err or "thoát khỏi bundle" in err for err in ws.parse_errors)
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```bash
pytest backend/platform/tests/test_bundle_schema.py::test_load_resolves_sql_file_for_dbt_model -v
```
Expected: FAIL (`model_doc.spec["sql"]` is empty `""`).

- [ ] **Step 3: Implement `sql_file` resolution in `WorkspaceDoc.load_from_entries`**

In `backend/platform/app/bundle/schema.py`:
In `load_from_entries`, after parsing `doc = parse_doc(raw)`:
```python
            if doc.kind == "dbt_model" and isinstance(doc.spec, dict):
                sql_file = doc.spec.get("sql_file")
                if sql_file and not doc.spec.get("sql"):
                    norm_path = os.path.normpath(sql_file).replace("\\", "/")
                    if norm_path.startswith("../") or norm_path.startswith("/") or ".." in norm_path.split("/"):
                        parse_errors.append(f"{path}: sql_file '{sql_file}' không an toàn, thoát khỏi bundle")
                    elif norm_path not in entries:
                        parse_errors.append(f"{path}: không tìm thấy file '{sql_file}' trong bundle")
                    else:
                        try:
                            doc.spec["sql"] = entries[norm_path].decode("utf-8")
                        except UnicodeDecodeError:
                            parse_errors.append(f"{path}: file '{sql_file}' không phải UTF-8 hợp lệ")
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```bash
pytest backend/platform/tests/test_bundle_schema.py -v
```
Expected: All tests in `test_bundle_schema.py` PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/bundle/schema.py backend/platform/tests/test_bundle_schema.py
git commit -m "fix(bundle): resolve ModelSpec sql_file content with path safety check"
```

---

### Task 3: Backend Model Detail & Compiled SQL Endpoints + Lightweight Models List

**Files:**
- Modify: `backend/platform/app/api.py:319-335`
- Test: `backend/platform/tests/test_api.py`

**Interfaces:**
- Consumes: `store.get_workspace_docs()`, `store.current_link()`
- Produces: 
  - `GET /api/workspace/models` -> `{"models": [{"name", "pipeline", "layer", "path", "tags", "materialized", "has_sql"}]}`
  - `GET /api/workspace/models/{name}` -> full model spec dict
  - `GET /api/workspace/models/{name}/compiled` -> `{"compiled_sql": "..."}` or `404`

- [ ] **Step 1: Write failing tests for model list, detail, and compiled endpoints**

In `backend/platform/tests/test_api.py`:
```python
def test_workspace_models_list_is_lightweight():
    p, a = _plan_then_apply()
    r = client.get("/api/workspace/models")
    assert r.status_code == 200
    models = r.json().get("models", [])
    for m in models:
        assert "spec" not in m
        assert "name" in m
        assert "layer" in m
        assert "has_sql" in m


def test_workspace_model_detail_and_compiled():
    e = {
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1,
                                       "metadata": {"name": "ws"}, "spec": {}}),
        "pipelines/sales/models/stg_test.yaml": yaml.safe_dump({
            "kind": "dbt_model", "version": 1,
            "metadata": {"name": "stg_test", "pipeline": "sales"},
            "spec": {"layer": "staging", "sql": "select 1 as test_col", "tags": ["sales"]}}),
    }
    z = zip_entries(e)
    p = client.post("/api/plan", files={"file": ("b.zip", z, "application/zip")}).json()
    client.post("/api/apply", json={"plan_id": p["plan_id"]})

    # Detail endpoint
    r_detail = client.get("/api/workspace/models/stg_test")
    assert r_detail.status_code == 200
    detail = r_detail.json()
    assert detail["name"] == "stg_test"
    assert detail["spec"]["sql"] == "select 1 as test_col"

    # Detail 404
    assert client.get("/api/workspace/models/non_existent").status_code == 404

    # Compiled endpoint
    r_comp = client.get("/api/workspace/models/stg_test/compiled")
    assert r_comp.status_code == 200
    assert "select 1 as test_col" in r_comp.json()["compiled_sql"]

    # Compiled 404
    assert client.get("/api/workspace/models/non_existent/compiled").status_code == 404
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```bash
pytest backend/platform/tests/test_api.py::test_workspace_models_list_is_lightweight backend/platform/tests/test_api.py::test_workspace_model_detail_and_compiled -v
```
Expected: FAIL (endpoints not found or response shape still contains `spec`).

- [ ] **Step 3: Implement endpoints in `api.py`**

In `backend/platform/app/api.py`:
```python
@router.get("/workspace/models")
def workspace_models():
    docs = store.get_workspace_docs()
    models = []
    for d in docs:
        if d.kind == "dbt_model":
            spec = d.spec or {}
            models.append({
                "name": d.metadata.name,
                "pipeline": d.metadata.pipeline,
                "layer": spec.get("layer"),
                "path": d.path,
                "tags": spec.get("tags") or [],
                "materialized": spec.get("materialized", "view"),
                "has_sql": bool(spec.get("sql")),
            })
    return {"models": models}


@router.get("/workspace/models/{name}")
def workspace_model_detail(name: str):
    docs = store.get_workspace_docs()
    doc = next((d for d in docs if d.kind == "dbt_model" and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Model '{name}' không tồn tại trong Workspace")
    return {
        "name": doc.metadata.name,
        "pipeline": doc.metadata.pipeline,
        "layer": (doc.spec or {}).get("layer"),
        "path": doc.path,
        "spec": doc.spec or {},
    }


@router.get("/workspace/models/{name}/compiled")
def workspace_model_compiled(name: str):
    docs = store.get_workspace_docs()
    doc = next((d for d in docs if d.kind == "dbt_model" and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Model '{name}' không tồn tại trong Workspace")
    layer = (doc.spec or {}).get("layer") or "staging"
    compiled_file = store.current_link() / "build" / "dbt" / "models" / layer / f"{name}.sql"
    if not compiled_file.exists():
        raise HTTPException(status_code=404, detail=f"Compiled SQL cho model '{name}' chưa tồn tại hoặc chưa được apply")
    return {
        "name": name,
        "layer": layer,
        "compiled_sql": compiled_file.read_text(encoding="utf-8"),
    }
```

- [ ] **Step 4: Run tests to verify they pass**

Run:
```bash
pytest backend/platform/tests/test_api.py -v
```
Expected: All tests in `test_api.py` PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/api.py backend/platform/tests/test_api.py
git commit -m "feat(api): optimize workspace models payload and add model detail/compiled endpoints"
```

---

### Task 4: Cache Bundle Scan Disk theo Version trong `store.py`

**Files:**
- Modify: `backend/platform/app/store.py:100-115`
- Test: `backend/platform/tests/test_store.py`

**Interfaces:**
- Consumes: `store.workspace_dir()`, `store.get_active_apply_id()`, `store.current_link()`
- Produces: Thread-safe version-cached `store.get_workspace_docs()`

- [ ] **Step 1: Write test verifying version cache hits and invalidation on version swap**

In `backend/platform/tests/test_store.py`:
```python
def test_get_workspace_docs_caches_by_version(tmp_path, monkeypatch):
    monkeypatch.setenv("PLATFORM_WORKSPACE_DIR", str(tmp_path))
    from app import store
    # create 2 versions
    v1 = store.create_version({"system.yaml": b"kind: system\nversion: 1\nmetadata:\n  name: ws\nspec: {}\n",
                               "models/m1.yaml": b"kind: dbt_model\nversion: 1\nmetadata:\n  name: m1\n  pipeline: p\nspec:\n  layer: staging\n  sql: select 1\n"},
                              {}, "apply_1", {"apply_id": "apply_1"})
    store.activate_version("apply_1")

    # first call scans
    docs1 = store.get_workspace_docs()
    assert len(docs1) == 1
    assert docs1[0].metadata.name == "m1"

    # monkeypatch rglob to verify cache hit
    call_count = 0
    orig_rglob = Path.rglob
    def mock_rglob(self, pattern):
        nonlocal call_count
        call_count += 1
        return orig_rglob(self, pattern)
    monkeypatch.setattr(Path, "rglob", mock_rglob)

    # second call should hit cache (call_count == 0)
    docs2 = store.get_workspace_docs()
    assert len(docs2) == 1
    assert call_count == 0

    # apply new version -> cache misses & reloads
    v2 = store.create_version({"system.yaml": b"kind: system\nversion: 1\nmetadata:\n  name: ws\nspec: {}\n",
                               "models/m2.yaml": b"kind: dbt_model\nversion: 1\nmetadata:\n  name: m2\n  pipeline: p\nspec:\n  layer: staging\n  sql: select 2\n"},
                              {}, "apply_2", {"apply_id": "apply_2"})
    store.activate_version("apply_2")
    docs3 = store.get_workspace_docs()
    assert len(docs3) == 1
    assert docs3[0].metadata.name == "m2"
    assert call_count > 0
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```bash
pytest backend/platform/tests/test_store.py::test_get_workspace_docs_caches_by_version -v
```
Expected: FAIL (because cache does not exist yet).

- [ ] **Step 3: Implement version cache in `store.py`**

In `backend/platform/app/store.py`:
Add cache dict & threading Lock:
```python
import threading

_DOCS_CACHE: dict[tuple[str, str | None], list[ResourceDoc]] = {}
_CACHE_LOCK = threading.Lock()


def get_workspace_docs() -> list[ResourceDoc]:
    """Đọc CHỈ current/bundle — source of truth, cache theo (workspace_dir, active_apply_id)."""
    bundle_dir = current_link() / "bundle"
    if not bundle_dir.exists():
        return []
    active_id = get_active_apply_id()
    cache_key = (str(workspace_dir().resolve()), active_id)
    with _CACHE_LOCK:
        if cache_key in _DOCS_CACHE:
            return _DOCS_CACHE[cache_key]
        entries = {str(p.relative_to(bundle_dir)): p.read_bytes()
                   for p in bundle_dir.rglob("*") if p.is_file()}
        docs = WorkspaceDoc.load_from_entries(entries).resources
        _DOCS_CACHE.clear()
        _DOCS_CACHE[cache_key] = docs
        return docs
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```bash
pytest backend/platform/tests/test_store.py -v
```
Expected: All tests in `test_store.py` PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/store.py backend/platform/tests/test_store.py
git commit -m "perf(store): cache get_workspace_docs by active version id"
```

---

### Task 5: Hỗ trợ Singular Tests (`test-paths`) & Ghost Nodes Lineage

**Files:**
- Modify: `backend/platform/app/compiler/dbt_compiler.py:95-125`
- Modify: `backend/platform/app/compiler/__init__.py:18-72`
- Modify: `backend/platform/app/apply_engine.py:80`
- Modify: `backend/platform/app/api.py:412-450`
- Test: `backend/platform/tests/test_compilers.py`
- Test: `backend/platform/tests/test_lineage.py`

**Interfaces:**
- Consumes: `compile_workspace(ws, entries=entries)`, `build_lineage(models)`
- Produces: `dbt/tests/*.sql` in compiled build, ghost nodes with `missing: True` for dangling `ref()`

- [ ] **Step 1: Write failing tests for `test-paths`, singular tests copy, and ghost nodes**

In `backend/platform/tests/test_compilers.py`:
```python
def test_compile_workspace_includes_test_paths_and_singular_tests():
    ws = WorkspaceDoc(system=SystemSpec(), resources=[])
    entries = {
        "tests/assert_positive_orders.sql": b"select * from {{ ref('stg_orders') }} where amount < 0",
        "tests/nested/another_test.sql": b"select 1 where 1=0",
    }
    out = compile_workspace(ws, entries=entries)
    assert 'test-paths: ["tests"]' in out["dbt/dbt_project.yml"]
    assert "dbt/tests/assert_positive_orders.sql" in out
    assert out["dbt/tests/assert_positive_orders.sql"] == "select * from {{ ref('stg_orders') }} where amount < 0"
    assert "dbt/tests/another_test.sql" in out
```

In `backend/platform/tests/test_lineage.py`:
```python
def test_build_lineage_creates_ghost_node_for_dangling_ref():
    models = [{"name": "fact_orders", "layer": "facts",
               "sql": "select * from {{ ref('stg_ghost') }}"}]
    out = build_lineage(models)
    assert {"source": "stg_ghost", "target": "fact_orders"} in out["edges"]
    ghost_node = next((n for n in out["nodes"] if n["id"] == "stg_ghost"), None)
    assert ghost_node is not None
    assert ghost_node.get("layer") == "unknown"
    assert ghost_node.get("missing") is True
```

- [ ] **Step 2: Run tests to verify failure**

Run:
```bash
pytest backend/platform/tests/test_compilers.py::test_compile_workspace_includes_test_paths_and_singular_tests backend/platform/tests/test_lineage.py::test_build_lineage_creates_ghost_node_for_dangling_ref -v
```
Expected: FAIL.

- [ ] **Step 3: Implement `test-paths`, copy singular tests, and ghost nodes**

In `backend/platform/app/compiler/dbt_compiler.py`:
```python
DBT_PROJECT_YML = """\
name: platform_dwh
version: "1.0.0"

model-paths: ["models"]
macro-paths: ["macros"]
test-paths: ["tests"]

profile: archetype

models:
  platform_dwh:
    staging:
      +schema: staging
      +materialized: view
    intermediate:
      +schema: intermediate
      +materialized: view
    dimensions:
      +schema: dwh
      +materialized: table
    facts:
      +schema: dwh
      +materialized: table
    marts:
      +schema: mart
      +materialized: table
"""
```

In `backend/platform/app/compiler/__init__.py`:
Update `compile_workspace` signature and singular test handling:
```python
def compile_workspace(ws: WorkspaceDoc, entries: dict[str, bytes] | None = None) -> dict[str, str]:
    out: dict[str, str] = {
        "dbt/dbt_project.yml": DBT_PROJECT_YML,
        "dbt/macros/generate_schema_name.sql": GENERATE_SCHEMA_NAME_MACRO,
        "dbt/print_run_results.py": PRINT_RUN_RESULTS_PY,
    }
    source_specs: list[tuple[str, SourceSpec]] = []
    claimed: dict[str, str] = {}

    def claim(path: str, doc_path: str) -> None:
        if path in claimed:
            raise ValueError(
                f"trùng output path '{path}': '{claimed[path]}' và '{doc_path}' cùng compile "
                f"ra 1 file — đặt tên/pipeline khác nhau hoặc set dag_id tường minh"
            )
        claimed[path] = doc_path

    # Copy singular dbt tests from bundle entries
    if entries:
        for rel_path, content in entries.items():
            if (rel_path.startswith("tests/") or "/tests/" in rel_path) and rel_path.endswith(".sql"):
                test_name = Path(rel_path).name
                dest = f"dbt/tests/{test_name}"
                claim(dest, rel_path)
                try:
                    out[dest] = content.decode("utf-8")
                except UnicodeDecodeError:
                    raise ValueError(f"File singular test '{rel_path}' không phải UTF-8 hợp lệ")

    # ... rest of compile_workspace
```

In `backend/platform/app/apply_engine.py`:
Pass `entries` into `compile_workspace(ws, entries=entries)` on line 80.

In `backend/platform/app/api.py`:
Update `build_lineage`:
```python
        for ref in _REF_RE.findall(sql):
            if ref not in node_ids:
                source_nodes.setdefault(ref, {"id": ref, "layer": "unknown", "missing": True})
            add_edge(ref, name)
```

- [ ] **Step 4: Run tests to verify they pass**

Run:
```bash
pytest backend/platform/tests/test_compilers.py backend/platform/tests/test_lineage.py -v
```
Expected: All tests PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/compiler/dbt_compiler.py backend/platform/app/compiler/__init__.py backend/platform/app/apply_engine.py backend/platform/app/api.py backend/platform/tests/test_compilers.py backend/platform/tests/test_lineage.py
git commit -m "feat(dbt): support singular test-paths and render ghost nodes for missing refs"
```

---

### Task 6: Cài đặt `@dagrejs/dagre` & Nâng cấp `LineageGraph.tsx`

**Files:**
- Modify: `frontend/package.json`
- Modify: `frontend/src/components/LineageGraph.tsx`

**Interfaces:**
- Consumes: `LineageData: { nodes: LineageNode[]; edges: LineageEdge[] }`, `selectedNodeId?: string`, `onSelectNode?: (id: string) => void`
- Produces: Interactive, responsive lineage graph with Dagre LR auto-layout, Focus mode ($\le 75$ vs $> 75$ nodes, BFS $\pm N$ hops), layer filter chips, ghost nodes styling.

- [ ] **Step 1: Install `@dagrejs/dagre` in `frontend/`**

Run:
```bash
cd frontend && npm install @dagrejs/dagre && npm install --save-dev @types/dagre
```

- [ ] **Step 2: Implement Dagre layout and interactive features in `LineageGraph.tsx`**

In `frontend/src/components/LineageGraph.tsx`:
Implement:
1. `dagre.layout()` calculation with `rankdir: "LR"`, node width $208$, height $64$.
2. Threshold `FULL_GRAPH_MAX_NODES = 75` + BFS hop filter function when focus mode is active.
3. Layer filter chips (`raw`, `staging`, `intermediate`, `dimensions`, `facts`, `marts`).
4. Search node dropdown.
5. Ghost node visual styling (red dashed border `border-dashed border-danger` with badge `[Missing Ref]`).
6. Dimming unselected edges/nodes when a node is highlighted.
7. Wrap in `<ReactFlowProvider>` with dynamic container `h-[60vh] min-h-[320px] max-h-[720px]`.

- [ ] **Step 3: Run TypeScript typecheck to verify no errors**

Run:
```bash
cd frontend && npm run typecheck
```
Expected: PASS with zero errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/src/components/LineageGraph.tsx
git commit -m "feat(ui): upgrade lineage graph with dagre layout, focus mode and ghost node styling"
```

---

### Task 7: Nâng cấp `dbt/page.tsx` & `api.ts` (Search, Group by Layer, LazyMonaco, Compiled Tab)

**Files:**
- Modify: `frontend/src/lib/api.ts:50-70`
- Modify: `frontend/src/app/dbt/page.tsx`

**Interfaces:**
- Consumes: `apiGetModelDetail(name)`, `apiGetModelCompiled(name)`
- Produces: Scalable dbt model catalog page with search, layer groups, lazy SQL viewing, and graph selection synchronization.

- [ ] **Step 1: Add API client helper functions in `frontend/src/lib/api.ts`**

In `frontend/src/lib/api.ts`:
```typescript
export interface ModelSummaryItem {
  name: string;
  pipeline: string;
  layer: string;
  path: string;
  tags: string[];
  materialized: string;
  has_sql: boolean;
}

export interface ModelDetailItem {
  name: string;
  pipeline: string;
  layer: string;
  path: string;
  spec: {
    sql?: string;
    sql_file?: string;
    materialized?: string;
    layer?: string;
    tags?: string[];
    tests?: Record<string, string[]>;
    [key: string]: unknown;
  };
}

export const apiGetModels = () => apiGet<{ models: ModelSummaryItem[] }>("/api/workspace/models");
export const apiGetModelDetail = (name: string) => apiGet<ModelDetailItem>(`/api/workspace/models/${encodeURIComponent(name)}`);
export const apiGetModelCompiled = (name: string) => apiGet<{ name: string; layer: string; compiled_sql: string }>(`/api/workspace/models/${encodeURIComponent(name)}/compiled`);
```

- [ ] **Step 2: Refactor `frontend/src/app/dbt/page.tsx`**

1. Search input filtering models by `name` or `tag` (case-insensitive) with counter `"Showing X of Y models"`.
2. Group models by ordered layers (`staging` $\rightarrow$ `intermediate` $\rightarrow$ `dimensions` $\rightarrow$ `facts` $\rightarrow$ `marts`) with count badges.
3. Row CSS styling using `[content-visibility:auto] contain-intrinsic-size-[1px_48px]`.
4. Selection sync: Selecting a model fetches detail via `apiGetModelDetail(name)` and compiled SQL via `apiGetModelCompiled(name)`.
5. Tab switcher: `Definition SQL` (raw bundle SQL) vs `Compiled SQL` (rendered dbt model).
6. Render SQL using `LazyMonaco`.
7. Graph click triggers model selection; List click syncs selected node to Graph.

- [ ] **Step 3: Run typecheck and linting**

Run:
```bash
cd frontend && npm run typecheck && npm run lint
```
Expected: PASS with 0 errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/lib/api.ts frontend/src/app/dbt/page.tsx
git commit -m "feat(ui): refactor dbt page with search, grouped layers, lazy monaco and compiled sql tab"
```

---

### Task 8: End-to-End Verification & Test Suite Run

**Files:**
- Verify all modified backend & frontend files

- [ ] **Step 1: Run complete backend pytest suite**

Run:
```bash
cd backend/platform && pytest tests/ -v
cd ../airflow && pytest tests/ -v
```
Expected: 100% test suites pass.

- [ ] **Step 2: Run frontend production build**

Run:
```bash
cd frontend && npm run build
```
Expected: Next.js build succeeds cleanly.

- [ ] **Step 3: Commit any final test adjustments**

```bash
git status
git commit -m "chore: verify complete dbt models refactor stage 1" --allow-empty
```
