# Postgres SchemaTree Uppercase Display Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Update PostgreSQL sidebar SchemaTree component so that schema names are rendered in crisp uppercase (e.g., RAW, STAGING, DWH, MART, AI, PUBLIC) in the sidebar tree while preserving exact underlying lowercase values and leaving Header/Breadcrumb views unchanged.

**Architecture:** Targeted CSS presentation update in `frontend/src/components/postgres/SchemaTree.tsx` applying `uppercase tracking-wider font-semibold text-xs` to the schema name label. No changes to data model, selection state, query keys, or backend APIs.

**Tech Stack:** Next.js 16, React 19, Tailwind CSS, TypeScript, Docker Compose, Playwright/Puppeteer browser automation.

## Global Constraints
- Only apply uppercase styling to the SchemaTree sidebar node name text in `frontend/src/components/postgres/SchemaTree.tsx`.
- Do NOT alter the underlying `schema.name` string value passed to handlers (`onSelect`, `onOpenCreateTable`, `onOpenDropSchema`, etc.) or query keys (`["pg", "tables", schema.name]`).
- Do NOT alter Header titles (`h2`) or Breadcrumb displays in `frontend/src/app/postgres/page.tsx`.
- MANDATORY GATE (AGENTS.md): Verify via frontend build (`tsc`/`build`) and automated browser interaction on `http://localhost:3010/postgres` with screenshot evidence before claiming completion. Commit locally to git (do NOT push).

---

### Task 1: Update SchemaTree Component Typography & Styling

**Files:**
- Modify: `frontend/src/components/postgres/SchemaTree.tsx:120-125`

**Interfaces:**
- Consumes: `schema: PgSchema` from `pgListSchemas` API.
- Produces: Visual uppercase text for the schema label in the tree sidebar.

- [ ] **Step 1: Inspect target lines in SchemaTree.tsx**
Review current code in `frontend/src/components/postgres/SchemaTree.tsx`:
```tsx
<Layers size={14} className="shrink-0 text-text-secondary" aria-hidden="true" />
<span className="truncate text-13 font-medium text-text-secondary">{schema.name}</span>
```

- [ ] **Step 2: Update span classes to uppercase styling**
Replace with:
```tsx
<Layers size={14} className="shrink-0 text-text-secondary" aria-hidden="true" />
<span className="truncate text-xs font-semibold uppercase tracking-wider text-text-secondary">
  {schema.name}
</span>
```

- [ ] **Step 3: Run TypeScript check on frontend**
Run: `npm --prefix frontend run typecheck`
Expected: 0 errors.

- [ ] **Step 4: Rebuild platform-web container (or test hot-reload)**
Run: `docker compose build platform-web && docker compose up -d platform-web`
Wait until container is healthy: `http://127.0.0.1:3010/` returns 200.

- [ ] **Step 5: Commit changes locally**
```bash
git add frontend/src/components/postgres/SchemaTree.tsx
git commit -m "feat(ui): display schema names in uppercase in postgres sidebar tree"
```

---

### Task 2: Mandatory Browser Verification & Visual Evidence Gate

**Files:**
- Create: `scripts/e2e_verify_postgres_schematree_uppercase.mjs`

- [ ] **Step 1: Write Playwright/Puppeteer script to verify sidebar uppercase schemas**
Create script `scripts/e2e_verify_postgres_schematree_uppercase.mjs` that:
1. Navigates to `http://localhost:3010/postgres`.
2. Locates the schema list in the sidebar.
3. Asserts the rendered text or computed style for schema items (verifying `RAW`, `STAGING`, `DWH`, `MART`, `AI`, `PUBLIC` are displayed).
4. Clicks on a schema (e.g. `raw` or `mart`) to expand its tables.
5. Verifies the Header and Breadcrumbs still display the expected case (`raw` / `mart` or `postgres / raw`).
6. Captures a screenshot to `docs/e2e-evidence/postgres_schematree_uppercase.png`.

- [ ] **Step 2: Execute verification script**
Run: `node scripts/e2e_verify_postgres_schematree_uppercase.mjs`
Expected: All assertions pass, screenshot captured.

- [ ] **Step 3: Commit verification artifact and script**
```bash
git add scripts/e2e_verify_postgres_schematree_uppercase.mjs docs/e2e-evidence/postgres_schematree_uppercase.png
git commit -m "test: add e2e verification proof for uppercase schema tree display"
```
