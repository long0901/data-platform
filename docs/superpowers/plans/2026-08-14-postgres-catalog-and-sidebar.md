# Sidebar Navigation & Postgres Catalog Browser/Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thay thế top header bằng Sidebar điều hướng toàn app và xây dựng trang `/postgres` (Data Hub style) kèm trọn bộ API Catalog Postgres (Read preview/overview/schema/ddl và Write create/drop schema, create/drop table, create/drop view, insert row).

**Architecture:** 
- Phân quyền PostgreSQL phân tầng với role `platform_user` kế thừa quyền `dlt_user` và `dbt_user`, cấu hình default privileges tự động.
- Backend FastAPI bổ sung pure logic module `catalog.py` (an toàn với SQL identifier quoting, allowlist data types, view statement stacking guard, statement timeout 10s) và router endpoints `/api/pg/*` được bảo vệ bởi token auth.
- Frontend Next 16 chuyển đổi sang layout Sidebar trái 240px (WCAG 2.2 tokens, light mode, giữ nguyên tương thích cho 4 trang cũ), trang `/postgres` kết hợp SchemaTree sticky và CatalogTabs + Modal Dialogs DDL/DML.

**Tech Stack:** Python 3.11, FastAPI, `psycopg2-binary==2.9.10`, PostgreSQL 18, Next.js 16 (App Router), React 19, TailwindCSS, Monaco Editor.

## Global Constraints

- Executor bắt buộc `CeleryExecutor`, control plane không thực thi pipeline nặng.
- Postgres 18 db `dwh`: 6 schemas (`raw`, `raw_staging`, `staging`, `intermediate`, `dwh`, `mart`). Cấm DROP các schema protected này.
- Mọi identifier SQL đi qua `psycopg2.sql.Identifier`, value qua `%s`. Column types bắt buộc thuộc `ALLOWED_COLUMN_TYPES`.
- Statement timeout cố định 10s cho connection (`-c statement_timeout=10000`).
- Toàn bộ app Light mode (`globals.css`), Monaco editor chuyển sang `theme="vs"`.
- Không sử dụng Tailwind arbitrary values (như `w-[240px]`), chỉ dùng tokens semantic đã khai báo.
- Mọi endpoint API tương đối (`/api/...`), proxy qua Next Route Handler `src/app/api/[...path]/route.ts`.
- Không dùng react-query; data fetching theo house pattern (`useEffect` + cancelled guard + `describePgError`).

---

### Task 1: Database Role, Initialization & Migration Scripts

**Files:**
- Modify: `backend/postgres/init/001_roles.sh:4-12`
- Create: `backend/postgres/init/003_platform_user.sql`
- Create: `scripts/migrate_pg_platform_user.sh`
- Modify: `scripts/verify_pg_init.sh:7-78`
- Modify: `docker-compose.yml:58-70,214-245`
- Modify: `.env.example:1-40`

**Interfaces:**
- Produces: Role `platform_user` trên PostgreSQL với `GRANT CREATE ON DATABASE dwh`, membership `dlt_user` & `dbt_user`, default privileges cho `dbt_user` trên `raw` và `bi_user` trên `mart`.
- Produces: `scripts/migrate_pg_platform_user.sh` idempotent migration script.

- [ ] **Step 1: Update `backend/postgres/init/001_roles.sh`**

Thêm `CREATE ROLE platform_user LOGIN PASSWORD '${PLATFORM_DB_PASSWORD}';`:
```bash
#!/bin/bash
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    CREATE ROLE airflow_user LOGIN PASSWORD '${AIRFLOW_DB_PASSWORD}';
    CREATE ROLE dlt_user     LOGIN PASSWORD '${DLT_DB_PASSWORD}';
    CREATE ROLE dbt_user     LOGIN PASSWORD '${DBT_DB_PASSWORD}';
    CREATE ROLE bi_user      LOGIN PASSWORD '${BI_DB_PASSWORD}';
    CREATE ROLE platform_user LOGIN PASSWORD '${PLATFORM_DB_PASSWORD}';

    CREATE DATABASE dwh;
    CREATE DATABASE airflow OWNER airflow_user;
EOSQL
```

- [ ] **Step 2: Create `backend/postgres/init/003_platform_user.sql`**

```sql
\connect dwh

GRANT CREATE ON DATABASE dwh TO platform_user;
GRANT dlt_user TO platform_user;
GRANT dbt_user TO platform_user;

-- Bảng do platform_user tạo qua UI vẫn phải theo đúng luồng quyền phân tầng:
ALTER DEFAULT PRIVILEGES FOR ROLE platform_user IN SCHEMA raw GRANT SELECT ON TABLES TO dbt_user;
ALTER DEFAULT PRIVILEGES FOR ROLE platform_user IN SCHEMA mart GRANT SELECT ON TABLES TO bi_user;
```

- [ ] **Step 3: Create `scripts/migrate_pg_platform_user.sh`**

```bash
#!/bin/bash
set -euo pipefail

# Nạp biến .env nếu có
set -a; [ -f .env ] && source .env; set +a

if [ -z "${PLATFORM_DB_PASSWORD:-}" ]; then
  echo "ERROR: PLATFORM_DB_PASSWORD chưa được set trong .env" >&2
  exit 1
fi

echo "== Migrating platform_user role and permissions =="
docker compose exec -T postgres psql -U postgres -v ON_ERROR_STOP=1 -c "
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='platform_user') THEN
    CREATE ROLE platform_user LOGIN PASSWORD '${PLATFORM_DB_PASSWORD}';
  ELSE
    ALTER ROLE platform_user WITH PASSWORD '${PLATFORM_DB_PASSWORD}';
  END IF;
END \$\$;"

docker compose exec -T postgres psql -U postgres -d dwh -v ON_ERROR_STOP=1 -c "
GRANT CREATE ON DATABASE dwh TO platform_user;
GRANT dlt_user TO platform_user;
GRANT dbt_user TO platform_user;
ALTER DEFAULT PRIVILEGES FOR ROLE platform_user IN SCHEMA raw GRANT SELECT ON TABLES TO dbt_user;
ALTER DEFAULT PRIVILEGES FOR ROLE platform_user IN SCHEMA mart GRANT SELECT ON TABLES TO bi_user;
"

echo "PASS: platform_user migrated successfully"
```
Cấp quyền thực thi: `chmod +x scripts/migrate_pg_platform_user.sh`

- [ ] **Step 4: Update `scripts/verify_pg_init.sh`**

Thêm kiểm tra cho `platform_user`:
```bash
# Thêm vào block == roles ==
IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='platform_user') THEN RAISE EXCEPTION 'missing platform_user'; END IF;

# Thêm block kiểm tra membership & default privileges của platform_user
echo "== platform_user grants and memberships =="
docker compose exec -T postgres psql -U postgres -d dwh -v ON_ERROR_STOP=1 -c "
DO \$\$
BEGIN
  IF NOT pg_has_role('platform_user', 'dlt_user', 'member') THEN
    RAISE EXCEPTION 'platform_user is not member of dlt_user';
  END IF;
  IF NOT pg_has_role('platform_user', 'dbt_user', 'member') THEN
    RAISE EXCEPTION 'platform_user is not member of dbt_user';
  END IF;
END \$\$;"
```

- [ ] **Step 5: Update `docker-compose.yml` & `.env.example`**

Trong `docker-compose.yml`:
- Service `postgres` `environment`: thêm `PLATFORM_DB_PASSWORD: ${PLATFORM_DB_PASSWORD}`.
- Service `platform-api` `environment`: thêm:
  ```yaml
      PLATFORM_PG_HOST: postgres
      PLATFORM_PG_PORT: "5432"
      PLATFORM_PG_DATABASE: dwh
      PLATFORM_PG_USERNAME: platform_user
      PLATFORM_PG_PASSWORD: ${PLATFORM_DB_PASSWORD}
  ```

Trong `.env.example`: thêm `PLATFORM_DB_PASSWORD=CHANGE_ME_platform_user`.

- [ ] **Step 6: Commit changes**

```bash
git add backend/postgres/init/ scripts/ migrate_pg_platform_user.sh verify_pg_init.sh docker-compose.yml .env.example
git commit -m "feat(postgres): add platform_user role, init scripts, and migration support"
```

---

### Task 2: Backend Dependencies & Config Settings

**Files:**
- Modify: `backend/platform/requirements.txt:1-10`
- Modify: `backend/platform/app/config.py:13-58`
- Create: `backend/platform/tests/test_config_pg.py`

**Interfaces:**
- Produces: `Settings.pg_host`, `Settings.pg_port`, `Settings.pg_database`, `Settings.pg_username`, `Settings.pg_password`.
- Produces: `require_pg_creds(settings: Settings) -> tuple[str, str, int, str, str]`.

- [ ] **Step 1: Write failing test in `backend/platform/tests/test_config_pg.py`**

```python
import pytest
from app.config import Settings, require_pg_creds


def test_pg_settings_defaults():
    s = Settings(
        pg_username="platform_user",
        pg_password="secret_password",
    )
    assert s.pg_host == "postgres"
    assert s.pg_port == 5432
    assert s.pg_database == "dwh"
    host, port, db, user, pwd = require_pg_creds(s)
    assert host == "postgres"
    assert port == 5432
    assert db == "dwh"
    assert user == "platform_user"
    assert pwd == "secret_password"


def test_require_pg_creds_raises_when_missing():
    s = Settings()
    with pytest.raises(RuntimeError, match="PLATFORM_PG_USERNAME / PLATFORM_PG_PASSWORD"):
        require_pg_creds(s)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_config_pg.py -v`
Expected: FAIL (missing fields / function)

- [ ] **Step 3: Update `backend/platform/requirements.txt` & `backend/platform/app/config.py`**

`backend/platform/requirements.txt`:
```txt
fastapi==0.115.*
uvicorn[standard]==0.30.*
pydantic==2.9.*
pydantic-settings==2.5.*
pyyaml==6.0.2
pytest==8.3.*
httpx==0.27.*
python-multipart==0.0.9
requests==2.32.*
psycopg2-binary==2.9.10
```

`backend/platform/app/config.py`:
```python
    # PostgreSQL DWH Connection
    pg_host: str = "postgres"
    pg_port: int = 5432
    pg_database: str = "dwh"
    pg_username: str | None = None
    pg_password: str | None = None


def require_pg_creds(settings: Settings) -> tuple[str, int, str, str, str]:
    if not settings.pg_username or not settings.pg_password:
        raise RuntimeError(
            "PLATFORM_PG_USERNAME / PLATFORM_PG_PASSWORD bắt buộc khi thao tác Postgres Catalog "
            "— không có default. Set qua env khi chạy."
        )
    return (
        settings.pg_host,
        settings.pg_port,
        settings.pg_database,
        settings.pg_username,
        settings.pg_password,
    )
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_config_pg.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/requirements.txt backend/platform/app/config.py backend/platform/tests/test_config_pg.py
git commit -m "feat(platform-api): add postgres settings and credentials validator"
```

