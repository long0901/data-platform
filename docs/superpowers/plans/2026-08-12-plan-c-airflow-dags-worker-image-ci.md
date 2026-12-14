# Plan C — Airflow DAGs + Worker Image + CI/CD Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đưa ELT (từ Plan B) vào Airflow: DAG `daily_elt` chạy `dlt (Navision, MySQL) → dbt build → dbt test → refresh/notify`, chạy trên worker image bất biến (immutable) build qua CI, deploy/rollback chỉ đổi tag image — không rebuild Postgres/Redis, không đụng control plane khi thay code dlt/dbt.

**Architecture:** Hình ảnh 2 tầng build từ 1 Dockerfile: target `control` (base `apache/airflow:3.3.0` + DAGs baked) cho `api-server/scheduler/dag-processor`; target `worker` (extends control, thêm `/opt/dlt`, `/opt/dbt`, pip-install dlt/dbt) cho `airflow-worker`. New code dlt/dbt → rebuild **chỉ worker image** (`docker compose up -d airflow-worker`) → control plane không đổi (đúng mục 6). DAG code import dlt/dbt **trễ** (lazy import bên trong callable) để parse-time trên control plane không cần `/opt/dlt`. CI: pytest dlt + dbt compile/test + docker build + trivy + push tag `worker:YYYY.MM.DD`.

**Tech Stack:** Apache Airflow 3.3.0 (image + Python operators), Docker multi-stage, pytest (DagBag test), GitHub Actions (hoặc CI tương đương), trivy/mkpath security scan, dlt 1.29.1 + dbt 1.11.12 (đã pin từ Plan B).

---

## Global Constraints

- **Worker image nguồn:** `apache/airflow:3.3.0` (cùng base control plane). Không đổi base postgres/redis khi deploy code.
- **1 Dockerfile, 2 target** (`control`, `worker`). Worker extends control.
- **Tag image bất biến** (mục 6): `archetype/worker:<YYYY.MM.DD>` (vd `worker:2026.08.12`). Deploy = đổi tag; rollback = trả tag cũ.
- **DAG ids:** `daily_elt`, schedule `@daily`, `catchup=False`, `start_date` cố định 2026-01-01.
- **DAG cấu trúc tối giản** (mục 10): 2 task dlt độc lập → 1 task `dbt build` → 1 task `dbt test` → 1 task `refresh_notify`. dbt quản lý graph nội bộ; KHÔNG tách từng model dbt thành task Airflow.
- **Parse-time KHÔNG import dlt/dbt** — callable import thư viện bên trong hàm (lazy), để scheduler/dag-processor parse DAG trên base image không có `/opt/dlt`.
- **Mode dev (mục 6):** mount `/opt/dlt`, `/opt/dbt`, `./airflow/dags` từ host để iterate nhanh. Mode prod: KHÔNG mount host code — dùng image-built + `docker-compose.prod.yml`.
- **Secrets prod:** từ `.env` (Phase 1); upgrade lên Airflow Secrets Backend ở mục "Còn nợ" của `SECURITY.md` (Plan A Task 5) trước go-live.
- Cài biến env cho DAG destination dùng chung giữa dev/prod qua `x-airflow-common` (compose) và `AIRFLOW_VAR_*`/`AIRFLOW_CONN_*` cho prod.

---

### Task 1: Worker + control image (Dockerfile đa target)

**Files:**
- Create: `Dockerfile`
- Create: `.dockerignore`
- Modify: `docker-compose.prod.yml` (mới), `docker-compose.yml` (worker dùng build image)

**Interfaces:**
- Consumes: code `dlt/`, `dbt/` (Plan B), DAGs (chưa có — copy thư mục, Task 2 thêm file).
- Produces: image `archetype/airflow:control-<tag>` và `archetype/airflow:worker-<tag>`; `worker` có `dlt`, `dbt-core`, `dbt-postgres` ở hệ path của user airflow. Task 2 (DAG) chạy trên 2 image này.

- [ ] **Step 1: Viết `Dockerfile`**

