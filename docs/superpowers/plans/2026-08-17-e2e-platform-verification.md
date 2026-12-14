# Implementation Plan: Comprehensive E2E Platform Verification Suite

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement `scripts/e2e_platform.sh` and `scripts/e2e_ui.mjs` to execute an automated, transparent 26-checkpoint verification of the Archetype Platform, generating an objective Scorecard and visual evidence in `docs/e2e-evidence/<date>/`.

**Architecture:**
- **Bash Orchestrator (`scripts/e2e_platform.sh`)**: Runs G1 (Infra), G2 (Control Plane), G3 (Runtime), G4 (Data), G5 (Security), calls Node.js UI runner for G6 (Web UI), and generates `E2E_REPORT.md`.
- **Playwright Runner (`scripts/e2e_ui.mjs`)**: Auto-detects Chromium, navigates 5 pages, captures 6 screenshots, and records UI checkpoints into JSON.
- **Reporting Generator**: Aggregates JSON checkpoints into Markdown with PASS/FAIL badges, percentage per group, total completion score, and root-cause analysis for known runtime gaps.

**Tech Stack:** Bash, curl, python3, PostgreSQL 18 psql, Playwright CDP, Docker Compose.

---

### Task 1: Create `scripts/e2e_ui.mjs`

**Files:**
- Create: `scripts/e2e_ui.mjs`

- [ ] **Step 1: Write `scripts/e2e_ui.mjs`**
- Autodetect Chromium from `~/.cache/ms-playwright/` or `process.env.CHROME_PATH`.
- Accept output evidence directory as CLI argument `process.argv[2]`.
- Visit `/workspace`, `/pipelines`, `/dbt`, `/postgres`, `/dlt`, `/`.
- Capture screenshots: `s01_workspace.png`, `s02_pipelines.png`, `s03_dbt_models.png`, `s04_postgres.png`, `s05_dlt_hub.png`, `s06_home.png`.
- Output `ui_report.json` with status of each checkpoint.

- [ ] **Step 2: Test `scripts/e2e_ui.mjs` standalone**
Run: `node scripts/e2e_ui.mjs /tmp/e2e_test_ev`
Expected: 6 screenshots generated and `ui_report.json` written.

- [ ] **Step 3: Commit Task 1**
```bash
git add scripts/e2e_ui.mjs
git commit -m "feat(test): add parameterized Playwright UI E2E runner"
```

---

### Task 2: Create `scripts/e2e_platform.sh`

**Files:**
- Create: `scripts/e2e_platform.sh`

- [ ] **Step 1: Write `scripts/e2e_platform.sh`**
- Parse flags: `--up`, `--no-ui`, `--keep`.
- Set output directory `docs/e2e-evidence/$(date +%F)`.
- Implement `check(id, group, name, status, detail)` helper.
- Implement G1 (Infra): container health & `verify_pg_init.sh`.
- Implement G2 (Control Plane): token auth, seed bundle generation, plan, apply, export/history, rollback.
- Implement G3 (Runtime): check DAG, trigger test run, poll terminal state, fetch task logs, fetch dbt results.
- Implement G4 (Data): query PostgreSQL for `raw._dlt_loads`, raw tables, dbt models, and `mart.mart_order_totals`.
- Implement G5 (Security): verify SQLi default blocked, dest_table SQLi blocked, notify_command RCE blocked.
- Call `scripts/e2e_ui.mjs` for G6 (Web UI).
- Generate `api_report.json` and render `E2E_REPORT.md` containing Scorecard table & Root Cause Analysis.

- [ ] **Step 2: Make executable and test dry-run / non-aborting execution**
Run: `chmod +x scripts/e2e_platform.sh`

- [ ] **Step 3: Commit Task 2**
```bash
git add scripts/e2e_platform.sh
git commit -m "feat(test): add comprehensive E2E platform orchestrator and report generator"
```

---

### Task 3: Execute Full E2E Verification & Generate Report

- [ ] **Step 1: Run `bash scripts/e2e_platform.sh`**
Run: `bash scripts/e2e_platform.sh`
Expected: Runs through all 26 checkpoints, records results, and outputs Scorecard.

- [ ] **Step 2: Verify generated report and visual evidence**
- Check `docs/e2e-evidence/$(date +%F)/E2E_REPORT.md`.
- Check screenshots `s01_workspace.png` through `s06_home.png`.

- [ ] **Step 3: Commit evidence and update walkthrough.md**
```bash
git add docs/e2e-evidence/
git commit -m "docs(e2e): record comprehensive platform verification report and visual evidence"
```
