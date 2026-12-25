from __future__ import annotations

import datetime
import logging
import math
import re
import threading
import uuid
from contextlib import contextmanager
from decimal import Decimal
from typing import Any

import psycopg2
import psycopg2.pool
from psycopg2 import sql
from psycopg2.extras import RealDictCursor

from app.core.config import get_settings, require_pg_creds

logger = logging.getLogger(__name__)

IDENT_RE = re.compile(r"^[a-z_][a-z0-9_]{0,62}$")
FORBIDDEN_SCHEMAS = {"pg_catalog", "information_schema", "pg_toast"}
PROTECTED_SCHEMAS = {"raw", "raw_staging", "raw_smoke", "staging", "dwh", "mart"}
HIDDEN_SCHEMAS = {"raw_staging", "raw_smoke_staging"}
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
    "vector",
    "ai.vector",
]
VECTOR_TYPE_RE = re.compile(r"^(?:ai\.)?vector\((?P<dimensions>[1-9][0-9]{0,3}|2000)\)$")
MAX_PREVIEW_LIMIT = 500
COUNT_EXACT_THRESHOLD = 100_000

_POOL: psycopg2.pool.ThreadedConnectionPool | None = None
_POOL_LOCK = threading.Lock()


def _get_pool() -> psycopg2.pool.ThreadedConnectionPool:
    global _POOL
    if _POOL is None:
        with _POOL_LOCK:
            if _POOL is None:
                settings = get_settings()
                host, port, dbname, user, password = require_pg_creds(settings)
                _POOL = psycopg2.pool.ThreadedConnectionPool(
                    minconn=1,
                    maxconn=10,
                    host=host,
                    port=port,
                    dbname=dbname,
                    user=user,
                    password=password,
                    connect_timeout=5,
                    options="-c statement_timeout=10000",
                )
    return _POOL


@contextmanager
def get_connection():
    pool = _get_pool()
    conn = None
    try:
        conn = pool.getconn()
        if conn.closed:
            try:
                pool.putconn(conn, close=True)
            except Exception as exc:
                logger.debug("Best-effort operation failed", exc_info=exc)
            conn = pool.getconn()
        conn.autocommit = True
        yield conn
    except psycopg2.OperationalError as e:
        logger.warning("Postgres connection operational error: %s. Closing connection.", e)
        if conn is not None:
            try:
                pool.putconn(conn, close=True)
            except Exception as exc:
                logger.debug("Best-effort operation failed", exc_info=exc)
            conn = None
        raise
    finally:
        if conn is not None:
            try:
                if not conn.closed:
                    conn.rollback()
            except Exception as exc:
                logger.debug("Best-effort operation failed", exc_info=exc)
            try:
                pool.putconn(conn)
            except Exception as exc:
                logger.debug("Best-effort operation failed", exc_info=exc)