```dockerfile
# syntax=docker/dockerfile:1
FROM apache/airflow:3.3.0 AS control

USER root
RUN mkdir -p /opt/dlt /opt/dbt && chown airflow:airflow /opt/dlt /opt/dbt
USER airflow

COPY --chown=airflow:airflow airflow/dags/ /opt/airflow/dags/

FROM control AS worker

COPY --chown=airflow:airflow dlt/ /opt/dlt/
COPY --chown=airflow:airflow dbt/ /opt/dbt/

# Airflow image cài sẵn airflow trong venv (~/.local); dlt/dbt cài chung venv này
RUN python -m pip install --no-cache-dir \
        dlt[postgres]==1.29.1 \
        dbt-core==1.11.12 \
        dbt-postgres==1.11.0 \
 && dbt --version \
 && python -c "import dlt; print('dlt', dlt.__version__)"
```

- [ ] **Step 2: Viết `.dockerignore`** (tránh copy `.venv`, secrets, logs, `.git` vào image)

```
.git
**/.venv
**/__pycache__
dlt/.dlt/secrets.toml
dbt/profiles.yml
airflow/logs
*.log
docs
backups
```

- [ ] **Step 3: Sửa `docker-compose.yml` — worker dùng build image trong mọi môi trường** (control plane giữ base image + mount dags dev; prod override loại mount)

Trong `x-airflow-common` giữ nguyên (base image), thêm service worker riêng:

```yaml
  airflow-worker:
    build:
      context: .
      dockerfile: Dockerfile
      target: worker
    environment:
      <<: *airflow-common-env
      PYTHONPATH: /opt/dlt
    volumes:
      - ./dlt:/opt/dlt
      - ./dbt:/opt/dbt
      - ./airflow/dags:/opt/airflow/dags
    command: airflow celery worker
    healthcheck:
      test: ["CMD-SHELL", "airflow celery inspect ping || airflow celery inspect ping -r 3"]
      interval: 30s
      timeout: 10s
      retries: 12
    depends_on:
      airflow-init:
        condition: service_completed_successfully
    networks: [airflow-net]
    restart: unless-stopped
```

> Note: vì `airflow-worker` không còn dùng `<<: *airflow-common` nguyên bản, phải lặp lại `image`/`networks` — hoặc tách `x-airflow-worker-escalante` anchor. Quyết định: giữ nguyên literal để rõ ràng.

- [ ] **Step 4: Viết `docker-compose.prod.yml`** (override cho prod — prov treatment lúc go-live)

```yaml
services:
  airflow-worker:
    image: registry.example.com/archetype/airflow:worker-${WORKER_TAG:-dev}
    build: !reset
    volumes: []            # prod: không mount code host (mục 6)
    environment:
      <<: [x-airflow-common]   # giữ env; secrets qua env injection CI

  airflow-api-server:
    image: registry.example.com/archetype/airflow:control-${WORKER_TAG:-dev}
    volumes: []
  airflow-scheduler:
    image: registry.example.com/archetype/airflow:control-${WORKER_TAG:-dev}
    volumes: []
  airflow-dag-processor:
    image: registry.example.com/archetype/airflow:control-${WORKER_TAG:-dev}
    volumes: []
  postgres:
    ports: []             # chặn truy cập ngoài VM (mục 11)
```

- [ ] **Step 5: Build + verify**

```bash
docker compose build airflow-worker
docker compose up -d airflow-worker
docker compose exec -T airflow-worker airflow celery inspect ping   # pong
docker compose exec -T airflow-worker python -c "import dlt, dbt; print('ok')"
```

- [ ] **Step 6: Commit**

```bash
git add Dockerfile .dockerignore docker-compose.yml docker-compose.prod.yml
git commit -m "feat(ci): multi-stage worker/control images (immutable)"
```

---

### Task 2: DAG `daily_elt` + test cấu trúc

**Files:**
- Create: `airflow/dags/daily_elt.py`
- Create: `dlt/run_everything.py` (điểm gọi dlt từ DAG)
- Test: `airflow/tests/test_daily_elt.py`

**Interfaces:**
- Consumes: `run_sources`/`pipeline_navision_orders`/`pipeline_mysql_app_events` (Plan B), worker image có `/opt/dlt` + `/opt/dbt` (Task 1).
- Produces: DAG `daily_elt` parse sạch (no import_errors), task-set + dependency đúng sơ đồ mục 10. Task 3 (deploy/smoke) chạy DAG này.

- [ ] **Step 1: Viết `dlt/run_everything.py`** — hàm chạy từng nguồn riêng để 1 task DAG ↔ 1 nguồn