---

### Task 3: Backend Pure Logic `catalog.py` (Read Operations & DDL Builder)

**Files:**
- Create: `backend/platform/app/catalog.py`
- Create: `backend/platform/tests/test_catalog.py`

**Interfaces:**
- Produces: `list_schemas()`, `list_relations(schema)`, `list_columns(schema, table)`, `preview(schema, table, limit)`, `overview(schema, table)`, `build_ddl(schema, table)`.
- Produces: `_json_safe(v)` converter.

- [ ] **Step 1: Write failing unit tests in `backend/platform/tests/test_catalog.py`**

```python
import datetime
from decimal import Decimal
import uuid
import pytest
from unittest.mock import MagicMock, patch

from app.catalog import (
    _json_safe,
    IDENT_RE,
    FORBIDDEN_SCHEMAS,
    PROTECTED_SCHEMAS,
    ALLOWED_COLUMN_TYPES,
    list_schemas,
    list_relations,
    list_columns,
    preview,
    overview,
    build_ddl,
)


def test_json_safe_conversions():
    now = datetime.datetime(2026, 8, 14, 10, 0, 0)
    today = datetime.date(2026, 8, 14)
    u = uuid.uuid4()
    assert _json_safe(now) == now.isoformat()
    assert _json_safe(today) == today.isoformat()
    assert _json_safe(Decimal("123.45")) == "123.45"
    assert _json_safe(u) == str(u)
    assert _json_safe(b"binary data") == "<binary>"
    assert _json_safe("hello") == "hello"
    assert _json_safe(42) == 42
    assert _json_safe(None) is None


def test_constants():
    assert IDENT_RE.match("valid_ident_123")
    assert not IDENT_RE.match("123_invalid")
    assert not IDENT_RE.match("DROP TABLE")
    assert "pg_catalog" in FORBIDDEN_SCHEMAS
    assert "raw" in PROTECTED_SCHEMAS
    assert "text" in ALLOWED_COLUMN_TYPES


@patch("app.catalog.get_connection")
def test_list_schemas(mock_get_conn):
    mock_cursor = MagicMock()
    mock_cursor.__enter__.return_value = mock_cursor
    mock_cursor.fetchall.return_value = [
        {"nspname": "public", "owner": "postgres"},
        {"nspname": "raw", "owner": "dlt_user"},
    ]
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor
    mock_get_conn.return_value = mock_conn

    schemas = list_schemas()
    assert len(schemas) == 2
    assert schemas[0] == {"name": "public", "owner": "postgres", "is_protected": False}
    assert schemas[1] == {"name": "raw", "owner": "dlt_user", "is_protected": True}


@patch("app.catalog.get_connection")
def test_overview_view_skips_size(mock_get_conn):
    mock_cursor = MagicMock()
    mock_cursor.__enter__.return_value = mock_cursor
    # mock relation info: relkind='v' (view)
    mock_cursor.fetchone.return_value = {"relkind": "v", "owner": "dbt_user"}
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor
    mock_get_conn.return_value = mock_conn

    res = overview("staging", "stg_orders")
    assert res["type"] == "view"
    assert res["owner"] == "dbt_user"
    assert res["total_size_bytes"] is None
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_catalog.py -v`
Expected: FAIL (module `app.catalog` not created)

- [ ] **Step 3: Implement read operations in `backend/platform/app/catalog.py`**

```python
from __future__ import annotations

import datetime
from decimal import Decimal
import logging
import re
from typing import Any
import uuid

import psycopg2
from psycopg2 import sql
from psycopg2.extras import RealDictCursor

from app.config import get_settings, require_pg_creds

logger = logging.getLogger(__name__)

IDENT_RE = re.compile(r"^[a-z_][a-z0-9_]{0,62}$")
FORBIDDEN_SCHEMAS = {"pg_catalog", "information_schema", "pg_toast"}
PROTECTED_SCHEMAS = {"raw", "raw_staging", "staging", "intermediate", "dwh", "mart"}
ALLOWED_COLUMN_TYPES = [
    "text",
    "varchar",
    "integer",
    "bigint",
    "numeric",
    "double precision",
    "boolean",
    "date",
    "timestamp",
    "timestamptz",
    "jsonb",
    "uuid",
]
MAX_PREVIEW_LIMIT = 500


def get_connection():
    settings = get_settings()
    host, port, dbname, user, password = require_pg_creds(settings)
    conn = psycopg2.connect(
        host=host,
        port=port,
        dbname=dbname,
        user=user,
        password=password,
        connect_timeout=5,
        options="-c statement_timeout=10000",
    )
    conn.autocommit = True
    return conn


def _validate_ident(name: str, kind: str = "identifier") -> str:
    if not name or not IDENT_RE.match(name):
        raise ValueError(
            f"Tên {kind} '{name}' không hợp lệ: phải bắt đầu bằng chữ thường/gạch dưới và chỉ chứa a-z, 0-9, _ (tối đa 63 ký tự)."
        )
    return name


def _json_safe(v: Any) -> Any:
    if v is None:
        return None
    if isinstance(v, (datetime.datetime, datetime.date)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return str(v)
    if isinstance(v, uuid.UUID):
        return str(v)
    if isinstance(v, (bytes, memoryview)):
        return "<binary>"
    if isinstance(v, (int, float, bool, str, list, dict)):
        return v
    return str(v)


def list_schemas() -> list[dict[str, Any]]:
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("""
                SELECT n.nspname, r.rolname AS owner
                FROM pg_namespace n
                JOIN pg_roles r ON r.oid = n.nspowner
                WHERE n.nspname NOT LIKE 'pg_%'
                  AND n.nspname <> 'information_schema'
                ORDER BY n.nspname;
            """)
            rows = cur.fetchall()
            return [
                {
                    "name": r["nspname"],
                    "owner": r["owner"],
                    "is_protected": r["nspname"] in PROTECTED_SCHEMAS,
                }
                for r in rows
            ]


def list_relations(schema: str) -> list[dict[str, Any]]:
    _validate_ident(schema, "schema")
    if schema in FORBIDDEN_SCHEMAS or schema.startswith("pg_"):
        raise ValueError(f"Schema '{schema}' không được phép truy cập.")
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("""
                SELECT c.relname, c.relkind, r.rolname AS owner
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                JOIN pg_roles r ON r.oid = c.relowner
                WHERE n.nspname = %s
                  AND c.relkind IN ('r', 'p', 'v', 'm')
                ORDER BY c.relname;
            """, (schema,))
            rows = cur.fetchall()
            return [
                {
                    "name": r["relname"],
                    "type": "view" if r["relkind"] in ("v", "m") else "table",
                    "owner": r["owner"],
                }
                for r in rows
            ]


def list_columns(schema: str, table: str) -> list[dict[str, Any]]:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("""
                SELECT
                    a.attnum AS ordinal,
                    a.attname AS name,
                    format_type(a.atttypid, a.atttypmod) AS data_type,
                    NOT a.attnotnull AS nullable,
                    pg_get_expr(d.adbin, d.adrelid) AS default,
                    COALESCE(i.indisprimary, false) AS is_primary_key
                FROM pg_attribute a
                JOIN pg_class c ON c.oid = a.attrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                LEFT JOIN (
                    SELECT indrelid, indkey, indisprimary
                    FROM pg_index
                    WHERE indisprimary
                ) i ON i.indrelid = a.attrelid AND a.attnum = ANY(i.indkey)
                WHERE n.nspname = %s
                  AND c.relname = %s
                  AND a.attnum > 0
                  AND NOT a.attisdropped
                ORDER BY a.attnum;
            """, (schema, table))
            rows = cur.fetchall()
            return [
                {
                    "ordinal": r["ordinal"],
                    "name": r["name"],
                    "data_type": r["data_type"],
                    "nullable": r["nullable"],
                    "default": r["default"],
                    "is_primary_key": r["is_primary_key"],
                }
                for r in rows
            ]


def preview(schema: str, table: str, limit: int = 100) -> dict[str, Any]:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    limit = max(1, min(limit, MAX_PREVIEW_LIMIT))
    with get_connection() as conn:
        with conn.cursor() as cur:
            query = sql.SQL("SELECT * FROM {}.{} LIMIT %s").format(
                sql.Identifier(schema), sql.Identifier(table)
            )
            cur.execute(query, (limit + 1,))
            col_names = [desc[0] for desc in cur.description] if cur.description else []
            rows = cur.fetchall()
            truncated = len(rows) > limit
            rows = rows[:limit]
            safe_rows = [[_json_safe(v) for v in row] for row in rows]
            return {
                "columns": col_names,
                "rows": safe_rows,
                "truncated": truncated,
            }


def overview(schema: str, table: str) -> dict[str, Any]:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("""
                SELECT c.oid, c.relkind, c.reltuples, r.rolname AS owner
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                JOIN pg_roles r ON r.oid = c.relowner
                WHERE n.nspname = %s AND c.relname = %s;
            """, (schema, table))
            rel = cur.fetchone()
            if not rel:
                raise psycopg2.errors.UndefinedTable(f"Relation {schema}.{table} does not exist.")

            is_view = rel["relkind"] in ("v", "m")
            rel_type = "view" if is_view else "table"
            owner = rel["owner"]

            if rel["relkind"] == "v":
                return {
                    "type": rel_type,
                    "owner": owner,
                    "row_estimate": None,
                    "exact_row_count": None,
                    "total_size_bytes": None,
                }

            # Table or materialized view: get total size and row counts
            cur.execute("SELECT pg_total_relation_size(%s) AS size_bytes;", (f"{schema}.{table}",))
            size_row = cur.fetchone()
            size_bytes = size_row["size_bytes"] if size_row else None
            estimate = max(0, int(rel["reltuples"])) if rel["reltuples"] >= 0 else 0

            exact_count = None
            try:
                cur.execute(sql.SQL("SELECT count(*) AS cnt FROM {}.{}").format(
                    sql.Identifier(schema), sql.Identifier(table)
                ))
                cnt_row = cur.fetchone()
                if cnt_row:
                    exact_count = cnt_row["cnt"]
            except Exception as e:
                logger.warning("Could not calculate exact count for %s.%s: %s", schema, table, e)

            return {
                "type": rel_type,
                "owner": owner,
                "row_estimate": estimate,
                "exact_row_count": exact_count,
                "total_size_bytes": size_bytes,
            }


def build_ddl(schema: str, table: str) -> str:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("""
                SELECT c.oid, c.relkind
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = %s AND c.relname = %s;
            """, (schema, table))
            rel = cur.fetchone()
            if not rel:
                raise psycopg2.errors.UndefinedTable(f"Relation {schema}.{table} does not exist.")

            if rel["relkind"] in ("v", "m"):
                cur.execute("SELECT pg_get_viewdef(%s, true) AS viewdef;", (rel["oid"],))
                vdef = cur.fetchone()["viewdef"]
                return f"CREATE OR REPLACE VIEW {schema}.{table} AS\n{vdef.strip()}"

            # Table: build CREATE TABLE statement
            cols = list_columns(schema, table)
            col_defs = []
            for col in cols:
                parts = [f"    {col['name']} {col['data_type']}"]
                if not col["nullable"]:
                    parts.append("NOT NULL")
                if col["default"]:
                    parts.append(f"DEFAULT {col['default']}")
                col_defs.append(" ".join(parts))

            # Constraints (PK, FK, Check, Unique)
            cur.execute("""
                SELECT pg_get_constraintdef(c.oid, true) AS condef, c.conname, c.contype
                FROM pg_constraint c
                JOIN pg_class cl ON cl.oid = c.conrelid
                JOIN pg_namespace n ON n.oid = cl.relnamespace
                WHERE n.nspname = %s AND cl.relname = %s
                ORDER BY c.contype;
            """, (schema, table))
            con_rows = cur.fetchall()
            for con in con_rows:
                col_defs.append(f"    CONSTRAINT {con['conname']} {con['condef']}")

            body = ",\n".join(col_defs)
            return f"CREATE TABLE {schema}.{table} (\n{body}\n);"
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_catalog.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/catalog.py backend/platform/tests/test_catalog.py
git commit -m "feat(catalog): implement catalog read operations, safe preview serialization and ddl builder"
```

