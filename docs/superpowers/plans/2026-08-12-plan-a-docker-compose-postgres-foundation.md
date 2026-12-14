# Plan A — Docker Compose + PostgreSQL Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dựng nền tảng hạ tầng chạy được: 1 file `docker-compose.yml` đầy đủ (Postgres 18 + Redis + toàn bộ control-plane Airflow 3.3.0 với CeleryExecutor), PostgreSQL có 2 database (`dwh`, `airflow`), đủ schema (`raw/staging/intermediate/dwh/mart`) và 4 role theo nguyên tắc least-privilege, kèm script backup và hardening cơ bản.

**Architecture:** Một container `postgres:18` phục vụ cả DWH và Airflow metadata (2 database riêng). Redis làm Celery broker. Airflow chạy 6 service theo đúng reference compose của Airflow 3 (`api-server`, `scheduler`, `dag-processor`, `worker`, `triggerer`-optional, `init`). Executor cố định `CeleryExecutor`; task thực thi nằm ở worker, control plane tách hẳn khỏi xử lý dữ liệu. Security bước đầu: secrets qua `.env` (không commit), pg/redis không publish port ra ngoài, image pin version, container non-root.

**Tech Stack:** Docker Compose v2, `postgres:18`, `redis:7.4`, `apache/airflow:3.3.0` (default image, kèm sẵn celery + postgres providers), bash + `psql` cho verification script.

**Nguồn:** `archetype-dw-architecture-phase1.md` — toàn bộ repo xây theo cây thư mục trong mục 5 của tài liệu (repo root `architype` tương đương `data-platform/`).

---

## Global Constraints

- **Môi trường đích:** 1 VM Ubuntu Server chạy Docker Engine + Docker Compose v2. Dev chạy trên WSL/Cụm Docker của máy dev.
- **Image pin version tuyệt đối** (mục 7): `postgres:18`, `redis:7.4`, `apache/airflow:3.3.0`. Không dùng tag `latest` trong file deploy.
- **Executor bắt buộc `CeleryExecutor`** (mục 2), không dùng `LocalExecutor`.
- **1 instance Postgres, 2 database:** `dwh` (nghiệp vụ) và `airflow` (metadata). Không tạo container DB riêng.
- **Schema trong `dwh`:** `raw`, `staging`, `intermediate`, `dwh`, `mart`. Tên schema viết thường, giữ nguyên bản.
- **4 role** (mục 9), tên chính xác: `airflow_user` (chỉ db `airflow`), `dlt_user` (ghi raw), `dbt_user` (đọc/ghi staging/dwh/mart + đọc raw), `bi_user` (read-only mart).
- **Port** (mục 11): `postgres`, `redis` KHÔNG publish port ra ngoài VM trong prod. Dev: postgres bind `127.0.0.1` (loopback) để `psql`/benchmark. Redis không publish (chỉ truy cập trong mạng compose). `airflow-api-server` expose `8080`.
- **Secrets:** mọi mật khẩu qua `.env` (đã gitignore) + `.env.example` commit kèm giá trị mẫu. Không hard-code credential trong code/config.
- **Container non-root** ở mọi service. Airflow image mặc định user `airflow`; Redis/Postgres dùng user riêng của image.
- Rollback/deploy code: chỉ đụng image worker (Plan C) — Plan A KHÔNG đụng lại control plane khi thay code.

---

### Task 1: Scaffolding repo — cấu trúc thư mục, `.gitignore`, `.env.example`

**Files:**
- Create: `.gitignore`
- Create: `.env.example`
- Create: `postgres/init/.gitkeep`
- Create: `airflow/dags/.gitkeep`
- Create: `dlt/.gitkeep`, `dbt/.gitkeep`, `scripts/.gitkeep`

**Interfaces:**
- Produces: cấu trúc thư mục cốt lõi mà mọi task sau rót vào; `.env` CHƯA tạo (bước cuối `TASK 6`), `docker-compose.yml` đọc biến từ `.env` qua thay thế `${VAR}` của Compose.

- [ ] **Step 1: Tạo cây thư mục** (khớp mục 5 tài liệu)

