# Clean Bundle, DLT Cursor Decoding Fix & Git Hygiene Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clean up the 3 dead sources from the workspace bundle, fix the base64+zlib cursor decoding bug in `ingestion_status.py`, update `.gitignore` for scratch hygiene, and re-verify through 4 full E2E CDP cycles with 15 screenshots.

**Architecture:** 
- Ingestion state reader handles both plain JSON and base64-encoded zlib-compressed DLT state blobs and strips DLT datetime unicode marker `\uf027`.
- Workspace bundle is pruned of inactive sources so DAG `daily_elt_sales` only contains active sources, allowing Airflow pipeline to succeed end-to-end without Celery task retries.
- Playwright CDP test runs 4 cycles capturing 15 screenshots verifying full load, incremental load, 5-tab detail page (with live cursor timestamp), and safe deletion.

**Tech Stack:** Python 3.11/3.13, dlt 1.29.1, PostgreSQL 18, Apache Airflow 3.3.0, Next.js 14, Playwright CDP.

## Global Constraints

- Response in Vietnamese, English code symbols in snake_case.
- Local commits only, NO git push.
- Real user simulation via Playwright CDP for web UI verification.

---

### Task 1: DLT State Decompression & Cursor Extraction Fix

**Files:**
- Modify: `backend/platform/app/ingestion_status.py:60-80, 120-145, 510-540`
- Test: `backend/platform/tests/test_ingestion_status.py`

**Interfaces:**
- `_parse_dlt_state_blob(s: Any) -> Any`: Decompresses base64+zlib if string is not plain JSON.
- `_extract_cursor_value(state_blob: Any, table_name: str, incremental_key: str | None) -> str | None`: Returns cleaned ISO datetime string without `\uf027`.

- [ ] **Step 1: Write the failing unit test for base64+zlib cursor extraction**

```python
def test_parse_dlt_state_blob_compressed_and_cursor_extracted():
    import base64, zlib, json
    from app.ingestion_status import _parse_dlt_state_blob, _extract_cursor_value
    
    payload = {
        "sources": {
            "sales_e2e_mysql_events": {
                "resources": {
                    "app_events": {
                        "incremental": {
                            "occurred_at": {
                                "last_value": "\uf0272026-08-16T11:10:00"
                            }
                        }
                    }
                }
            }
        }
    }
    raw_compressed = base64.b64encode(zlib.compress(json.dumps(payload).encode("utf-8"))).decode("utf-8")
    parsed = _parse_dlt_state_blob(raw_compressed)
    assert isinstance(parsed, dict)
    cursor = _extract_cursor_value(parsed, "app_events", "occurred_at")
    assert cursor == "2026-08-16T11:10:00"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `docker compose exec -T -e PYTHONPATH=/srv platform-api pytest /srv/tests/test_ingestion_status.py -k test_parse_dlt_state_blob_compressed_and_cursor_extracted`

- [ ] **Step 3: Implement `_parse_dlt_state_blob` and update `_extract_cursor_value` in `ingestion_status.py`**

- [ ] **Step 4: Run test to verify it passes**

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/ingestion_status.py backend/platform/tests/test_ingestion_status.py
git commit -m "fix(ingestion): decompress base64+zlib dlt pipeline state and clean cursor value"
```

---

### Task 2: Workspace Bundle Cleanup & Git Hygiene

**Files:**
- Modify: `.gitignore`
- Remove: `backend/platform/workspace/seed_bundle/pipelines/sales/sources/orders_navision.yaml`
- Remove: `backend/platform/workspace/seed_bundle/pipelines/sales/sources/customers_navision.yaml`
- Remove: `backend/platform/workspace/seed_bundle/pipelines/sales/sources/inventory_mysql.yaml`
- Modify: `backend/platform/workspace/seed_bundle/pipelines/sales/dag.yaml`

- [ ] **Step 1: Add `scratch/` to `.gitignore` and untrack `scratch/` from git index**

```bash
git rm -r --cached scratch/
```

- [ ] **Step 2: Prune dead sources from seed bundle and active bundle**

- [ ] **Step 3: Re-apply workspace bundle to update compiled DAGs**

Run: `docker compose exec -T platform-api python -c "from app.apply_engine import apply_plan; from app.store import save_plan; ..."`

- [ ] **Step 4: Commit**

```bash
git add .gitignore backend/platform/workspace/
git commit -m "chore(bundle): prune dead sources and add scratch/ to gitignore"
```

---

### Task 3: Multi-Cycle E2E CDP Re-Verification (4 Cycles & 15 Screenshots)

**Files:**
- Modify: `scratch/cdp_multi_round_stress_test.mjs`
- Target Artifacts: `01_v1_create_modal_opened.png` through `15_v4_cleanup_verified.png`

- [ ] **Step 1: Execute 4-round stress test script with Playwright CDP**

Run: `NODE_PATH=~/.gemini/antigravity-ide/brain/ac1404bf-a87d-4536-aa41-3a621e1f7533/scratch/node_modules node scratch/cdp_multi_round_stress_test.mjs`

- [ ] **Step 2: Assert all 15 checkpoints succeed with 100% database match**
- [ ] **Step 3: Update `walkthrough.md` with the newly captured 15 screenshots**
- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/plans/ docs/superpowers/specs/
git commit -m "test: re-verify 4-round multi-cycle E2E stress test with 15 screenshots and live cursor"
```
