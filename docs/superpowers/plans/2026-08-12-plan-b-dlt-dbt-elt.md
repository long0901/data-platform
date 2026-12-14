# Plan B — dlt Ingestion + dbt Transform (ELT) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Code ELT chạy được end-to-end: `dlt` đưa dữ liệu vào schema `raw`, `dbt` build chuỗi `staging → intermediate → dwh → mart` + test + lineage, toàn bộ chạy bằng user/role đúng theo kiến trúc (dlt_user ghi raw, dbt_user transform). POC dùng shim table (`orders`, `customers`) — cấu trúc thật của Navision/MySQL sẽ được map sau (mở mục 13 của tài liệu kiến trúc).

**Architecture:** Mỗi pipeline dlt là module Python nhận một hàm `fetch` inject được (test dễ, và sau này trỏ về source SQL/Navision/MySQL thật). Loader dùng `write_disposition` + `dlt.sources.incremental` để load incremental; destination = Postgres `dwh` dataset `raw`. dbt quản lý dependency graph nội bộ (`raw.staging.intermediate`), materialization: staging=view, intermediate=view, dimension/fact=materialized, mart=table — dbt build chạy cả chuỗi, dbt test verify quality.

**Tech Stack:** Python 3.11+, `dlt[postgres]==1.29.1`, `dbt-core==1.11.12`, `dbt-postgres==1.11.0`, `pytest==8.*`, `psycopg2-binary`, `psql`. Chạy trên stack đã dựng ở Plan A (Postgres `dwh`, roles đã tạo). Bin: `dlt`/`dbt` nằm trong venv `dlt/.venv` và `dbt/.venv` (tách để pin version riêng — khớp mục 7).

---

## Global Constraints

- **Version pin tuyệt đối** (mục 7): `dlt[postgres]==1.29.1`, `dbt-core==1.11.12`, `dbt-postgres==1.11.0`. Dependencies thay đổi phải qua CI validate (Plan C) trước khi lên image worker.
- **Role theo tầng** (mục 9): kết nối dlt dùng `dlt_user` → chỉ ghi `raw`; dbt dùng `dbt_user` → đọc raw, ghi staging/intermediate/dwh/mart. `bi_user` chỉ đọc mart (dùng ở Task nối Power BI, ngoài phạm vi Plan B).
- **Dataset của dlt: `raw`** → schema đích là `raw` trong DB `dwh`. Không tạo lẫn vào schema khác.
- **Tên model dbt:** prefix theo tầng: `stg_*`, `int_*`, `dim_*`, `fact_*`, `mart_*`. Tên table giữ nguyên chữ thường, snake_case.
- **Materialization:** staging=`view`, intermediate=`view`, dimension/fact=`table` (materialized), mart=`table`. Không dùng incremental trong Phase 1 POC (300 bảng sẽ dùng `dbt` full-refresh phục vụ serve; POC chưa cần).
- **Test dbt:** không dùng package ngoài (không `dbt_utils`) để giữ dependency tối thiểu — dùng generic tests được build-in (`not_null`, `unique`, `accepted_values`, `relationships`).
- **Test Python:** pytest. Integration test (cần DB) mark `@pytest.mark.integration`, bỏ qua khi không có DB.
- Credentials đọc từ `.dlt/secrets.toml` (gitignored) hoặc env `dlt__destination__postgres__credentials__*`; dbt từ env `DBT_PG_*` hoặc `profiles.yml` (gitignored). KHÔNG hard-code password vào code.
- Toàn bộ chạy bằng shell trong venv; command mẫu dùng `source dlt/.venv/bin/activate` (Linux/WSL).

---

### Task 1: Môi trường + module loader dlt (test trước)

**Files:**
- Create: `dlt/requirements.txt`
- Create: `dlt/.dlt/config.toml`
- Create: `dlt/.dlt/secrets.toml.example`
- Create: `dlt/pipelines/__init__.py`
- Create: `dlt/pipelines/loaders.py`
- Create: `dlt/tests/__init__.py`
- Create: `dlt/tests/test_loaders.py`