```powershell
# chạy tại repo root architype
New-Item -ItemType Directory -Force -Path airflow\dags,dlt\pipelines,dbt\models\staging,dbt\models\intermediate,dbt\models\dimensions,dbt\models\facts,dbt\models\marts,dbt\tests,dbt\macros,postgres\init,scripts,config | Out-Null
```

- [ ] **Step 2: Tạo `.gitignore`**

```text
# env
.env
.dlt/
*.local

# python
__pycache__/
*.pyc
.venv/
venv/

# dbt
dbt/profiles.yml
dbt/logs/
dbt/target/
dbt/.user.yml

# airflow
airflow/logs/
airflow/logs/*
config/airflow.cfg
outputs/
inputs/

# docker
*.log
```

- [ ] **Step 3: Tạo `.env.example`** (giá trị mẫu, passwords phải random hóa khi deploy — xem Task 6)

```bash
# ===== Postgres (dwh + airflow metadata) =====
POSTGRES_PASSWORD=CHANGE_ME_admin             # superuser "postgres"
AIRFLOW_DB_PASSWORD=CHANGE_ME_airflow_user
DLT_DB_PASSWORD=CHANGE_ME_dlt_user
DBT_DB_PASSWORD=CHANGE_ME_dbt_user
BI_DB_PASSWORD=CHANGE_ME_bi_user

# ===== Redis =====
REDIS_PASSWORD=CHANGE_ME_redis

# ===== Airflow =====
AIRFLOW_FERNET_KEY=CHANGE_ME_fernet           # openssl rand -base64 32
AIRFLOW_SECRET_KEY=CHANGE_ME_secret           # openssl rand -base64 32
AIRFLOW_ADMIN_USER=admin
AIRFLOW_ADMIN_PASSWORD=CHANGE_ME_admin
AIRFLOW__CORE__EXECUTOR=CeleryExecutor

# ===== Dev-only: bind postgres 127.0.0.1 (bỏ dòng này khi lên prod) =====
POSTGRES_DEV_PORT=15432
```

- [ ] **Step 4: Verify scaffold + commit**

```bash
git add -A
git status   # POSTGRES_PASSWORD type='' — well, chỉ .env.example, .gitignore, .gitkeep
git commit -m "chore: repo scaffold (gitignore, env example, dirs)"
```

Các thư mục rỗng được track nhờ `.gitkeep`.

---

### Task 2: PostgreSQL init — roles, databases, schemas, grants

**Files:**
- Create: `postgres/init/001_roles.sh`
- Create: `postgres/init/002_schemas.sql`
- Test: `scripts/verify_pg_init.sh`

**Interfaces:**
- Consumes: biến env từ `.env` (`POSTGRES_USER`=`postgres`, `POSTGRES_PASSWORD`, `AIRFLOW_DB_PASSWORD`, `DLT_DB_PASSWORD`, `DBT_DB_PASSWORD`, `BI_DB_PASSWORD`).
- Produces: database `dwh` + `airflow`; schema `raw/staging/intermediate/dwh/mart`; role `airflow_user`, `dlt_user`, `dbt_user`, `bi_user` với grant đúng. Task 3 (compose) mount `postgres/init` vào `/docker-entrypoint-initdb.d/` nên scripts này chạy đúng 1 lần lúc postgres khởi tạo volume đầu tiên.

- [ ] **Step 1: Viết script verification (test trước)**

`scripts/verify_pg_init.sh` — chạy `psql` trong container sau khi postgres up. Dùng `DO $$ ... $$` để báo lỗi nếu thiếu, ra `exit 1`. Script này là "test" cho toàn Task 2+3.

