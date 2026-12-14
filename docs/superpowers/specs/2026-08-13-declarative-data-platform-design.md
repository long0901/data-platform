# Declarative Data Platform (Self-Service & IaC Data Bundle) Design Document

**Date:** 2026-08-13  
**Status:** Approved by User  
**Architecture:** Declarative Infrastructure-as-Code Data Bundle + Dual UX (Monaco Editor / Form UI) + Terraform-style Plan & Apply

---

## 1. Overview & Business Intent

The goal of the **Declarative Data Platform** is to centralize and simplify data ingestion (`dlt`), transformation (`dbt`), and orchestration (`Airflow 3.3.0`) for both technical developers (proficient in Python/SQL) and non-technical clients.

Instead of requiring users to manually manage Git branches, run CLI tools, or rebuild Docker container images, the platform introduces a **Declarative Data Bundle** model (similar to Terraform). Users can design and configure data pipelines either via a visual web interface or by editing YAML/SQL configuration files inside a `.zip` bundle, then execute a 2-stage **`Plan` ➔ `Apply`** workflow.

---

## 2. Core Architecture & Tech Stack

```mermaid
graph TD
    subgraph Client [Web UI - Next.js 14 + TailwindCSS]
        P1[Page /dlt: Ingestion & Monaco Python Editor]
        P2[Page /dbt: React Flow Lineage & Monaco SQL Editor]
        P3[Page /pipelines: Airflow DAGs & Cron Manager]
        P4[Page /workspace: Import/Export Zip & Plan/Apply Panel]
    end

    subgraph Backend [FastAPI Platform API - Python 3.11]
        COMP[Bundle Compiler & Generator]
        VAL[Plan Validator & Diff Engine]
        GIT[GitPython Version Control]
        RUN[Subprocess Runner for dlt/dbt]
        AF_CLIENT[Airflow 3.3.0 REST API v2 Client]
    end

    subgraph Infrastructure Layer
        STORAGE[/opt/dlt, /opt/dbt, /opt/airflow/dags/]
        AF_SERVER[Airflow 3.3.0 Scheduler/Worker - Hot-Reload]
        PG[(PostgreSQL 18 - dwh / raw / mart)]
    end

    Client -->|REST API / WebSockets| Backend
    Backend --> COMP
    COMP --> STORAGE
    VAL -->|Dry-Run Validation| COMP
    GIT -->|Local Git Commits & Rollback| STORAGE
    STORAGE -->|Hot-Reloaded Code| AF_SERVER
    AF_SERVER --> PG
```

### Tech Stack:
- **Frontend**: Next.js 14 (App Router), TypeScript, `@monaco-editor/react`, `@xyflow/react` (Data Lineage Graph), TailwindCSS (Dark/Light mode).
- **Backend API**: FastAPI (Python 3.11), `GitPython`, `pydantic-settings`, `pyyaml`, `psycopg2-binary`.
- **Compiler Engine**: Translates declarative `.yaml` bundle specs into executable Python `dlt` resources, `dbt` SQL/YAML models, and Airflow 3 DAG scripts.
- **Orchestration & Storage**: Hot-reloaded volume mounts (`/opt/dlt`, `/opt/dbt`, `/opt/airflow/dags`) linked to Airflow 3.3.0 & PostgreSQL 18.

---

## 3. Workspace Data Bundle Structure (`.zip`)

A single `.zip` file represents the entire system workspace or a modular data pipeline:

```text
data_platform_workspace.zip
├── system.yaml                     # Global system metadata & DB connection templates
└── pipelines/
    ├── sales_pipeline/             # Pipeline 1: Sales Data
    │   ├── sources/                # dlt Ingestion Declarations
    │   │   ├── navision_sales.yaml
    │   │   └── mysql_orders.yaml
    │   ├── models/                 # dbt Transformation Declarations
    │   │   ├── staging.yaml        # Staging views & data quality rules
    │   │   └── mart_sales.sql      # Business Mart SQL query
    │   └── dag.yaml                # Airflow DAG Schedule & Dependencies
    │
    └── hr_pipeline/                # Pipeline 2: HR Data
        ├── sources/
        ├── models/
        └── dag.yaml
```

---

## 4. The 2-Stage `Plan` ➔ `Apply` Workflow

### 🔍 Stage 1: `Plan` (Validation & Diff Generation)
When the user clicks **`Plan`** (or uploads a new `.zip` bundle):
1. **Linter & Syntax Check**: Validates YAML schemas, SQL queries, and Python syntax.
2. **Connectivity Check**: Pings database sources (`dlt` destination & source DBs).
3. **Lineage & Dependency Validation**: Verifies that dbt model dependencies (`ref()`) exist.
4. **Diff Calculation**: Generates a clear visual report showing **Additions (+)**, **Modifications (~)**, and **Deletions (-)**.

### 🚀 Stage 2: `Apply` (Compilation, Commit & Hot-Reload)
When the user clicks **`Apply`** (after 0 errors in `Plan`):
1. **Compilation**: The Compiler Engine generates executable `dlt` code, `dbt` models, and Airflow DAGs.
2. **Storage Write**: Writes compiled files to `/opt/dlt`, `/opt/dbt`, and `/opt/airflow/dags`.
3. **Git Commit**: `GitPython` creates a local Git commit (e.g. `feat(deploy): apply workspace bundle v1.2`).
4. **Hot-Reload**: Airflow 3.3.0 & Worker pick up the new code in seconds without container restarts.

---

## 5. UI Page Layouts & User Experience (Dual UX)

1. **Page `/dlt`**:
   - Source list & status cards.
   - Integrated Monaco Editor for custom Python extractors/transformers.
   - Realtime `Test Run` output terminal.

2. **Page `/dbt`**:
   - Interactive Data Lineage Graph (`raw` ➔ `staging` ➔ `intermediate` ➔ `dwh` ➔ `mart`) using `@xyflow/react`.
   - Monaco SQL Editor with syntax highlighting & `dbt test` execution panel.

3. **Page `/pipelines`**:
   - List of Airflow DAGs with Cron Schedule Editor.
   - Pause/Unpause toggle & Manual Trigger (▶️) button.
   - Live execution log viewer.

4. **Page `/workspace`**:
   - **`Export Workspace (.zip)`**: Downloads full system workspace bundle.
   - **`Import Workspace (.zip)`**: Uploads workspace bundle file.
   - **`Plan` / `Apply` Dashboard**: Displays dry-run diffs and deployment status.

---

## 6. Verification & Quality Assurance

- **Unit Tests**: Test Bundle Compiler & YAML Parser using `pytest`.
- **Integration Tests**: Verify `Plan` and `Apply` workflows against PostgreSQL 18 & Airflow 3.3.0.
- **Web UI Verification**: Simulate real user interactions via Chrome DevTools Protocol / Browser Automation and capture visual evidence screenshots.