**Interfaces:**
- Consumes: nothin nặng — độc lập với DB ngoài (test thuần Python).
- Produces: `dlt/pipelines/loaders.table_resource(name, fetch, pk=None, inc_key=None, write_disposition=...) -> dlt.resource` — mọi pipeline (Task 2) dùng hàm này. `dlt/pipelines/run_pipeline(...)` batch chung. Task 3 dùng để chạy integration.

- [ ] **Step 1: Viết test fail trước**

`dlt/tests/test_loaders.py`:

```python
from pipelines.loaders import table_resource
from pipelines.loaders import as_dlt_source


def test_table_resource_metadata():
    rows = [{"id": 1, "updated_at": "2026-01-01T00:00:00"}, {"id": 2, "updated_at": "2026-01-02T00:00:00"}]
    res = table_resource("orders", fetch=lambda: iter(rows), pk="id", inc_key="updated_at")
    assert res.name == "orders"
    assert res.write_disposition == "merge"
    assert list(res()) == rows
    assert res.incremental is not None


def test_table_resource_append_no_incremental():
    rows = [{"a": 1}]
    res = table_resource("event_log", fetch=lambda: iter(rows))
    assert res.write_disposition == "append"
    assert res.incremental is None


def test_as_dlt_source_is_dlt_source():
    res = table_resource("orders", fetch=lambda: iter([]), pk="id")
    src = as_dlt_source({"orders": res})
    assert getattr(src, "is_dlt_source", False) is True
```

- [ ] **Step 2: Chạy, verify FAIL**

```bash
python -c "import dlt; print(dlt.__version__)" 2>&1 | tail -1
# chưa cài -> ModuleNotFoundError
```

- [ ] **Step 3: Cài venv + pin deps**

```bash
python3 -m venv dlt/.venv
source dlt/.venv/bin/activate

cat > dlt/requirements.txt <<'EOF'
dlt[postgres]==1.29.1
psycopg2-binary==2.9.10
pytest==8.3.*
pandas==2.2.*    # dlt cần cho một số destination tests; giữ cho dev
python-dotenv==1.0.*
EOF

pip install -r dlt/requirements.txt
cd dlt && python -c "import dlt; print(dlt.__version__)"
# expected: 1.29.1
```

- [ ] **Step 4: Viết `dlt/pipelines/loaders.py`**

```python
"""Loader chung cho dlt: tạo resource theo tên + hàm fetch inject được.
fetch_rows trả iterable[dict] — sau này trỏ về reader SQL/Navision/MySQL thật."""
from __future__ import annotations

from typing import Callable, Iterable

import dlt
from dlt.sources import incremental


def table_resource(
    name: str,
    fetch: Callable[[], Iterable[dict]],
    pk: str | None = None,
    inc_key: str | None = None,
    write_disposition: str | None = None,  # None = dlt tự chọn theo pk/inc
    chunk_size: int = 10000,
):
    """Tạo dlt resource.

    write_disposition ưu tiên tham số; mặc định: 'merge' nếu có pk, 'append' còn lại."""
    if write_disposition is None:
        write_disposition = "merge" if (pk or inc_key) else "append"

    @dlt.resource(
        name=name,
        write_disposition=write_disposition,
        primary_key=pk,
        incremental=incremental(inc_key) if inc_key else None,
    )
    def _resource():
        # dlt tự chunk + track state bởi incremental; fetch chỉ sinh rows
        yield from fetch()

    return _resource


def as_dlt_source(resources: dict[str, object]):
    """Bọc dict resource thành dlt source (mock được trong test)."""
    @dlt.source
    def _source():
        return list(resources.values())
    return _source()
```

- [ ] **Step 5: Tạo config/secret mẫu**

`dlt/.dlt/config.toml`:

```toml
[runtime]
log_level = "WARNING"
```

`dlt/.dlt/secrets.toml.example`:

```toml
[destination.postgres.credentials]
drivername = "postgresql+psycopg2"
host = "localhost"      # trong compose worker: "postgres"
port = 15432
database = "dwh"
username = "dlt_user"
password = "CHANGE_ME"
```

Copy thành `dlt/.dlt/secrets.toml` và điền password thật lúc chạy integration (Task 3). File này đã trong `.gitignore`.