```bash
#!/bin/bash
set -euo pipefail

# đọc biến từ .env (không export, chỉ cho psql -v)
set -a; [ -f .env ] && source .env; set +a

echo "== roles =="
docker compose exec -T postgres psql -U postgres -v ON_ERROR_STOP=1 -c "
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='airflow_user') THEN RAISE EXCEPTION 'missing airflow_user'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='dlt_user')     THEN RAISE EXCEPTION 'missing dlt_user'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='dbt_user')     THEN RAISE EXCEPTION 'missing dbt_user'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='bi_user')      THEN RAISE EXCEPTION 'missing bi_user'; END IF;
END \$\$;"

echo "== databases =="
docker compose exec -T postgres psql -U postgres -v ON_ERROR_STOP=1 -c "
DO \$\$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM pg_database WHERE datname IN ('dwh','airflow');
  IF n <> 2 THEN RAISE EXCEPTION 'expected dwh + airflow, got %', n; END IF;
END \$\$;"

echo "== schemas =="
docker compose exec -T postgres psql -U postgres -d dwh -v ON_ERROR_STOP=1 -c "
DO \$\$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM pg_namespace WHERE nspname IN ('raw','staging','intermediate','dwh','mart');
  IF n <> 5 THEN RAISE EXCEPTION 'expected 5 schemas, got %', n; END IF;
END \$\$;"

echo "== grants: dbt_user đọc raw, bi_user chỉ mart =="
docker compose exec -T postgres psql -U postgres -d dwh -v ON_ERROR_STOP=1 -c "
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants WHERE grantee='dbt_user' AND table_schema='raw') THEN RAISE EXCEPTION 'dbt_user lack SELECT on raw'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.role_table_grants WHERE grantee='bi_user' AND table_schema='staging') THEN RAISE EXCEPTION 'bi_user must not touch staging'; END IF;
END \$\$;"

echo "PASS: pg init ok"
```

- [ ] **Step 2: Viết `postgres/init/001_roles.sh`**

Dùng `.sh` (không `.sql`) vì entrypoint Postgres chỉ expand env trong shell script — `.sql` không thay thế biến `$...`:

```bash
#!/bin/bash
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    CREATE ROLE airflow_user LOGIN PASSWORD '${AIRFLOW_DB_PASSWORD}';
    CREATE ROLE dlt_user     LOGIN PASSWORD '${DLT_DB_PASSWORD}';
    CREATE ROLE dbt_user     LOGIN PASSWORD '${DBT_DB_PASSWORD}';
    CREATE ROLE bi_user      LOGIN PASSWORD '${BI_DB_PASSWORD}';

    CREATE DATABASE dwh;
    CREATE DATABASE airflow OWNER airflow_user;
EOSQL
```

- [ ] **Step 3: Viết `postgres/init/002_schemas.sql`**

Owner theo từng tầng để mặc định quyền đi đúng chủ:

```sql
\connect dwh

CREATE SCHEMA IF NOT EXISTS raw          AUTHORIZATION dlt_user;
CREATE SCHEMA IF NOT EXISTS staging      AUTHORIZATION dbt_user;
CREATE SCHEMA IF NOT EXISTS intermediate AUTHORIZATION dbt_user;
CREATE SCHEMA IF NOT EXISTS dwh          AUTHORIZATION dbt_user;
CREATE SCHEMA IF NOT EXISTS mart         AUTHORIZATION dbt_user;

-- dbt_user nhìn được raw để transform
GRANT USAGE ON SCHEMA raw TO dbt_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA raw GRANT SELECT ON TABLES TO dbt_user;

-- bi_user đọc mart (read-only serving cho Power BI)
GRANT USAGE ON SCHEMA mart TO bi_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA mart GRANT SELECT ON TABLES TO bi_user;
```

> Không cần grant CREATE cho bi_user; không grant nào khác cho airflow_user ngoài DB `airflow` đã đặt owner ở `001_roles.sh`.

- [ ] **Step 4: Verify syntax offline** (trước khi mount vào container)

```bash
bash -n postgres/init/001_roles.sh && echo "sh syntax OK"
```

- [ ] **Step 5: Commit**

```bash
git add postgres/init scripts/verify_pg_init.sh
git commit -m "feat(postgres): init roles, databases, schemas, grants"
```

Kết quả "chạy được" của task này sẽ được kiểm chứng đầy đủ ở Task 3 khi postgres thực sự khởi tạo — `verify_pg_init.sh` là test.

---

### Task 3: `docker-compose.yml` — toàn bộ stack, CeleryExecutor

**Files:**
- Create: `docker-compose.yml`
- Modify: none

