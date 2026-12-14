# Database Access Hub: Design System Unification & Anti-Gaudy Polish Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the Database Access & Governance Hub (`/postgres/access`) to strictly match Architype's minimalist, monochromatic design system, eliminating all colorful/gaudy icon boxes, rainbow pills, and non-standard custom tabs.

**Architecture:** Utilize canonical UI primitives from `@/components/ui/` (`Tabs`, `StatusBadge`, `Button`, `FormField`, `Input`) and mirror the exact layout patterns of `Workspace Studio` (`workspace/page.tsx`) and `Postgres Catalog` (`postgres/page.tsx`).

**Tech Stack:** Next.js 16, TypeScript, Tailwind CSS, Lucide React, Playwright E2E.

---

### Task 1: Refactor Page Shell & Navigation to Canonical Standards

**Files:**
- Modify: `frontend/src/app/postgres/access/page.tsx`

- [ ] **Step 1: Replace custom tab buttons with canonical `<Tabs>` component**
- [ ] **Step 2: Clean up header typography (remove large colored icon box, format breadcrumbs as `postgres / access`)**
- [ ] **Step 3: Run `npm --prefix frontend run build` to verify type safety**

---

### Task 2: Refactor Users & Roles Tab & Anti-Gaudy Stat Cards

**Files:**
- Modify: `frontend/src/components/postgres/access/UsersTab.tsx`

- [ ] **Step 1: Replace colorful icon squares with Architype's standard `rounded-xl border border-border bg-surface p-4 shadow-xs space-y-1` layout**
- [ ] **Step 2: Replace colorful badges (`bg-blue-500/10`, `bg-emerald-500/10`) with neutral mono tags (`border border-border bg-surface-light text-text-secondary`)**
- [ ] **Step 3: Integrate canonical `<StatusBadge>` for login status (`status="success"` vs `status="default"`)**
- [ ] **Step 4: Clean up action buttons to subtle ghost icons**

---

### Task 3: Refactor Permissions Matrix & RLS Tabs

**Files:**
- Modify: `frontend/src/components/postgres/access/MatrixTab.tsx`
- Modify: `frontend/src/components/postgres/access/RlsTab.tsx`
- Modify: `frontend/src/components/postgres/access/GrantEntityDialog.tsx`

- [ ] **Step 1: Remove rainbow permission colors in `MatrixTab.tsx`; standardize on clean neutral monospace badges**
- [ ] **Step 2: Remove colorful left border stripes on the bottom 4 layer cards; use uniform neutral borders**
- [ ] **Step 3: Replace the loud blue callout banner in `RlsTab.tsx` with a clean, neutral card**
- [ ] **Step 4: Replace purple role pills and neon text in `RlsTab.tsx` with neutral typography and `StatusBadge`**

---

### Task 4: Refactor Live Active Sessions Tab

**Files:**
- Modify: `frontend/src/components/postgres/access/SessionsTab.tsx`

- [ ] **Step 1: Remove header icon box; clean up query duration badges to neutral monospace**
- [ ] **Step 2: Integrate `StatusBadge` for session state**

---

### Task 5: Build, Deploy & Automated Playwright Verification (MANDATORY GATE)

**Files:**
- Modify: `frontend/scripts/verify_database_access_page.mjs`

- [ ] **Step 1: Verify frontend build (`npm --prefix frontend run build`)**
- [ ] **Step 2: Rebuild & deploy web container (`docker compose build platform-web && docker compose up -d --no-deps platform-web`)**
- [ ] **Step 3: Execute Playwright script to capture new screenshots**
- [ ] **Step 4: Self-review screenshots using `view_file` to guarantee strict design adherence**
- [ ] **Step 5: Commit changes locally (`git commit`) and report visual evidence**