```python
"""Các hàm dlt chạy được gọi từ Airflow (lazy import, worker runtime)."""
from __future__ import annotations

import dlt

from pipelines.navision import pipeline_navision_orders
from pipelines.mysql_app import pipeline_mysql_app_events


def _run(src) -> None:
    p = dlt.pipeline(
        pipeline_name="archetype_phase1",
        destination="postgres",
        dataset_name="raw",
    )
    p.run(src)


def run_navision() -> None:
    _run(pipeline_navision_orders())


def run_mysql() -> None:
    _run(pipeline_mysql_app_events())
```

- [ ] **Step 2: Viết `airflow/dags/daily_elt.py`**

```python
"""DAG daily ELT — sơ đồ mục 10: dlt (Navision|MySQL) -> dbt build -> dbt test -> notify."""
from __future__ import annotations

from datetime import datetime, timedelta

from airflow import DAG
from airflow.operators.bash import BashOperator
from airflow.operators.python import PythonOperator

default_args = {
    "retries": 3,
    "retry_delay": timedelta(minutes=5),
    "owner": "data",
}

DAG_ID = "daily_elt"


def _dlt_task_name(source: str) -> str:
    return f"dlt_{source}"


def make_dlt_callable(source: str):
    """Lazy import — control plane parse DAG không cần /opt/dlt."""
    def callable_func() -> None:
        import sys
        if "/opt/dlt" not in sys.path:
            sys.path.insert(0, "/opt/dlt")
        from run_everything import run_navision, run_mysql
        fn = {"navision": run_navision, "mysql": run_mysql}[source]
        fn()
    return callable_func


with DAG(
    dag_id=DAG_ID,
    schedule="@daily",
    start_date=datetime(2026, 1, 1),
    catchup=False,
    default_args=default_args,
    tags=["phase1", "elt"],
) as dag:
    dlt_navision = PythonOperator(
        task_id=_dlt_task_name("navision"),
        python_callable=make_dlt_callable("navision"),
    )
    dlt_mysql = PythonOperator(
        task_id=_dlt_task_name("mysql"),
        python_callable=make_dlt_callable("mysql"),
    )
    dbt_build = BashOperator(
        task_id="dbt_build",
        bash_command="cd /opt/dbt && dbt build",
    )
    dbt_test = BashOperator(
        task_id="dbt_test",
        bash_command="cd /opt/dbt && dbt test",
    )
    refresh_notify = BashOperator(
        task_id="refresh_notify",
        bash_command="echo 'refresh/serving done (placeholder: Slack/PowerBI refresh API)'",
    )

    [dlt_navision, dlt_mysql] >> dbt_build >> dbt_test >> refresh_notify
```

- [ ] **Step 3: Viết test cấu trúc DAG**

`airflow/tests/test_daily_elt.py`:

```python
from airflow.models import DagBag

DAG_FOLDER = "airflow/dags"


def _dag():
    dagbag = DagBag(dag_folder=DAG_FOLDER, include_examples=False)
    assert not dagbag.import_errors, f"import errors: {dagbag.import_errors}"
    dag = dagbag.get_dag("daily_elt")
    assert dag is not None
    return dag


def test_dag_parses_without_errors():
    _dag()


def test_expected_task_ids():
    dag = _dag()
    ids = {t.task_id for t in dag.tasks}
    assert {"dlt_navision", "dlt_mysql", "dbt_build", "dbt_test", "refresh_notify"} <= ids


def test_dependency_chain():
    dag = _dag()
    dbt_build = dag.get_task("dbt_build")
    assert set(dbt_build.upstream_task_ids) == {"dlt_navision", "dlt_mysql"}
    assert set(dbt_build.downstream_task_ids) == {"dbt_test"}


def test_schedule_daily():
    dag = _dag()
    assert dag.schedule_interval == "@daily" or str(dag.schedule_interval) in ("0 0 * * *", "@daily")
```

- [ ] **Step 4: Chạy test (cần airflow trong venv — hoặc trong image control)**

Cách A — dùng image (khuyên dùng, không làm bẩn venv):

```bash
docker run --rm -v "$(pwd)/airflow/tests:/opt/airflow/tests" \
  -v "$(pwd)/airflow/dags:/opt/airflow/dags" \
  archetype/airflow:control-dev \
  python -m pytest /opt/airflow/tests -v
```

Cách B — venv local (chỉ khi muốn chạy khỏi docker):

```bash
python3 -m venv airflow/.venv
source airflow/.venv/bin/activate
pip install apache-airflow==3.3.0 pytest
python -m pytest airflow/tests -v
```

