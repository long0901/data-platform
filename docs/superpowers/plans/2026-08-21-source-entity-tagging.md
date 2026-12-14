# Source Entity Tagging & Shared Destination Intelligence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement optional Source Entity Tagging (`entity_code` & `entity_column`), live Shared Destination Table detection with non-blocking guidance warnings, and deterministic dlt compilation.

**Architecture:** Extend `SourceSpec` with `entity_code`, update `_compile_sql` to conditionally inject entity tagging and composite PKs based on `entity_code`, and update `SourceFormModal.tsx` to provide a unified single-source layout with live destination collision warnings.

**Tech Stack:** Next.js 16 (React 19, TypeScript, Tailwind CSS), FastAPI (Python 3.12, Pydantic, dlt 1.30, PyArrow), PostgreSQL 18, Pytest.

---

### Task 1: Backend Schema & Compiler Updates for Optional `entity_code`

**Files:**
- Modify: `backend/platform/app/bundle/schema.py`
- Modify: `backend/platform/app/compiler/dlt_compiler.py`
- Modify: `backend/platform/tests/test_dlt_compiler_3tier.py`

- [ ] **Step 1: Write unit tests in `test_dlt_compiler_3tier.py` for `entity_code` tagging and clean fallback**
- [ ] **Step 2: Run test to verify it fails**
- [ ] **Step 3: Update `schema.py` and `dlt_compiler.py`**
- [ ] **Step 4: Run test to verify it passes**
- [ ] **Step 5: Commit changes**

---

### Task 2: Frontend Modal Refactoring & Real-Time Shared Destination Warning

**Files:**
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`

- [ ] **Step 1: Simplify form to Single Source fields**
- [ ] **Step 2: Add real-time shared destination detection comparing `destTable` against `workspaceSources`**
- [ ] **Step 3: Add `Entity Tagging (Optional)` section (`entity_code` & `entity_column`)**
- [ ] **Step 4: Run Next.js build to verify compilation**
- [ ] **Step 5: Commit changes**

---

### Task 3: Visual Verification & End-to-End Testing

**Files:**
- Test script: `test_source_entity_tagging.mjs`

- [ ] **Step 1: Rebuild and restart container images**
- [ ] **Step 2: Run Puppeteer browser testing script to verify single form, live warning banner, and entity tagging plan**
- [ ] **Step 3: Capture screenshot evidence and create walkthrough report**