def _validate_ident(name: str, kind: str = "identifier") -> str:
    if not name or not IDENT_RE.match(name):
        raise ValueError(
            f"Invalid {kind} name '{name}': must start with a letter/underscore and only contain alphanumeric characters or underscores (max 63 chars)."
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


SCHEMA_LAYER_ORDER = {
    "raw": 1,
    "raw_smoke": 2,
    "staging": 3,
    "dwh": 4,
    "mart": 5,
    "public": 99,
}


def list_schemas(include_hidden: bool = False) -> list[dict[str, Any]]:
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
            if not include_hidden:
                rows = [r for r in rows if r["nspname"] not in HIDDEN_SCHEMAS]
            return sorted(
                [
                    {
                        "name": r["nspname"],
                        "owner": r["owner"],
                        "is_protected": r["nspname"] in PROTECTED_SCHEMAS,
                    }
                    for r in rows
                ],
                key=lambda x: (SCHEMA_LAYER_ORDER.get(x["name"], 50), x["name"]),
            )


def _map_relkind(kind: str) -> str:
    if kind == "v":
        return "view"
    if kind == "m":
        return "materialized_view"
    if kind == "p":
        return "partitioned_table"
    return "table"


def list_relations(schema: str) -> list[dict[str, Any]]:
    _validate_ident(schema, "schema")
    if schema in FORBIDDEN_SCHEMAS or schema.startswith("pg_"):
        raise ValueError(f"Schema '{schema}' không được phép truy cập.")
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT c.relname, c.relkind, r.rolname AS owner
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                JOIN pg_roles r ON r.oid = c.relowner
                WHERE n.nspname = %s
                  AND c.relkind IN ('r', 'p', 'v', 'm')
                ORDER BY c.relname;
            """,
                (schema,),
            )
            rows = cur.fetchall()
            return [
                {
                    "name": r["relname"],
                    "type": _map_relkind(r["relkind"]),
                    "owner": r["owner"],
                }
                for r in rows
            ]


def _list_columns(conn: Any, schema: str, table: str) -> list[dict[str, Any]]:
    with conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(
            """
            SELECT
                a.attnum AS ordinal,
                a.attname AS name,
                format_type(a.atttypid, a.atttypmod) AS data_type,
                NOT a.attnotnull AS nullable,
                pg_get_expr(d.adbin, d.adrelid) AS default,
                COALESCE(i.indisprimary, false) AS is_primary_key,
                col_description(a.attrelid, a.attnum) AS description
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
        """,
            (schema, table),
        )
        rows = cur.fetchall()
        return [
            {
                "ordinal": r["ordinal"],
                "name": r["name"],
                "data_type": r["data_type"],
                "nullable": r["nullable"],
                "default": r["default"],
                "is_primary_key": r["is_primary_key"],
                "description": r["description"],
            }
            for r in rows
        ]


def list_columns(schema: str, table: str) -> list[dict[str, Any]]:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    with get_connection() as conn:
        return _list_columns(conn, schema, table)


def list_vector_relations() -> list[dict[str, Any]]:
    """Discover every user-facing pgvector column and its searchable context.

    This is catalog-driven deliberately: users may create vector tables without
    registering a hard-coded collection in the application.
    """
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("""
                SELECT n.nspname AS relation_schema, c.relname AS relation_name,
                       a.attname AS embedding_column,
                       format_type(a.atttypid, a.atttypmod) AS data_type,
                       obj_description(c.oid, 'pg_class') AS description,
                       col_description(c.oid, a.attnum) AS embedding_description,
                       COALESCE(pk.column_name, fallback.column_name) AS id_column,
                       idx.index_name, idx.access_method, idx.opclass
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                JOIN pg_attribute a ON a.attrelid = c.oid
                LEFT JOIN LATERAL (
                    SELECT pa.attname AS column_name
                    FROM pg_index pi
                    JOIN unnest(pi.indkey) WITH ORDINALITY k(attnum, ordinality) ON TRUE
                    JOIN pg_attribute pa ON pa.attrelid = c.oid AND pa.attnum = k.attnum
                    WHERE pi.indrelid = c.oid AND pi.indisprimary
                    ORDER BY k.ordinality LIMIT 1
                ) pk ON TRUE
                LEFT JOIN LATERAL (
                    SELECT pa.attname AS column_name
                    FROM pg_attribute pa
                    WHERE pa.attrelid = c.oid AND pa.attnum > 0 AND NOT pa.attisdropped
                    ORDER BY pa.attnum LIMIT 1
                ) fallback ON TRUE
                LEFT JOIN LATERAL (
                    SELECT ic.relname AS index_name, am.amname AS access_method, opc.opcname AS opclass
                    FROM pg_index pi
                    JOIN pg_class ic ON ic.oid = pi.indexrelid
                    JOIN pg_am am ON am.oid = ic.relam
                    LEFT JOIN pg_opclass opc ON opc.oid = pi.indclass[0]
                    WHERE pi.indrelid = c.oid
                      AND a.attnum = ANY(pi.indkey)
                      AND am.amname IN ('hnsw', 'ivfflat')
                    LIMIT 1
                ) idx ON TRUE
                WHERE c.relkind IN ('r', 'p', 'm')
                  AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'raw_staging', 'raw_smoke', 'raw_smoke_staging')
                  AND a.attnum > 0 AND NOT a.attisdropped
                  AND format_type(a.atttypid, a.atttypmod) LIKE '%vector%'
                ORDER BY n.nspname, c.relname, a.attnum;
            """)
            rows = []
            for row in cur.fetchall():
                item = dict(row)
                match = VECTOR_TYPE_RE.match(item["data_type"])
                # PostgreSQL has internal int2vector/oidvector catalog types;
                # they are not pgvector embeddings and must never be searchable.
                if match:
                    item["dimensions"] = int(match.group("dimensions"))
                    rows.append(item)
            return rows


def _normalize_column_type(data_type: str) -> str:
    dtype = data_type.lower().strip()
    vector_match = VECTOR_TYPE_RE.match(dtype)
    if vector_match:
        # pgvector is installed in schema ai in this platform; store a qualified
        # type so CREATE TABLE works regardless of connection search_path.
        return f"ai.vector({vector_match.group('dimensions')})"
    if dtype not in ALLOWED_COLUMN_TYPES:
        raise ValueError(
            f"Column data type '{dtype}' is not permitted. Allowed: {ALLOWED_COLUMN_TYPES} or vector(1..2000)"
        )
    if dtype == "vector":
        raise ValueError("Vector columns must declare dimensions, for example vector(1536).")
    return dtype


def _list_indexes(conn: Any, schema: str, table: str) -> list[dict[str, Any]]:
    with conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(
            """
            SELECT
                c.relname AS name,
                am.amname AS access_method,
                i.indisunique AS is_unique,
                i.indisprimary AS is_primary,
                i.indisvalid AS is_valid,
                pg_get_indexdef(i.indexrelid) AS definition,
                pg_relation_size(i.indexrelid) AS size_bytes,
                opc.opcname AS opclass
            FROM pg_index i
            JOIN pg_class c ON c.oid = i.indexrelid
            JOIN pg_class t ON t.oid = i.indrelid
            JOIN pg_namespace n ON n.oid = t.relnamespace
            JOIN pg_am am ON am.oid = c.relam
            LEFT JOIN pg_opclass opc ON opc.oid = i.indclass[0]
            WHERE n.nspname = %s AND t.relname = %s
            ORDER BY c.relname;
        """,
            (schema, table),
        )
        rows = cur.fetchall()
        return [
            {
                "name": r["name"],
                "access_method": r["access_method"],
                "is_unique": r["is_unique"],
                "is_primary": r["is_primary"],
                "is_valid": r["is_valid"],
                "definition": r["definition"],
                "size_bytes": r["size_bytes"],
                "opclass": r["opclass"],
            }
            for r in rows
        ]


def list_indexes(schema: str, table: str) -> list[dict[str, Any]]:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    with get_connection() as conn:
        return _list_indexes(conn, schema, table)


ALLOWED_INDEX_METHODS = {"btree", "gin", "gist", "brin", "hnsw", "ivfflat", "hash"}


def create_index(
    schema: str,
    table: str,
    index_name: str,
    columns: list[str],
    method: str = "btree",
    is_unique: bool = False,
    opclass: str | None = None,
) -> dict[str, Any]:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    _validate_ident(index_name, "index_name")
    if not columns:
        raise ValueError("At least one column must be specified for index creation.")
    for col in columns:
        _validate_ident(col, "column")

    method_lower = method.lower()
    if method_lower not in ALLOWED_INDEX_METHODS:
        raise ValueError(f"Unsupported index method: {method}. Allowed: {', '.join(sorted(ALLOWED_INDEX_METHODS))}")

    if is_unique and method_lower in {"hnsw", "ivfflat", "brin", "gin"}:
        raise ValueError(f"Index method '{method}' does not support UNIQUE constraint.")

    unique_clause = sql.SQL("UNIQUE ") if is_unique else sql.SQL("")

    col_elements = []
    for col in columns:
        if method_lower in {"hnsw", "ivfflat"}:
            opc = (opclass or "vector_cosine_ops").strip()
            if "." not in opc:
                col_elements.append(sql.SQL("{} ai.{}").format(sql.Identifier(col), sql.SQL(opc)))
            else:
                col_elements.append(sql.SQL("{} {}").format(sql.Identifier(col), sql.SQL(opc)))
        else:
            col_elements.append(sql.Identifier(col))

    query = sql.SQL("CREATE {unique}INDEX {index_name} ON {schema}.{table} USING {method} ({cols});").format(
        unique=unique_clause,
        index_name=sql.Identifier(index_name),
        schema=sql.Identifier(schema),
        table=sql.Identifier(table),
        method=sql.SQL(method_lower),
        cols=sql.SQL(", ").join(col_elements),
    )

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(query)

    return {"status": "created", "schema": schema, "table": table, "index_name": index_name}


def drop_index(schema: str, index_name: str) -> dict[str, Any]:
    _validate_ident(schema, "schema")
    _validate_ident(index_name, "index_name")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT i.indisprimary
                FROM pg_index i
                JOIN pg_class c ON c.oid = i.indexrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = %s AND c.relname = %s
            """,
                (schema, index_name),
            )
            row = cur.fetchone()
            if row and row[0]:
                raise ValueError(
                    f"Cannot drop primary key index '{index_name}'. Drop or alter the primary key constraint instead."
                )

            cur.execute(
                sql.SQL("DROP INDEX {schema}.{index_name};").format(
                    schema=sql.Identifier(schema),
                    index_name=sql.Identifier(index_name),
                )
            )

    return {"status": "dropped", "schema": schema, "index_name": index_name}