**Interfaces:**
- Consumes: `postgres/init/*` (Task 2), biến `.env` (Task 1), image `apache/airflow:3.3.0` + `postgres:18` + `redis:7.4`.
- Produces: 8 service: `postgres`, `redis`, `airflow-api-server`, `airflow-scheduler`, `airflow-dag-processor`, `airflow-worker`, `airflow-triggerer` (disable bằng profile), `airflow-init`. Endpoint: api-server `http://localhost:8080`. Task sau (Plan C) nối `dlt`/`dbt` vào worker image; Plan A dùng base image.

- [ ] **Step 1: Viết `docker-compose.yml`**

Bám sát reference compose Airflow 3.3 (cấu trúc `x-airflow-common`, service `dag-processor` tách riêng), có hardening cơ bản.

```yaml
name: archetype-dp

x-airflow-common: &airflow-common
  image: apache/airflow:3.3.0
  environment: &airflow-common-env
    AIRFLOW__CORE__EXECUTOR: CeleryExecutor
    AIRFLOW__CORE__DAGS_ARE_PAUSED_AT_CREATION: 'true'
    AIRFLOW__CORE__LOAD_EXAMPLES: 'false'
    AIRFLOW__API__AUTH_BACKENDS: 'airflow.api.auth.backend.session'
    AIRFLOW__API__WORKERS: '1'
    AIRFLOW__DATABASE__SQL_ALCHEMY_CONN: postgresql+psycopg2://airflow_user:${AIRFLOW_DB_PASSWORD}@postgres/airflow
    AIRFLOW__CELERY__BROKER_URL: redis://:${REDIS_PASSWORD}@redis:6379/0
    AIRFLOW__CELERY__RESULT_BACKEND: redis://:${REDIS_PASSWORD}@redis:6379/1
    AIRFLOW__CORE__FERNET_KEY: ${AIRFLOW_FERNET_KEY}
    AIRFLOW__WEBSERVER__SECRET_KEY: ${AIRFLOW_SECRET_KEY}
  volumes:
    - ./airflow/dags:/opt/airflow/dags
    - ./airflow/logs:/opt/airflow/logs
    - ./config:/opt/airflow/config
  networks:
    - airflow-net
  restart: unless-stopped

services:
  postgres:
    image: postgres:18
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: postgres
      AIRFLOW_DB_PASSWORD: ${AIRFLOW_DB_PASSWORD}
      DLT_DB_PASSWORD: ${DLT_DB_PASSWORD}
      DBT_DB_PASSWORD: ${DBT_DB_PASSWORD}
      BI_DB_PASSWORD: ${BI_DB_PASSWORD}
    volumes:
      - pg_data:/var/lib/postgresql/data
      - ./postgres/init:/docker-entrypoint-initdb.d:ro
    ports:
      - "127.0.0.1:${POSTGRES_DEV_PORT:-15432}:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 10s
      timeout: 5s
      retries: 10
    networks:
      - airflow-net
    restart: unless-stopped

  redis:
    image: redis:7.4
    command: ["redis-server", "--requirepass", "${REDIS_PASSWORD}"]
    healthcheck:
      test: ["CMD-SHELL", "redis-cli -a $${REDIS_PASSWORD} ping | grep -q PONG"]
      interval: 10s
      timeout: 5s
      retries: 10
    networks:
      - airflow-net
    restart: unless-stopped

  airflow-init:
    <<: *airflow-common
    entrypoint: /bin/bash
    command:
      - -c
      - |
        airflow version
        airflow db migrate
        airflow users create --username ${AIRFLOW_ADMIN_USER} --firstname admin \
          --lastname admin --role Admin --email admin@example.com \
          --password ${AIRFLOW_ADMIN_PASSWORD} || true
    depends_on:
      postgres:
        condition: service_healthy
    volumes: []
    restart: "no"

  airflow-api-server:
    <<: *airflow-common
    command: airflow api-server
    ports:
      - "8080:8080"
    depends_on:
      airflow-init:
        condition: service_completed_successfully

  airflow-scheduler:
    <<: *airflow-common
    command: airflow scheduler
    depends_on:
      airflow-init:
        condition: service_completed_successfully

  airflow-dag-processor:
    <<: *airflow-common
    command: airflow dag-processor
    depends_on:
      airflow-init:
        condition: service_completed_successfully

  airflow-worker:
    <<: *airflow-common
    command: airflow celery worker
    healthcheck:
      test:
        - "CMD-SHELL"
        - "airflow celery inspect ping || airflow celery inspect ping -r 3"
      interval: 30s
      timeout: 10s
      retries: 12
    depends_on:
      airflow-init:
        condition: service_completed_successfully

  airflow-triggerer:
    <<: *airflow-common
    command: airflow triggerer
    profiles: ["triggerer"]
    depends_on:
      airflow-init:
        condition: service_completed_successfully

networks:
  airflow-net:
    driver: bridge

volumes:
  pg_data:
```