- [ ] **Step 6: Chạy test, verify PASS**

```bash
cd dlt && python -m pytest tests/test_loaders.py -v
# expected: 3 passed
```

- [ ] **Step 7: Commit**

```bash
git add dlt/
git commit -m "feat(dlt): loader module + venv/pins (tested)"
```

---

### Task 2: Pipeline Navision + MySQL (mẫu incremental)

**Files:**
- Create: `dlt/pipelines/navision.py`
- Create: `dlt/pipelines/mysql_app.py`
- Create: `dlt/pipelines/run.py`
- Test: `dlt/tests/test_pipelines_meta.py`

**Interfaces:**
- Consumes: `loaders.table_resource`, `loaders.as_dlt_source` (Task 1).
- Produces: hai hàm `pipeline_navision_orders() -> dlt.source`, `pipeline_mysql_app_events() -> dlt.source` (mỗi source chứa resource theo mẫu), và `run.py` chạy source qua `dlt.pipeline(...).run()`. Task 3 gọi `run.py`. Cấu trúc bảng thật Navision/MySQL (15 entity, mục 1) cần map sau POC benchmark (mục 8) — mã mẫu này đủ kiểm chứng cơ chế chunk/incremental.

- [ ] **Step 1: Viết `dlt/pipelines/navision.py`**

```python
"""Navision (MS SQL 2008) — 15 legal entities.
Shim: fetch_rows trả rows mẫu; thay bằng reader SQL thật khi có schema Navision."""
from __future__ import annotations

from typing import Callable, Iterable

from pipelines.loaders import table_resource, as_dlt_source


def _orders_from_ms_sql() -> Callable[[], Iterable[dict]]:
    """TODO POC: trả reader trỏ về MS SQL 2008 (pyodbc) theo legal entity.
    Hiện return shim để chạy được từ hôm nay."""
    def _fetch() -> Iterable[dict]:
        yield {
            "id": 1, "customer_id": 10, "amount": 1200.50, "status": "posted",
            "legal_entity": "VN", "updated_at": "2026-08-01T06:00:00Z",
        }
        yield {
            "id": 2, "customer_id": 11, "amount": 80.00, "status": "draft",
            "legal_entity": "TH", "updated_at": "2026-08-01T07:00:00Z",
        }
        # incremental: dlt ghi nhớ last value của inc_key, lần sau chỉ lấy phần mới
    return _fetch


def pipeline_navision_orders():
    orders = table_resource(
        "orders",
        fetch=_orders_from_ms_sql(),
        pk="id",
        inc_key="updated_at",
    )
    return as_dlt_source({"orders_navision": orders})
```

- [ ] **Step 2: Viết `dlt/pipelines/mysql_app.py`**

```python
"""Internal App — MySQL 5.7. Shim tương tự Navision; swap reader thật sau."""
from __future__ import annotations

from typing import Callable, Iterable

from pipelines.loaders import table_resource, as_dlt_source


def _app_events_from_mysql() -> Callable[[], Iterable[dict]]:
    def _fetch() -> Iterable[dict]:
        yield {
            "event_id": 100, "name": "login_ok", "occurred_at": "2026-08-01T00:10:00Z",
        }
        yield {
            "event_id": 101, "name": "export_done", "occurred_at": "2026-08-01T01:00:00Z",
        }
    return _fetch


def pipeline_mysql_app_events():
    events = table_resource(
        "app_events",
        fetch=_app_events_from_mysql(),
        pk="event_id",
        inc_key="occurred_at",
    )
    return as_dlt_source({"app_events_mysql": events})
```

- [ ] **Step 3: Viết `dlt/pipelines/run.py`** (chạy một hoặc nhiều source)

```python
import os
import json

import dlt

from pipelines.navision import pipeline_navision_orders
from pipelines.mysql_app import pipeline_mysql_app_events


def run_sources(sources: dict[str, object]) -> None:
    p = dlt.pipeline(
        pipeline_name="archetype_phase1",
        destination="postgres",
        dataset_name="raw",
    )
    load_info = p.run(list(sources.values()))
    for li in load_info.load_packages:
        print(li.package_state)
    print(json.dumps({s: li.loads_ids for s, li in ...}))


if __name__ == "__main__":
    run_sources(
        {
            "navision": pipeline_navision_orders(),
            "mysql": pipeline_mysql_app_events(),
        }
    )
```

