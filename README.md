# 🏛️ Data Platform

> **Modern Declarative Data Platform & AI Control Plane**  
> Airflow 3.3.1 (LocalExecutor) · dlt 1.30 · dbt 1.11 · PostgreSQL 18 + pgvector 0.8.6 · Next.js 16 · FastAPI · Metabase · Observability Stack

[![Python](https://img.shields.io/badge/Python-3.13+-3776AB?style=flat-square&logo=python&logoColor=white)](https://python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=next.js&logoColor=white)](https://nextjs.org)
[![Airflow](https://img.shields.io/badge/Apache_Airflow-3.3.1-017CEE?style=flat-square&logo=apache-airflow&logoColor=white)](https://airflow.apache.org)
[![dlt](https://img.shields.io/badge/dlt-1.30.0-9B51E0?style=flat-square)](https://dlthub.com)
[![dbt](https://img.shields.io/badge/dbt--core-1.11.12-FF694B?style=flat-square&logo=dbt&logoColor=white)](https://getdbt.com)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://postgresql.org)
[![pgvector](https://img.shields.io/badge/pgvector-0.8.6-2E7D32?style=flat-square)](https://github.com/pgvector/pgvector)
[![Metabase](https://img.shields.io/badge/Metabase-0.63-509EE3?style=flat-square&logo=metabase&logoColor=white)](https://metabase.com)

---

## 📑 Mục lục (Table of Contents)

1. [Tổng quan Kiến trúc (Architecture Overview)](#-1-tổng-quan-kiến-trúc-architecture-overview)
2. [Ma trận Cổng Dịch vụ & Giao diện (Port Matrix)](#-2-ma-trận-cổng-dịch-vụ--giao-diện-port-matrix)
3. [Cài đặt Nhanh (Quickstart Guide)](#-3-cài-đặt-nhanh-quickstart-guide)
4. [Cấu trúc Thư mục Dự án (Project Layout)](#-4-cấu-trúc-thư-mục-dự-án-project-layout)
5. [Các Phân hệ Tính năng Chính (Core Modules)](#-5-các-phân-hệ-tính-năng-chính-core-modules)
   - [Declarative Control Plane (Plan / Apply / Rollback)](#51-declarative-control-plane-plan--apply--rollback)
   - [Ingestion Studio & Smoke Test Isolation (`/dlt` & `/dlt/files`)](#52-ingestion-studio--smoke-test-isolation-dlt--dltfiles)
   - [Transformation Studio & 4-Layer DWH (`/dbt`)](#53-transformation-studio--4-layer-dwh-dbt)
   - [Pipeline Orchestration & Ad-hoc DAGs (`/pipelines`)](#54-pipeline-orchestration--ad-hoc-dags-pipelines)
   - [Postgres Catalog, Access Governance & RLS (`/postgres` & `/postgres/access`)](#55-postgres-catalog-access-governance--rls-postgres--postgresaccess)
   - [Vector Studio & AI Serving (`/vectors`)](#56-vector-studio--ai-serving-vectors)
   - [Enterprise AI Copilot & Slash Commands](#57-enterprise-ai-copilot--slash-commands)
   - [BI Analytics Portal (Metabase)](#58-bi-analytics-portal-metabase)
   - [Observability & Monitoring (Grafana Stack)](#59-observability--monitoring-grafana-stack)
6. [Mô hình Bảo mật & Phân quyền (Security & Privilege Model)](#-6-mô-hình-bảo-mật--phân-quyền-security--privilege-model)
7. [Vận hành & Lệnh CLI Thường dùng (Operations Runbook)](#-7-vận-hành--lệnh-cli-thường-dùng-operations-runbook)
8. [Kiểm thử & Tiêu chuẩn Chất lượng (Testing & Quality Gates)](#-8-kiểm-thử--tiêu-chuẩn-chất-lượng-testing--quality-gates)

---

## 🏛️ 1. Tổng quan Kiến trúc (Architecture Overview)

**Data Platform** là một nền tảng dữ liệu toàn diện (All-in-One Data Platform) được thiết kế theo tư duy **Declarative Infrastructure (tương tự Terraform/Kubernetes)** kết hợp **Modern Data Stack & Enterprise AI**. Toàn bộ cấu hình nguồn dữ liệu, mô hình biến đổi và luồng điều phối được quản lý tập trung thông qua declarative bundle.

```mermaid
flowchart TD
    subgraph INGESTION["1. Ingestion Layer (dlt 1.30)"]
        S_DB["Database Sources<br/>(MSSQL, MySQL, Postgres)"]
        S_FILE["File Imports<br/>(CSV, Parquet, JSONL)"]
        S_TEST["Smoke Test Run<br/>(100 rows)"]
        R_RAW[("Schema: raw<br/>(Production Tables)")]
        R_SMOKE[("Schema: raw_smoke<br/>(Isolated Validation)")]

        S_DB -->|"dlt runner"| R_RAW
        S_FILE -->|"dlt runner"| R_RAW
        S_TEST -.->|"Isolated Runner"| R_SMOKE
    end

    subgraph DWH["2. Modern Data Warehouse (PostgreSQL 18 + dbt 1.11)"]
        T_STAGING[("Layer 1: staging<br/>Type Cast & Cleaning")]
        T_DWH[("Layer 2: dwh<br/>Dimensions & Facts")]
        T_MART[("Layer 3: mart<br/>Aggregated Business Metrics")]

        T_STAGING -->|"dbt run"| T_DWH
        T_DWH -->|"dbt run"| T_MART
    end

    subgraph SERVING["3. Serving & AI Layer"]
        MB["Metabase BI Portal<br/>(Dashboards & KPIs)"]
        AI_VEC[("Schema: ai (pgvector)<br/>HNSW Cosine Index")]
        COPILOT["Enterprise AI Copilot<br/>(Groq / LLM Gateway)"]

        AI_VEC <-->|"Context & RAG"| COPILOT
    end

    subgraph CONTROL["4. Declarative Control Plane"]
        UI["Platform Web UI<br/>(Next.js 16)"]
        API["Platform API<br/>(FastAPI 330+ tests)"]
        WS["workspace/<br/>(Versions & Symlinks)"]
        SCHED["Airflow 3 Scheduler<br/>(LocalExecutor)"]

        UI <-->|"REST API / SSE"| API
        API <-->|"Plan / Apply / Rollback"| WS
        WS -->|"Symlink mount"| SCHED
    end

    R_RAW -->|"dbt run"| T_STAGING
    T_MART -->|"bi_user (Read-only)"| MB
    T_DWH -.->|"Metadata Embedding"| AI_VEC
    T_MART -.->|"Metadata Embedding"| AI_VEC
    SCHED -->|"triggers dlt"| S_DB
    SCHED -->|"triggers dbt"| T_STAGING
```

### Điểm nhấn Kiến trúc Cốt lõi:
- **Airflow 3.3.1 + `LocalExecutor` duy nhất**: Scheduler trực tiếp spawn task qua subprocess trong container scheduler được cấu hình tài nguyên (`x-airflow-task-runtime`). **Loại bỏ hoàn toàn broker Redis/Valkey/Celery** nhằm giảm overhead tài nguyên và đơn giản hóa kiến trúc.
- **Kiến trúc DWH 4 tầng chuẩn mực**: `raw` $\to$ `staging` $\to$ `dwh` $\to$ `mart` (không dùng intermediate layer).
- **Phân quyền Least-Privilege**: 1 PostgreSQL instance tách biệt 2 database vật lý (`dwh` và `airflow`) cùng 4 database roles độc lập.
- **Declarative Bundle Engine**: Mọi tài nguyên dữ liệu được đóng gói thành declarative bundle với chu trình: `Plan` $\to$ `Review Zipper Diff` $\to$ `Apply` $\to$ `Rollback`.

---

## 🔌 2. Ma trận Cổng Dịch vụ & Giao diện (Port Matrix)

| Dịch vụ (Service) | Cổng Host (Port) | Địa chỉ Truy cập (URL) | Thông tin Đăng nhập / Ghi chú |
|---|---|---|---|
| **Platform Web UI** | `3010` | [http://localhost:3010](http://localhost:3010) | Giao diện điều khiển trung tâm (Next.js 16) |
| **Platform API Docs** | `8010` | [http://localhost:8010/docs](http://localhost:8010/docs) | Swagger OpenAPI (`X-API-Token: admin`) |
| **Apache Airflow 3 UI**| `8080` | [http://localhost:8080](http://localhost:8080) | `admin` / `admin` (theo `.env`) |
| **Metabase BI Portal** | `3020` | [http://localhost:3020](http://localhost:3020) | Pre-seeded Retail Analytics Dashboard |
| **Grafana Monitoring** | `3030` | [http://localhost:3030](http://localhost:3030) | `admin` / `admin` (Logs & Metrics) |
| **PostgreSQL 18 Engine**| `15432`| `localhost:15432` | DB `dwh` & `airflow` (chỉ bind loopback 127.0.0.1) |

---

## 🚀 3. Cài đặt Nhanh (Quickstart Guide)

### Bước 1: Chuẩn bị Biến Môi trường
```bash
# 1. Sao chép file cấu hình mẫu
cp .env.example .env
cp platform-connections.env.example platform-connections.env

# 2. Phân quyền bảo mật file chứa credentials (chỉ user hiện tại có quyền đọc/ghi)
chmod 600 .env platform-connections.env
```

> [!TIP]
> Trong môi trường dev, toàn bộ mật khẩu mặc định được để là `admin`. Đối với môi trường UAT/Production, vui lòng tham khảo [docs/CONFIG.md](docs/CONFIG.md) và [SECURITY.md](SECURITY.md) để đặt mật khẩu mạnh.

### Bước 2: Khởi động Toàn bộ Hệ thống
```bash
docker compose up -d --build
```

Container `demo-seeder` sẽ tự động phát hiện nếu workspace rỗng (`DEMO_SEED_MODE=if_empty`) và nạp sẵn:
- 3 Ingestion Sources (MSSQL, MySQL, Postgres orders/customers)
- Bộ models dbt 4 tầng (staging, dwh, mart)
- Batch Pipeline DAGs hoàn chỉnh
- Semantic Vector Embeddings cho AI Copilot

### Bước 3: Kiểm tra Trạng thái Khởi động
```bash
docker compose ps
```
Khi toàn bộ các container chính hiển thị trạng thái `healthy`, bạn có thể truy cập Web UI tại [http://localhost:3010](http://localhost:3010).

---

## 📂 4. Cấu trúc Thư mục Dự án (Project Layout)

```
.
├── backend/
│   ├── airflow/               # Cấu hình DAGs & Symlinks điều phối Airflow 3
│   │   └── dags/platform/     # Symlink cố định trỏ tới current build của workspace
│   ├── dbt/                   # Dự án dbt (profiles, macros, models 4 tầng)
│   ├── dlt/                   # Pipelines nạp dữ liệu dlt và test-run runners
│   ├── platform/              # Platform Control Plane API (FastAPI, 330+ tests)
│   │   ├── app/               # Routers: plan, apply, dlt, dbt, postgres, ai
│   │   └── tests/             # Bộ test suites toàn diện
│   ├── postgres/init/         # Bootstrap scripts khởi tạo DB, Schemas, Roles & pgvector
│   └── demo-seeder/           # Tự động nạp dữ liệu mẫu ban đầu
├── frontend/                  # Modern Web UI (Next.js 16, TypeScript, TailwindCSS)
│   ├── src/app/               # App Router: dlt, dbt, pipelines, postgres, vectors, workspace
│   ├── src/components/        # UI components, sidebars, execution drawers, AI copilot
│   └── scripts/               # Playwright E2E guardrail testing runners
├── monitoring/                # Cấu hình Prometheus, Loki, Alloy, Grafana dashboards
├── workspace/                 # Thư mục lưu trữ phiên bản Declarative (Bind-mount, Gitignored)
│   ├── current -> versions/.. # Symlink trỏ đến active version
│   ├── versions/<apply_id>/   # Lịch sử 20 phiên bản (bundle/ + build/ + manifest.json)
│   ├── plans/<plan_id>/       # Artifacts review diff trước khi apply
│   └── history.json           # Nhật ký Audit Plan/Apply/Rollback
├── docs/                      # Tài liệu kỹ thuật, HLA diagrams, hướng dẫn vận hành
├── scripts/                   # Scripts E2E, backup/restore, audit
├── docker-compose.yml         # Định nghĩa toàn bộ dịch vụ của nền tảng
└── platform-connections.env   # Secret-by-Reference connection strings
```

---

## ⚡ 5. Các Phân hệ Tính năng Chính (Core Modules)

### 5.1. Declarative Control Plane (Plan / Apply / Rollback)
Quản lý toàn bộ vòng đời tài nguyên dữ liệu thông qua cơ chế bất biến (immutable state):
- **Plan (`POST /api/plan`)**: Tải lên gói `bundle.zip`, parser sẽ phân tích và so khớp với workspace hiện tại để tạo Zipper Diff trực quan (phân loại `ADD`, `CHANGE`, `ORPHAN`).
- **Apply (`POST /api/apply`)**: Chỉ nhận `plan_id`. Thực hiện compile bundle ra thư mục build, kích hoạt atomic swap symlink `os.replace` trên Linux giúp chuyển đổi phiên bản tức thời không gián đoạn.
- **Rollback (`POST /api/rollback/{apply_id}`)**: Lập tức trỏ symlink `current` về một phiên bản lịch sử đã build hoàn chỉnh mà không cần recompile.
- **Auto GC**: Hệ thống tự động thu dọn, giữ lại tối đa 20 bản gần nhất và bản active.

### 5.2. Ingestion Studio & Smoke Test Isolation (`/dlt` & `/dlt/files`)
- **Database Ingestion (`/dlt`)**: Kết nối nạp dữ liệu từ MSSQL Server, MySQL, PostgreSQL. Hỗ trợ khóa chính phức hợp (`primary_key: "id, _legal_entity"`), cơ chế Incremental Cursor (`incremental_key`) chống duplicate.
- **File Import (`/dlt/files`)**: Giao diện kéo thả import file định dạng `csv`, `parquet`, `jsonl` trực tiếp vào schema `raw`.
- **Smoke Test Isolation**: Tính năng **Test Run** cho phép chạy thử nghiệm 100 dòng đầu tiên của nguồn dữ liệu vào schema cách ly `raw_smoke` với thư mục `pipelines_dir` tạm tự hủy, đảm bảo tuyệt đối không làm bẩn dữ liệu hay ảnh hưởng package pending của production.

### 5.3. Transformation Studio & 4-Layer DWH (`/dbt`)
- **Kiến trúc 4 Tầng**:
  1. `raw`: Dữ liệu gốc do dlt nạp vào.
  2. `staging`: Chuẩn hóa kiểu dữ liệu, loại bỏ ký tự lạ, làm sạch sơ bộ.
  3. `dwh`: Mô hình hóa Kimball (Star Schema / Snowflake Schema, Dimensions, Facts).
  4. `mart`: Bảng tổng hợp phục vụ trực tiếp cho báo cáo nghiệp vụ và BI.
- **Lineage DAG Tự động**: Phân tích quan hệ phụ thuộc model trực tiếp từ `manifest.json` của dbt (loại bỏ parse regex dễ lỗi).
- **Postgres Indexes Khai báo sẵn**: Cho phép định nghĩa index PostgreSQL (`btree`, `hash`, `brin`) ngay trong `ModelSpec`.
- **Safe Data Preview**: Cơ chế xem trước an toàn dùng `dbt show --limit 5` (tuyệt đối không dùng `dbt --empty` trên model table để tránh xóa trắng dữ liệu production).

### 5.4. Pipeline Orchestration & Ad-hoc DAGs (`/pipelines`)
- **Batch Pipeline DAG**: Điều phối theo luồng tiêu chuẩn `[dlt_sources] >> dbt_build >> refresh_notify` với `trigger_rule="all_done"`.
- **Ad-hoc Static DAGs**: Bộ đôi static DAGs `adhoc_ingest` và `adhoc_build` được khai báo sẵn với `is_paused_upon_creation=False`, phục vụ các lệnh Test Run, Preview Model, hoặc Run Now độc lập mà không bắt buộc source/model phải gắn vào pipeline cố định.

### 5.5. Postgres Catalog, Access Governance & RLS (`/postgres` & `/postgres/access`)
- **Postgres Table Explorer**: Trình duyệt schema trực quan, cho phép tra cứu metadata bảng, số dòng, kích thước lưu trữ, định nghĩa khóa chính và danh sách index.
- **Access Governance**: Quản lý người dùng, nhóm quyền và kiểm tra tuân thủ nguyên tắc đặc quyền tối thiểu.
- **Multi-Entity Row-Level Security (RLS)**: Cơ chế phân tách dữ liệu đa pháp nhân/chi nhánh trực tiếp tại tầng cơ sở dữ liệu dựa trên session setting PostgreSQL (`SET LOCAL app.current_legal_entity = '...'`).

### 5.6. Vector Studio & AI Serving (`/vectors`)
- **pgvector Native**: Lưu trữ embedding vector trực tiếp trên PostgreSQL 18 trong schema `ai`.
- **HNSW Indexing**: Sử dụng index HNSW (`ai.vector_cosine_ops`) tối ưu hóa tốc độ tìm kiếm tương đồng cosine ở quy mô hàng triệu vector.
- **Vector Collections Registry**: Quản lý tập trung các bộ vector, hỗ trợ truy vấn Semantic Search và lọc metadata động.

### 5.7. Enterprise AI Copilot & Slash Commands
- Tích hợp sẵn Copilot Drawer toàn hệ thống (`Cmd + K` hoặc nút AI Spotlight).
- Hỗ trợ Slash Commands tiếng Việt chuẩn mực:
  - `/help`: Hướng dẫn sử dụng trợ lý và các lệnh khả dụng.
  - `/status`: Đánh giá sức khỏe toàn diện của hệ thống và cảnh báo điểm nghẽn.
  - `/create`: Hỗ trợ sinh cú pháp khai báo source/model chuẩn.
  - `/test`: Kích hoạt kịch bản kiểm thử luồng dữ liệu.
  - `/explain`: Diễn giải ý nghĩa nghiệp vụ và lineage của bảng/cột dữ liệu.
- **Live Posture Snapshot**: Tự động đính kèm ngữ cảnh trạng thái vận hành hiện tại vào prompt giúp phản hồi chính xác tuyệt đối.

### 5.8. BI Analytics Portal (Metabase)
- Tích hợp Metabase Enterprise OSS tại cổng `3020`.
- Kết nối độc quyền qua role `bi_user` (chỉ đọc schema `mart`).
- Cung cấp sẵn Dashboard phân tích bán lẻ đa chi nhánh (Retail Analytics) với biểu đồ doanh thu, hiệu suất sản phẩm và phân bổ khu vực.

### 5.9. Observability & Monitoring (Grafana Stack)
Bộ công cụ giám sát toàn diện (kích hoạt qua Docker profile `monitoring`):
- **Prometheus**: Thu thập metrics hạ tầng và application metrics từ FastAPI Middleware (`/metrics`) và Postgres Exporter.
- **Grafana (Port 3030)**: Dashboard trực quan hóa hiệu năng container, memory, CPU và độ trễ truy vấn.
- **Loki & Grafana Alloy**: Thu gom log tập trung từ toàn bộ container Docker và Airflow task logs.

---

## 🔒 6. Mô hình Bảo mật & Phân quyền (Security & Privilege Model)

Hệ thống tuân thủ nghiêm ngặt nguyên tắc **Least Privilege (Đặc quyền Tối thiểu)** và **Secret-by-Reference**:

### Phân quyền Database Roles (PostgreSQL 18)

| Database | Role / User | Quyền hạn (Privileges) | Mục đích sử dụng |
|---|---|---|---|
| `airflow` | `airflow_user` | Full quyền trên DB `airflow` | Metadata của Airflow Scheduler & API Server |
| `dwh` | `dlt_user` | `USAGE`, `CREATE` trên `raw`, `raw_smoke` | Nạp dữ liệu thô (Ingestion) |
| `dwh` | `dbt_user` | Đọc `raw`, toàn quyền trên `staging`, `dwh`, `mart` | Chạy dbt models biến đổi dữ liệu |
| `dwh` | `bi_user` | `SELECT` duy nhất trên schema `mart` | Phục vụ Metabase và các công cụ BI ngoại vi |
| `dwh` | `platform_user`| Quản lý metadata, `CREATEROLE`, quản trị RLS | Dành riêng cho Platform API backend |
| `dwh` | `monitoring_user`| Read-only views thống kê hệ thống | Prometheus Postgres Exporter |

### Cơ chế Secret-by-Reference
- Không bao giờ lưu trữ mật khẩu kết nối cơ sở dữ liệu nguồn trong Git hoặc file declarative bundle.
- Control plane chỉ quản lý danh sách tên kết nối hợp lệ trong `.env`:
  ```bash
  PLATFORM_CONNECTION_NAMES=mysql_analytics,mssql_analytics,pg_analytics
  ```
- Chuỗi kết nối SQLAlchemy thực tế được nạp riêng vào `airflow-scheduler` qua `platform-connections.env`:
  ```bash
  PLATFORM_CONN_MYSQL_ANALYTICS=mysql+pymysql://user:password@remote-host:3306/db
  ```

---

## 🛠️ 7. Vận hành & Lệnh CLI Thường dùng (Operations Runbook)

### Quản lý Dịch vụ Docker
```bash
# Khởi động dịch vụ nền tảng cốt lõi
docker compose up -d

# Khởi động kèm toàn bộ phân hệ Giám sát (Prometheus, Grafana, Loki)
docker compose --profile monitoring up -d

# Rebuild và cập nhật khi sửa đổi code backend hoặc frontend
docker compose up -d --build platform-api platform-web

# Khởi động lại service khi cập nhật kết nối mới trong platform-connections.env
docker compose up -d --force-recreate platform-api airflow-scheduler

# Xem log thời gian thực của Airflow Scheduler (nơi chạy dlt/dbt tasks)
docker compose logs -f --tail=100 airflow-scheduler

# Dừng toàn bộ hệ thống
docker compose down
```

### Sao lưu & Phục hồi Cơ sở Dữ liệu (Backup & Restore)
```bash
# Sao lưu cơ sở dữ liệu dwh ra file nén
bash scripts/backup_pg.sh

# Phục hồi cơ sở dữ liệu kiểm thử
bash scripts/restore_pg_test.sh /path/to/backup.sql.gz
```

---

## 🧪 8. Kiểm thử & Tiêu chuẩn Chất lượng (Testing & Quality Gates)

Dự án áp dụng quy trình kiểm thử tự động nghiêm ngặt ở cả backend, frontend và kiểm thử hành vi người dùng thật (Real User E2E Simulation):

> **Phân tách runtime:** quality gate (`.quality/`, Ruff, Semgrep, Gitleaks, ShellCheck, audit, Trivy) là tooling
> chỉ dành cho máy dev/CI và chỉ chạy khi được gọi tường minh. UAT/Prod chỉ khởi động Compose chính ở thư mục gốc;
> không ghép `.quality/compose.dataflow.yml` vào lệnh deploy.

### 1. Backend Testing (Pytest - 330+ Tests)
Kiểm tra toàn bộ Plan/Apply Engine, dlt pipelines, dbt compilation, Postgres access governance và AI gateway:
```bash
docker compose exec platform-api pytest tests/ -v
```

### 2. Frontend Validation & Type Checking
Kiểm tra tính toàn vẹn kiểu TypeScript và linting của Next.js:
```bash
cd frontend && npm run check
```

### 3. Quy tắc Bắt buộc: E2E Browser Testing & Anti-Hang Guardrail
Mọi thay đổi trên giao diện người dùng phải được xác thực bằng Playwright thông qua runner bảo vệ chống treo:
```bash
# Chạy script kiểm thử E2E giao diện có OS watchdog bảo vệ 60s
bash frontend/scripts/run-ui-verify.sh tests/workspace/verify-task-e2e.mjs
```
*Chi tiết các quy tắc phát triển và commit xem tại [AGENTS.md](AGENTS.md).*

---

## 📄 Bản quyền & Đóng góp (License)
Dự án được phân phối dưới giấy phép nội bộ của **Data Platform Team**. Mọi đóng góp xin vui lòng tuân thủ quy chuẩn commit và vượt qua toàn bộ các bài kiểm thử kiểm định trước khi tạo pull request.