Expected mọi TH: 4 passed.

- [ ] **Step 5: Kiểm tra parse bằng chính scheduler container**

```bash
docker compose exec -T airflow-dag-processor airflow dags list | grep daily_elt
```

- [ ] **Step 6: Commit**

```bash
git add airflow/ .dockerignore
git commit -m "feat(airflow): daily_elt DAG + structure tests"
```

---

### Task 3: Chạy thử DAG trên stack (smoke)

**Files:**
- Modify: `dlt/.dlt/secrets.toml` (đảm bảo host/port trỏ container `postgres` khi chạy trong worker)

**Interfaces:**
- Consumes: stack Plan A + Plan B venv + worker image (Task 1) + DAG (Task 2).
- Produces: DAG chạy lên `success` trên scheduler thật, data đổ vào `raw`, `mart` cập nhật.

- [ ] **Step 1: Chỉnh secrets cho môi trường worker** (trong container `postgres` hostname = `postgres`, port 5432 — không phải 15432):

```toml
[destination.postgres.credentials]
drivername = "postgresql+psycopg2"
host = "postgres"
port = 5432
database = "dwh"
username = "dlt_user"
password = "CHANGE_ME"
```

> `PYTHONPATH=/opt/dlt` (Task 1) giúp import; dlt đọc `dlt/.dlt/secrets.toml` với cwd `/opt/dlt`.

- [ ] **Step 2: Restart stack để cập nhật**

```bash
docker compose up -d --build
sleep 60 && docker compose ps   # worker healthy, init completed
```

- [ ] **Step 3: Trigger DAG thủ công**

```bash
docker compose exec -T airflow-scheduler airflow dags trigger daily_elt
```

- [ ] **Step 4: Chờ + verify**

```bash
for i in $(seq 1 8); do
  st=$(docker compose exec -T airflow-scheduler airflow dags list-runs -d daily_elt --state success | wc -l)
  echo "runs_success_lines=$st"; [ "$st" -gt 1 ] && break
  sleep 15
done
docker compose logs airflow-worker | tail -40     # dlt + dbt log không exception
docker compose exec -T postgres psql -U postgres -d dwh -tAc \
  "SELECT count(*) FROM mart.mart_order_totals;"  # >= 1
```

- [ ] **Step 5: (Tùy chọn) mô phỏng fail 1 task** — chứng minh Celery cách ly: pause `dbt_build` (schedule none) rồi để dlt chạy; kiểm tra scheduler vẫn alive:

```bash
docker compose exec -T airflow-scheduler airflow tasks pause dbt_build
docker compose exec -T airflow-scheduler airflow dags trigger daily_elt
docker compose logs airflow-scheduler | tail -5   # không traceback, không sập scheduler
```

- [ ] **Step 6: Commit** (nếu có chỉnh secrets — file gitignored, thường không commit)

```bash
git add .; git commit -m "chore: verified daily_elt on running stack (smoke)"
```

---

### Task 4: CI/CD — GitHub Actions

**Files:**
- Create: `.github/workflows/ci.yml`
- Create: `scripts/deploy.sh`
- Create: `scripts/rollback.sh`

**Interfaces:**
- Consumes: repo code (dlt/dbt/dags Dockerfile), registry (registry.example.com/archetype/airflow).
- Produces: pipeline CI chạy trên mỗi push/PR: unit-test → compile → integration (postgres service) → build image → trivy → push tag `worker:YYYY.MM.DD`.

- [ ] **Step 1: Viết `.github/workflows/ci.yml`**