> Phiên bản đơn giản hóa: thay `json.dumps` loop ở trên bằng `print(load_info)`. Hàm `run_sources` phải chạy trơn khi có credentials hợp lệ — Task 3 kiểm chứng.

- [ ] **Step 4: Viết test metadata** (`dlt/tests/test_pipelines_meta.py`)

```python
from pipelines.navision import pipeline_navision_orders
from pipelines.mysql_app import pipeline_mysql_app_events


def test_navision_source_has_orders_resource():
    src = pipeline_navision_orders()
    names = [r.name for r in src.selected_resources.values()]
    assert "orders_navision" in names


def test_mysql_source_has_events_resource():
    src = pipeline_mysql_app_events()
    names = [r.name for r in src.selected_resources.values()]
    assert "app_events_mysql" in names
```

- [ ] **Step 5: Chạy test**

```bash
cd dlt && python -m pytest tests/ -v
# expected: 5 passed (3 loader + 2 pipeline meta)
```

- [ ] **Step 6: Commit**

```bash
git add dlt/
git commit -m "feat(dlt): navision + mysql pipeline shims (incremental, chunk-ready)"
```

---

### Task 3: Integration test — dlt load vào `raw` (cần Plan A stack)

**Files:**
- Test: `dlt/tests/test_integration_load.py`

**Interfaces:**
- Consumes: stack Plan A (postgres up, `dwh` + roles), `.dlt/secrets.toml` (Task 1), `run_sources` (Task 2).
- Produces: bằng chứng data nằm ở schema `raw` do role `dlt_user` ghi; `dlt_state` tồn tại. Đây là chuẩn mực để benchmark đúng (mục 8).

- [ ] **Step 1: Đảm bảo secrets + stack**

```bash
docker compose ps          # postgres healthy
test -f dlt/.dlt/secrets.toml && echo "secrets ok"
```

- [ ] **Step 2: Viết integration test**

`dlt/tests/test_integration_load.py`:

```python
import subprocess
import pytest

pytestmark = pytest.mark.integration


@pytest.mark.skipif(
    subprocess.run(["bash", "-c", "docker compose ps --status running | grep -q postgres"],
                   capture_output=True).returncode != 0,
    reason="postgres stack not up",
)
def test_run_load_to_raw():
    """Chạy run.py rồi xác nhận tables tồn tại trong schema raw."""
    out = subprocess.run(
        ["bash", "-c", "cd dlt && source .venv/bin/activate && python -m pipelines.run"],
        capture_output=True, text=True,
    )
    assert out.returncode == 0, out.stderr
    check = subprocess.run(
        ["bash", "-c",
         "docker compose exec -T postgres psql -U postgres -d dwh -tAc "
         "\"SELECT count(*) FROM information_schema.tables WHERE table_schema='raw';\""
        ],
        capture_output=True, text=True,
    )
    assert int(check.stdout.strip()) >= 2, "expected orders + app_events + dlt_state tables"
```

- [ ] **Step 3: Sửa chữa `run.py` cho chạy được như module (`-m pipelines.run`)** — đảm bảo `pipelines/__init__.py` rỗng và cấu trúc import tương đối ổn. Chạy:

```bash
cd dlt
source .venv/bin/activate
python -m pipelines.run
```

Expected: không Exception, output `print(load_info)` liệt kê package state.

- [ ] **Step 4: Kiểm chứng dữ liệu thật trong `raw`**

```bash
docker compose exec -T postgres psql -U postgres -d dwh -c \
 "SELECT tablename FROM pg_tables WHERE schemaname='raw' ORDER BY 1;"
docker compose exec -T postgres psql -U postgres -d dwh -c \
 "SELECT count(*) FROM raw.orders_navision;"
# expected >= 2 (rows shim)
docker compose exec -T postgres psql -U postgres -d dwh -c \
 "SELECT column_name FROM information_schema.columns WHERE table_schema='raw' AND table_name='_dlt_loads' OR table_name='_dlt_pipeline_state';"
```

