# Postgres Studio 4 Relation Types Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend Postgres Studio to support 4 relation types: Table, View, Materialized View, and Partitioned Table.

**Architecture:** Backend metadata extraction in `catalog.py` and frontend UI component customization in `OverviewTab.tsx` and `SchemaTree.tsx`.

**Tech Stack:** Python FastAPI, psycopg2, PostgreSQL 18, Next.js 16, React 19, TypeScript, Tailwind CSS, Playwright.

---

### Task 1: Backend Catalog Enhancements (`catalog.py` & `api.py`)

**Files:**
- Modify: `backend/platform/app/catalog.py`
- Modify: `backend/platform/app/api.py`
- Test: `backend/platform/tests/test_catalog.py`

- [ ] **Step 1:** Update `list_relations` in `catalog.py` to return 4 discrete relation types.
- [ ] **Step 2:** Update `overview` in `catalog.py` to extract view definition, materialized view size & partitions for partitioned tables.
- [ ] **Step 3:** Add `refresh_materialized_view` function and API endpoint `POST /api/pg/schemas/{schema}/materialized-views/{table}/refresh`.
- [ ] **Step 4:** Run backend pytest tests.

---

### Task 2: Frontend Types & Components Update

**Files:**
- Modify: `frontend/src/lib/pgApi.ts`
- Modify: `frontend/src/components/postgres/SchemaTree.tsx`
- Modify: `frontend/src/components/postgres/OverviewTab.tsx`

- [ ] **Step 1:** Update TypeScript interfaces in `pgApi.ts`.
- [ ] **Step 2:** Update icons and badges in `SchemaTree.tsx`.
- [ ] **Step 3:** Update `OverviewTab.tsx` with dedicated widgets for View Definition, Materialized View Refresh, and Partition list.

---

### Task 3: Verification & Visual Evidence

**Files:**
- Test script: `scripts/e2e_verify_relation_types.mjs`

- [ ] **Step 1:** Run `npm --prefix frontend run typecheck`.
- [ ] **Step 2:** Rebuild `platform-web` Docker container.
- [ ] **Step 3:** Run Playwright script to verify UI on different relation types.