def get_vector_summary(schema: str, table: str, column: str) -> dict[str, Any]:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    _validate_ident(column, "column")
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT format_type(a.atttypid, a.atttypmod) AS data_type
                FROM pg_attribute a
                JOIN pg_class c ON c.oid = a.attrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = %s AND c.relname = %s AND a.attname = %s;
            """,
                (schema, table, column),
            )
            col = cur.fetchone()
            if not col or "vector" not in col["data_type"]:
                raise ValueError(f"Column '{schema}.{table}.{column}' is not a vector type.")

            sample_sql = sql.SQL("SELECT {col} FROM {sch}.{tbl} WHERE {col} IS NOT NULL LIMIT 1").format(
                col=sql.Identifier(column),
                sch=sql.Identifier(schema),
                tbl=sql.Identifier(table),
            )
            cur.execute(sample_sql)
            row = cur.fetchone()
            if not row or not row[column]:
                return {
                    "schema": schema,
                    "table": table,
                    "column": column,
                    "data_type": col["data_type"],
                    "dimensions": None,
                    "has_data": False,
                    "sample_head": [],
                    "min_val": None,
                    "max_val": None,
                    "l2_norm": None,
                }

            raw_val = row[column]
            if isinstance(raw_val, str):
                vals = [float(x.strip()) for x in raw_val.strip("[]").split(",") if x.strip()]
            elif isinstance(raw_val, (list, tuple)):
                vals = [float(x) for x in raw_val]
            else:
                vals = []

            dim = len(vals)
            sample_head = vals[:16]
            norm = round(math.sqrt(sum(x * x for x in vals)), 4) if vals else None
            min_val = round(min(vals), 4) if vals else None
            max_val = round(max(vals), 4) if vals else None

            return {
                "schema": schema,
                "table": table,
                "column": column,
                "data_type": col["data_type"],
                "dimensions": dim,
                "has_data": True,
                "sample_head": sample_head,
                "l2_norm": norm,
                "min_val": min_val,
                "max_val": max_val,
            }


def preview(schema: str, table: str, limit: int = 100) -> dict[str, Any]:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    limit = max(1, min(limit, MAX_PREVIEW_LIMIT))
    with get_connection() as conn:
        with conn.cursor() as cur:
            query = sql.SQL("SELECT * FROM {}.{} LIMIT %s").format(sql.Identifier(schema), sql.Identifier(table))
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


def overview(schema: str, table: str, exact: bool = False) -> dict[str, Any]:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT c.oid, c.relkind, c.reltuples, r.rolname AS owner,
                       obj_description(c.oid, 'pg_class') AS description
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                JOIN pg_roles r ON r.oid = c.relowner
                WHERE n.nspname = %s AND c.relname = %s;
            """,
                (schema, table),
            )
            rel = cur.fetchone()
            if not rel:
                raise psycopg2.errors.UndefinedTable(f"Relation {schema}.{table} does not exist.")

            relkind = rel["relkind"]
            owner = rel["owner"]
            description = rel.get("description")
            _map_relkind(relkind)

            # View (Standard View)
            if relkind == "v":
                cur.execute("SELECT pg_get_viewdef(%s, true) AS viewdef;", (rel["oid"],))
                vdef_row = cur.fetchone()
                vdef = vdef_row["viewdef"].strip() if vdef_row and vdef_row["viewdef"] else None
                return {
                    "type": "view",
                    "owner": owner,
                    "description": description,
                    "row_estimate": None,
                    "exact_row_count": None,
                    "total_size_bytes": 0,
                    "view_definition": vdef,
                }

            # Materialized View: has physical storage size, row estimate and SQL definition
            if relkind == "m":
                cur.execute("SELECT pg_get_viewdef(%s, true) AS viewdef;", (rel["oid"],))
                vdef_row = cur.fetchone()
                vdef = vdef_row["viewdef"].strip() if vdef_row and vdef_row["viewdef"] else None

                cur.execute("SELECT pg_total_relation_size(%s) AS size_bytes;", (f"{schema}.{table}",))
                size_row = cur.fetchone()
                size_bytes = size_row["size_bytes"] if size_row else None
                estimate = max(0, int(rel["reltuples"])) if rel["reltuples"] >= 0 else 0

                exact_count = None
                if exact or estimate < COUNT_EXACT_THRESHOLD:
                    try:
                        cur.execute(
                            sql.SQL("SELECT count(*) AS cnt FROM {}.{}").format(
                                sql.Identifier(schema), sql.Identifier(table)
                            )
                        )
                        cnt_row = cur.fetchone()
                        if cnt_row:
                            exact_count = cnt_row["cnt"]
                    except Exception as e:
                        logger.warning("Could not calculate exact count for %s.%s: %s", schema, table, e)

                return {
                    "type": "materialized_view",
                    "owner": owner,
                    "description": description,
                    "row_estimate": estimate,
                    "exact_row_count": exact_count,
                    "total_size_bytes": size_bytes,
                    "view_definition": vdef,
                }

            # Partitioned Table: parent relation size + child partitions breakdown
            if relkind == "p":
                cur.execute("SELECT pg_total_relation_size(%s) AS size_bytes;", (f"{schema}.{table}",))
                size_row = cur.fetchone()
                size_bytes = size_row["size_bytes"] if size_row else None

                # Query partition strategy
                cur.execute(
                    """
                    SELECT
                        partstrat,
                        pg_get_partkeydef(partrelid) AS partkey
                    FROM pg_partitioned_table
                    WHERE partrelid = %s;
                """,
                    (rel["oid"],),
                )
                part_info = cur.fetchone()
                strategy_map = {"r": "RANGE", "l": "LIST", "h": "HASH"}
                strat = strategy_map.get(part_info["partstrat"], "PARTITION") if part_info else "PARTITION"
                part_key = (part_info["partkey"] or "").strip() if part_info else ""
                if part_key:
                    part_strategy_desc = part_key if part_key.upper().startswith(strat) else f"{strat} ({part_key})"
                else:
                    part_strategy_desc = strat

                # Query child partitions
                cur.execute(
                    """
                    SELECT
                        c.relname AS partition_name,
                        n.nspname AS partition_schema,
                        pg_total_relation_size(c.oid) AS size_bytes,
                        pg_get_expr(c.relpartbound, c.oid) AS partition_bound
                    FROM pg_inherits i
                    JOIN pg_class c ON c.oid = i.inhrelid
                    JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE i.inhparent = %s
                    ORDER BY c.relname;
                """,
                    (rel["oid"],),
                )
                child_rows = cur.fetchall()
                partitions = [
                    {
                        "name": r["partition_name"],
                        "schema": r["partition_schema"],
                        "size_bytes": r["size_bytes"],
                        "bound": r["partition_bound"],
                    }
                    for r in child_rows
                ]

                estimate = max(0, int(rel["reltuples"])) if rel["reltuples"] >= 0 else 0
                exact_count = None
                if exact or estimate < COUNT_EXACT_THRESHOLD:
                    try:
                        cur.execute(
                            sql.SQL("SELECT count(*) AS cnt FROM {}.{}").format(
                                sql.Identifier(schema), sql.Identifier(table)
                            )
                        )
                        cnt_row = cur.fetchone()
                        if cnt_row:
                            exact_count = cnt_row["cnt"]
                    except Exception as e:
                        logger.warning("Could not calculate exact count for %s.%s: %s", schema, table, e)

                return {
                    "type": "partitioned_table",
                    "owner": owner,
                    "description": description,
                    "row_estimate": estimate,
                    "exact_row_count": exact_count,
                    "total_size_bytes": size_bytes,
                    "partition_strategy": part_strategy_desc,
                    "partitions": partitions,
                }

            # Standard Table
            cur.execute("SELECT pg_total_relation_size(%s) AS size_bytes;", (f"{schema}.{table}",))
            size_row = cur.fetchone()
            size_bytes = size_row["size_bytes"] if size_row else None
            estimate = max(0, int(rel["reltuples"])) if rel["reltuples"] >= 0 else 0

            exact_count = None
            if exact or estimate < COUNT_EXACT_THRESHOLD:
                try:
                    cur.execute(
                        sql.SQL("SELECT count(*) AS cnt FROM {}.{}").format(
                            sql.Identifier(schema), sql.Identifier(table)
                        )
                    )
                    cnt_row = cur.fetchone()
                    if cnt_row:
                        exact_count = cnt_row["cnt"]
                except Exception as e:
                    logger.warning("Could not calculate exact count for %s.%s: %s", schema, table, e)

            return {
                "type": "table",
                "owner": owner,
                "description": description,
                "row_estimate": estimate,
                "exact_row_count": exact_count,
                "total_size_bytes": size_bytes,
            }