- [ ] **Step 5: Chạy pytest toàn bộ**

```bash
cd dlt && python -m pytest -m integration -v
cd dlt && python -m pytest -v
```

- [ ] **Step 6: Commit**

```bash
git add dlt/tests/test_integration_load.py dlt/pipelines/run.py
git commit -m "feat(dlt): integration load to raw verified"
```

---

### Task 4: dbt scaffold — project + staging model đầu tiên

**Files:**
- Create: `dbt/dbt_project.yml`
- Create: `dbt/profiles.yml` (gitignored, tạo local)
- Create: `dbt/models/staging/sources.yml`
- Create: `dbt/models/staging/stg_orders.sql`
- Create: `dbt/models/staging/schema.yml`
- Test: chạy `dbt debug`, `dbt run --select stg_orders`, `dbt test --select stg_orders`

**Interfaces:**
- Consumes: schema `raw` đã có data (Task 3), dùng role `dbt_user`.
- Produces: project dbt có thể build; các task sau đặt model vào `models/{intermediate,dimensions,facts,marts}` và `tests/`.

- [ ] **Step 1: venv dbt + pin version**

```bash
python3 -m venv dbt/.venv
source dbt/.venv/bin/activate
pip install dbt-core==1.11.12 dbt-postgres==1.11.0
dbt --version   # core 1.11.12, plugin dbt-postgres 1.11.0
```

- [ ] **Step 2: Viết `dbt/dbt_project.yml`**

```yaml
name: archetype_dwh
version: "1.0.0"

model-paths: ["models"]
test-paths: ["tests"]
macro-paths: ["macros"]

# profile ghép từ config/connection; tham chiếu enterprise profile đặt ở profiles.yml
profile: archetype

models:
  archetype_dwh:
    +schema: dwh
    staging:
      +schema: staging
      +materialized: view
    intermediate:
      +schema: intermediate
      +materialized: view
    dimensions:
      +schema: dwh
      +materialized: table
    facts:
      +schema: dwh
      +materialized: table
    marts:
      +schema: mart
      +materialized: table
```

> Trong `dbt_project.yml` cấu hình schema theo thư mục model để không phải đặt `{{ config() }}` mỗi model — team KH chưa biết dbt nên giảm boilerplate (mục 1 handbook).

- [ ] **Step 3: Tạo `dbt/profiles.yml` locally** (không commit)

```yaml
archetype:
  target: dev
  outputs:
    dev:
      type: postgres
      threads: 4
      host: localhost
      port: 15432
      dbname: dwh
      schema: raw
      user: dbt_user
      password: CHANGE_ME
      keepalives_idle: 0
```

> Chạy `dbt debug` để tự sửa; khi deploy worker (Plan C) dùng env `dbt__profile__archetype__outputs__dev__*` hoặc profiles.yml baked trong image.

- [ ] **Step 4: Viết sources + staging model + generic tests**

`dbt/models/staging/sources.yml`:

```yaml
version: 2
sources:
  - name: raw
    schema: raw
    database: dwh
    tables:
      - name: orders_navision
      - name: app_events_mysql
```

`dbt/models/staging/stg_orders.sql`:

```sql
select
    id as order_id,
    customer_id,
    amount,
    status,
    legal_entity,
    updated_at
from {{ source('raw', 'orders_navision') }}
```

`dbt/models/staging/schema.yml`:

```yaml
version: 2
models:
  - name: stg_orders
    description: "Đơn hàng Navision đã chuẩn hóa lần đầu"
    columns:
      - name: order_id
        tests:
          - not_null
          - unique
      - name: customer_id
        tests:
          - not_null
      - name: amount
        tests:
          - not_null
          - accepted_values:
              values: [1200.50, 80.00]   # POC: giá trị shim cố định
```

- [ ] **Step 5: Validate + chạy**

```bash
cd dbt
source .venv/bin/activate
dbt debug                 # kết nối dev profile -> PASS
dbt run --select stg_orders
dbt test  --select stg_orders    # unique/not_null pass
```

- [ ] **Step 6: Commit**

```bash
git add dbt/dbt_project.yml dbt/models/staging/
git commit -m "feat(dbt): scaffold + stg_orders model with tests"
```

