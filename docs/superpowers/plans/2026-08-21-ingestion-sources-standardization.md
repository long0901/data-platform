# Ingestion Sources Standardization & Dynamic Multi-Entity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Standardize Ingestion Source Types to match `dlt` primitives (SQL Database & Filesystem Landing), support dynamic entity tagging columns, composite PKs, and eliminate UI fragmentation.

**Architecture:** Refactor `SourceSpec` schema to add `entity_column`, update `_compile_sql` compiler to dynamically inject custom entity tags into Arrow/dict records and handle composite PK lists, and streamline `SourceFormModal.tsx` to 2 primary source types with seamless Single/Multi-Entity mode switching and accurate clone/edit mapping.

**Tech Stack:** Next.js 16 (React 19, TypeScript, Tailwind CSS), FastAPI (Python 3.12, Pydantic, dlt 1.30, PyArrow), PostgreSQL 18, Pytest.

---

### Task 1: Backend Schema & Compiler Updates for Dynamic Entity Column & Composite PKs

**Files:**
- Modify: `backend/platform/app/bundle/schema.py:22-54`
- Modify: `backend/platform/app/compiler/dlt_compiler.py:27-133`
- Modify: `backend/platform/tests/test_dlt_compiler_3tier.py`

- [ ] **Step 1: Write failing test in `test_dlt_compiler_3tier.py`**
- [ ] **Step 2: Run test to verify it fails**
- [ ] **Step 3: Update `schema.py` and `dlt_compiler.py` to support `entity_column` and composite PK formatting**
- [ ] **Step 4: Run test to verify it passes**
- [ ] **Step 5: Commit changes**

---

### Task 2: Frontend Modal Streamlining & Dynamic Multi-Entity Form

**Files:**
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`

- [ ] **Step 1: Streamline top-level tabs to 2 options (SQL Database & CSV / Parquet Landing)**
- [ ] **Step 2: Add dynamic `entity_column` input in Multi-Entity Mode**
- [ ] **Step 3: Update `initialData` resolution for clone/edit to map SQL connections accurately**
- [ ] **Step 4: Run Next.js build to verify TypeScript and compilation**
- [ ] **Step 5: Commit changes**

---

### Task 3: Visual Verification & End-to-End Testing

**Files:**
- Test script: `test_modal_standardization.mjs`

- [ ] **Step 1: Restart `platform-api` and `platform-web` containers**
- [ ] **Step 2: Run Puppeteer browser testing script to verify Create Source modal (2 tabs, Multi-Entity mode) and Clone modal**
- [ ] **Step 3: Capture screenshot evidence**
- [ ] **Step 4: Commit changes and generate walkthrough report**