def refresh_materialized_view(schema: str, table: str, concurrently: bool = False) -> dict[str, Any]:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT c.relkind
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = %s AND c.relname = %s;
            """,
                (schema, table),
            )
            row = cur.fetchone()
            if not row or row[0] != "m":
                raise ValueError(f"Relation '{schema}.{table}' is not a materialized view.")

            stmt = sql.SQL("REFRESH MATERIALIZED VIEW {} {}.{}").format(
                sql.SQL("CONCURRENTLY") if concurrently else sql.SQL(""),
                sql.Identifier(schema),
                sql.Identifier(table),
            )
            cur.execute(stmt)
    return {"status": "success", "message": f"Materialized view {schema}.{table} refreshed successfully."}


def build_ddl(schema: str, table: str) -> str:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT c.oid, c.relkind
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = %s AND c.relname = %s;
            """,
                (schema, table),
            )
            rel = cur.fetchone()
            if not rel:
                raise psycopg2.errors.UndefinedTable(f"Relation {schema}.{table} does not exist.")

            if rel["relkind"] in ("v", "m"):
                cur.execute("SELECT pg_get_viewdef(%s, true) AS viewdef;", (rel["oid"],))
                vdef = cur.fetchone()["viewdef"]
                return f"CREATE OR REPLACE VIEW {schema}.{table} AS\n{vdef.strip()}"

            # Table: build CREATE TABLE statement
            cols = _list_columns(conn, schema, table)
            col_defs = []
            for col in cols:
                parts = [f"    {col['name']} {col['data_type']}"]
                if not col["nullable"]:
                    parts.append("NOT NULL")
                if col["default"]:
                    parts.append(f"DEFAULT {col['default']}")
                col_defs.append(" ".join(parts))

            # Constraints (PK, FK, Check, Unique)
            cur.execute(
                """
                SELECT pg_get_constraintdef(c.oid, true) AS condef, c.conname, c.contype
                FROM pg_constraint c
                JOIN pg_class cl ON cl.oid = c.conrelid
                JOIN pg_namespace n ON n.oid = cl.relnamespace
                WHERE n.nspname = %s AND cl.relname = %s
                ORDER BY c.contype;
            """,
                (schema, table),
            )
            con_rows = cur.fetchall()
            for con in con_rows:
                col_defs.extend((f"    CONSTRAINT {con['conname']} {con['condef']}",))

            body = ",\n".join(col_defs)
            ddl_res = f"CREATE TABLE {schema}.{table} (\n{body}\n);"

            # Include table comment & column comments
            cur.execute("SELECT obj_description(%s, 'pg_class') AS table_comment;", (rel["oid"],))
            t_comm = cur.fetchone()
            table_comment = t_comm["table_comment"] if t_comm and t_comm["table_comment"] else None

            comment_statements = []
            if table_comment:
                safe_t_comm = table_comment.replace("'", "''")
                comment_statements.append(f"COMMENT ON TABLE {schema}.{table} IS '{safe_t_comm}';")

            for col in cols:
                if col.get("description"):
                    safe_col_comm = str(col["description"]).replace("'", "''")
                    comment_statements.append(f"COMMENT ON COLUMN {schema}.{table}.{col['name']} IS '{safe_col_comm}';")

            if comment_statements:
                ddl_res += "\n\n" + "\n".join(comment_statements)

            return ddl_res


