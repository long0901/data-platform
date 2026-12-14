# Specification: Restructure Directory Tree into `backend/` & `frontend/`

**Date**: 2026-08-13  
**Status**: Draft / Approved Design  
**Author**: Antigravity & Cao-Thanh-Huy  

---

## 1. Context & Motivation

Current workspace root contains multiple top-level component folders (`airflow/`, `dbt/`, `dlt/`, `platform/`, `postgres/`, `web/`, `config/`, etc.) mixed with empty/stale folders (`space/`, `with/`). 

To make the codebase clean, modular, and maintainable, we are restructuring the workspace into two primary component boundaries:
- **`backend/`**: Contains all data infrastructure, ELT code, orchestration, database init scripts, and the FastAPI control plane.
- **`frontend/`**: Contains the Next.js 16 web application (renamed from `web/`).
- **Root (`./`)**: Retains project-wide orchestrators (`docker-compose.yml`, `Dockerfile`), environment secrets (`.env`), documentation (`docs/`, `AGENTS.md`), and utility scripts (`scripts/`).

---

## 2. Target Directory Layout

```text
architype/
├── backend/
│   ├── airflow/          # Airflow 3.3.0 DAGs, logs, config
│   ├── dbt/              # dbt models, macros, dbt_project.yml, profiles
│   ├── dlt/              # dlt pipelines, sources, config
│   ├── platform/         # FastAPI Control Plane app, pytest suite, version store
│   └── postgres/         # Postgres 18 init scripts (roles, schemas, dwh/airflow DBs)
├── frontend/             # Next.js 16 + React 19 WebApp (renamed from web/)
├── docs/                 # Architectural specs, superpowers design docs & plans
├── scripts/              # Integration verification scripts (verify_pg_init.sh, e2e_elt.sh, etc.)
├── .dockerignore
├── .env
├── .env.dev
├── .env.example
├── .env.prod.example
├── .gitignore
├── AGENTS.md             # Project guidelines & workflow instructions
├── Dockerfile            # Airflow worker image Dockerfile
├── docker-compose.yml    # Development Docker Compose file
├── docker-compose.prod.yml
├── README.md
└── SECURITY.md
```

### Cleanup
- Delete empty/stale top-level directories: `space/`, `with/`.

---

## 3. Detailed Component & Path Mapping

### 3.1. File Relocation
1. Move `airflow/` → `backend/airflow/`
2. Move `dbt/` → `backend/dbt/`
3. Move `dlt/` → `backend/dlt/`
4. Move `platform/` → `backend/platform/`
5. Move `postgres/` → `backend/postgres/`
6. Move `config/` → `backend/config/` (or `backend/airflow/config/` mapped in compose)
7. Rename `web/` → `frontend/`

### 3.2. Docker & Compose Configuration Updates
- **`docker-compose.yml`**:
  - `postgres` init volume mount: `./backend/postgres/init:/docker-entrypoint-initdb.d:ro`
  - `airflow-common` volume mounts:
    - `./backend/airflow/dags:/opt/airflow/dags`
    - `./backend/config:/opt/airflow/config`
  - `airflow-worker` volume mounts:
    - `./backend/dlt:/opt/dlt`
    - `./backend/dbt:/opt/dbt`
    - `./backend/airflow/dags:/opt/airflow/dags`
- **`Dockerfile`**:
  - Update `COPY` instructions:
    - `COPY backend/dlt /opt/dlt`
    - `COPY backend/dbt /opt/dbt`

### 3.3. Control Plane App Configuration (`backend/platform/app/config.py`)
- Update default workspace paths to point to `./workspace` or relative to project root.
- Ensure `PYTHONPATH=backend/platform` works seamlessly for running uvicorn and pytest.

### 3.4. Scripts & Documentation Updates
- Update script references in `scripts/`:
  - `source backend/dlt/.venv/bin/activate`
  - `source backend/dbt/.venv/bin/activate`
  - `backend/platform/.venv/bin/pytest backend/platform/tests`
- Update `AGENTS.md` rules with updated venv paths and directory layout descriptions.

---

## 4. Verification Plan

1. **Unit Tests**:
   ```bash
   PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests
   ```
   *Expected outcome*: 107/107 tests pass.

2. **Docker Containers**:
   ```bash
   docker compose down -v
   docker compose build
   docker compose up -d
   ```
   *Expected outcome*: All services (`postgres`, `redis`, `airflow-init`, `airflow-api-server`, `airflow-scheduler`, `airflow-dag-processor`, `airflow-worker`) start up and pass healthchecks.

3. **Frontend & Backend API Health**:
   - `curl http://localhost:8000/api/health` → `{"status":"ok",...}`
   - `curl -I http://localhost:3000` → `HTTP/1.1 200 OK`