---

### Task 4: Backend Pure Logic `catalog.py` (Write Operations: Schemas, Tables, Views, Rows)

**Files:**
- Modify: `backend/platform/app/catalog.py`
- Modify: `backend/platform/tests/test_catalog.py`

**Interfaces:**
- Produces: `create_schema(name)`, `drop_schema(name, cascade)`, `create_table(schema, name, columns)`, `drop_table(schema, name)`, `create_view(schema, name, select_sql)`, `drop_view(schema, name)`, `insert_row(schema, table, values)`.

- [ ] **Step 1: Add failing write unit tests to `backend/platform/tests/test_catalog.py`**

```python
from app.catalog import (
    create_schema,
    drop_schema,
    create_table,
    drop_table,
    create_view,
    drop_view,
    insert_row,
)


def test_drop_schema_protected_raises():
    with pytest.raises(ValueError, match="Không được phép xóa schema hệ thống"):
        drop_schema("raw")


def test_create_view_rejects_query_stacking():
    with pytest.raises(ValueError, match="chứa nhiều câu lệnh"):
        create_view("public", "v_bad", "SELECT 1; DROP TABLE users;")


def test_create_view_rejects_non_select():
    with pytest.raises(ValueError, match="SELECT hoặc WITH"):
        create_view("public", "v_bad", "DELETE FROM users")


def test_create_table_rejects_disallowed_type():
    with pytest.raises(ValueError, match="Kiểu dữ liệu .* không được phép"):
        create_table("public", "tbl_test", [{"name": "id", "data_type": "disallowed_type"}])


@patch("app.catalog.get_connection")
def test_create_schema_executes(mock_get_conn):
    mock_cursor = MagicMock()
    mock_cursor.__enter__.return_value = mock_cursor
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor
    mock_get_conn.return_value = mock_conn

    create_schema("analytics_dev")
    assert mock_cursor.execute.called
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_catalog.py -v`
Expected: FAIL (write functions not found or not handling guards)

- [ ] **Step 3: Implement write operations in `backend/platform/app/catalog.py`**

```python
def create_schema(name: str) -> None:
    _validate_ident(name, "schema")
    if name in FORBIDDEN_SCHEMAS or name.startswith("pg_"):
        raise ValueError(f"Tên schema '{name}' nằm trong danh sách cấm.")
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(name)))


def drop_schema(name: str, cascade: bool = False) -> None:
    _validate_ident(name, "schema")
    if name in PROTECTED_SCHEMAS or name in FORBIDDEN_SCHEMAS or name.startswith("pg_"):
        raise ValueError(f"Không được phép xóa schema hệ thống/protected '{name}'.")
    with get_connection() as conn:
        with conn.cursor() as cur:
            cascade_sql = sql.SQL(" CASCADE") if cascade else sql.SQL("")
            cur.execute(sql.SQL("DROP SCHEMA {}{}").format(sql.Identifier(name), cascade_sql))


def create_table(schema: str, name: str, columns: list[dict[str, Any]]) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(name, "table")
    if not columns:
        raise ValueError("Bảng phải có ít nhất 1 cột.")

    col_defs = []
    pks = []
    for col in columns:
        col_name = _validate_ident(col.get("name", ""), "column")
        dtype = col.get("data_type", "").lower().strip()
        if dtype not in ALLOWED_COLUMN_TYPES:
            raise ValueError(f"Kiểu dữ liệu '{dtype}' không được phép. Cho phép: {ALLOWED_COLUMN_TYPES}")
        nullable = col.get("nullable", True)
        is_pk = col.get("primary_key", False)

        parts = [sql.Identifier(col_name), sql.SQL(dtype.upper())]
        if not nullable:
            parts.append(sql.SQL("NOT NULL"))
        if is_pk:
            pks.append(sql.Identifier(col_name))
        col_defs.append(sql.SQL(" ").join(parts))

    if pks:
        pk_clause = sql.SQL("PRIMARY KEY ({})").format(sql.SQL(", ").join(pks))
        col_defs.append(pk_clause)

    with get_connection() as conn:
        with conn.cursor() as cur:
            query = sql.SQL("CREATE TABLE {}.{} ({})").format(
                sql.Identifier(schema),
                sql.Identifier(name),
                sql.SQL(", ").join(col_defs),
            )
            cur.execute(query)


def drop_table(schema: str, name: str) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(name, "table")
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql.SQL("DROP TABLE {}.{}").format(
                sql.Identifier(schema), sql.Identifier(name)
            ))


def create_view(schema: str, name: str, select_sql: str) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(name, "view")
    cleaned_sql = select_sql.strip()
    if cleaned_sql.endswith(";"):
        cleaned_sql = cleaned_sql[:-1].strip()

    if ";" in cleaned_sql:
        raise ValueError("Câu lệnh view chứa nhiều câu lệnh (phát hiện dấu ;). Chỉ chấp nhận 1 câu lệnh SELECT/WITH duy nhất.")

    # Kiểm tra lệnh bắt đầu bằng SELECT hoặc WITH
    normalized = re.sub(r"^\s*--.*?\n", "", cleaned_sql, flags=re.MULTILINE).strip().lower()
    if not (normalized.startswith("select") or normalized.startswith("with")):
        raise ValueError("Nội dung View phải bắt đầu bằng SELECT hoặc WITH.")

    with get_connection() as conn:
        with conn.cursor() as cur:
            query = sql.SQL("CREATE VIEW {}.{} AS {}").format(
                sql.Identifier(schema),
                sql.Identifier(name),
                sql.SQL(cleaned_sql),
            )
            cur.execute(query)


def drop_view(schema: str, name: str) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(name, "view")
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql.SQL("DROP VIEW {}.{}").format(
                sql.Identifier(schema), sql.Identifier(name)
            ))


def insert_row(schema: str, table: str, values: dict[str, Any]) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    if not values:
        raise ValueError("Dữ liệu insert rỗng.")

    live_cols = {c["name"] for c in list_columns(schema, table)}
    for col_name in values.keys():
        if col_name not in live_cols:
            raise ValueError(f"Cột '{col_name}' không tồn tại trong bảng {schema}.{table}.")

    cols = list(values.keys())
    val_args = [values[c] for c in cols]

    with get_connection() as conn:
        with conn.cursor() as cur:
            query = sql.SQL("INSERT INTO {}.{} ({}) VALUES ({})").format(
                sql.Identifier(schema),
                sql.Identifier(table),
                sql.SQL(", ").join([sql.Identifier(c) for c in cols]),
                sql.SQL(", ").join([sql.Placeholder() for _ in cols]),
            )
            cur.execute(query, val_args)
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_catalog.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/catalog.py backend/platform/tests/test_catalog.py
git commit -m "feat(catalog): implement safe DDL and DML write operations"
```

---

### Task 5: Backend API Endpoints & Error Mapping (`api.py`)

**Files:**
- Modify: `backend/platform/app/api.py:15-355`
- Create: `backend/platform/tests/test_catalog_api.py`
- Create: `backend/platform/tests/test_catalog_integration.py`

**Interfaces:**
- Produces: 12 endpoints `/api/pg/*` (schemas, tables, columns, preview, overview, ddl, create/drop schema, create/drop table, create/drop view, insert row).
- Produces: `_map_pg_error(e: Exception) -> HTTPException`.

- [ ] **Step 1: Write failing API route tests in `backend/platform/tests/test_catalog_api.py`**

```python
import psycopg2
import pytest
from unittest.mock import patch
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


@patch("app.catalog.list_schemas")
def test_get_schemas_success(mock_list_schemas):
    mock_list_schemas.return_value = [{"name": "raw", "owner": "dlt_user", "is_protected": True}]
    r = client.get("/api/pg/schemas")
    assert r.status_code == 200
    assert r.json() == {"schemas": [{"name": "raw", "owner": "dlt_user", "is_protected": True}]}


@patch("app.catalog.drop_schema")
def test_drop_schema_forbidden_mapped_403(mock_drop):
    mock_drop.side_effect = ValueError("Không được phép xóa schema hệ thống raw")
    r = client.delete("/api/pg/schemas/raw")
    assert r.status_code == 403


@patch("app.catalog.get_connection")
def test_operational_error_mapped_502(mock_conn):
    mock_conn.side_effect = psycopg2.OperationalError("connection refused")
    r = client.get("/api/pg/schemas")
    assert r.status_code == 502
    assert "PostgreSQL không phản hồi" in r.json()["detail"]
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_catalog_api.py -v`
Expected: FAIL (routes not found 404)

- [ ] **Step 3: Implement `_map_pg_error` and `/api/pg/*` routes in `backend/platform/app/api.py`**