Ghi chú hardening trong compose:
- `ports` của postgres chỉ bind `127.0.0.1` (dev); **comment dòng `ports`** khi lên prod (mục 11).
- Redis không `ports` — chỉ trong `airflow-net`.
- Container chạy non-root: Airflow image mặc định user `airflow` (UID 50000); postgres image chạy user `postgres`. Không set root trong compose.
- Secrets lấy từ `.env`; file `.env` nằm trong `.gitignore`.

- [ ] **Step 2: Validate config**

```bash
docker compose config --quiet && echo "compose config OK"
```

Expected: không output lỗi; kèm thông báo thành công. Nếu thiếu biến env, Compose sẽ báo lỗi substitution.

- [ ] **Step 3: Tạo `.env` từ `.env.example` và đặt mật khẩu thật**

```bash
cp .env.example .env
# SỬA TAY: thay toàn bộ CHANGE_ME_* bằng giá trị ngẫu nhiên, vd:
#   openssl rand -base64 32     -> cho FERNET_KEY / SECRET_KEY
#   openssl rand -hex 16        -> cho các password
```

- [ ] **Step 4: Boot stack**

```bash
docker compose up -d --build
docker compose ps
```

Expected: `postgres`, `redis`, `airflow-init` (chạy xong tự exit 0), `airflow-api-server`, `airflow-scheduler`, `airflow-dag-processor`, `airflow-worker` đều `Up` / `healthy` trong vòng ~1–2 phút (airflow-init hoàn thành = `service_completed_successfully`).

- [ ] **Step 5: Chạy test init Postgres**

```bash
bash scripts/verify_pg_init.sh
```

Expected: `PASS: pg init ok`. Nếu volume `pg_data` đã tồn tại từ lần chạy cũ, init script KHÔNG chạy lại — `docker compose down -v` để làm lại.

- [ ] **Step 6: Verify Airflow control plane + Celery**

```bash
# 1) api-server sẵn sàng
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8080/health

# 2) DB metadata đã init
docker compose exec -T postgres psql -U postgres -d airflow -c "SELECT count(*) FROM dag;" 
#    expected 0 (LOAD_EXAMPLES=false)

# 3) Celery worker phản hồi
docker compose exec -T airflow-worker airflow celery inspect ping
#    expected: Healthy. -> pong

# 4) scheduler ko lỗi executor
docker compose logs airflow-scheduler | grep -i "celery" | tail -5   # không có traceback
```

- [ ] **Step 7: Commit**

```bash
git add docker-compose.yml .env.example scripts/verify_pg_init.sh
git commit -m "feat(infra): docker compose stack with CeleryExecutor (postgres 18, redis, airflow 3.3)"
```

---

### Task 4: Backup Postgres + test restore

**Files:**
- Create: `scripts/backup_pg.sh`
- Create: `scripts/restore_pg_test.sh`
- Create: `scripts/backup.cron`

**Interfaces:**
- Consumes: service `postgres`, biến `.env` (`POSTGRES_USER`, `POSTGRES_PASSWORD`).
- Produces: dump file `backups/dwh_<date>.sql.gz` (cả 2 DB `dwh` + `airflow`), quy trình test restore để go-live.

- [ ] **Step 1: Viết `scripts/backup_pg.sh`**

