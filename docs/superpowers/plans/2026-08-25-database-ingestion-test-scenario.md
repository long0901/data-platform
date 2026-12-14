# Database Ingestion Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Execute the complete end-to-end test scenario for Database Ingestion (PostgreSQL, MySQL, MS SQL) via dlt, Preflight Smoke Testing, Plan/Apply Engine, Ingestion Drawer, and PostgreSQL DWH catalog inspection with automated visual proof.

**Architecture:** Interacts with `/dlt` UI using Puppeteer, tests modal inputs, triggers preflight smoke extraction into `raw_smoke`, tests live drawer inspection, and queries `dwh` database in PostgreSQL 18.

**Tech Stack:** Next.js 16, FastAPI backend, Airflow 3, dlt 1.30, PostgreSQL 18, Puppeteer.

---

### Task 1: Build Puppeteer Script for Complete Database Ingestion Scenario
**Files:**
- Create: `scripts/run_database_ingestion_scenario.js`

- [ ] **Step 1: Write script to explore grouped sources, open modal, fill parameters, test preflight, open drawer tabs, and capture screenshots**
- [ ] **Step 2: Execute `node scripts/run_database_ingestion_scenario.js`**
- [ ] **Step 3: Verify all step screenshots exist and are high quality**

---

### Task 2: DWH Data Verification & Report
**Files:**
- Modify: `walkthrough.md`

- [ ] **Step 1: Query PostgreSQL `raw.analytics_users`, `raw.mysql_sales_orders`, and `raw.mssql_sales_orders`**
- [ ] **Step 2: Update `walkthrough.md` with complete carousel visual evidence and schema/row details**
- [ ] **Step 3: Commit local changes**