```python
# Models
class CreateSchemaBody(BaseModel):
    name: str


class ColumnDef(BaseModel):
    name: str
    data_type: str
    nullable: bool = True
    primary_key: bool = False


class CreateTableBody(BaseModel):
    name: str
    columns: list[ColumnDef]


class CreateViewBody(BaseModel):
    name: str
    sql: str


class InsertRowBody(BaseModel):
    values: dict[str, Any]


def _map_pg_error(e: Exception) -> HTTPException:
    if isinstance(e, ValueError):
        msg = str(e)
        if "Không được phép xóa" in msg:
            return HTTPException(status_code=403, detail=msg)
        return HTTPException(status_code=400, detail=msg)

    if isinstance(e, psycopg2.OperationalError):
        logger.error("Lỗi kết nối Postgres: %s", e)
        return HTTPException(status_code=502, detail="PostgreSQL không phản hồi — kiểm tra container postgres đang chạy")

    if isinstance(e, psycopg2.errors.InsufficientPrivilege):
        return HTTPException(status_code=403, detail="Không đủ quyền thực thi thao tác trên database")

    if isinstance(e, (psycopg2.errors.DuplicateSchema, psycopg2.errors.DuplicateTable)):
        first_line = str(e).split("\n")[0]
        return HTTPException(status_code=409, detail=first_line)

    if isinstance(e, (psycopg2.errors.UndefinedTable, psycopg2.errors.InvalidSchemaName)):
        first_line = str(e).split("\n")[0]
        return HTTPException(status_code=404, detail=first_line)

    if isinstance(e, psycopg2.Error):
        first_line = (e.pgerror or str(e)).split("\n")[0]
        return HTTPException(status_code=400, detail=first_line)

    logger.exception("Lỗi không xác định khi truy vấn catalog: %s", e)
    return HTTPException(status_code=500, detail="Lỗi nội bộ khi xử lý catalog Postgres")


# Catalog Routes
@router.get("/pg/schemas")
def get_schemas():
    import app.catalog as catalog
    try:
        return {"schemas": catalog.list_schemas()}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas", status_code=201)
def post_schema(body: CreateSchemaBody):
    import app.catalog as catalog
    try:
        catalog.create_schema(body.name)
        return {"name": body.name}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}")
def delete_schema(schema: str, cascade: bool = False):
    import app.catalog as catalog
    try:
        catalog.drop_schema(schema, cascade=cascade)
        return {"status": "dropped", "schema": schema}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables")
def get_tables(schema: str):
    import app.catalog as catalog
    try:
        return {"tables": catalog.list_relations(schema)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/tables", status_code=201)
def post_table(schema: str, body: CreateTableBody):
    import app.catalog as catalog
    try:
        catalog.create_table(schema, body.name, [c.model_dump() for c in body.columns])
        return {"schema": schema, "name": body.name}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/tables/{table}")
def delete_table(schema: str, table: str):
    import app.catalog as catalog
    try:
        catalog.drop_table(schema, table)
        return {"status": "dropped", "schema": schema, "table": table}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/columns")
def get_columns(schema: str, table: str):
    import app.catalog as catalog
    try:
        return {"columns": catalog.list_columns(schema, table)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/preview")
def get_preview(schema: str, table: str, limit: int = 100):
    import app.catalog as catalog
    try:
        return catalog.preview(schema, table, limit=limit)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/overview")
def get_overview(schema: str, table: str):
    import app.catalog as catalog
    try:
        return catalog.overview(schema, table)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/ddl")
def get_ddl(schema: str, table: str):
    import app.catalog as catalog
    try:
        return {"ddl": catalog.build_ddl(schema, table)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/views", status_code=201)
def post_view(schema: str, body: CreateViewBody):
    import app.catalog as catalog
    try:
        catalog.create_view(schema, body.name, body.sql)
        return {"schema": schema, "name": body.name}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/views/{view}")
def delete_view(schema: str, view: str):
    import app.catalog as catalog
    try:
        catalog.drop_view(schema, view)
        return {"status": "dropped", "schema": schema, "view": view}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/tables/{table}/rows", status_code=201)
def post_row(schema: str, table: str, body: InsertRowBody):
    import app.catalog as catalog
    try:
        catalog.insert_row(schema, table, body.values)
        return {"status": "inserted"}
    except Exception as e:
        raise _map_pg_error(e) from e
```

- [ ] **Step 4: Create integration test file `backend/platform/tests/test_catalog_integration.py`**

```python
import os
import pytest
from app.config import Settings
import app.catalog as catalog

PG_DSN = os.getenv("PLATFORM_TEST_PG_DSN")


@pytest.mark.skipif(not PG_DSN, reason="Cần PLATFORM_TEST_PG_DSN để chạy integration test live DB")
def test_live_catalog_roundtrip():
    schemas = catalog.list_schemas()
    assert any(s["name"] == "raw" for s in schemas)
```

- [ ] **Step 5: Run tests to verify**

Run: `pytest backend/platform/tests -v`
Expected: ALL PASS

- [ ] **Step 6: Commit**

```bash
git add backend/platform/app/api.py backend/platform/tests/test_catalog_api.py backend/platform/tests/test_catalog_integration.py
git commit -m "feat(api): expose postgres catalog endpoints with status code mapping"
```

---

### Task 6: Frontend Sidebar Navigation & Layout Restructure

**Files:**
- Modify: `frontend/src/app/globals.css:76-83`
- Modify: `frontend/tailwind.config.ts:54-68`
- Create: `frontend/src/components/SidebarNav.tsx`
- Modify: `frontend/src/app/layout.tsx:1-54`

**Interfaces:**
- Produces: `--size-sidebar: 240px` token and `w-sidebar` class.
- Produces: `<SidebarNav />` component with active highlight and uppercase section labels.
- Modifies: `RootLayout` with sticky 2-column layout (`aside.w-sidebar` + `main.min-w-0.flex-1`).

- [ ] **Step 1: Add `--size-sidebar` token to `frontend/src/app/globals.css` and `frontend/tailwind.config.ts`**

In `frontend/src/app/globals.css`:
```css
    --size-sidebar: 240px;
```

In `frontend/tailwind.config.ts`:
```typescript
      width: {
        sidebar: "var(--size-sidebar)",
      },
```

- [ ] **Step 2: Create `frontend/src/components/SidebarNav.tsx`**

```typescript
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_SECTIONS = [
  { label: "WORKSPACE", links: [{ href: "/workspace", label: "Workspace" }] },
  { label: "INGESTION", links: [{ href: "/dlt", label: "dlt Sources" }] },
  { label: "TRANSFORMATION", links: [{ href: "/dbt", label: "dbt Models" }] },
  { label: "ORCHESTRATION", links: [{ href: "/pipelines", label: "Pipelines" }] },
  { label: "DATA MANAGEMENT", links: [{ href: "/postgres", label: "Postgres" }] },
];

export function SidebarNav() {
  const pathname = usePathname();

  const isLinkActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(href + "/");
  };

  return (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <Link href="/" className="flex items-center gap-2 px-2 text-lg font-bold text-primary">
          <span className="rounded-md border border-blue-100 bg-blue-50 px-2 py-1 text-xs uppercase tracking-wider text-primary">
            DP
          </span>
          Archetype
        </Link>

        <nav className="space-y-5">
          {NAV_SECTIONS.map((section) => (
            <div key={section.label} className="space-y-1.5">
              <div className="px-2 text-xs font-semibold uppercase tracking-wider text-text-secondary">
                {section.label}
              </div>
              <ul className="space-y-1">
                {section.links.map((link) => {
                  const active = isLinkActive(link.href);
                  return (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className={`flex min-h-target-md items-center rounded-md px-3 text-sm transition-colors ${
                          active
                            ? "bg-blue-50 font-medium text-primary"
                            : "text-text-secondary hover:bg-bg hover:text-text-primary"
                        }`}
                      >
                        {link.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <div className="border-t border-border px-2 pt-3 text-xs text-text-secondary">
        Control Plane v2.0
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Update `frontend/src/app/layout.tsx`**

```typescript
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { ToastProvider } from "@/components/ui/Toast";
import { SidebarNav } from "@/components/SidebarNav";

export const metadata: Metadata = {
  title: "Archetype Data Platform",
  description: "Declarative Data Platform control plane UI",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-bg font-sans text-text-primary antialiased">
        <ToastProvider>
          <div className="flex min-h-screen">
            <aside className="sticky top-0 z-sticky-header h-screen w-sidebar shrink-0 overflow-y-auto border-r border-border bg-surface">
              <SidebarNav />
            </aside>
            <main className="min-w-0 flex-1">{children}</main>
          </div>
        </ToastProvider>
      </body>
    </html>
  );
}
```

- [ ] **Step 4: Lint and Typecheck**

Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS with 0 errors

- [ ] **Step 5: Commit**

```bash
git add frontend/src/app/globals.css frontend/tailwind.config.ts frontend/src/components/SidebarNav.tsx frontend/src/app/layout.tsx
git commit -m "feat(ui): implement left sidebar navigation and layout restructure"
```

---

### Task 7: Frontend Data Layer, Helpers & Component Extensions

**Files:**
- Create: `frontend/src/lib/pgApi.ts`
- Modify: `frontend/src/lib/format.ts:1-44`
- Modify: `frontend/src/components/MonacoYaml.tsx:1-40`
- Modify: `frontend/src/components/ui/Modal.tsx:1-36`

**Interfaces:**
- Produces: `pgListSchemas()`, `pgListTables()`, `pgColumns()`, `pgPreview()`, `pgOverview()`, `pgDdl()`, `pgCreateSchema()`, `pgDropSchema()`, `pgCreateTable()`, `pgDropTable()`, `pgCreateView()`, `pgDropView()`, `pgInsertRow()`, `describePgError()`.
- Produces: `formatBytes(bytes: number): string`.
- Modifies: `MonacoYaml` with light mode theme `vs` and `height` prop.
- Modifies: `Modal` with `size?: "md" | "lg"`.

- [ ] **Step 1: Create `frontend/src/lib/pgApi.ts`**

```typescript
import { apiGet, ApiError } from "./api";

export interface PgSchema {
  name: string;
  owner: string;
  is_protected: boolean;
}

export interface PgRelation {
  name: string;
  type: "table" | "view";
  owner: string;
}

export interface PgColumn {
  ordinal: number;
  name: string;
  data_type: string;
  nullable: boolean;
  default: string | null;
  is_primary_key: boolean;
}

export interface PgPreview {
  columns: string[];
  rows: (string | number | boolean | null)[][];
  truncated: boolean;
}

export interface PgOverview {
  type: "table" | "view";
  owner: string;
  row_estimate: number | null;
  exact_row_count: number | null;
  total_size_bytes: number | null;
}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    throw new ApiError(`API ${res.url} -> ${res.status}: ${await res.text()}`, res.status);
  }
  return res.json() as Promise<T>;
}

export const pgListSchemas = () =>
  apiGet<{ schemas: PgSchema[] }>("/api/pg/schemas").then((d) => d.schemas);

export const pgListTables = (schema: string) =>
  apiGet<{ tables: PgRelation[] }>(`/api/pg/schemas/${encodeURIComponent(schema)}/tables`).then(
    (d) => d.tables
  );

export const pgColumns = (schema: string, table: string) =>
  apiGet<{ columns: PgColumn[] }>(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/columns`
  ).then((d) => d.columns);

export const pgPreview = (schema: string, table: string, limit = 100) =>
  apiGet<PgPreview>(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/preview?limit=${limit}`
  );

export const pgOverview = (schema: string, table: string) =>
  apiGet<PgOverview>(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/overview`
  );

export const pgDdl = (schema: string, table: string) =>
  apiGet<{ ddl: string }>(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/ddl`
  ).then((d) => d.ddl);

