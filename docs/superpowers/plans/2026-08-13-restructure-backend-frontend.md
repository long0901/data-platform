# Restructure Directory Tree into `backend/` & `frontend/` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restructure the repository layout into clear `backend/` and `frontend/` top-level directories while maintaining 100% Docker Compose, virtual environment, and unit test compatibility.

**Architecture:** Move data/API modules (`airflow`, `dbt`, `dlt`, `platform`, `postgres`, `config`) into `backend/`, rename `web` to `frontend`, clean up stale directories (`space`, `with`), update `docker-compose.yml`, `Dockerfile`, scripts, and `AGENTS.md`.

**Tech Stack:** Docker Compose, Airflow 3.3.0, FastAPI (Python 3.12), Next.js 16 (React 19), Bash scripts.

## Global Constraints

- **Postgres 18**, **Redis 7.4**, **Airflow 3.3.0**, **dlt 1.29.1**, **dbt-core 1.11.12**, **Next.js 16.3.0**.
- Retain root orchestrators (`docker-compose.yml`, `Dockerfile`, `.env*`).
- Retain all 107 passing unit tests in `backend/platform/tests`.
- Always use explicit paths (no wildcards).

---

### Task 1: Directory Relocation & Cleanup

**Files:**
- Create: `backend/` directory structure
- Rename/Move:
  - `airflow/` → `backend/airflow/`
  - `dbt/` → `backend/dbt/`
  - `dlt/` → `backend/dlt/`
  - `platform/` → `backend/platform/`
  - `postgres/` → `backend/postgres/`
  - `config/` → `backend/config/`
  - `web/` → `frontend/`
- Delete: `space/`, `with/`

**Interfaces:**
- Consumes: Existing project structure.
- Produces: `backend/` and `frontend/` directories containing all respective code and virtual environments.

- [ ] **Step 1: Execute directory moves using git mv**

```bash
mkdir -p backend
git mv airflow backend/airflow
git mv dbt backend/dbt
git mv dlt backend/dlt
git mv platform backend/platform
git mv postgres backend/postgres
git mv config backend/config
git mv web frontend
rm -rf space with
```

- [ ] **Step 2: Verify directory structure**

Run: `ls -la backend frontend`
Expected: `backend/` contains `airflow`, `dbt`, `dlt`, `platform`, `postgres`, `config`. `frontend/` contains Next.js app.

- [ ] **Step 3: Commit relocation**

```bash
git add -A
git commit -m "refactor(repo): move data/API modules into backend/ and web into frontend/"
```

---

### Task 2: Docker Compose & Dockerfile Path Updates

**Files:**
- Modify: `docker-compose.yml`
- Modify: `docker-compose.prod.yml`
- Modify: `Dockerfile`

**Interfaces:**
- Consumes: `backend/` and `frontend/` structure from Task 1.
- Produces: Updated Docker Compose definitions and worker Dockerfile pointing to `backend/` subdirectories.

- [ ] **Step 1: Update `docker-compose.yml` volume mounts and worker build context**

In `docker-compose.yml`:
Replace `./postgres/init` with `./backend/postgres/init`
Replace `./airflow/dags` with `./backend/airflow/dags`
Replace `./config` with `./backend/config`
Replace `./dlt` with `./backend/dlt`
Replace `./dbt` with `./backend/dbt`

```yaml
    volumes:
      - pg_data:/var/lib/postgresql
      - ./backend/postgres/init:/docker-entrypoint-initdb.d:ro
```

```yaml
  volumes:
    - ./backend/airflow/dags:/opt/airflow/dags
    - airflow_logs:/opt/airflow/logs
    - ./backend/config:/opt/airflow/config
```

```yaml
    volumes:
      - ./backend/dlt:/opt/dlt
      - ./backend/dbt:/opt/dbt
      - ./backend/airflow/dags:/opt/airflow/dags
      - airflow_logs:/opt/airflow/logs
```

- [ ] **Step 2: Update `Dockerfile` COPY paths**

In `Dockerfile`:
Change `COPY dlt /opt/dlt` to `COPY backend/dlt /opt/dlt`
Change `COPY dbt /opt/dbt` to `COPY backend/dbt /opt/dbt`

- [ ] **Step 3: Verify compose config validity**

Run: `docker compose config`
Expected: Exit code 0, valid parsed YAML.

- [ ] **Step 4: Commit Docker updates**

```bash
git add docker-compose.yml docker-compose.prod.yml Dockerfile
git commit -m "fix(docker): update volume mounts and build paths for backend/ directory"
```

---

### Task 3: Backend Platform Configuration & Test Verification

**Files:**
- Modify: `backend/platform/app/config.py`
- Test: `backend/platform/tests/`

**Interfaces:**
- Consumes: Relocated `backend/platform` module.
- Produces: Validated `backend/platform` running 107/107 unit tests cleanly.

- [ ] **Step 1: Verify and update default paths in `backend/platform/app/config.py`**

Ensure `Settings` class uses path resolution relative to workspace root or `/opt` container mounts.

- [ ] **Step 2: Run pytest to verify all 107 tests pass with PYTHONPATH=backend/platform**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests`
Expected: `107 passed in 2.xx s`

- [ ] **Step 3: Commit platform changes**

```bash
git add backend/platform/
git commit -m "test(platform): verify all 107 unit tests pass in backend/platform"
```

---

### Task 4: Integration Scripts & AGENTS.md Guidelines Updates

**Files:**
- Modify: `scripts/verify_pg_init.sh`
- Modify: `scripts/e2e_elt.sh`
- Modify: `AGENTS.md`

**Interfaces:**
- Consumes: Updated project layout.
- Produces: Synchronized documentation and test runner shell scripts.

- [ ] **Step 1: Update venv paths in `scripts/`**

Replace `dlt/.venv/bin/activate` with `backend/dlt/.venv/bin/activate`
Replace `dbt/.venv/bin/activate` with `backend/dbt/.venv/bin/activate`

- [ ] **Step 2: Update `AGENTS.md` venv guidelines**

In `AGENTS.md`:
Update test execution guidance:
`source backend/dlt/.venv/bin/activate`, `source backend/dbt/.venv/bin/activate`.
`PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests`.

- [ ] **Step 3: Commit scripts and doc updates**

```bash
git add scripts/ AGENTS.md
git commit -m "docs(agents): update venv paths and documentation for backend/ and frontend/"
```

---

### Task 5: Full Container Stack Build & E2E Healthcheck

**Files:**
- Test: Entire docker compose environment & web proxy.

**Interfaces:**
- Consumes: Completed Tasks 1-4.
- Produces: Fully running Docker container stack and responsive frontend/backend services.

- [ ] **Step 1: Restart docker compose stack**

Run: `docker compose down -v && docker compose up -d`

- [ ] **Step 2: Verify service statuses**

Run: `docker compose ps`
Expected: `postgres`, `redis`, `airflow-api-server`, `airflow-scheduler`, `airflow-dag-processor`, `airflow-worker` all `Up` and `healthy`.

- [ ] **Step 3: Test HTTP endpoints**

Run: `curl http://localhost:8000/api/health`
Expected: `{"status":"ok","active_apply_id":null}`

Run: `curl -I http://localhost:3000`
Expected: `HTTP/1.1 200 OK`

- [ ] **Step 4: Commit final verification status**

```bash
git commit --allow-empty -m "chore(release): verify full stack integration and directory restructure"
```