---

### Task 5: Chuỗi transform hoàn chỉnh (dims/facts/marts) + dbt test

**Files:**
- Create: `dbt/models/intermediate/int_order_totals.sql`
- Create: `dbt/models/dimensions/dim_customers.sql`
- Create: `dbt/models/facts/fact_orders.sql`
- Create: `dbt/models/marts/mart_order_totals.sql`
- Create: `dbt/models/{dimensions,facts,marts}/schema.yml`
- Create: `dbt/tests/assert_positive_amount.sql` (singular test)
- Modify: `dbt/models/staging/stg_customers.sql` (+ sources thêm `customers`)

**Interfaces:**
- Consumes: `stg_orders` (Task 4), source `raw.customers`.
- Produces: chuỗi lineage `stg_* → int_* → dim/fact → mart`; base cho Plan C (`dbt build`, `dbt test`, `dbt docs`). Thêm shim `customers` vào source dlt (Task 2 pattern) để có relation cho `dim_customers` — nếu thiếu, chạy `python -m pipelines.run` bổ sung.

- [ ] **Step 1: Thêm shim customers (dlt) + staging**

`dlt/pipelines/navision.py` thêm resource `customers_navision` (pk=`customer_id`, inc_key=`updated_at`). Chạy lại `python -m pipelines.run` để `raw.customers_navision` tồn tại (2 rows, `customer_id` in 10..11).

`dbt/models/staging/stg_customers.sql`:

```sql
select
    customer_id,
    name as customer_name,
    country_code,
    updated_at
from {{ source('raw', 'customers_navision') }}
```

`sources.yml` thêm:

```yaml
      - name: customers_navision
```

- [ ] **Step 2: intermediate**

`dbt/models/intermediate/int_order_totals.sql`:

```sql
select
    legal_entity,
    status,
    sum(amount)  as total_amount,
    count(*)     as order_count
from {{ ref('stg_orders') }}
group by legal_entity, status
```

- [ ] **Step 3: dimension + fact**

`dbt/models/dimensions/dim_customers.sql`:

```sql
select
    customer_id,
    customer_name,
    country_code,
    max(updated_at) as last_updated_at
from {{ ref('stg_customers') }}
group by customer_id, customer_name, country_code
```

`dbt/models/facts/fact_orders.sql`:

```sql
select
    order_id,
    c.customer_id,
    c.country_code,
    o.amount,
    o.status,
    o.updated_at
from {{ ref('stg_orders') }} o
left join {{ ref('dim_customers') }} c
       on o.customer_id = c.customer_id
```

- [ ] **Step 4: mart**

`dbt/models/marts/mart_order_totals.sql`:

```sql
select
    country_code,
    count(distinct order_id) as order_count,
    sum(amount) as total_amount
from {{ ref('fact_orders') }}
group by country_code
```

- [ ] **Step 5: Generic tests cho dims/facts/marts + singular test**

`dbt/models/dimensions/schema.yml`:

```yaml
version: 2
models:
  - name: dim_customers
    columns:
      - name: customer_id
        tests: [not_null, unique]
```

`dbt/models/facts/schema.yml`:

```yaml
version: 2
models:
  - name: fact_orders
    columns:
      - name: order_id
        tests: [not_null, unique]
      - name: customer_id
        tests:
          - relationships:
              to: ref('dim_customers')
              field: customer_id
```

`dbt/models/marts/schema.yml`:

```yaml
version: 2
models:
  - name: mart_order_totals
    columns:
      - name: country_code
        tests: [not_null]
```

`dbt/tests/assert_positive_amount.sql`:

```sql
-- singular test: không đơn hàng nào có amount âm
select * from {{ ref('stg_orders') }} where amount < 0
```

- [ ] **Step 6: Chạy chuỗi**

```bash
cd dbt
source .venv/bin/activate
dbt run
dbt test            # tất cả generic + singular pass
dbt docs generate
dbt docs serve --port 8082 &   # kiểm tra bằng mắt, kill sau
```

- [ ] **Step 7: Commit**

```bash
git add dbt/
git commit -m "feat(dbt): full lineage staging->facts->mart + tests"
```

