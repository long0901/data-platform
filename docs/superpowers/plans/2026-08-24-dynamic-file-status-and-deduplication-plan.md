# Dynamic File Status Resolution & 1-to-1 File Deduplication Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Synchronize file status dynamically with live dlt pipeline / Airflow runtime status and deduplicate file records 1-to-1 by `file_path`.

**Architecture:** Update `backend/platform/app/landing.py` deduplication logic and update `frontend/src/app/dlt/files/page.tsx` and `frontend/src/app/dlt/files/[file]/page.tsx` to compute `effectiveStatus` by joining with `sources` runtime status from `apiGetIngestionStatus()`.

**Tech Stack:** Next.js 16, TypeScript, FastAPI, Python 3.11, Puppeteer.

## Global Constraints
- Strictly no hardcoded row counts.
- 100% English UI copy.
- Mandatory browser automation verification and screenshot evidence.

---

### Task 1: Backend 1-to-1 File Deduplication in `landing.py`

**Files:**
- Modify: `backend/platform/app/landing.py:420-435`
- Test: `backend/platform/tests/test_landing_inspect_api.py`

- [ ] **Step 1: Update `record_file_import_log` to deduplicate strictly by file path**
  - Match existing records where `item.get("file_path") == log_entry["file_path"] or item.get("filename") == log_entry["filename"]`.
  - Update existing entry properties instead of inserting duplicates.
  - Clean up duplicate entries in `.import_logs.json`.

- [ ] **Step 2: Run pytest to verify backend test suite**
  - Run: `docker compose run --rm -v $(pwd)/backend/platform/tests:/srv/tests -w /srv -e PYTHONPATH=. -e PLATFORM_API_TOKEN=test platform-api pytest tests/test_landing_inspect_api.py`
  - Expected: PASS

- [ ] **Step 3: Commit backend changes**
  - `git add backend/platform/app/landing.py && git commit -m "fix(backend): deduplicate file import logs 1-to-1 by file path"`

---

### Task 2: Frontend Dynamic Status Resolution in `/dlt/files` and Detail Page

**Files:**
- Modify: `frontend/src/app/dlt/files/page.tsx`
- Modify: `frontend/src/app/dlt/files/[file]/page.tsx`

- [ ] **Step 1: Compute `effectiveStatus` dynamically using `sources` map**
  - Create helper `getEffectiveStatus(log, sources)`.
  - Use `effectiveStatus` for table status badge, action buttons, and Ingestion Health KPI calculation.
  - In Detail page, show dynamic status badge and `matchedSource.last_run_at`.

- [ ] **Step 2: Build frontend container and verify compilation**
  - Run: `docker compose build platform-web && docker compose up -d platform-web`

- [ ] **Step 3: Run Puppeteer browser test and capture visual evidence**
  - Script: `scratch/test_dynamic_status_and_dedup.mjs`
  - Capture: `dynamic_status_resolved_clean_table.png`

- [ ] **Step 4: Commit frontend changes**
  - `git add frontend/src/app/dlt/files/page.tsx frontend/src/app/dlt/files/[file]/page.tsx && git commit -m "feat(ui): resolve dynamic dlt live status and eliminate duplicate file rows"`
