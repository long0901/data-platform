# Parquet Multi-Mode Ingestion Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Execute a comprehensive 4-stage test scenario for Apache Parquet (`.parquet`) files across `replace`, `merge`, `append`, and `replace + schema evolution`, with automated browser interaction and step-by-step visual proof.

**Architecture:** Generates authentic Parquet files with diverse data types (`string`, `date32`, `decimal128`, `int64`, `boolean`), imports them sequentially via the Direct File Import pipeline into PostgreSQL DWH `raw.sales_orders_parquet_matrix`, and records browser UI verification screenshots via Puppeteer.

**Tech Stack:** Python (`pyarrow`), Airflow 3, PostgreSQL 18, Next.js 16 UI, Puppeteer.

## Global Constraints
- Target Schema: `raw` in PostgreSQL DWH (`dwh` database).
- File format: Apache Parquet binary (`.parquet`).
- Direct File Import: Triggered via `POST /api/landing/import-direct` (Zero YAML artifacts).
- Automated UI Verification: Screenshots saved to `<artifactDir>/`.

---

### Task 1: Generate Test Parquet Files
**Files:**
- Create: `landing/parquet_scenario_base.parquet`
- Create: `landing/parquet_scenario_merge.parquet`
- Create: `landing/parquet_scenario_append.parquet`
- Create: `landing/parquet_scenario_schema_evolution.parquet`

- [ ] **Step 1: Write generator script and create Parquet files in `/opt/landing`**
- [ ] **Step 2: Verify files exist with proper schema and metadata**

---

### Task 2: Build and Run Puppeteer UI Automation Script
**Files:**
- Create: `scripts/run_parquet_modes_scenario.js`

- [ ] **Step 1: Write script to interact with Web UI, configure each mode, and capture screenshots**
- [ ] **Step 2: Execute `node scripts/run_parquet_modes_scenario.js`**
- [ ] **Step 3: Verify all screenshots are captured and non-empty**

---

### Task 3: Database & UI Verification
**Files:**
- Modify: `docs/superpowers/plans/2026-08-25-parquet-modes-test-scenario.md`
- Modify: `walkthrough.md`

- [ ] **Step 1: Query PostgreSQL `raw.sales_orders_parquet_matrix` to verify row counts, column values, and schema evolution**
- [ ] **Step 2: Update `walkthrough.md` with visual carousel and tabular evidence**
- [ ] **Step 3: Commit local changes**
