# dbt Manifest Lineage & UI Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Phase 3 dbt manifest-based lineage extraction via `dbt parse` in `platform-api`, auto-degrade on missing dbt binary, support `PLATFORM_DBT_PARSE` config, and resolve UI/compiler edge cases (fitView dependency, source node click 404, singular test matcher).

**Architecture:** During `apply_plan`, if dbt files are compiled and dbt binary is available, `apply_engine` runs `dbt parse` against a temporary scratch directory. On success, a compact `dbt/lineage.json` (models + sources, excluding test nodes) is persisted in the build artifact directory. `GET /api/workspace/lineage` serves this manifest lineage when present and falls back to regex scanning with origin tracking (`manifest` vs `regex`), displayed visually in the frontend Lineage Graph.

**Tech Stack:** Python 3.11, FastAPI, dbt-core 1.11.12, dbt-postgres 1.11.0, pytest, Next.js 16, React 19, @xyflow/react, @dagrejs/dagre, Playwright Core.

## Global Constraints

- Response language: Vietnamese (tiếng Việt). Code symbols/tables/functions in English (snake_case / camelCase).
- Version pin: `dbt-core==1.11.12`, `dbt-postgres==1.11.0`.
- All backend tests must run in `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/`.
- UI changes must be verified using CDP/Playwright browser automation and screenshot evidence captured.
- Local commit after every task. DO NOT git push.

---

### Task 1: Fix Compiler Matcher for Singular Tests & Clean Up Comments

**Files:**
- Modify: `backend/platform/app/compiler/__init__.py:1-40`
- Modify: `backend/platform/app/compiler/dbt_compiler.py:1-40`
- Test: `backend/platform/tests/test_compilers.py`

**Interfaces:**
- `compile_workspace(ws, entries)`: copies entries starting with `tests/` into `dbt/tests/`.

- [ ] **Step 1: Write failing test in `backend/platform/tests/test_compilers.py`**

```python
def test_compile_workspace_singular_test_matcher():
    from app.bundle.schema import WorkspaceDoc
    from app.compiler import compile_workspace

    ws = WorkspaceDoc(resources=[])
    entries = {
        "tests/assert_positive.sql": b"select * from {{ ref('test') }} where amount < 0",
        "models/tests/not_a_test.sql": b"select 1",
    }
    compiled = compile_workspace(ws, entries=entries)
    assert "dbt/tests/assert_positive.sql" in compiled
    assert "dbt/tests/not_a_test.sql" not in compiled
```

- [ ] **Step 2: Run test to verify it fails or exposes broad matcher**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_compilers.py -k test_compile_workspace_singular_test_matcher -v`

- [ ] **Step 3: Update `app/compiler/__init__.py` and clean up `dbt_compiler.py` comments**

In `backend/platform/app/compiler/__init__.py`:
```python
if entries:
    for rel_path, content in entries.items():
        norm = rel_path.replace("\\", "/").strip("/")
        if norm.startswith("tests/") and norm.endswith(".sql"):
            compiled[f"dbt/{norm}"] = content.decode("utf-8", errors="replace")
```

- [ ] **Step 4: Run test to verify it passes**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_compilers.py -v`

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/compiler/__init__.py backend/platform/app/compiler/dbt_compiler.py backend/platform/tests/test_compilers.py
git commit -m "fix(compiler): narrow singular test path matcher and clean up comments"
```

---

### Task 2: Fix Frontend Lineage Graph fitView & Source Node Selection UX

**Files:**
- Modify: `frontend/src/components/LineageGraph.tsx`
- Modify: `frontend/src/app/dbt/page.tsx`

**Interfaces:**
- `LineageData`: `{ nodes: LineageNode[]; edges: LineageEdge[]; origin?: "manifest" | "regex" }`
- `dbt/page.tsx`: handles non-model node selection without triggering 404 query.

- [ ] **Step 1: Update `LineageGraph.tsx` fitView dependency & Origin Badge**

In `frontend/src/components/LineageGraph.tsx`:
1. Add `origin?: "manifest" | "regex"` to `LineageData`.
2. Update fitView `useEffect` dependency to `nodeIdsKey`:
```typescript
const nodeIdsKey = useMemo(
  () => flowNodes.map((n) => n.id).sort().join(","),
  [flowNodes]
);