```bash
#!/bin/bash
set -euo pipefail
set -a; [ -f .env ] && source .env; set +a

TS=$(date +%Y%m%d_%H%M%S)
BACKUP_DIR="${BACKUP_DIR:-backups}"
mkdir -p "$BACKUP_DIR"

docker compose exec -T postgres pg_dump -U postgres -Fc -d dwh     > "$BACKUP_DIR/dwh_$TS.dump"
docker compose exec -T postgres pg_dump -U postgres -Fc -d airflow > "$BACKUP_DIR/airflow_$TS.dump"

# giữ 7 bản gần nhất
ls -1t "$BACKUP_DIR"/dwh_*.dump | tail -n +8 | xargs -r rm -f
echo "backup ok: $BACKUP_DIR"
```

> Note: `pg_dump` chạy bên trong container postgres; việc lưu file ra host qua redirect hợp lệ vì output binary. Dòng `./backups` thêm vào `.gitignore`.

- [ ] **Step 2: Viết `scripts/restore_pg_test.sh`** (restore vào DB tạm, verify rồi drop — không ghi đè prod)

```bash
#!/bin/bash
set -euo pipefail
DUMP="${1:?usage: restore_pg_test.sh <dwh dump file>}"

test -f "$DUMP"

# DB tạm
docker compose exec -T postgres psql -U postgres -c "DROP DATABASE IF EXISTS dwh_restore_test;"
docker compose exec -T postgres psql -U postgres -c "CREATE DATABASE dwh_restore_test;"

# restore (subshell chuyển hướng để tránh compose exec treo trên stdin)
docker compose exec -T postgres pg_restore -U postgres -d dwh_restore_test -j 4 < "$DUMP"

# verify có dữ liệu
N=$(docker compose exec -T postgres psql -U postgres -d dwh_restore_test -tAc "SELECT count(*) FROM pg_tables WHERE schemaname='raw';")
echo "restore ok, raw tables in test db: $N"
docker compose exec -T postgres psql -U postgres -c "DROP DATABASE dwh_restore_test;"
```

- [ ] **Step 3: Viết `scripts/backup.cron`** (cài bằng `crontab scripts/backup.cron` trên VM prod)

```cron
15 2 * * * cd /opt/archetype && bash scripts/backup_pg.sh >> /var/log/backup_pg.log 2>&1
```

- [ ] **Step 4: Test end-to-end**

```bash
bash scripts/backup_pg.sh
ls -la backups/                                   # có 2 file *.dump
bash scripts/restore_pg_test.sh backups/dwh_*.dump
```

Expected: `backup ok`, restore in ra `restore ok, raw tables in test db: 0` (chưa có table nào — hợp lệ ở Plan A), sau đó drop DB tạm.

- [ ] **Step 5: Commit**

```bash
git add scripts/backup_pg.sh scripts/restore_pg_test.sh scripts/backup.cron .gitignore
git commit -m "feat(backup): pg_dump backup + restore test (mục 11)"
```

---

### Task 5: Hardening checklist + document

**Files:**
- Create: `SECURITY.md`
- Modify: `README.md` (thêm mục Dev/Deploy mô tả ngắn)
- Modify: `docker-compose.yml` (nếu cần bổ sung)

**Interfaces:**
- Consumes: kết quả toàn Task 1–4.
- Produces: checklist ISO-27001-style còn nợ (secrets backend, TLS, audit...) để plan C + giai đoạn go-live xử lý; README hướng dẫn start/stop.

- [ ] **Step 1: Viết `SECURITY.md`**

```markdown
# Security checklist (Phase 1)

Đã làm (Plan A):
- [x] Secrets ngoài repo: `.env` gitignored, `.env.example` là mẫu
- [x] Image pin version: postgres:18, redis:7.4, apache/airflow:3.3.0
- [x] Postgres bind 127.0.0.1 (dev); không publish port trong prod
- [x] Redis không publish port
- [x] Container non-root (airflow=UID 50000, postgres user, redis user)
- [x] Roles least-privilege: airflow_user/dlt_user/dbt_user/bi_user
- [x] Backup pg_dump + test restore hàng ngày

Còn nợ trước go-live (mục 6, 11 của tài liệu kiến trúc):
- [ ] TLS cho Airflow API server + Power BI gateway
- [ ] Secrets qua Airflow Secrets Backend (thay env plaintext)
- [ ] RBAC chi tiết Airflow, audit logging (FAB)
- [ ] Dependency scan (trivy) trong CI + image pin theo digest
- [ ] OS patching định kỳ VM + test restore backup tự động
- [ ] Airflow UI đổi user controller, disable default admin account
```

