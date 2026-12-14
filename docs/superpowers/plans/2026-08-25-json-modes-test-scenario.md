# JSON & JSONL Multi-Mode Ingestion Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Execute a comprehensive 4-stage test scenario for JSON Lines (`.jsonl`) and JSON Array (`.json`) files across `replace`, `merge`, `append`, and `replace + schema evolution & nested objects`, with automated browser interaction and step-by-step visual proof.

**Architecture:** Generates standard `.jsonl` and `.json` test payloads, executes the Direct File Import pipeline into PostgreSQL DWH `raw.sales_orders_json_matrix`, and records browser UI verification screenshots via Puppeteer.

**Tech Stack:** Python (`json`), Airflow 3, PostgreSQL 18, Next.js 16 UI, Puppeteer.

## Global Constraints
- Target Schema: `raw` in PostgreSQL DWH (`dwh` database).
- File formats: `.jsonl`, `.json`.
- Direct File Import: Triggered via `POST /api/landing/import-direct` (Zero YAML artifacts).
- Automated UI Verification: Screenshots saved to `<artifactDir>/`.

---

### Task 1: Generate Test JSON & JSONL Files
**Files:**
- Create: `landing/json_scenario_base.jsonl`
- Create: `landing/json_scenario_merge.json`
- Create: `landing/json_scenario_append.jsonl`
- Create: `landing/json_scenario_schema_evolution.json`

- [ ] **Step 1: Write generator script and create JSON/JSONL files in `/opt/landing`**
- [ ] **Step 2: Verify files exist with proper syntax**

---

### Task 2: Build and Run Puppeteer UI Automation Script
**Files:**
- Create: `scripts/run_json_modes_scenario.js`

- [ ] **Step 1: Write script to interact with Web UI, configure each mode, and capture screenshots**
- [ ] **Step 2: Execute `node scripts/run_json_modes_scenario.js`**
- [ ] **Step 3: Verify all screenshots are captured and non-empty**

---

### Task 3: Database & UI Verification
**Files:**
- Modify: `walkthrough.md`

- [ ] **Step 1: Query PostgreSQL `raw.sales_orders_json_matrix` to verify row counts, column values, and nested JSON fields**
- [ ] **Step 2: Update `walkthrough.md` with visual carousel and tabular evidence**
- [ ] **Step 3: Commit local changes**