useEffect(() => {
  if (flowNodes.length > 0) {
    fitView({ padding: 0.2, duration: 300 });
  }
}, [nodeIdsKey, fitView]);
```
3. Render origin badge in toolbar:
```tsx
<div className="flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs text-text-secondary">
  <span className={`size-2 rounded-full ${data.origin === "manifest" ? "bg-success" : "bg-warning"}`} />
  <span>{data.origin === "manifest" ? "dbt manifest" : "SQL scan (preview)"}</span>
</div>
```

- [ ] **Step 2: Update `dbt/page.tsx` for Source Node Handling & Dead Message**

In `frontend/src/app/dbt/page.tsx`:
1. Check `isModelSelected`:
```typescript
const isModelSelected = Boolean(
  selectedModelName && models.some((m) => m.name === selectedModelName)
);
```
2. In `useQuery` for model detail:
```typescript
enabled: Boolean(selectedModelName && isModelSelected),
```
3. Update editor / viewer display:
```typescript
const isSourceSelected = Boolean(selectedModelName && !isModelSelected);
const fallbackSql = isSourceSelected
  ? "-- raw source table — no model SQL"
  : "-- this model has no SQL";
```

- [ ] **Step 3: Run Frontend Validation**

Run: `cd frontend && npm run typecheck && npm run lint && npm run build`

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/LineageGraph.tsx frontend/src/app/dbt/page.tsx
git commit -m "fix(frontend): handle source table selection without 404 and add lineage origin badge"
```

---

### Task 3: Implement Manifest Lineage Extractor & Settings

**Files:**
- Modify: `backend/platform/app/config.py`
- Create: `backend/platform/app/compiler/dbt_manifest_lineage.py`
- Test: `backend/platform/tests/test_dbt_manifest_lineage.py`

**Interfaces:**
- `extract_dbt_lineage(manifest: dict) -> dict`: returns `{"origin": "manifest", "nodes": [...], "edges": [...]}`.

- [ ] **Step 1: Write failing unit test in `backend/platform/tests/test_dbt_manifest_lineage.py`**

```python
from app.compiler.dbt_manifest_lineage import extract_dbt_lineage


def test_extract_dbt_lineage_models_and_sources():
    manifest = {
        "nodes": {
            "model.archetype.stg_app_events": {
                "name": "stg_app_events",
                "resource_type": "model",
                "original_file_path": "models/staging/stg_app_events.sql",
                "depends_on": {
                    "nodes": ["source.archetype.raw.app_events_mysql"]
                },
            },
            "model.archetype.test": {
                "name": "test",
                "resource_type": "model",
                "original_file_path": "models/intermediate/test.sql",
                "depends_on": {
                    "nodes": ["source.archetype.raw.app_events_mysql", "test.archetype.unique_test"]
                },
            },
            "test.archetype.unique_test": {
                "name": "unique_test",
                "resource_type": "test",
                "original_file_path": "tests/test.sql",
                "depends_on": {"nodes": []},
            },
        },
        "sources": {
            "source.archetype.raw.app_events_mysql": {
                "source_name": "raw",
                "name": "app_events_mysql",
                "resource_type": "source",
            }
        },
    }

    result = extract_dbt_lineage(manifest)
    assert result["origin"] == "manifest"
    node_ids = {n["id"]: n for n in result["nodes"]}
    assert "stg_app_events" in node_ids
    assert node_ids["stg_app_events"]["layer"] == "staging"
    assert "test" in node_ids
    assert node_ids["test"]["layer"] == "intermediate"
    assert "raw.app_events_mysql" in node_ids
    assert node_ids["raw.app_events_mysql"]["layer"] == "raw"
    assert "unique_test" not in node_ids

    edges = [(e["source"], e["target"]) for e in result["edges"]]
    assert ("raw.app_events_mysql", "stg_app_events") in edges
    assert ("raw.app_events_mysql", "test") in edges
    assert not any("unique_test" in edge for edge in edges)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_dbt_manifest_lineage.py -v`

- [ ] **Step 3: Implement `app/config.py` and `app/compiler/dbt_manifest_lineage.py`**

In `backend/platform/app/config.py`:
```python
platform_dbt_parse: str = "strict"  # strict | warn | off
```