```yaml
name: ci
on:
  push:
    branches: [main]
  pull_request:

jobs:
  dlt-test:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: '3.12' }
      - run: python -m pip install -r dlt/requirements.txt
      - run: cd dlt && python -m pytest tests/test_loaders.py tests/test_pipelines_meta.py -v

  dbt-parse:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: '3.12' }
      - run: python -m pip install dbt-core==1.11.12 dbt-postgres==1.11.0
      - run: cd dbt && dbt parse      # cú pháp/lint không cần DB

  integration:
    runs-on: ubuntu-24.04
    services:
      postgres:
        image: postgres:18
        env:
          POSTGRES_USER: postgres
          POSTGRES_PASSWORD: test
          AIRFLOW_DB_PASSWORD: test
          DLT_DB_PASSWORD: test
          DBT_DB_PASSWORD: test
          BI_DB_PASSWORD: test
        ports: ['5432:5432']
        options: >-
          --health-cmd "pg_isready -U postgres"
          --health-interval 10s
          --health-timeout 5s
          --health-retries 6
          -v "${{ github.workspace }}/postgres/init:/docker-entrypoint-initdb.d:ro"
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: '3.12' }
      - run: python -m pip install -r dlt/requirements.txt
      - run: cd dlt && mkdir -p .dlt && cp .dlt/secrets.toml.example .dlt/secrets.toml
        env:
          DLT_DST_HOST: localhost
          DLT_DST_PORT: "5432"
          DLT_DST_DB: dwh
          DLT_DST_USER: dlt_user
          DLT_DST_PASSWORD: test
      - run: cd dlt && PYTHONPATH=. python -m pipelines.run
        env:
          DLT__DESTINATION__POSTGRES__CREDENTIALS__HOST: localhost
          DLT__DESTINATION__POSTGRES__CREDENTIALS__PORT: "5432"
          DLT__DESTINATION__POSTGRES__CREDENTIALS__DATABASE: dwh
          DLT__DESTINATION__POSTGRES__CREDENTIALS__USERNAME: dlt_user
          DLT__DESTINATION__POSTGRES__CREDENTIALS__PASSWORD: test
      - run: python -m pip install dbt-core==1.11.12 dbt-postgres==1.11.0 && cd dbt && dbt run && dbt test
        env:
          DBT__PROFILE__ARCHETYPE__OUTPUTS__DEV__HOST: localhost
          DBT__PROFILE__ARCHETYPE__OUTPUTS__DEV__PORT: "5432"
          DBT__PROFILE__ARCHETYPE__OUTPUTS__DEV__DBNAME: dwh
          DBT__PROFILE__ARCHETYPE__OUTPUTS__DEV__SCHEMA: raw
          DBT__PROFILE__ARCHETYPE__OUTPUTS__DEV__USER: dbt_user
          DBT__PROFILE__ARCHETYPE__OUTPUTS__DEV__PASSWORD: test

  build-worker:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v4
      - name: Build worker image
        run: docker build -f Dockerfile --target worker -t registry.example.com/archetype/airflow:worker-${{ github.sha }} .
      - name: Trivy scan
        uses: aquasecurity/trivy-action@master
        with: { image-ref: 'registry.example.com/archetype/airflow:worker-${{ github.sha }}', exit-code: '1', severity: 'CRITICAL' }
      - name: Push
        if: github.ref == 'refs/heads/main'
        run: |
          docker tag registry.example.com/archetype/airflow:worker-${{ github.sha }} registry.example.com/archetype/airflow:worker-$(date +%Y.%m.%d)
          docker push registry.example.com/archetype/airflow:worker-$(date +%Y.%m.%d)
```

> Note CI: secrets qua env `DLT__...`/`DBT__...` — dbt/dlt đọc env trực tiếp, không cần file secrets. Integration test dùng service container Postgres 18 + `postgres/init` (đúng scripts Plan A Task 2) → tái sử dụng verify.

- [ ] **Step 2: Viết `scripts/deploy.sh`**

```bash
#!/bin/bash
set -euo pipefail
# Dùng cho prod VM: chỉ redeploy worker image (mục 6 - không đụng control plane / pg / redis)
TAG="${1:?usage: deploy.sh <image tag, vd 2026.08.12>}"
export WORKER_TAG="$TAG"

docker pull registry.example.com/archetype/airflow:worker-$TAG
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d airflow-worker
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps airflow-worker
echo "deployed worker:$TAG (control plane/postgres/redis untouched)"
```

- [ ] **Step 3: Viết `scripts/rollback.sh`**

```bash
#!/bin/bash
set -euo pipefail
TAG="${1:?usage: rollback.sh <previous image tag>}"
export WORKER_TAG="$TAG"
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d airflow-worker
echo "rolled back worker to :$TAG"
```

- [ ] **Step 4: Chạy local verify scripts**

```bash
bash -n scripts/deploy.sh && bash -n scripts/rollback.sh && echo "shell syntax ok"
```

- [ ] **Step 5: Commit**

```bash
git add .github scripts/
git commit -m "feat(ci): GitHub Actions (unit+integration+build+trivy) + deploy/rollback scripts"
```

---

### Task 5: Chốt Plan C — checklist prod + document

