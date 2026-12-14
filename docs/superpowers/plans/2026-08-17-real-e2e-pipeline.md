# Implementation Plan: Live E2E Data Pipeline (MySQL → 2 dlt → PostgreSQL → dbt → 5-Min Schedule)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement and execute a real, incremental end-to-end data pipeline demonstrating live data extraction from MySQL (2 tables: customers & orders), loading to PostgreSQL RAW via 2 dlt sources, transforming via dbt to a multi-country sales data mart, and running on a 5-minute schedule across $\ge 3$ cycles with automated data generation and 9 visual evidence screenshots.

---

### Task 1: Seed MySQL database & Create Data Generator

**Files:**
- Create: `scripts/e2e_customer_seed.sql`
- Create: `scripts/e2e_gen_orders.sh`
- Modify: `backend/sources/mysql/init/01_seed.sql`

- [ ] **Step 1: Write `scripts/e2e_customer_seed.sql`**
Define `customers` (8 rows) and `orders` (20 rows) with `updated_at` timestamps.

- [ ] **Step 2: Seed `source-mysql` container and update `01_seed.sql`**
Run: `docker compose exec -T source-mysql mysql -u root -proot orders_db < scripts/e2e_customer_seed.sql`
Verify: `docker compose exec -T source-mysql mysql -u root -proot orders_db -e "SELECT count(*) FROM customers; SELECT count(*) FROM orders;"`

- [ ] **Step 3: Write `scripts/e2e_gen_orders.sh`**
Generates $N$ random orders (and optional customer) with `NOW()` timestamps.

- [ ] **Step 4: Commit Task 1**
```bash
git add scripts/e2e_customer_seed.sql scripts/e2e_gen_orders.sh backend/sources/mysql/init/01_seed.sql
git commit -m "feat(seed): add customer & orders tables in MySQL with real-time generator"
```

---

### Task 2: Create Declarative Demo Bundle & Packager

**Files:**
- Create: `examples/e2e_demo_bundle/system.yaml`
- Create: `examples/e2e_demo_bundle/sources/customers_src.yaml`
- Create: `examples/e2e_demo_bundle/sources/orders_src.yaml`
- Create: `examples/e2e_demo_bundle/models/staging/stg_customers.yaml`
- Create: `examples/e2e_demo_bundle/models/staging/stg_orders.yaml`
- Create: `examples/e2e_demo_bundle/models/marts/mart_customer_orders.yaml`
- Create: `examples/e2e_demo_bundle/dag.yaml`
- Create: `scripts/make_demo_bundle.py`

- [ ] **Step 1: Write bundle YAML files in `examples/e2e_demo_bundle/`**
- [ ] **Step 2: Write `scripts/make_demo_bundle.py` to package `/tmp/demo_bundle.zip`**
- [ ] **Step 3: Test packaging and bundle validation**
Run: `python3 scripts/make_demo_bundle.py --out /tmp/demo_bundle.zip`

- [ ] **Step 4: Commit Task 2**
```bash
git add examples/e2e_demo_bundle/ scripts/make_demo_bundle.py
git commit -m "feat(bundle): create real-world customer sales demo bundle and builder"
```

---

### Task 3: Create UI Playwright Script (`scripts/e2e_real_ui.mjs`)

**Files:**
- Create: `scripts/e2e_real_ui.mjs`

- [ ] **Step 1: Write `scripts/e2e_real_ui.mjs`**
Capture 9 screenshots into target directory:
- `s01_mysql_source.png`
- `s02_workspace_plan_diff.png`
- `s03_workspace_apply_history.png`
- `s04_pipelines_dag_schedule.png`
- `s05_dlt_task_logs.png`
- `s06_dbt_build_results.png`
- `s07_postgres_mart_data.png`
- `s08_dbt_lineage_graph.png`
- `s09_pipelines_incremental_runs.png`

- [ ] **Step 2: Commit Task 3**
```bash
git add scripts/e2e_real_ui.mjs
git commit -m "feat(ui): add Playwright visual evidence runner for live pipeline"
```

---

### Task 4: Create & Execute Orchestrator (`scripts/e2e_real.sh`)

**Files:**
- Create: `scripts/e2e_real.sh`

- [ ] **Step 1: Write `scripts/e2e_real.sh`**
- Seeds initial MySQL state.
- Uploads bundle to `POST /api/plan` $\rightarrow$ `POST /api/apply`.
- Triggers and tracks Cycle 1 (Initial Load: 20 orders).
- Injects 5 new orders via `scripts/e2e_gen_orders.sh 5`.
- Triggers and tracks Cycle 2 (Incremental Load: 25 orders).
- Injects 10 new orders via `scripts/e2e_gen_orders.sh 10`.
- Triggers and tracks Cycle 3 (Incremental Load: 35 orders).
- Runs `node scripts/e2e_real_ui.mjs` to capture screenshots.
- Generates `docs/e2e-evidence/<date>-real/REPORT.md` with cycle delta table and embedded screenshots.

- [ ] **Step 2: Execute `bash scripts/e2e_real.sh`**
- [ ] **Step 3: Commit Task 4**
```bash
git add scripts/e2e_real.sh
git commit -m "feat(orchestrator): add live e2e pipeline orchestrator and delta reporter"
```

---

### Task 5: Verification & Walkthrough Update

- [ ] **Step 1: Verify data progression in PostgreSQL (`raw.orders`, `mart.mart_customer_orders`)**
- [ ] **Step 2: Verify `REPORT.md` and copy screenshots to artifact directory**
- [ ] **Step 3: Update `walkthrough.md` with complete evidence**