def create_schema(name: str) -> None:
    _validate_ident(name, "schema")
    if name in FORBIDDEN_SCHEMAS or name.startswith("pg_"):
        raise ValueError(f"Schema name '{name}' is forbidden.")
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(name)))


def drop_schema(name: str, cascade: bool = False) -> None:
    _validate_ident(name, "schema")
    if name in PROTECTED_SCHEMAS or name in FORBIDDEN_SCHEMAS or name.startswith("pg_"):
        raise ValueError(f"Cannot drop protected or system schema '{name}'.")
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT count(*) AS cnt
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = %s AND c.relkind IN ('r', 'p', 'v', 'm');
            """,
                (name,),
            )
            cnt_row = cur.fetchone()
            cnt = cnt_row["cnt"] if cnt_row else 0
            if cnt > 0:
                raise ValueError(
                    f"Cannot drop schema '{name}' because it contains {cnt} table(s)/view(s). "
                    "Please delete all tables and views inside this schema first."
                )
            cur.execute(sql.SQL("DROP SCHEMA {} RESTRICT").format(sql.Identifier(name)))


def create_table(schema: str, name: str, columns: list[dict[str, Any]]) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(name, "table")
    if not columns:
        raise ValueError("Table must have at least one column.")

    col_defs = []
    pks = []
    for col in columns:
        col_name = _validate_ident(col.get("name", ""), "column")
        dtype = _normalize_column_type(col.get("data_type", ""))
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
            table_description = columns[0].get("_table_description")
            if table_description:
                cur.execute(
                    sql.SQL("COMMENT ON TABLE {}.{} IS %s").format(sql.Identifier(schema), sql.Identifier(name)),
                    (str(table_description).strip(),),
                )
            for col in columns:
                description = col.get("description")
                if description:
                    cur.execute(
                        sql.SQL("COMMENT ON COLUMN {}.{}.{} IS %s").format(
                            sql.Identifier(schema), sql.Identifier(name), sql.Identifier(col["name"])
                        ),
                        (str(description).strip(),),
                    )


def update_table_description(schema: str, table: str, description: str | None) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    if schema in FORBIDDEN_SCHEMAS or schema.startswith("pg_"):
        raise ValueError(f"Schema '{schema}' cannot be modified.")

    with get_connection() as conn:
        with conn.cursor() as cur:
            desc_val = str(description).strip() if description and str(description).strip() else None
            cur.execute(
                sql.SQL("COMMENT ON TABLE {}.{} IS %s").format(sql.Identifier(schema), sql.Identifier(table)),
                (desc_val,),
            )


def drop_table(schema: str, name: str) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(name, "table")
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql.SQL("DROP TABLE {}.{}").format(sql.Identifier(schema), sql.Identifier(name)))


SAFE_DEFAULT_FUNCTIONS = {
    "now()",
    "current_timestamp",
    "current_date",
    "current_time",
    "gen_random_uuid()",
    "uuid_generate_v4()",
    "null",
    "true",
    "false",
}


def _format_safe_default(default: Any) -> sql.Composable:
    """Format default values safely preventing SQL injection / stacked queries."""
    if default is None:
        return sql.SQL("NULL")
    if isinstance(default, bool):
        return sql.SQL("TRUE" if default else "FALSE")
    if isinstance(default, (int, float)):
        return sql.Literal(default)
    if isinstance(default, Decimal):
        return sql.Literal(str(default))

    val_str = str(default).strip()
    if not val_str:
        return sql.SQL("NULL")
    if val_str.lower() in SAFE_DEFAULT_FUNCTIONS:
        return sql.SQL(val_str.upper())

    # Check if integer or float string
    try:
        if "." in val_str:
            return sql.Literal(float(val_str))
        return sql.Literal(int(val_str))
    except ValueError:
        pass

    # Quoted string like 'active' or "active"
    if (val_str.startswith("'") and val_str.endswith("'")) or (val_str.startswith('"') and val_str.endswith('"')):
        inner = val_str[1:-1]
        if ";" in inner or "--" in inner or "/*" in inner:
            raise ValueError(f"Default value '{val_str}' is invalid or unsafe.")
        return sql.Literal(inner)

    # Safe alphanumeric text (e.g. active, pending, code_1) -> literal string
    if re.match(r"^[a-zA-Z0-9_\-.]+$", val_str):
        return sql.Literal(val_str)

    raise ValueError(f"Default value '{val_str}' is invalid or unsafe.")


def add_column(schema: str, table: str, column: dict[str, Any]) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    if schema in FORBIDDEN_SCHEMAS or schema.startswith("pg_"):
        raise ValueError(f"Schema '{schema}' cannot be modified.")

    col_name = _validate_ident(column.get("name", ""), "column")
    dtype = _normalize_column_type(column.get("data_type", ""))
    nullable = column.get("nullable", True)
    default = column.get("default")
    description = column.get("description")

    parts = [sql.Identifier(col_name), sql.SQL(dtype.upper())]
    if not nullable:
        parts.append(sql.SQL("NOT NULL"))
    if default is not None and str(default).strip():
        parts.append(sql.SQL("DEFAULT {}").format(_format_safe_default(default)))

    with get_connection() as conn:
        with conn.cursor() as cur:
            query = sql.SQL("ALTER TABLE {}.{} ADD COLUMN {}").format(
                sql.Identifier(schema),
                sql.Identifier(table),
                sql.SQL(" ").join(parts),
            )
            cur.execute(query)
            if description and str(description).strip():
                cur.execute(
                    sql.SQL("COMMENT ON COLUMN {}.{}.{} IS %s").format(
                        sql.Identifier(schema), sql.Identifier(table), sql.Identifier(col_name)
                    ),
                    (str(description).strip(),),
                )


def alter_column(schema: str, table: str, column_name: str, patch: dict[str, Any]) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    _validate_ident(column_name, "column")
    if schema in FORBIDDEN_SCHEMAS or schema.startswith("pg_"):
        raise ValueError(f"Schema '{schema}' cannot be modified.")

    with get_connection() as conn:
        with conn.cursor() as cur:
            # 1. Rename column
            new_name = patch.get("new_name")
            if new_name and new_name != column_name:
                _validate_ident(new_name, "column")
                cur.execute(
                    sql.SQL("ALTER TABLE {}.{} RENAME COLUMN {} TO {}").format(
                        sql.Identifier(schema),
                        sql.Identifier(table),
                        sql.Identifier(column_name),
                        sql.Identifier(new_name),
                    )
                )
                column_name = new_name

            # 2. Change data type
            data_type = patch.get("data_type")
            if data_type:
                dtype = data_type.lower().strip()
                if dtype not in ALLOWED_COLUMN_TYPES:
                    raise ValueError(f"Column data type '{dtype}' is not permitted. Allowed: {ALLOWED_COLUMN_TYPES}")
                cur.execute(
                    sql.SQL("ALTER TABLE {}.{} ALTER COLUMN {} TYPE {} USING {}::{}").format(
                        sql.Identifier(schema),
                        sql.Identifier(table),
                        sql.Identifier(column_name),
                        sql.SQL(dtype.upper()),
                        sql.Identifier(column_name),
                        sql.SQL(dtype.upper()),
                    )
                )

            # 3. Change nullability
            if "nullable" in patch and patch["nullable"] is not None:
                if patch["nullable"]:
                    cur.execute(
                        sql.SQL("ALTER TABLE {}.{} ALTER COLUMN {} DROP NOT NULL").format(
                            sql.Identifier(schema),
                            sql.Identifier(table),
                            sql.Identifier(column_name),
                        )
                    )
                else:
                    cur.execute(
                        sql.SQL("ALTER TABLE {}.{} ALTER COLUMN {} SET NOT NULL").format(
                            sql.Identifier(schema),
                            sql.Identifier(table),
                            sql.Identifier(column_name),
                        )
                    )

            # 4. Change default
            if "default" in patch and patch["default"] is not None:
                default_val = str(patch["default"]).strip()
                if not default_val:
                    cur.execute(
                        sql.SQL("ALTER TABLE {}.{} ALTER COLUMN {} DROP DEFAULT").format(
                            sql.Identifier(schema),
                            sql.Identifier(table),
                            sql.Identifier(column_name),
                        )
                    )
                else:
                    cur.execute(
                        sql.SQL("ALTER TABLE {}.{} ALTER COLUMN {} SET DEFAULT {}").format(
                            sql.Identifier(schema),
                            sql.Identifier(table),
                            sql.Identifier(column_name),
                            _format_safe_default(patch["default"]),
                        )
                    )

            # 5. Change description
            if "description" in patch:
                desc_val = patch["description"]
                if desc_val is None or not str(desc_val).strip():
                    cur.execute(
                        sql.SQL("COMMENT ON COLUMN {}.{}.{} IS NULL").format(
                            sql.Identifier(schema),
                            sql.Identifier(table),
                            sql.Identifier(column_name),
                        )
                    )
                else:
                    cur.execute(
                        sql.SQL("COMMENT ON COLUMN {}.{}.{} IS %s").format(
                            sql.Identifier(schema),
                            sql.Identifier(table),
                            sql.Identifier(column_name),
                        ),
                        (str(desc_val).strip(),),
                    )


def drop_column(schema: str, table: str, column_name: str, cascade: bool = False) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    _validate_ident(column_name, "column")
    if schema in FORBIDDEN_SCHEMAS or schema.startswith("pg_"):
        raise ValueError(f"Schema '{schema}' cannot be modified.")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cascade_sql = sql.SQL(" CASCADE") if cascade else sql.SQL("")
            cur.execute(
                sql.SQL("ALTER TABLE {}.{} DROP COLUMN {}{}").format(
                    sql.Identifier(schema),
                    sql.Identifier(table),
                    sql.Identifier(column_name),
                    cascade_sql,
                )
            )


def create_view(schema: str, name: str, select_sql: str) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(name, "view")
    cleaned_sql = select_sql.strip()
    if cleaned_sql.endswith(";"):
        cleaned_sql = cleaned_sql[:-1].strip()

    if ";" in cleaned_sql:
        raise ValueError(
            "View definition contains multiple statements (detected semicolon ';'). Only a single SELECT/WITH query is allowed."
        )

    normalized = re.sub(r"^\s*--.*?\n", "", cleaned_sql, flags=re.MULTILINE).strip().lower()
    if not (normalized.startswith("select") or normalized.startswith("with")):
        raise ValueError("View definition must start with SELECT or WITH.")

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
            cur.execute(sql.SQL("DROP VIEW {}.{}").format(sql.Identifier(schema), sql.Identifier(name)))


def insert_row(schema: str, table: str, values: dict[str, Any]) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    if not values:
        raise ValueError("Insert payload is empty.")

    with get_connection() as conn:
        live_cols = {c["name"] for c in _list_columns(conn, schema, table)}
        for col_name in values.keys():
            if col_name not in live_cols:
                raise ValueError(f"Column '{col_name}' does not exist in table {schema}.{table}.")

        cols = list(values.keys())
        val_args = [values[c] for c in cols]

        with conn.cursor() as cur:
            query = sql.SQL("INSERT INTO {}.{} ({}) VALUES ({})").format(
                sql.Identifier(schema),
                sql.Identifier(table),
                sql.SQL(", ").join([sql.Identifier(c) for c in cols]),
                sql.SQL(", ").join([sql.Placeholder() for _ in cols]),
            )
            cur.execute(query, val_args)


def truncate_table(schema: str, table: str, cascade: bool = False) -> None:
    _validate_ident(schema, "schema")
    _validate_ident(table, "table")
    with get_connection() as conn:
        with conn.cursor() as cur:
            cascade_sql = sql.SQL(" CASCADE") if cascade else sql.SQL("")
            cur.execute(
                sql.SQL("TRUNCATE TABLE {}.{}{}").format(
                    sql.Identifier(schema),
                    sql.Identifier(table),
                    cascade_sql,
                )
            )