**Files:**
- Create: `docs/superpowers/plans/README-deploy.md` (hoặc gộp vào README)
- Modify: `SECURITY.md`, `README.md`

**Interfaces:**
- Consumes: toàn bộ Plan A–C.
- Produces: hướng dẫn deploy/rollback rõ ràng cho đội KH tiếp quản (mục 1 handbook), checklist "còn nợ" trước go-live.

- [ ] **Step 1: Viết `docs/superpowers/plans/README-deploy.md`**

```markdown
# Deploy & Rollback (Phase 1)

## Dev
1. `cp .env.example .env`; điền secret
2. `docker compose up -d --build`  (worker build local image, mount /opt/dlt /opt/dbt /opt/airflow/dags)
3. Trigger: `docker compose exec airflow-scheduler airflow dags trigger daily_elt`

## Prod (immutable image)
1. CI push tag `worker:YYYY.MM.DD` (CI: pytest dlt, dbt parse/run/test, trivy CRITICAL gate)
2. `bash scripts/deploy.sh 2026.08.12`   # chỉ worker
3. Rollback: `bash scripts/rollback.sh <tag cũ>`

Không chạm postgres/redis/control-plane khi thay code dlt/dbt.
```

- [ ] **Step 2: Cập nhật `SECURITY.md`** — chuyển mục còn nợ đã giải quyết (image pin → digest scan trong CI, dependency scan) sang "đã làm".

```markdown
Đã làm (bổ sung Plan C):
- [x] Dependency/vulnerability scan (trivy CRITICAL gate) trong CI
- [x] Image bất biến theo tag, rollback nhanh bằng đổi tag
- [x] Worker chạy non-root (image airflow default uid 50000)
```

- [ ] **Step 3: Chạy E2E cuối cùng + chốt commit**

```bash
bash scripts/e2e_elt.sh                      # Plan B Task 6 — vẫn green ngoài Airflow
docker compose ps                            # toàn stack healthy
git add -A && git commit -m "docs: deploy runbook + phase1 go-live checklist"
```

- [ ] **Step 4: Cập nhật Global phía trên** cho team: ghi lại quyết định "1 Dockerfile, 2 target" và giải thích vì sao deploy dlt/dbt chỉ đụng worker.

---

## Self-Review (writing-plans skill)

**1. Spec coverage:**
- Mục 1/10 (DAG `dlt→dbt build→dbt test→refresh/notify`, dbt không tách model): Task 2 + 3. ✓
- Mục 4 (dlt/dbt ở worker, không chạy scheduler; không container riêng): Task 1 worker image, worker task chạy `dlt`/`dbt`, lazy import bảo vệ parse-time. ✓
- Mục 6 (dev mount / prod immutable image, rollback = đổi tag, CI: compile/test/scan/build): Task 1, 3, 4. ✓
- Mục 7 (pin exact, mọi thay đổi dep qua CI validate): Task 4-5. ✓
- Mục 11 (dependency scanning, image pinning, non-root: phần giải quyết ở Plan C): Task 4-5. ✓
- Mở mục 13 (pgvector/text-to-SQL backfill/benchmark — luồng riêng, không trong DAG daily): nằm ngoài Phase 1, đã ghi nhận trong `SECURITY.md`/README, KHÔNG thêm vào daily DAG. ✓

**2. Placeholder scan:** các hàm/lệnh/code cụ thể ở mọi step; `refresh_notify` dùng echo placeholder có ghi chú rõ "thay Slack/PowerBI sau" — chấp nhận được vì là hành động phụ thuộc hệ thống ngoài (không phải nợ kỹ thuật trong scope). `registry.example.com` là URL placeholder cần thay bằng registry thật — ghi rõ trong task.

**3. Type/name consistency:** DAG `daily_elt`, task `dlt_navision|dlt_mysql|dbt_build|dbt_test|refresh_notify` khớp giữa DAG file, test, và sơ đồ mục 10. Hàm `run_navision/run_mysql` trong `run_everything.py` và lazy import trong DAG khớp. Tag image `worker:YYYY.MM.DD` + `WORKER_TAG` env nhất quán deploy.sh/rollback.sh/prod override. ✓

---

## Execution Handoff

**Plan C saved.** Hai lựa chọn chạy:
**1. Subagent-Driven (recommended)** — dispatch subagent mới mỗi task, review giữa task.
**2. Inline Execution** — chạy trong session này bằng executing-plans, kiểm tra theo checkpoint.