In `backend/platform/app/compiler/dbt_manifest_lineage.py`:
```python
"""Extract compact lineage JSON from dbt manifest.json."""
from __future__ import annotations
from typing import Any


def extract_dbt_lineage(manifest: dict[str, Any]) -> dict[str, Any]:
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, str]] = []
    seen_nodes: set[str] = set()
    seen_edges: set[tuple[str, str]] = set()

    # 1. Process sources
    for src in (manifest.get("sources") or {}).values():
        if src.get("resource_type") == "source":
            s_name = src.get("source_name")
            t_name = src.get("name")
            if s_name and t_name:
                sid = f"{s_name}.{t_name}"
                if sid not in seen_nodes:
                    seen_nodes.add(sid)
                    nodes.append({
                        "id": sid,
                        "layer": "raw",
                        "resource_type": "source",
                        "missing": False,
                    })

    # 2. Process models
    for m in (manifest.get("nodes") or {}).values():
        if m.get("resource_type") != "model":
            continue
        m_name = m.get("name")
        if not m_name:
            continue
        rel_path = m.get("original_file_path", "")
        parts = rel_path.replace("\\", "/").split("/")
        layer = parts[1] if len(parts) > 2 and parts[0] == "models" else (m.get("config", {}).get("schema") or "staging")

        if m_name not in seen_nodes:
            seen_nodes.add(m_name)
            nodes.append({
                "id": m_name,
                "layer": layer,
                "resource_type": "model",
                "missing": False,
            })

        for parent in m.get("depends_on", {}).get("nodes", []):
            parent_parts = parent.split(".")
            if parent.startswith("source.") and len(parent_parts) >= 4:
                parent_id = f"{parent_parts[2]}.{parent_parts[3]}"
                if parent_id not in seen_nodes:
                    seen_nodes.add(parent_id)
                    nodes.append({
                        "id": parent_id,
                        "layer": "raw",
                        "resource_type": "source",
                        "missing": False,
                    })
                edge_key = (parent_id, m_name)
                if edge_key not in seen_edges:
                    seen_edges.add(edge_key)
                    edges.append({"source": parent_id, "target": m_name})
            elif parent.startswith("model.") and len(parent_parts) >= 3:
                parent_id = parent_parts[-1]
                edge_key = (parent_id, m_name)
                if edge_key not in seen_edges:
                    seen_edges.add(edge_key)
                    edges.append({"source": parent_id, "target": m_name})

    return {"origin": "manifest", "nodes": nodes, "edges": edges}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_dbt_manifest_lineage.py -v`

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/config.py backend/platform/app/compiler/dbt_manifest_lineage.py backend/platform/tests/test_dbt_manifest_lineage.py
git commit -m "feat(compiler): add dbt manifest lineage extractor"
```

---

### Task 4: Implement Apply Hook for `dbt parse` in `apply_engine.py`

**Files:**
- Modify: `backend/platform/app/apply_engine.py`
- Test: `backend/platform/tests/test_apply_dbt_parse.py`

**Interfaces:**
- `_run_dbt_parse(compiled: dict[str, str], parse_mode: str) -> tuple[dict | None, list[str]]`: runs dbt parse, returns (lineage_data, errors).

- [ ] **Step 1: Write failing test in `backend/platform/tests/test_apply_dbt_parse.py`**

```python
import json
from unittest.mock import patch, MagicMock
from app import apply_engine


def test_dbt_parse_strict_success():
    compiled = {
        "dbt/dbt_project.yml": "name: test\n",
        "dbt/models/staging/stg.sql": "select 1",
    }
    manifest_mock = {
        "nodes": {
            "model.test.stg": {
                "name": "stg",
                "resource_type": "model",
                "original_file_path": "models/staging/stg.sql",
                "depends_on": {"nodes": []},
            }
        },
        "sources": {},
    }

    def mock_subprocess(*args, **kwargs):
        # write target/manifest.json inside scratch
        cwd = kwargs.get("cwd")
        if cwd:
            import pathlib
            target = pathlib.Path(cwd) / "target"
            target.mkdir(parents=True, exist_ok=True)
            (target / "manifest.json").write_text(json.dumps(manifest_mock))
        res = MagicMock()
        res.returncode = 0
        res.stdout = "Parsed successfully"
        res.stderr = ""
        return res

    with patch("shutil.which", return_value="/usr/local/bin/dbt"), \
         patch("subprocess.run", side_effect=mock_subprocess):
        lineage, errors = apply_engine._run_dbt_parse(compiled, parse_mode="strict")
        assert errors == []
        assert lineage is not None
        assert lineage["origin"] == "manifest"
        assert lineage["nodes"][0]["id"] == "stg"