- [ ] **Step 2: Cập nhật `README.md`**

```markdown
# archetype data-platform

Data Warehouse Phase 1 — Airflow 3.3 (Celery) + dlt + dbt + PostgreSQL 18.

## Quickstart
1. `cp .env.example .env` và điền secret (xem SECURITY.md)
2. `docker compose up -d`
3. Airflow UI: http://localhost:8080

## Layout
- `postgres/init/` — bootstrap DB/schema/role (chạy 1 lần)
- `dlt/pipelines/` — ingestion (Plan B)
- `dbt/` — transform (Plan B)
- `airflow/dags/` — orchestration (Plan C)
- `scripts/` — verify, backup, restore
```

- [ ] **Step 3: Verify đầy đủ lần cuối**

```bash
docker compose ps                      # mọi service Up/healthy, init Completed
bash scripts/verify_pg_init.sh         # PASS
curl -sf http://localhost:8080/health  # {"status":"healthy"}
```

- [ ] **Step 4: Commit**

```bash
git add SECURITY.md README.md
git commit -m "docs: security checklist + quickstart (mục 6, 11)"
```

---

### Task 6: Cấu hình production-flag + chốt

**Files:**
- Modify: `docker-compose.yml` (annotation prod — không thay đổi logic)
- Modify: `.env.example` (thêm dòng comment prod)

**Interfaces:**
- Consumes: mọi output ở trên.
- Produces: trạng thái repo sẵn sàng làm nền cho Plan B (ELT) và Plan C (DAG/worker image/CI).

- [ ] **Step 1: Comment rõ phần chỉ dành cho prod** trong `docker-compose.yml`

```yaml
  postgres:
    # PROD: bỏ block `ports:` (chặn truy cập ngoài VM, mục 11)
    # ports:
    #   - "127.0.0.1:${POSTGRES_DEV_PORT:-15432}:5432"
```

- [ ] **Step 2: Verify lại boot + document môi trường**

```bash
docker compose config --quiet && echo OK
docker compose ps
```

- [ ] **Step 3: Chốt commit cuối Plan A**

```bash
git add docker-compose.yml .env.example
git commit -m "chore: production deployment notes (ports, hardening)"
```

---

## Self-Review (writing-plans skill)

**1. Spec coverage:**
- Mục 2 (CeleryExecutor, 1 worker): đúng trong Task 3 — executor env, service `airflow-worker`, worker chạy `airflow celery worker`. TASK 3 Step 6 xác nhận `celery inspect ping`.
- Mục 3 (compose services, 8 service, triggerer optional): đủ trong Task 3; triggerer bật qua profile.
- Mục 9 (4 roles theo layer): Task 2 + verify Task 3 Step 5. ✓
- Mục 10 (DAG daily) — thuộc Plan C, không nằm Plan A. ✓ (đã đánh dấu interfaces cho Plan C)
- Mục 11 (security): Task 5 + các hardening inline. Secrets Backend/TLS/audit ở mục "Còn nợ". ✓
- 1 instance postgres, 2 DB (`dwh` + `airflow`): Task 2. ✓

**2. Placeholder scan:** tất cả step có lệnh/code cụ thể; không có "add validation later". Password để `CHANGE_ME_*` có dẫn chiếu command sinh ngẫu nhiên.

**3. Type/name consistency:** tên role `airflow_user/dlt_user/dbt_user/bi_user`, schema `raw/staging/intermediate/dwh/mart`, service `airflow-api-server`... giữ nguyên xuyên suốt Plan A→C. File verify dùng đúng tên env đã định nghĩa.

---

## Execution Handoff

**Plan A saved.** Hai lựa chọn chạy:
**1. Subagent-Driven (recommended)** — dispatch subagent mới mỗi task, review giữa task.
**2. Inline Execution** — chạy trong session này bằng executing-plans, kiểm tra theo checkpoint.