export const pgCreateSchema = (name: string) =>
  fetch("/api/pg/schemas", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  }).then((r) => handle<{ name: string }>(r));

export const pgDropSchema = (schema: string, cascade = false) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}?cascade=${cascade}`, {
    method: "DELETE",
  }).then((r) => handle<{ status: string; schema: string }>(r));

export const pgCreateTable = (
  schema: string,
  name: string,
  columns: { name: string; data_type: string; nullable?: boolean; primary_key?: boolean }[]
) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/tables`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, columns }),
  }).then((r) => handle<{ schema: string; name: string }>(r));

export const pgDropTable = (schema: string, table: string) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}`, {
    method: "DELETE",
  }).then((r) => handle<{ status: string }>(r));

export const pgCreateView = (schema: string, name: string, sql: string) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/views`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, sql }),
  }).then((r) => handle<{ schema: string; name: string }>(r));

export const pgDropView = (schema: string, view: string) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/views/${encodeURIComponent(view)}`, {
    method: "DELETE",
  }).then((r) => handle<{ status: string }>(r));

export const pgInsertRow = (schema: string, table: string, values: Record<string, any>) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/rows`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ values }),
  }).then((r) => handle<{ status: string }>(r));

export function describePgError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.status) {
      case 400:
        return "Yêu cầu không hợp lệ hoặc câu lệnh SQL vi phạm quy định an toàn.";
      case 401:
        return "Không có quyền xác thực (token không hợp lệ).";
      case 403:
        return "Thao tác bị từ chối: không đủ quyền hoặc schema được bảo vệ không thể xóa.";
      case 404:
        return "Đối tượng (schema/bảng/view) không tồn tại.";
      case 409:
        return "Tên đối tượng đã tồn tại (trùng tên schema hoặc bảng/view).";
      case 502:
        return "Không thể kết nối đến PostgreSQL — kiểm tra container postgres đang chạy.";
    }
  }
  return e instanceof Error ? e.message : String(e);
}
```

- [ ] **Step 2: Add `formatBytes` in `frontend/src/lib/format.ts`**

```typescript
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || isNaN(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const val = parseFloat((bytes / Math.pow(k, i)).toFixed(2));
  return `${new Intl.NumberFormat("vi-VN").format(val)} ${sizes[i]}`;
}
```

- [ ] **Step 3: Update `frontend/src/components/MonacoYaml.tsx`**

Đổi `theme="vs"` và thêm prop `height?: number | string`:
```typescript
"use client";

import Editor, { loader } from "@monaco-editor/react";

loader.config({ paths: { vs: "/monaco/vs" } });

export default function MonacoYaml({
  value,
  onChange,
  language = "yaml",
  height = 400,
}: {
  value: string;
  onChange?: (v: string) => void;
  language?: string;
  height?: number | string;
}) {
  return (
    <Editor
      height={height}
      defaultLanguage={language}
      theme="vs"
      value={value}
      onChange={(v) => onChange?.(v ?? "")}
      options={{ readOnly: !onChange, minimap: { enabled: false }, fontSize: 13 }}
    />
  );
}
```

- [ ] **Step 4: Update `frontend/src/components/ui/Modal.tsx`**

Thêm `size?: "md" | "lg"`:
```typescript
export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  size?: "md" | "lg";
  children: ReactNode;
}

