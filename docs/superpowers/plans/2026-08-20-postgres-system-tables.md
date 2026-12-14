# Postgres Studio System Tables UX & Protection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Classify, sort to bottom, provide distinct Shield icon and protect dlt system tables (`_dlt_*`) against accidental dropping in Postgres Studio.

**Architecture:** Frontend metadata enhancement in SchemaTree and PreviewTab components.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS, Lucide Icons, Playwright.

---

### Task 1: Update SchemaTree.tsx with System Table Sorting & Visual Distinction

**Files:**
- Modify: `frontend/src/components/postgres/SchemaTree.tsx`

- [ ] **Step 1:** Add `isSystemTable` helper and update `filteredRels` sorting logic to push `_dlt_*` tables to the bottom.
- [ ] **Step 2:** Update row rendering with `Shield` icon, `SYSTEM` badge, and omit "Drop table" in `NodeMenu` for system tables.

---

### Task 2: Update PreviewTab.tsx with Drop/Delete Protection

**Files:**
- Modify: `frontend/src/components/postgres/PreviewTab.tsx`

- [ ] **Step 1:** Check if current table `startsWith("_dlt_")` and disable/omit "Delete All Rows" action.

---

### Task 3: Verification with Typecheck, Docker Rebuild & Playwright

**Files:**
- Test script: `scripts/e2e_verify_system_tables.mjs`

- [ ] **Step 1:** Run `npm --prefix frontend run typecheck`.
- [ ] **Step 2:** Rebuild Docker container `platform-web`.
- [ ] **Step 3:** Run Playwright test script and take screenshots.