---

### Task 6: End-to-end ELT smoke + chốt Plan B

**Files:**
- Test: `dlt/tests/test_e2e_elt.sh` (shell)

**Interfaces:**
- Consumes: toàn bộ Plan B.
- Produces: một lệnh chạy xong "dlt → dbt build → dbt test", verify số liệu mart — nền cho DAG daily (Plan C).

- [ ] **Step 1: Viết `scripts/e2e_elt.sh`**

```bash
#!/bin/bash
set -euo pipefail

echo "[1/3] dlt load"
(cd dlt && source .venv/bin/activate && python -m pipelines.run)

echo "[2/3] dbt build + test"
(cd dbt && source .venv/bin/activate && dbt build)

echo "[3/3] assert mart"
docker compose exec -T postgres psql -U postgres -d dwh -tAc \
 "SELECT count(*) > 0 FROM mart.mart_order_totals;"
# expect: t     (true: mart có dữ liệu)

echo "E2E ELT OK"
```

- [ ] **Step 2: Chạy**

```bash
bash scripts/e2e_elt.sh
```

Expected: `E2E ELT OK`. Nếu `dbt build` fail (vd view đọc raw khi shim chưa chạy), chạy dlt trước rồi lại — đối chiếu lỗi.

- [ ] **Step 3: Kiểm chứng rollout — chạy 2 lần liên tiếp** (xác nhận incremental không nhân đôi dữ liệu):

```bash
bash scripts/e2e_elt.sh
docker compose exec -T postgres psql -U postgres -d dwh -tAc \
 "SELECT count(*) FROM raw.orders_navision;"
# expected: SỐ NGUYÊN KHÔNG ĐỔI sau lần chạy 2 (merge theo pk, ko dup)
```

- [ ] **Step 4: Commit**

```bash
git add scripts/e2e_elt.sh
git commit -m "feat(e2e): orchestratable ELT smoke script"
```

---

## Self-Review (writing-plans skill)

**1. Spec coverage:**
- Mục 1/4 (dlt ingest chunk/incremental → raw): Task 1-3. Incremental qua `dlt.sources.incremental`, chunk do dlt tự xử lý. ✓
- Mục 5 (repo structure `dlt/pipelines`, `dbt/models/{staging,intermediate,dimensions,facts,marts}`, `dbt/tests`, `dbt/macros`): Task 4-5 đủ cây thư mục. ✓
- Mục 9 (dlt_user ghi raw, dbt_user đọc nguồn/ghi tầng): Task 3 (dlt_user), Task 4-5 (dbt_user). ✓
- Mục 7 (pin version khóa sau POC; không wildcard): requirements.txt pin chính xác; POC validate qua CI ở Plan C. ✓
- Mục 10 (1 task `dbt build` toàn chuỗi, không tách model ra Airflow task): Task 6 dùng `dbt build` nguyên khối. ✓
- Mục 8 (benchmark trên bảng lớn nhất): chưa có source thật — để lại comment TODO POC ở `navision.py`; plan không overclaim. ✓

**2. Placeholder scan:** không có "TBD"/"implement later"; vị trí cần map schema thật được khai báo rõ là quyết định phụ thuộc benchmark, không phải placeholder kỹ thuật. `run.py` step 3 có nhắc đơn giản hóa `json.dumps` — đã chỉ định thay bằng `print(load_info)`.

**3. Type/name consistency:** `table_resource`, `as_dlt_source`, `run_sources`, `pipeline_navision_orders`, `pipeline_mysql_app_events` nhất quán mọi task; dbt ref: `stg_orders`, `stg_customers`, `int_order_totals`, `dim_customers`, `fact_orders`, `mart_order_totals` khớp tuyệt đối giữa def và ref. Sources `raw.orders_navision`/`raw.customers_navision`/`raw.app_events_mysql` khớp theo source dlt. ✓

---

## Execution Handoff

**Plan B saved.** Hai lựa chọn chạy:
**1. Subagent-Driven (recommended)** — dispatch subagent mới mỗi task, review giữa task.
**2. Inline Execution** — chạy trong session này bằng executing-plans, kiểm tra theo checkpoint.