export function Modal({ isOpen, onClose, title, size = "md", children }: ModalProps) {
  // ...
  const sizeClass = size === "lg" ? "max-w-3xl" : "max-w-lg";
  return (
    <div className="fixed inset-0 z-modal-overlay flex items-center justify-center bg-black/50 p-4 transition-opacity">
      <div className={`z-modal w-full ${sizeClass} rounded-lg border border-border bg-surface shadow-lg transition-all`}>
        {/* header and children */}
```

- [ ] **Step 5: Lint and Typecheck**

Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lib/pgApi.ts frontend/src/lib/format.ts frontend/src/components/MonacoYaml.tsx frontend/src/components/ui/Modal.tsx
git commit -m "feat(ui): add postgres api client, formatBytes, light monaco theme and modal sizing"
```

---

### Task 8: Frontend Tree Navigation & Node Actions

**Files:**
- Create: `frontend/src/components/postgres/NodeMenu.tsx`
- Create: `frontend/src/components/postgres/SchemaTree.tsx`

**Interfaces:**
- Produces: `<SchemaTree />` component with schema expand/collapse, lazy table loading, refresh, create schema button, action dropdowns.
- Produces: `<NodeMenu />` dropdown menu.

- [ ] **Step 1: Create `frontend/src/components/postgres/NodeMenu.tsx`**

```typescript
"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";

export interface MenuItem {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export function NodeMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    if (open) {
      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className="relative inline-block" ref={ref}>
      <Button
        variant="ghost"
        size="sm"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        aria-label="Actions"
        className="size-7 p-0 text-text-secondary hover:text-text-primary"
      >
        ⋮
      </Button>

      {open && (
        <div className="absolute right-0 top-full z-dropdown mt-1 w-44 rounded-md border border-border bg-surface py-1 shadow-md">
          {items.map((item, idx) => (
            <button
              key={idx}
              disabled={item.disabled}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                item.onClick();
              }}
              className={`flex w-full items-center px-3 py-1.5 text-left text-xs transition-colors ${
                item.disabled
                  ? "cursor-not-allowed text-text-disabled"
                  : item.danger
                  ? "text-danger hover:bg-red-50"
                  : "text-text-primary hover:bg-bg"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Create `frontend/src/components/postgres/SchemaTree.tsx`**

```typescript
"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { NodeMenu } from "./NodeMenu";
import { pgListSchemas, pgListTables, PgSchema, PgRelation, describePgError } from "@/lib/pgApi";

export interface SelectedNode {
  schema: string;
  table?: string;
  type?: "table" | "view";
}

export function SchemaTree({
  selected,
  onSelect,
  treeVersion,
  onOpenCreateSchema,
  onOpenCreateTable,
  onOpenCreateView,
  onOpenDropSchema,
  onOpenDropRelation,
  onOpenInsertRow,
}: {
  selected: SelectedNode | null;
  onSelect: (node: SelectedNode) => void;
  treeVersion: number;
  onOpenCreateSchema: () => void;
  onOpenCreateTable: (schema: string) => void;
  onOpenCreateView: (schema: string) => void;
  onOpenDropSchema: (schema: string) => void;
  onOpenDropRelation: (schema: string, name: string, type: "table" | "view") => void;
  onOpenInsertRow: (schema: string, table: string) => void;
}) {
  const [schemas, setSchemas] = useState<PgSchema[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [relations, setRelations] = useState<Record<string, PgRelation[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchSchemas = () => {
    setLoading(true);
    setError("");
    pgListSchemas()
      .then((data) => {
        setSchemas(data);
        // Tự động expand schema đầu tiên nếu chưa có
        if (data.length > 0 && Object.keys(expanded).length === 0) {
          toggleExpand(data[0].name);
        }
      })
      .catch((e) => setError(describePgError(e)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchSchemas();
  }, [treeVersion]);

  const toggleExpand = (schemaName: string) => {
    const isExp = !!expanded[schemaName];
    setExpanded((prev) => ({ ...prev, [schemaName]: !isExp }));
    if (!isExp && !relations[schemaName]) {
      pgListTables(schemaName)
        .then((rels) => setRelations((prev) => ({ ...prev, [schemaName]: rels })))
        .catch((e) => setError(describePgError(e)));
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border p-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
          Database Catalog
        </span>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" onClick={fetchSchemas} aria-label="Refresh">
            ↻
          </Button>
          <Button variant="primary" size="sm" onClick={onOpenCreateSchema}>
            + Schema
          </Button>
        </div>
      </div>

      {error && (
        <div className="m-2 rounded border border-danger/30 bg-red-50 p-2 text-xs text-danger">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto py-2">
        {loading && schemas.length === 0 ? (
          <div className="p-4 text-center text-xs text-text-secondary">Đang tải schemas...</div>
        ) : (
          <ul className="space-y-0.5">
            {schemas.map((s) => {
              const isExp = !!expanded[s.name];
              const isSchemaSelected = selected?.schema === s.name && !selected.table;
              const rels = relations[s.name] || [];

              return (
                <li key={s.name}>
                  <div
                    onClick={() => {
                      toggleExpand(s.name);
                      onSelect({ schema: s.name });
                    }}
                    className={`flex cursor-pointer items-center justify-between px-3 py-1.5 text-xs transition-colors ${
                      isSchemaSelected
                        ? "bg-blue-50 font-semibold text-primary"
                        : "text-text-primary hover:bg-bg"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="text-text-secondary">{isExp ? "▼" : "▶"}</span>
                      <span className="truncate">{s.name}</span>
                      {s.is_protected && (
                        <span className="rounded bg-gray-100 px-1 py-0.2 text-[10px] text-text-secondary">
                          protected
                        </span>
                      )}
                    </div>
                    <NodeMenu
                      items={[
                        { label: "+ Tạo bảng", onClick: () => onOpenCreateTable(s.name) },
                        { label: "+ Tạo view", onClick: () => onOpenCreateView(s.name) },
                        {
                          label: "Xóa schema",
                          danger: true,
                          disabled: s.is_protected,
                          onClick: () => onOpenDropSchema(s.name),
                        },
                      ]}
                    />
                  </div>

                  {isExp && (
                    <ul className="ml-4 space-y-0.5 border-l border-border pl-2">
                      {rels.map((r) => {
                        const isRelSelected =
                          selected?.schema === s.name && selected?.table === r.name;
                        return (
                          <li
                            key={r.name}
                            onClick={() =>
                              onSelect({ schema: s.name, table: r.name, type: r.type })
                            }
                            className={`flex cursor-pointer items-center justify-between rounded px-2 py-1 text-xs transition-colors ${
                              isRelSelected
                                ? "bg-blue-50 font-medium text-primary"
                                : "text-text-secondary hover:bg-bg hover:text-text-primary"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 truncate">
                              <span className="text-[11px]">
                                {r.type === "view" ? "👁" : "⊞"}
                              </span>
                              <span className="truncate">{r.name}</span>
                            </div>
                            <NodeMenu
                              items={
                                r.type === "table"
                                  ? [
                                      {
                                        label: "Thêm dữ liệu",
                                        onClick: () => onOpenInsertRow(s.name, r.name),
                                      },
                                      {
                                        label: "Xóa bảng",
                                        danger: true,
                                        onClick: () =>
                                          onOpenDropRelation(s.name, r.name, "table"),
                                      },
                                    ]
                                  : [
                                      {
                                        label: "Xóa view",
                                        danger: true,
                                        onClick: () => onOpenDropRelation(s.name, r.name, "view"),
                                      },
                                    ]
                              }
                            />
                          </li>
                        );
                      })}
                      {rels.length === 0 && (
                        <li className="px-2 py-1 text-[11px] text-text-disabled">
                          (Không có bảng/view)
                        </li>
                      )}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Lint and Typecheck**

Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/postgres/NodeMenu.tsx frontend/src/components/postgres/SchemaTree.tsx
git commit -m "feat(ui): implement postgres schema tree and node action menu"
```

---

### Task 9: Frontend Catalog Tabs (Preview, Overview, Schema, DDL, Import CSV)

**Files:**
- Create: `frontend/src/components/postgres/CatalogTabs.tsx`
- Create: `frontend/src/components/postgres/PreviewTab.tsx`
- Create: `frontend/src/components/postgres/OverviewTab.tsx`
- Create: `frontend/src/components/postgres/SchemaTab.tsx`
- Create: `frontend/src/components/postgres/DdlTab.tsx`

**Interfaces:**
- Produces: `<CatalogTabs />` tab bar with active border, disabled import CSV tab.
- Produces: `<PreviewTab />`, `<OverviewTab />`, `<SchemaTab />`, `<DdlTab />`.

- [ ] **Step 1: Create `frontend/src/components/postgres/CatalogTabs.tsx`**

```typescript
"use client";

export type TabKey = "preview" | "overview" | "schema" | "ddl" | "import";

export function CatalogTabs({
  activeTab,
  onTabChange,
}: {
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
}) {
  const tabs: { key: TabKey; label: string; disabled?: boolean; title?: string }[] = [
    { key: "preview", label: "Preview" },
    { key: "overview", label: "Overview" },
    { key: "schema", label: "Schema" },
    { key: "ddl", label: "DDL" },
    { key: "import", label: "Import CSV", disabled: true, title: "Sắp ra mắt" },
  ];

  return (
    <div className="flex border-b border-border">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          disabled={tab.disabled}
          title={tab.title}
          onClick={() => onTabChange(tab.key)}
          className={`flex min-h-target-md items-center px-4 text-sm font-medium transition-colors ${
            tab.disabled
              ? "cursor-not-allowed text-text-disabled"
              : activeTab === tab.key
              ? "border-b-2 border-primary text-primary"
              : "text-text-secondary hover:text-text-primary"
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
```

- [ ] **Step 2: Create `frontend/src/components/postgres/PreviewTab.tsx`**

```typescript
"use client";

import { useEffect, useState } from "react";
import { Table, TableHeader, TableRow, TableHeadCell, TableCell } from "@/components/ui/Table";
import { Button } from "@/components/ui/Button";
import { pgPreview, pgColumns, PgPreview, PgColumn, describePgError } from "@/lib/pgApi";

export function PreviewTab({
  schema,
  table,
  onOpenInsertRow,
}: {
  schema: string;
  table: string;
  onOpenInsertRow: () => void;
}) {
  const [data, setData] = useState<PgPreview | null>(null);
  const [columns, setColumns] = useState<PgColumn[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadData = () => {
    setLoading(true);
    setError("");
    Promise.all([pgPreview(schema, table, 100), pgColumns(schema, table)])
      .then(([previewData, cols]) => {
        setData(previewData);
        setColumns(cols);
      })
      .catch((e) => setError(describePgError(e)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadData();
  }, [schema, table]);

  const colTypeMap = new Map(columns.map((c) => [c.name, c.data_type]));

  return (
    <div className="space-y-4 pt-4">
      <div className="flex items-center justify-between">
        <div className="text-xs text-text-secondary">
          {data ? `Hiển thị ${data.rows.length} dòng dữ liệu mẫu (tối đa 100)` : ""}
          {data?.truncated && " — dữ liệu đã bị cắt bớt"}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={loadData}>
            ↻ Làm mới
          </Button>
          <Button variant="primary" size="sm" onClick={onOpenInsertRow}>
            + Thêm dữ liệu
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded border border-danger/30 bg-red-50 p-3 text-xs text-danger">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-sm text-text-secondary">Đang tải dữ liệu...</div>
      ) : data && data.columns.length > 0 ? (
        <Table>
          <TableHeader>
            <tr>
              {data.columns.map((col) => (
                <TableHeadCell key={col}>
                  <div className="flex flex-col">
                    <span>{col}</span>
                    <span className="text-[10px] font-normal lowercase text-text-secondary">
                      {colTypeMap.get(col) || ""}
                    </span>
                  </div>
                </TableHeadCell>
              ))}
            </tr>
          </TableHeader>
          <tbody>
            {data.rows.map((row, rIdx) => (
              <TableRow key={rIdx}>
                {row.map((val, cIdx) => (
                  <TableCell key={cIdx}>
                    {val === null ? (
                      <span className="italic text-text-disabled">NULL</span>
                    ) : (
                      String(val)
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {data.rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={data.columns.length} className="text-center italic text-text-secondary">
                  Bảng chưa có dòng dữ liệu nào.
                </TableCell>
              </TableRow>
            )}
          </tbody>
        </Table>
      ) : (
        <div className="p-8 text-center text-sm text-text-secondary">Không có cột nào.</div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Create `frontend/src/components/postgres/OverviewTab.tsx`**

```typescript
"use client";

import { useEffect, useState } from "react";
import { pgOverview, PgOverview, describePgError } from "@/lib/pgApi";
import { formatBytes, formatNumber } from "@/lib/format";

export function OverviewTab({ schema, table }: { schema: string; table: string }) {
  const [data, setData] = useState<PgOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    pgOverview(schema, table)
      .then(setData)
      .catch((e) => setError(describePgError(e)))
      .finally(() => setLoading(false));
  }, [schema, table]);

  if (loading) return <div className="p-8 text-center text-sm text-text-secondary">Đang tải thông tin...</div>;
  if (error) return <div className="p-4 text-xs text-danger">{error}</div>;
  if (!data) return null;

  return (
    <div className="max-w-2xl space-y-6 pt-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-lg border border-border bg-surface p-4 shadow-sm">
          <div className="text-xs uppercase text-text-secondary">Số lượng dòng</div>
          <div className="mt-1 text-2xl font-bold text-text-primary">
            {data.exact_row_count !== null
              ? formatNumber(data.exact_row_count)
              : data.row_estimate !== null
              ? `${formatNumber(data.row_estimate)} (ước lượng)`
              : "— (View)"}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-surface p-4 shadow-sm">
          <div className="text-xs uppercase text-text-secondary">Dung lượng lưu trữ</div>
          <div className="mt-1 text-2xl font-bold text-text-primary">
            {data.total_size_bytes !== null ? formatBytes(data.total_size_bytes) : "— (View)"}
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h4 className="mb-3 text-xs font-semibold uppercase text-text-secondary">Thuộc tính hệ thống</h4>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-text-secondary">Loại đối tượng:</dt>
          <dd className="font-medium uppercase text-text-primary">{data.type}</dd>
          <dt className="text-text-secondary">Schema:</dt>
          <dd className="font-medium text-text-primary">{schema}</dd>
          <dt className="text-text-secondary">Tên bảng/view:</dt>
          <dd className="font-medium text-text-primary">{table}</dd>
          <dt className="text-text-secondary">Owner:</dt>
          <dd className="font-medium text-text-primary">{data.owner}</dd>
        </dl>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Create `frontend/src/components/postgres/SchemaTab.tsx`**

```typescript
"use client";

import { useEffect, useState } from "react";
import { Table, TableHeader, TableRow, TableHeadCell, TableCell } from "@/components/ui/Table";
import { pgColumns, PgColumn, describePgError } from "@/lib/pgApi";

export function SchemaTab({ schema, table }: { schema: string; table: string }) {
  const [columns, setColumns] = useState<PgColumn[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    pgColumns(schema, table)
      .then(setColumns)
      .catch((e) => setError(describePgError(e)))
      .finally(() => setLoading(false));
  }, [schema, table]);

  if (loading) return <div className="p-8 text-center text-sm text-text-secondary">Đang tải cấu trúc schema...</div>;
  if (error) return <div className="p-4 text-xs text-danger">{error}</div>;

  return (
    <div className="space-y-4 pt-4">
      <Table>
        <TableHeader>
          <tr>
            <TableHeadCell>#</TableHeadCell>
            <TableHeadCell>Tên cột</TableHeadCell>
            <TableHeadCell>Kiểu dữ liệu</TableHeadCell>
            <TableHeadCell>Nullable</TableHeadCell>
            <TableHeadCell>Default</TableHeadCell>
            <TableHeadCell>Primary Key</TableHeadCell>
          </tr>
        </TableHeader>
        <tbody>
          {columns.map((c) => (
            <TableRow key={c.ordinal}>
              <TableCell className="text-text-secondary">{c.ordinal}</TableCell>
              <TableCell className="font-medium text-text-primary">{c.name}</TableCell>
              <TableCell className="font-mono text-xs text-primary">{c.data_type}</TableCell>
              <TableCell>{c.nullable ? "YES" : "NO"}</TableCell>
              <TableCell className="font-mono text-xs text-text-secondary">{c.default || "—"}</TableCell>
              <TableCell>
                {c.is_primary_key && (
                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-xs font-semibold text-primary">
                    PK
                  </span>
                )}
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
```

- [ ] **Step 5: Create `frontend/src/components/postgres/DdlTab.tsx`**

```typescript
"use client";

import { useEffect, useState } from "react";
import MonacoYaml from "@/components/MonacoYaml";
import { pgDdl, describePgError } from "@/lib/pgApi";

export function DdlTab({ schema, table }: { schema: string; table: string }) {
  const [ddl, setDdl] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    pgDdl(schema, table)
      .then(setDdl)
      .catch((e) => setError(describePgError(e)))
      .finally(() => setLoading(false));
  }, [schema, table]);

  if (loading) return <div className="p-8 text-center text-sm text-text-secondary">Đang tải câu lệnh DDL...</div>;
  if (error) return <div className="p-4 text-xs text-danger">{error}</div>;

  return (
    <div className="pt-4">
      <div className="overflow-hidden rounded-lg border border-border bg-surface p-1 shadow-sm">
        <MonacoYaml value={ddl} language="sql" height={450} />
      </div>
    </div>
  );
}
```

- [ ] **Step 6: Lint and Typecheck**

Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add frontend/src/components/postgres/CatalogTabs.tsx frontend/src/components/postgres/PreviewTab.tsx frontend/src/components/postgres/OverviewTab.tsx frontend/src/components/postgres/SchemaTab.tsx frontend/src/components/postgres/DdlTab.tsx
git commit -m "feat(ui): implement postgres catalog tabs preview overview schema ddl"
```

---

### Task 10: Frontend DDL/DML Dialogs (Create Schema/Table/View, Insert Row, Drop Schema)

**Files:**
- Create: `frontend/src/components/postgres/CreateSchemaDialog.tsx`
- Create: `frontend/src/components/postgres/CreateTableDialog.tsx`
- Create: `frontend/src/components/postgres/CreateViewDialog.tsx`
- Create: `frontend/src/components/postgres/InsertRowDialog.tsx`
- Create: `frontend/src/components/postgres/DropSchemaDialog.tsx`

**Interfaces:**
- Produces: 5 Dialog components supporting all V1 write operations with validation.

- [ ] **Step 1: Create `frontend/src/components/postgres/CreateSchemaDialog.tsx`**

```typescript
"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { pgCreateSchema, describePgError } from "@/lib/pgApi";

export function CreateSchemaDialog({
  isOpen,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setLoading(true);
    setError("");
    try {
      await pgCreateSchema(name.trim());
      setName("");
      onSuccess(name.trim());
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Tạo Schema Mới">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField
          label="Tên Schema"
          required
          error={error}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value.toLowerCase())}
            placeholder="vd: analytics_dev"
            pattern="^[a-z_][a-z0-9_]*$"
            title="Bắt đầu bằng chữ thường hoặc _, chỉ chứa a-z, 0-9, _"
          />
        </FormField>
        <p className="text-xs text-text-secondary">
          Quy tắc đặt tên: chữ thường, số và dấu gạch dưới (regex: ^[a-z_][a-z0-9_]*$).
        </p>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} type="button">
            Hủy
          </Button>
          <Button variant="primary" type="submit" disabled={loading || !name.trim()}>
            {loading ? "Đang tạo..." : "Tạo Schema"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
```

- [ ] **Step 2: Create `frontend/src/components/postgres/CreateTableDialog.tsx`**

```typescript
"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { pgCreateTable, describePgError } from "@/lib/pgApi";

const ALLOWED_TYPES = [
  "text",
  "varchar",
  "integer",
  "bigint",
  "numeric",
  "double precision",
  "boolean",
  "date",
  "timestamp",
  "timestamptz",
  "jsonb",
  "uuid",
];

interface ColumnState {
  name: string;
  data_type: string;
  nullable: boolean;
  primary_key: boolean;
}

export function CreateTableDialog({
  isOpen,
  schema,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  schema: string;
  onClose: () => void;
  onSuccess: (tableName: string) => void;
}) {
  const [tableName, setTableName] = useState("");
  const [columns, setColumns] = useState<ColumnState[]>([
    { name: "id", data_type: "bigint", nullable: false, primary_key: true },
  ]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const addColumn = () => {
    setColumns([...columns, { name: "", data_type: "text", nullable: true, primary_key: false }]);
  };

  const removeColumn = (index: number) => {
    if (columns.length === 1) return;
    setColumns(columns.filter((_, idx) => idx !== index));
  };

  const updateColumn = (index: number, patch: Partial<ColumnState>) => {
    setColumns(columns.map((c, idx) => (idx === index ? { ...c, ...patch } : c)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableName.trim()) return;
    setLoading(true);
    setError("");
    try {
      await pgCreateTable(schema, tableName.trim(), columns);
      setTableName("");
      onSuccess(tableName.trim());
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Tạo Bảng Mới trong schema "${schema}"`} size="lg">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Tên Bảng" required error={error}>
          <Input
            value={tableName}
            onChange={(e) => setTableName(e.target.value.toLowerCase())}
            placeholder="vd: monthly_reports"
            pattern="^[a-z_][a-z0-9_]*$"
          />
        </FormField>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium text-text-primary">Danh sách Cột</label>
            <Button variant="ghost" size="sm" type="button" onClick={addColumn}>
              + Thêm Cột
            </Button>
          </div>

          <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
            {columns.map((col, idx) => (
              <div key={idx} className="flex items-center gap-2 rounded border border-border p-2">
                <Input
                  value={col.name}
                  onChange={(e) => updateColumn(idx, { name: e.target.value.toLowerCase() })}
                  placeholder="tên_cột"
                  className="h-8 flex-1"
                  required
                />
                <select
                  value={col.data_type}
                  onChange={(e) => updateColumn(idx, { data_type: e.target.value })}
                  className="h-8 rounded border border-border bg-surface px-2 text-xs"
                >
                  {ALLOWED_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    checked={col.nullable}
                    onChange={(e) => updateColumn(idx, { nullable: e.target.checked })}
                  />
                  Null
                </label>
                <label className="flex items-center gap-1 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    checked={col.primary_key}
                    onChange={(e) => updateColumn(idx, { primary_key: e.target.checked })}
                  />
                  PK
                </label>
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => removeColumn(idx)}
                  disabled={columns.length === 1}
                  className="size-7 p-0 text-danger"
                >
                  ✕
                </Button>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} type="button">
            Hủy
          </Button>
          <Button variant="primary" type="submit" disabled={loading || !tableName.trim()}>
            {loading ? "Đang tạo..." : "Tạo Bảng"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
```

- [ ] **Step 3: Create `frontend/src/components/postgres/CreateViewDialog.tsx`**

```typescript
"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import MonacoYaml from "@/components/MonacoYaml";
import { pgCreateView, describePgError } from "@/lib/pgApi";

export function CreateViewDialog({
  isOpen,
  schema,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  schema: string;
  onClose: () => void;
  onSuccess: (viewName: string) => void;
}) {
  const [viewName, setViewName] = useState("");
  const [sql, setSql] = useState("SELECT 1 AS col;");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewName.trim() || !sql.trim()) return;
    setLoading(true);
    setError("");
    try {
      await pgCreateView(schema, viewName.trim(), sql);
      setViewName("");
      onSuccess(viewName.trim());
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Tạo View Mới trong schema "${schema}"`} size="lg">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Tên View" required error={error}>
          <Input
            value={viewName}
            onChange={(e) => setViewName(e.target.value.toLowerCase())}
            placeholder="vd: active_customers_view"
            pattern="^[a-z_][a-z0-9_]*$"
          />
        </FormField>

        <FormField label="SQL Query (SELECT / WITH)" required>
          <div className="overflow-hidden rounded border border-border">
            <MonacoYaml value={sql} onChange={setSql} language="sql" height={220} />
          </div>
        </FormField>

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} type="button">
            Hủy
          </Button>
          <Button variant="primary" type="submit" disabled={loading || !viewName.trim()}>
            {loading ? "Đang tạo..." : "Tạo View"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
```

- [ ] **Step 4: Create `frontend/src/components/postgres/InsertRowDialog.tsx`**

```typescript
"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { pgColumns, pgInsertRow, PgColumn, describePgError } from "@/lib/pgApi";

export function InsertRowDialog({
  isOpen,
  schema,
  table,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  schema: string;
  table: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [columns, setColumns] = useState<PgColumn[]>([]);
  const [formValues, setFormValues] = useState<Record<string, any>>({});
  const [nullFlags, setNullFlags] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isOpen) {
      pgColumns(schema, table)
        .then((cols) => {
          setColumns(cols);
          setFormValues({});
          setNullFlags({});
        })
        .catch((e) => setError(describePgError(e)));
    }
  }, [isOpen, schema, table]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    const payload: Record<string, any> = {};
    for (const col of columns) {
      if (nullFlags[col.name]) {
        payload[col.name] = null;
      } else if (formValues[col.name] !== undefined && formValues[col.name] !== "") {
        payload[col.name] = formValues[col.name];
      }
    }

    try {
      await pgInsertRow(schema, table, payload);
      onSuccess();
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Thêm Dòng Dữ Liệu vào "${schema}.${table}"`} size="md">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && <div className="text-xs text-danger">{error}</div>}

        <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
          {columns.map((col) => (
            <FormField
              key={col.name}
              label={`${col.name} (${col.data_type})`}
              required={!col.nullable && !col.default}
            >
              <div className="flex items-center gap-2">
                {col.data_type === "boolean" ? (
                  <select
                    disabled={nullFlags[col.name]}
                    value={formValues[col.name] ?? ""}
                    onChange={(e) =>
                      setFormValues({ ...formValues, [col.name]: e.target.value === "true" })
                    }
                    className="h-10 flex-1 rounded-md border border-border bg-surface px-3 text-sm"
                  >
                    <option value="">(Mặc định / Không chọn)</option>
                    <option value="true">true</option>
                    <option value="false">false</option>
                  </select>
                ) : (
                  <Input
                    disabled={nullFlags[col.name]}
                    value={formValues[col.name] ?? ""}
                    onChange={(e) =>
                      setFormValues({ ...formValues, [col.name]: e.target.value })
                    }
                    placeholder={col.default ? `Default: ${col.default}` : ""}
                  />
                )}

                {col.nullable && (
                  <label className="flex items-center gap-1 text-xs text-text-secondary">
                    <input
                      type="checkbox"
                      checked={!!nullFlags[col.name]}
                      onChange={(e) =>
                        setNullFlags({ ...nullFlags, [col.name]: e.target.checked })
                      }
                    />
                    NULL
                  </label>
                )}
              </div>
            </FormField>
          ))}
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} type="button">
            Hủy
          </Button>
          <Button variant="primary" type="submit" disabled={loading}>
            {loading ? "Đang lưu..." : "Chèn Dữ Liệu"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
```

- [ ] **Step 5: Create `frontend/src/components/postgres/DropSchemaDialog.tsx`**

```typescript
"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { pgDropSchema, describePgError } from "@/lib/pgApi";

export function DropSchemaDialog({
  isOpen,
  schema,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  schema: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [confirmText, setConfirmText] = useState("");
  const [cascade, setCascade] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const isMatch = confirmText === schema;

  const handleDrop = async () => {
    if (!isMatch) return;
    setLoading(true);
    setError("");
    try {
      await pgDropSchema(schema, cascade);
      setConfirmText("");
      onSuccess();
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Xóa Schema "${schema}"`}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-text-secondary">
          Hành động này sẽ xóa schema <strong>{schema}</strong> khỏi database. Dữ liệu bên trong không thể khôi phục.
        </p>

        {error && <div className="text-xs text-danger">{error}</div>}

        <label className="flex items-center gap-2 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-warning">
          <input
            type="checkbox"
            checked={cascade}
            onChange={(e) => setCascade(e.target.checked)}
          />
          CASCADE: Xóa tất cả các bảng và view phụ thuộc bên trong schema này.
        </label>

        <FormField label={`Gõ "${schema}" để xác nhận`}>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={schema}
          />
        </FormField>

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Hủy
          </Button>
          <Button variant="danger" disabled={!isMatch || loading} onClick={handleDrop}>
            {loading ? "Đang xóa..." : "Xóa Schema"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
```

- [ ] **Step 6: Lint and Typecheck**

Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add frontend/src/components/postgres/CreateSchemaDialog.tsx frontend/src/components/postgres/CreateTableDialog.tsx frontend/src/components/postgres/CreateViewDialog.tsx frontend/src/components/postgres/InsertRowDialog.tsx frontend/src/components/postgres/DropSchemaDialog.tsx
git commit -m "feat(ui): implement DDL and DML dialogs for postgres catalog"
```

---

### Task 11: Page `/postgres` Integration & Documentation Update

**Files:**
- Create: `frontend/src/app/postgres/page.tsx`
- Modify: `SECURITY.md:1-80`

**Interfaces:**
- Produces: `/postgres` route integrating tree, breadcrumbs, 5 tabs, modal dialogs, and toast notifications.
- Produces: Documented security boundary extension in `SECURITY.md`.

- [ ] **Step 1: Create `frontend/src/app/postgres/page.tsx`**

```typescript
"use client";

import { useState } from "react";
import { SchemaTree, SelectedNode } from "@/components/postgres/SchemaTree";
import { CatalogTabs, TabKey } from "@/components/postgres/CatalogTabs";
import { PreviewTab } from "@/components/postgres/PreviewTab";
import { OverviewTab } from "@/components/postgres/OverviewTab";
import { SchemaTab } from "@/components/postgres/SchemaTab";
import { DdlTab } from "@/components/postgres/DdlTab";
import { CreateSchemaDialog } from "@/components/postgres/CreateSchemaDialog";
import { CreateTableDialog } from "@/components/postgres/CreateTableDialog";
import { CreateViewDialog } from "@/components/postgres/CreateViewDialog";
import { InsertRowDialog } from "@/components/postgres/InsertRowDialog";
import { DropSchemaDialog } from "@/components/postgres/DropSchemaDialog";
import { ConfirmDangerDialog } from "@/components/ui/ConfirmDangerDialog";
import { useToast } from "@/components/ui/Toast";
import { pgDropTable, pgDropView, describePgError } from "@/lib/pgApi";

export default function PostgresPage() {
  const [selected, setSelected] = useState<SelectedNode | null>({ schema: "raw" });
  const [activeTab, setActiveTab] = useState<TabKey>("preview");
  const [treeVersion, setTreeVersion] = useState(0);

  // Dialog States
  const [isCreateSchemaOpen, setIsCreateSchemaOpen] = useState(false);
  const [createTableSchema, setCreateTableSchema] = useState<string | null>(null);
  const [createViewSchema, setCreateViewSchema] = useState<string | null>(null);
  const [dropSchemaName, setDropSchemaName] = useState<string | null>(null);
  const [dropRel, setDropRel] = useState<{ schema: string; name: string; type: "table" | "view" } | null>(null);
  const [insertRowTarget, setInsertRowTarget] = useState<{ schema: string; table: string } | null>(null);

  const { showToast } = useToast();

  const bumpTree = () => setTreeVersion((v) => v + 1);

  const handleDropRelationConfirm = async () => {
    if (!dropRel) return;
    try {
      if (dropRel.type === "table") {
        await pgDropTable(dropRel.schema, dropRel.name);
      } else {
        await pgDropView(dropRel.schema, dropRel.name);
      }
      showToast(`Đã xóa ${dropRel.type} ${dropRel.name}`, "success");
      bumpTree();
      if (selected?.table === dropRel.name) {
        setSelected({ schema: dropRel.schema });
      }
    } catch (e) {
      showToast(describePgError(e), "error");
    } finally {
      setDropRel(null);
    }
  };

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Cột Tree bên trái */}
      <aside className="sticky top-0 h-screen w-72 shrink-0 overflow-y-auto border-r border-border bg-surface">
        <SchemaTree
          selected={selected}
          onSelect={setSelected}
          treeVersion={treeVersion}
          onOpenCreateSchema={() => setIsCreateSchemaOpen(true)}
          onOpenCreateTable={(s) => setCreateTableSchema(s)}
          onOpenCreateView={(s) => setCreateViewSchema(s)}
          onOpenDropSchema={(s) => setDropSchemaName(s)}
          onOpenDropRelation={(s, n, t) => setDropRel({ schema: s, name: n, type: t })}
          onOpenInsertRow={(s, t) => setInsertRowTarget({ schema: s, table: t })}
        />
      </aside>

      {/* Panel chính bên phải */}
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto px-6 py-6">
        {selected ? (
          <div className="space-y-4">
            {/* Breadcrumbs & Title */}
            <div>
              <div className="text-xs text-text-secondary">
                <span>Database</span> / <span>{selected.schema}</span>
                {selected.table && <span> / {selected.table}</span>}
              </div>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-text-primary">
                {selected.table ? selected.table : selected.schema}
              </h1>
            </div>

            {selected.table ? (
              <>
                <CatalogTabs activeTab={activeTab} onTabChange={setActiveTab} />
                {activeTab === "preview" && (
                  <PreviewTab
                    schema={selected.schema}
                    table={selected.table}
                    onOpenInsertRow={() =>
                      setInsertRowTarget({ schema: selected.schema, table: selected.table! })
                    }
                  />
                )}
                {activeTab === "overview" && (
                  <OverviewTab schema={selected.schema} table={selected.table} />
                )}
                {activeTab === "schema" && (
                  <SchemaTab schema={selected.schema} table={selected.table} />
                )}
                {activeTab === "ddl" && (
                  <DdlTab schema={selected.schema} table={selected.table} />
                )}
              </>
            ) : (
              <div className="rounded-lg border border-border bg-surface p-8 text-center text-text-secondary">
                Chọn một bảng hoặc view ở cây bên trái để xem dữ liệu preview, cấu trúc schema và câu lệnh DDL.
              </div>
            )}
          </div>
        ) : (
          <div className="p-8 text-center text-text-secondary">
            Chọn một schema ở cây bên trái để bắt đầu khám phá.
          </div>
        )}
      </main>

      {/* Dialogs */}
      <CreateSchemaDialog
        isOpen={isCreateSchemaOpen}
        onClose={() => setIsCreateSchemaOpen(false)}
        onSuccess={(name) => {
          showToast(`Đã tạo schema ${name}`, "success");
          bumpTree();
          setSelected({ schema: name });
        }}
      />

      {createTableSchema && (
        <CreateTableDialog
          isOpen={true}
          schema={createTableSchema}
          onClose={() => setCreateTableSchema(null)}
          onSuccess={(tName) => {
            showToast(`Đã tạo bảng ${tName}`, "success");
            bumpTree();
            setSelected({ schema: createTableSchema, table: tName, type: "table" });
          }}
        />
      )}

      {createViewSchema && (
        <CreateViewDialog
          isOpen={true}
          schema={createViewSchema}
          onClose={() => setCreateViewSchema(null)}
          onSuccess={(vName) => {
            showToast(`Đã tạo view ${vName}`, "success");
            bumpTree();
            setSelected({ schema: createViewSchema, table: vName, type: "view" });
          }}
        />
      )}

      {dropSchemaName && (
        <DropSchemaDialog
          isOpen={true}
          schema={dropSchemaName}
          onClose={() => setDropSchemaName(null)}
          onSuccess={() => {
            showToast(`Đã xóa schema ${dropSchemaName}`, "success");
            bumpTree();
            if (selected?.schema === dropSchemaName) {
              setSelected(null);
            }
          }}
        />
      )}

      {insertRowTarget && (
        <InsertRowDialog
          isOpen={true}
          schema={insertRowTarget.schema}
          table={insertRowTarget.table}
          onClose={() => setInsertRowTarget(null)}
          onSuccess={() => {
            showToast("Đã chèn dữ liệu thành công", "success");
            // Tab preview sẽ tự trigger reload khi mount lại hoặc state đổi
            setActiveTab("preview");
          }}
        />
      )}

      {dropRel && (
        <ConfirmDangerDialog
          isOpen={true}
          onClose={() => setDropRel(null)}
          onConfirm={handleDropRelationConfirm}
          title={`Xóa ${dropRel.type} "${dropRel.name}"`}
          description={`Bạn có chắc chắn muốn xóa ${dropRel.type} ${dropRel.name} khỏi schema ${dropRel.schema}? Dữ liệu sẽ bị mất vĩnh viễn.`}
          expectedInput={dropRel.name}
          confirmLabel={`Xác nhận xóa ${dropRel.type}`}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 2: Update `SECURITY.md`**

Thêm mục mô tả bề mặt API `/api/pg/*` và các biện pháp bảo vệ:
```markdown
### 6. Postgres Catalog & DDL/DML Surface (`/api/pg/*`)
- **Phân quyền Role**: `platform-api` kết nối bằng role `platform_user` (kế thừa `dlt_user` và `dbt_user`).
- **Bảo vệ Schema Hệ thống**: Chặn hoàn toàn thao tác DROP trên 6 schema quản lý (`raw`, `raw_staging`, `staging`, `intermediate`, `dwh`, `mart`) và các schema `pg_*`.
- **SQL Injection Defense**: Tất cả identifiers (schema, table, column) đều được quote qua `psycopg2.sql.Identifier`, các giá trị lọc qua `%s`. Kiểu dữ liệu cột được kiểm tra nghiêm ngặt theo allowlist.
- **View Query Safety**: Thân câu lệnh CREATE VIEW được kiểm tra để ngăn chặn query stacking (reject nếu có dấu `;`), chỉ chấp nhận bắt đầu bằng `SELECT` hoặc `WITH`.
- **Giới hạn Thời gian Truy vấn**: Statement timeout 10s cho toàn bộ kết nối của catalog.
```

- [ ] **Step 3: Frontend Lint & Typecheck**

Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS

- [ ] **Step 4: Backend Pytest**

Run: `pytest backend/platform/tests -v`
Expected: ALL PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/app/postgres/page.tsx SECURITY.md
git commit -m "feat(ui): integrate /postgres catalog page and update security documentation"
```

---

### Task 12: End-to-End Live Verification & Integration Test

**Files:**
- Test scripts and manual verification.

**Verification Steps:**
- [ ] **Step 1: Execute DB migration on existing volume**
  Run: `bash scripts/migrate_pg_platform_user.sh`
  Expected output: `PASS: platform_user migrated successfully`

- [ ] **Step 2: Verify PostgreSQL initialization**
  Run: `bash scripts/verify_pg_init.sh`
  Expected output: `PASS: pg init ok`

- [ ] **Step 3: Rebuild and restart stack**
  Run: `docker compose up -d --build platform-api platform-web`
  Expected output: Both services healthy

- [ ] **Step 4: Test API with curl**
  - List schemas: `curl -s http://localhost:8010/api/pg/schemas`
  - Negative test: `curl -s -X DELETE http://localhost:8010/api/pg/schemas/raw` (Expected: 403 Forbidden)
  - Lifecycle test: Create schema `test_tmp` -> Create table `tbl_test` -> Insert row -> Preview -> Drop table -> Drop schema

- [ ] **Step 5: Browser CDP / Visual Verification**
  - Verify Sidebar navigation on `http://localhost:3010` (active highlights across `/workspace`, `/dlt`, `/dbt`, `/pipelines`, `/postgres`).
  - Verify page `/postgres` browsing schemas `raw` and `mart`, all 4 working tabs, and disabled `Import CSV` tab.
  - Take screenshot for walkthrough report.
