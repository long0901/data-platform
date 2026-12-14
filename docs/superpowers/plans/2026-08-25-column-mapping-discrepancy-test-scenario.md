# Column Mapping, Typo & Missing/Extra Columns Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Verify column discrepancy handling: renaming/aliasing typos (e.g. `dob`/`bithday` $\to$ `birthday`), schema evolution for extra columns, and graceful `NULL` filling for missing columns across multiple file formats and ingestion modes.

**Architecture:** Interacts with the Direct Ingestion API and Web UI, generates test files in `/opt/landing/`, triggers imports with custom `columns_map`, and inspects PostgreSQL 18 DWH `raw.customers_schema_matrix`.

**Tech Stack:** Next.js 16 UI, FastAPI Landing Zone, PostgreSQL 18, Puppeteer.

---

### Task 1: Generate Test Files in Landing Zone
**Files:**
- Create: `landing/cust_base.csv`
- Create: `landing/cust_diff_mapping.csv`
- Create: `landing/cust_missing_cols.csv`
- Create: `landing/cust_typo_parquet.parquet`

- [ ] **Step 1: Write generator script in Python to create all 4 files in `/opt/landing`**
- [ ] **Step 2: Verify file headers and content**

---

### Task 2: Build and Run Puppeteer UI Automation Script
**Files:**
- Create: `scripts/run_column_discrepancy_scenario.js`

- [ ] **Step 1: Write script to interact with Web UI, configure column mappings, and capture modal & audit screenshots**
- [ ] **Step 2: Execute `node scripts/run_column_discrepancy_scenario.js`**
- [ ] **Step 3: Verify all screenshots are captured**

---

### Task 3: Database Verification & Walkthrough Report
**Files:**
- Modify: `walkthrough.md`

- [ ] **Step 1: Query `raw.customers_schema_matrix` in PostgreSQL to verify column values, mapped columns, NULLs on missing columns, and extra columns**
- [ ] **Step 2: Update `walkthrough.md` with complete carousel visual evidence and tabular proofs**
- [ ] **Step 3: Commit local changes**
