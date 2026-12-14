# Design Spec: MySQL Ingestion End-to-End & Compiled Python Code Viewer

**Date**: 2026-08-15  
**Status**: APPROVED  

---

## 1. Context & Objectives

To validate the core data platform architecture on a live database before expanding to other sources, we establish an end-to-end working loop for a single source (**MySQL $\rightarrow$ dlt native $\rightarrow$ PostgreSQL `raw` schema**) with full incremental merge verification and a code-first UI exposing the actual compiled Python runtime code.

### Core Goals:
1. **Live MySQL Infrastructure**: Add a `mysql-dev` service in Docker Compose (`mysql:5.7`) with seed table `app_events` (50 rows) and configure `PLATFORM_CONN_MYSQL_ORDERS`.
2. **Accurate Semantic Spec**: Update source declaration `sources/app_events_mysql.yaml` with `table: app_events` (source MySQL table) and `dest_table: app_events_mysql` (Postgres RAW table).
3. **Compiled Python API**: Expose `GET /api/workspace/sources/{name}/compiled` returning the actual generated Python file (`build/sources/<pipeline>/<name>.py`).
4. **Code-First UI**: Add a `"Spec YAML"` / `"Python (compiled)"` sub-tab switcher with copy button and custom code escape hatch instructions in the Ingestion Hub accordion.
5. **Incremental Merge Proof**:
   - Run 1 (Full Load): 50 rows into `raw.app_events_mysql`.
   - Seed Mutation: +5 new rows, 1 row updated with later `occurred_at`.
   - Run 2 (Incremental): Exactly 55 rows total in `raw.app_events_mysql`, high-water mark updated, 0 duplicates.

---

## 2. Architecture & Implementation

### 2.1. Docker Compose & MySQL Dev Service
Add service `mysql-dev` to `docker-compose.yml`:
```yaml
  mysql-dev:
    image: mysql:5.7
    <<: *default-logging
    profiles:
      - dev-sources
    environment:
      MYSQL_ROOT_PASSWORD: root
      MYSQL_DATABASE: orders_db
      MYSQL_USER: dlt
      MYSQL_PASSWORD: dlt
    volumes:
      - ./backend/mysql-dev/init:/docker-entrypoint-initdb.d
    networks:
      - airflow-net
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "localhost", "-u", "dlt", "-pdlt"]
      interval: 5s
      timeout: 5s
      retries: 10
      start_period: 10s
    restart: unless-stopped
```

### 2.2. Seed Data (`backend/mysql-dev/init/01_seed.sql`)
```sql
CREATE DATABASE IF NOT EXISTS orders_db;
USE orders_db;

CREATE TABLE IF NOT EXISTS app_events (
    event_id INT PRIMARY KEY AUTO_INCREMENT,
    event_name VARCHAR(100) NOT NULL,
    amount DECIMAL(12, 2) NOT NULL,
    occurred_at DATETIME NOT NULL
);

-- Seed 50 initial rows with timestamps between 2026-08-01 and 2026-08-14
INSERT INTO app_events (event_name, amount, occurred_at) VALUES
('login', 0.00, '2026-08-01 08:30:00'),
('purchase', 150000.00, '2026-08-01 09:15:00'),
...
('checkout', 920000.00, '2026-08-14 21:45:00');
```

### 2.3. Connections Environment
In `platform-connections.env`:
```env
PLATFORM_CONN_MYSQL_ORDERS=mysql+pymysql://dlt:dlt@mysql-dev:3306/orders_db
```

### 2.4. Backend API (`GET /api/workspace/sources/{name}/compiled`)
In `backend/platform/app/api.py`:
- Look up source doc `d` by `d.metadata.name == name` from `store.get_workspace_docs()`.
- Resolve compiled path: `p = store.current_link() / "build" / "sources" / d.metadata.pipeline / f"{name}.py"`.
- If file exists, return `{"name": name, "pipeline": d.metadata.pipeline, "path": f"build/sources/{d.metadata.pipeline}/{name}.py", "code": p.read_text(encoding="utf-8")}`.
- If not found, return 404 with detail `"Source code chưa được compile"`.

### 2.5. Frontend Code-First UI
In `frontend/src/app/dlt/page.tsx`:
- State for active code tab per expanded source: `codeViewTab[sourceName]` $\in$ `{"yaml", "python"}`.
- Async loader `apiGetCompiledSource(name)` fetching on demand.
- Code viewer with syntax styling, copy-to-clipboard button, and informative banner:
  *"💡 Để tùy chỉnh logic nâng cao: sao chép mã nguồn này vào `sources/custom/<name>.py` và chuyển `source_type: python`."*

---

## 3. Verification Plan

1. **Unit Testing**:
   - Pytest for `GET /api/workspace/sources/{name}/compiled` (200 for existing, 404 for unknown).
2. **Live E2E Execution**:
   - Start `mysql-dev` (`docker compose --profile dev-sources up -d mysql-dev`).
   - Trigger Test Run `daily_elt_sales` $\rightarrow$ task `dlt_app_events_mysql` succeeds.
   - Query Postgres `raw.app_events_mysql`: verify 50 rows + `_dlt_load_id`.
   - Mutation: Insert 5 new rows + update 1 row in MySQL.
   - Trigger Test Run 2: verify 55 rows total in Postgres, high-water mark updated.
3. **CDP UI Testing**:
   - Playwright CDP captures both "Spec YAML" and "Python (compiled)" views.
