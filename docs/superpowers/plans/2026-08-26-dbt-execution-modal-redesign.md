# Redesign dbt Execution Modal: Wide 2-Column Layout, Unified Typography, and Smart Dependency Helper

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign `DbtExecutionModal.tsx` into a spacious, modern, 2-column modal (`size="xl"`) with unified typography, eliminating cramped vertical scrolling, and adding a smart upstream dependency helper for arbitrary custom selection.

**Architecture:** Next.js 16 client component `DbtExecutionModal.tsx` utilizing `Modal size="xl"`, responsive 2-column grid layout, consistent typography tokens (`text-sm`, `text-xs`), and graph-based unselected upstream detection.

**Tech Stack:** Next.js 16, Tailwind CSS, Lucide Icons, Puppeteer.

## Global Constraints
- Clean responsive layout on `size="xl"` (`max-w-4xl`).
- 100% English UI text.
- Automated browser testing and visual screenshot evidence before completion.

---

### Task 1: Refactor `DbtExecutionModal.tsx`

**Files:**
- Modify: `frontend/src/components/dbt/DbtExecutionModal.tsx`

- [ ] **Step 1: Update Modal size to `size="xl"` and remove nested cramping container**
- [ ] **Step 2: Implement 2-Column Grid Layout (Left: Scope selection cards, Right: Dynamic preview / Custom workspace)**
- [ ] **Step 3: Standardize all font sizes and badges across headers, descriptions, chips, and checklists**
- [ ] **Step 4: Add Smart Dependency Helper (detects when selected downstream models have unselected direct upstream parents with a quick `+ Add Missing Upstream` button)**
- [ ] **Step 5: Verify build with `npm run build` / docker compose**

---

### Task 2: Visual Verification & Evidence

**Files:**
- Create: `scripts/verify_modal_redesign.js`
- Modify: `walkthrough.md`

- [ ] **Step 1: Write Puppeteer script to capture modal in all 3 scopes and Custom tab states**
- [ ] **Step 2: Execute browser test and capture high-resolution screenshots**
- [ ] **Step 3: Update `walkthrough.md` with visual carousel**
- [ ] **Step 4: Commit changes to local git**
