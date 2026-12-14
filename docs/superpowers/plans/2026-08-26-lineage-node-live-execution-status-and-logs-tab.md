# Lineage Node Live Execution Status & Collapsible Logs Tab

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform the dbt execution experience by removing raw terminal popups and replacing them with live interactive Lineage Graph node states (yellow spinning for Running, green for Success, red for Failed, amber static for Queued) and a dedicated collapsible "Execution & Logs" tab per model (hidden by default).

**Architecture:** 
1. Real-time `nodeStatuses` and `activeRunDetails` state in `dbt/page.tsx`.
2. Enhanced `LineageGraph.tsx` with animated node status rings, status pills, and live DAG execution banner.
3. New `DbtModelLogsTab.tsx` component embedded in model tabs with execution overview and collapsible `RunTerminal`.

**Tech Stack:** Next.js 16, ReactFlow, Tailwind CSS, Lucide Icons, Airflow 3 Task Polling.

## Global Constraints
- Node status states: 🟡 `running` (yellow + spinner), 🟢 `success` (green + check), 🔴 `failed` (red + X), ⏸️ `queued` (amber static + clock).
- 100% English UI text.
- Terminal logs must be **HIDDEN BY DEFAULT** inside the model tab.
- Browser automation verification with visual screenshots.

---

### Task 1: Enhance `LineageGraph.tsx` with Live Node Execution Statuses

**Files:**
- Modify: `frontend/src/components/LineageGraph.tsx`

- [ ] **Step 1: Extend Lineage Node data with `runStatus?: "running" | "success" | "failed" | "queued"`**
- [ ] **Step 2: Implement dynamic status styles, animated spinning loaders for `running`, static clock for `queued`, check for `success`, X for `failed`**
- [ ] **Step 3: Add top floating live execution status indicator on Lineage Graph header**

---

### Task 2: Build `DbtModelLogsTab.tsx` Component

**Files:**
- Create: `frontend/src/components/dbt/DbtModelLogsTab.tsx`

- [ ] **Step 1: Create `DbtModelLogsTab` with Execution Overview Card (Status, Run ID, Postgres Table, Duration)**
- [ ] **Step 2: Implement collapsible Accordion for Terminal Logs (Default: CLOSED/HIDE)**
- [ ] **Step 3: Integrate `RunTerminal` inside the expanded accordion with Copy Logs and Refresh buttons**

---

### Task 3: Integrate in `frontend/src/app/dbt/page.tsx`

**Files:**
- Modify: `frontend/src/app/dbt/page.tsx`

- [ ] **Step 1: Add `nodeStatuses` and `activeRunDetails` state management**
- [ ] **Step 2: Update `handleExecuteAction` to auto-open Lineage Graph, set node statuses, and run in background without raw modal popup**
- [ ] **Step 3: Add `Execution & Logs` tab in the model detail tabs navigation**
- [ ] **Step 4: Connect node click on Lineage Graph to open model details and allow inspecting logs**

---

### Task 4: Rebuild, Automated Browser Testing & Visual Verification

**Files:**
- Create: `scripts/verify_lineage_live_status.js`
- Modify: `walkthrough.md`

- [ ] **Step 1: Rebuild `platform-web` container**
- [ ] **Step 2: Run Puppeteer test to trigger multi-model build, capture Lineage Graph running state, success state, and inspect model logs tab**
- [ ] **Step 3: Document visual evidence in `walkthrough.md` and commit to git**
