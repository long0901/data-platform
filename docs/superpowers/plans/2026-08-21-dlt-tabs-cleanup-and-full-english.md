# DLT Source Detail Tabs Cleanup & 100% English Localization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the redundant `RAW Data Preview` tab from `/dlt/[source]`, add a direct navigation link to Postgres Studio, and translate all DLT pages, modals, and toasts to 100% English.

**Architecture:** Frontend UI optimization in Next.js 16 / React 19, adhering to the 4-layer DWH design and AGENTS.md rules.

**Tech Stack:** Next.js 16, TypeScript, Tailwind CSS, Lucide Icons, Playwright.

## Global Constraints
- Strictly follow `AGENTS.md` (Vietnamese response in chat, clean snake_case/English code, local git commits, no git push, mandatory Playwright CDP browser verification with screenshots for UI changes).
- Maintain 100% English copy across user interface components.

---

### Task 1: Clean Up Source Detail Tabs & Localize `dlt/[source]/page.tsx`

**Files:**
- Modify: `frontend/src/app/dlt/[source]/page.tsx`

**Interfaces:**
- Removes tab `{ id: "data", label: "RAW Data Preview" }`.
- Adds `Postgres Studio ↗` button in page header action bar.
- Converts `RAW Table: raw.<dest_table>` into a clickable navigation link to `/postgres?schema=raw&table=<dest_table>`.
- Replaces all Vietnamese toasts, tooltips, and descriptions with English.

- [ ] **Step 1: Edit `frontend/src/app/dlt/[source]/page.tsx`**
  - Update `TABS` array to 6 items:
    ```tsx
    const TABS = [
      { id: "test_run", label: "Test Run (Smoke)" },
      { id: "live_run", label: "Live Run Logs" },
      { id: "loads", label: "Load Packages" },
      { id: "columns", label: "Column Structure" },
      { id: "evolution", label: "Schema Evolution" },
      { id: "code", label: "Compiled Source Code" },
    ];
    ```
  - Add `Postgres Studio ↗` button to header actions:
    ```tsx
    <Link
      href={`/postgres?schema=raw&table=${encodeURIComponent(source.dest_table)}`}
      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-secondary hover:border-primary/40 hover:text-primary transition-colors shadow-2xs"
    >
      <Database className="size-3.5" />
      <span>Postgres Studio</span>
      <ExternalLink className="size-3 text-text-disabled" />
    </Link>
    ```
  - Translate all Vietnamese toasts and descriptions in `dlt/[source]/page.tsx`.

- [ ] **Step 2: Verify frontend compilation**
  Run: `npm --prefix frontend run build`
  Expected: 0 errors.

- [ ] **Step 3: Commit Task 1**
  ```bash
  git add frontend/src/app/dlt/[source]/page.tsx
  git commit -m "feat(ui): clean up dlt source detail tabs and localize to english"
  ```

---

### Task 2: Localize DLT Ingestion Hub & Source Form Modal to 100% English

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`

**Interfaces:**
- Localize all text, notifications, and form guidance to clear technical English.

- [ ] **Step 1: Edit `frontend/src/app/dlt/page.tsx`**
  - Translate toast messages and button tooltips:
    - `"Chưa có source nào trong workspace"` $\rightarrow$ `"No sources found in workspace"`
    - `"Nạp thật vào raw... + transform downstream"` $\rightarrow$ `"Run live ingestion to raw table and trigger downstream transforms"`
    - `"Nạp thử ~100 dòng vào schema raw_smoke..."` $\rightarrow$ `"Ingest sample 100 rows into raw_smoke schema (sandbox isolation)"`

- [ ] **Step 2: Edit `frontend/src/components/ui/SourceFormModal.tsx`**
  - Translate Preflight summary banners:
    - `"Đang kiểm tra kết nối & schema bảng..."` $\rightarrow$ `"Testing connection & schema validity on source database..."`
    - `"Kiểm tra hợp lệ 100% (5/5 Checks Passed)"` $\rightarrow$ `"Preflight Check Passed (5/5 Checks Verified)"`
    - `"Kết nối thông suốt, bảng ... và các cột PK/Cursor đều hợp lệ."` $\rightarrow$ `"Connection established, table validated, and PK/Cursor columns verified."`
    - `"Kiểm tra cấu hình thất bại"` $\rightarrow$ `"Preflight Check Failed"`
    - `"Xem log chi tiết"` / `"Ẩn log"` $\rightarrow$ `"View Detailed Logs"` / `"Hide Logs"`
    - Translate Excel warning message and helper texts.

- [ ] **Step 3: Verify frontend compilation**
  Run: `npm --prefix frontend run build`
  Expected: 0 errors.

- [ ] **Step 4: Commit Task 2**
  ```bash
  git add frontend/src/app/dlt/page.tsx frontend/src/components/ui/SourceFormModal.tsx
  git commit -m "feat(ui): localize dlt hub and source form modal to 100% english"
  ```

---

### Task 3: Browser Automation E2E Verification & Visual Evidence (MANDATORY GATE)

**Files:**
- Test: `scratch/test_dlt_english_and_tabs.mjs`
- Modify: Artifact `walkthrough.md`

- [ ] **Step 1: Rebuild and restart `platform-web` container**
  Run: `docker compose up -d --build platform-web`

- [ ] **Step 2: Run Playwright test script**
  - Navigate to `/dlt` and inspect English copy.
  - Open `/dlt/mysql_sales_orders_copy`.
  - Verify 6 tabs present (no RAW Data Preview tab).
  - Verify `Postgres Studio ↗` link in header.
  - Trigger Smoke Test & Live Run, confirm English toasts and real-time logs.
  - Capture visual screenshots.

- [ ] **Step 3: Update `walkthrough.md` with visual evidence**
  - Update `walkthrough.md` and present summary to user.
