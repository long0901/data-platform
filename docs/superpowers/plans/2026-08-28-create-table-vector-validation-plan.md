# Implementation Plan: Strict Vector Table Validation & Inline Error Highlighting

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enforce mandatory semantic descriptions for the table and all its columns when a vector column exists, with precise inline error highlighting and informative messages.

**Architecture:** Frontend React validation in `CreateTableDialog.tsx` that tracks field touch/validation states, calculates missing fields upon submit, applies red highlight borders, and sets clear error messaging.

**Tech Stack:** Next.js 16 (React 19), Tailwind CSS, Lucide React, PostgreSQL COMMENT catalog.

---

### Task 1: Implement Strict Vector Validation & Inline Highlights in `CreateTableDialog.tsx`

**Files:**
- Modify: `frontend/src/components/postgres/CreateTableDialog.tsx`
- Test: `scripts/test_vector_table_validation.mjs`

- [ ] **Step 1: Update `CreateTableDialog.tsx` with strict validation and inline error highlights**
  - Detect `hasVector = columns.some((col) => col.data_type === "vector")`.
  - On submit, if `hasVector` and any description is empty:
    - Collect list of missing items (e.g. `"Table description"`, `"column 'id'"`, `"column 'veccc'"`).
    - Set `error = "Vector tables require a description for the table and every column so semantic search has reliable context. Missing: " + missingList.join(", ")`.
    - Apply highlight styles: `border-danger focus:ring-danger` to the empty inputs.
  - Display red asterisk `*` next to `Table description` and `Column Description (COMMENT)` when `hasVector` is true.

- [ ] **Step 2: Rebuild `platform-web` container**
  - Run: `docker compose build platform-web && docker compose up -d platform-web`

- [ ] **Step 3: Run Playwright test to verify validation blocking and visual evidence**
  - Test blocked submission when fields are empty with screenshot `postgres_vector_validation_blocked.png`.
  - Test successful submission when fields are filled with screenshot `postgres_vector_validation_success.png`.

- [ ] **Step 4: Commit changes locally**
  - Run: `git commit -m "feat(postgres): enforce strict description validation for vector tables with inline highlighting"`