def test_dbt_parse_strict_failure():
    compiled = {"dbt/dbt_project.yml": "name: test\n"}

    def mock_subprocess(*args, **kwargs):
        res = MagicMock()
        res.returncode = 1
        res.stdout = "Parsing error"
        res.stderr = "Compilation Error: model not found"
        return res

    with patch("shutil.which", return_value="/usr/local/bin/dbt"), \
         patch("subprocess.run", side_effect=mock_subprocess):
        lineage, errors = apply_engine._run_dbt_parse(compiled, parse_mode="strict")
        assert lineage is None
        assert any("Compilation Error" in e for e in errors)


def test_dbt_parse_missing_binary_auto_degrade():
    compiled = {"dbt/dbt_project.yml": "name: test\n"}
    with patch("shutil.which", return_value=None):
        lineage, errors = apply_engine._run_dbt_parse(compiled, parse_mode="strict")
        assert lineage is None
        assert errors == []  # does not fail
```

- [ ] **Step 2: Run test to verify it fails**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_apply_dbt_parse.py -v`

- [ ] **Step 3: Implement `_run_dbt_parse` and integrate into `apply_engine.apply_plan`**

In `backend/platform/app/apply_engine.py`:
1. Implement `_run_dbt_parse`:
   - Checks if any `dbt/*` exists in compiled files.
   - Checks `shutil.which("dbt")`: if `None`, log warning and return `(None, [])`.
   - If `parse_mode == "off"`, return `(None, [])`.
   - Uses `tempfile.TemporaryDirectory()`, writes `dbt/*` files to temp dir.
   - Runs `subprocess.run(["dbt", "parse", "--profiles-dir", "/opt/dbt-parse", "--target-path", str(target_path), "--log-path", str(log_path)], cwd=str(tmp_dir), env={**os.environ, "DBT_PG_PASSWORD": "parse-only", "DBT_SEND_ANONYMOUS_USAGE_STATS": "false"}, timeout=120, capture_output=True, text=True)`.
   - On error: if `parse_mode == "strict"`, return `(None, [combined_output_tail])`; if `warn`, log warning and return `(None, [])`.
   - On success: read `manifest.json`, call `extract_dbt_lineage(manifest)`, return `(lineage, [])`.
2. In `apply_plan`:
   - Call `lineage, parse_errors = _run_dbt_parse(compiled, get_settings().platform_dbt_parse)`.
   - If `parse_errors`: return `{"status": "failed", "reason": "invalid_bundle", "errors": parse_errors}`.
   - If `lineage`: `compiled["dbt/lineage.json"] = json.dumps(lineage, indent=2, ensure_ascii=False)`.

- [ ] **Step 4: Run test to verify it passes**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_apply_dbt_parse.py -v`

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/apply_engine.py backend/platform/tests/test_apply_dbt_parse.py
git commit -m "feat(apply): execute dbt parse in apply hook and save manifest lineage"
```

---

### Task 5: Update `GET /api/workspace/lineage` Serving with Manifest Origin & Fallback

**Files:**
- Modify: `backend/platform/app/api.py`
- Test: `backend/platform/tests/test_lineage.py`

**Interfaces:**
- `GET /api/workspace/lineage`: returns manifest lineage if `current/build/dbt/lineage.json` exists; otherwise regex lineage with `"origin": "regex"`.

- [ ] **Step 1: Write test in `backend/platform/tests/test_lineage.py`**

```python
def test_workspace_lineage_prefers_manifest(client, monkeypatch, tmp_path):
    # Setup tmp version directory with build/dbt/lineage.json
    vdir = tmp_path / "versions" / "apply_1"
    dbt_dir = vdir / "build" / "dbt"
    dbt_dir.mkdir(parents=True, exist_ok=True)
    manifest_lineage = {
        "origin": "manifest",
        "nodes": [{"id": "stg_m", "layer": "staging", "resource_type": "model", "missing": False}],
        "edges": [],
    }
    (dbt_dir / "lineage.json").write_text(json.dumps(manifest_lineage))
    (vdir / "manifest.json").write_text("{}")
    
    current = tmp_path / "current"
    current.symlink_to(vdir)
    
    monkeypatch.setattr("app.store.current_link", lambda: current)
    
    res = client.get("/api/workspace/lineage", headers={"X-API-Token": "test-token"})
    assert res.status_code == 200
    data = res.json()
    assert data["origin"] == "manifest"
    assert data["nodes"][0]["id"] == "stg_m"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_lineage.py -k test_workspace_lineage_prefers_manifest -v`

- [ ] **Step 3: Update `workspace_lineage()` in `backend/platform/app/api.py`**

In `backend/platform/app/api.py`:
```python
@router.get("/workspace/lineage")
def workspace_lineage():
    lineage_file = store.current_link() / "build" / "dbt" / "lineage.json"
    if lineage_file.is_file():
        try:
            data = json.loads(lineage_file.read_text(encoding="utf-8"))
            if isinstance(data, dict) and "nodes" in data and "edges" in data:
                return data
        except Exception as e:
            logger.warning("Không đọc được dbt/lineage.json: %s", e)

    docs = store.get_workspace_docs()
    models = [{"name": d.metadata.name, "layer": (d.spec or {}).get("layer"),
               "sql": (d.spec or {}).get("sql", "")}
              for d in docs if d.kind == "dbt_model"]
    result = build_lineage(models)
    result["origin"] = "regex"
    return result
```

- [ ] **Step 4: Run test to verify it passes**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_lineage.py -v`

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/api.py backend/platform/tests/test_lineage.py
git commit -m "feat(api): serve manifest lineage when available with regex fallback"
```

---

### Task 6: Update `backend/platform/Dockerfile` with dbt Dependencies & Profiles

**Files:**
- Modify: `backend/platform/Dockerfile`
- Modify: `backend/platform/requirements.txt`

**Interfaces:**
- Platform-API container: has `dbt-core==1.11.12`, `dbt-postgres==1.11.0`, `/opt/dbt-parse/profiles.yml`.

- [ ] **Step 1: Update `backend/platform/requirements.txt`**

```
fastapi==0.115.*
uvicorn[standard]==0.30.*
pydantic==2.9.*
pydantic-settings==2.5.*
pyyaml==6.0.2
pytest==8.3.*
httpx==0.27.*
python-multipart==0.0.9
requests==2.32.*
psycopg2-binary==2.9.10
dbt-core==1.11.12
dbt-postgres==1.11.0
```

- [ ] **Step 2: Update `backend/platform/Dockerfile`**

```dockerfile
# Copy dummy profile for static dbt parse
RUN mkdir -p /opt/dbt-parse
COPY backend/dbt/profiles.yml.example /opt/dbt-parse/profiles.yml
```

- [ ] **Step 3: Run full pytest suite**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/ -v`

- [ ] **Step 4: Commit**

```bash
git add backend/platform/Dockerfile backend/platform/requirements.txt
git commit -m "build(platform-api): add dbt dependencies and dummy profile for dbt parse"
```

---

### Task 7: Rebuild Stack, Run E2E Verification & Capture Visual Evidence

**Files:**
- Modify/Run: `scripts/e2e_dbt_ui_test.mjs`

- [ ] **Step 1: Rebuild Docker Containers**

Run: `docker compose up -d --build platform-api platform-web`

- [ ] **Step 2: Run End-to-End browser test script**

Run: `node scripts/e2e_dbt_ui_test.mjs`

- [ ] **Step 3: Verify screenshots and Visual Evidence**
- Verify `dbt manifest` badge is visible on the graph.
- Verify clicking `raw.app_events_mysql` source node renders `-- raw source table — no model SQL` without 404 network errors.
- Verify node selection and SQL tabs function seamlessly.

- [ ] **Step 4: Commit & Update Walkthrough**

```bash
git add scripts/e2e_dbt_ui_test.mjs
git commit -m "test(e2e): verify dbt manifest lineage badge and source node selection"
```
