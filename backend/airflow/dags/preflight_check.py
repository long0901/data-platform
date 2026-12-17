"""Static DAG: Source Preflight Check (zero data ingestion, runs on worker)."""

from __future__ import annotations

import os
import re
from datetime import UTC, datetime, timedelta

from airflow.providers.standard.operators.python import PythonOperator
from airflow.sdk import DAG

IDENTIFIER_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_$]*$")


def run_preflight_check(**context) -> None:
    conf = (context.get("dag_run") and context["dag_run"].conf) or {}
    connection = conf.get("connection")
    table = conf.get("table")
    source_schema = conf.get("source_schema")
    incremental_key = conf.get("incremental_key")
    primary_key = conf.get("primary_key")

    print("=== Starting Preflight Check ===")
    print(f"Connection: {connection}")
    print(f"Table: {table} (Schema: {source_schema or 'default'})")
    print(f"Incremental Key: {incremental_key or 'None'}")
    print(f"Primary Key: {primary_key or 'None'}")
    print("================================")

    if not connection or not table:
        raise ValueError("[FAIL] Missing required parameters: 'connection' and 'table' must be provided.")

    # Defense-in-depth identifier check
    for field_name, val in [
        ("table", table),
        ("source_schema", source_schema),
        ("incremental_key", incremental_key),
    ]:
        if val and not IDENTIFIER_RE.match(val):
            raise ValueError(f"[FAIL] Invalid identifier '{val}' in field '{field_name}'.")

    if primary_key:
        pk_list = [primary_key] if isinstance(primary_key, str) else list(primary_key)
        for pk in pk_list:
            if not IDENTIFIER_RE.match(pk):
                raise ValueError(f"[FAIL] Invalid identifier '{pk}' in primary_key.")

    # 1. Resolve Connection URL (from UI-managed .connections.json or Environment)
    from platform_runtime import resolve_connection_url

    conn_url = resolve_connection_url(connection)
    if not conn_url:
        conn_env_key = f"PLATFORM_CONN_{connection.upper()}"
        raise ValueError(
            f"[FAIL] Check 1/5: Connection '{connection}' not found in .connections.json or environment variable '{conn_env_key}'."
        )

    import sqlalchemy

    engine = sqlalchemy.create_engine(conn_url)

    # 1. Check Connection
    try:
        with engine.connect() as conn:
            conn.execute(sqlalchemy.text("SELECT 1"))
        print("[PASS] Check 1/5: Database connection established successfully.")
    except Exception as e:
        raise RuntimeError(f"[FAIL] Check 1/5: Failed to connect to database: {e}") from e

    # 2. Check Table Existence
    inspector = sqlalchemy.inspect(engine)
    try:
        tables = inspector.get_table_names(schema=source_schema) if source_schema else inspector.get_table_names()
        if not inspector.has_table(table, schema=source_schema) and table not in tables:
            raise ValueError(
                f"[FAIL] Check 2/5: Table '{table}' (schema: {source_schema or 'default'}) does not exist. "
                f"Available tables: {tables[:15]}"
            )
        print(f"[PASS] Check 2/5: Table '{table}' exists.")
    except Exception as e:
        if "[FAIL]" in str(e):
            raise
        raise RuntimeError(f"[FAIL] Check 2/5: Inspection error on table '{table}': {e}") from e

    # Inspect Columns
    columns = inspector.get_columns(table, schema=source_schema)
    col_map = {c["name"]: c for c in columns}

    # 3. Check Incremental Key
    if incremental_key:
        if incremental_key not in col_map:
            raise ValueError(
                f"[FAIL] Check 3/5: Incremental column '{incremental_key}' not found in table '{table}'. "
                f"Available columns: {list(col_map.keys())}"
            )
        col_type = str(col_map[incremental_key]["type"]).lower()
        valid_types = ("date", "time", "int", "numeric", "float", "decimal", "timestamp")
        if not any(t in col_type for t in valid_types):
            print(
                f"[WARN] Check 3/5: Incremental column '{incremental_key}' type is '{col_type}', expected date/time/numeric."
            )
        else:
            print(f"[PASS] Check 3/5: Incremental column '{incremental_key}' exists with type '{col_type}'.")
    else:
        print("[PASS] Check 3/5: No incremental key specified (full load mode).")

    # 4. Check Primary Key
    if primary_key:
        pks = [primary_key] if isinstance(primary_key, str) else list(primary_key)
        missing_pks = [pk for pk in pks if pk not in col_map]
        if missing_pks:
            raise ValueError(
                f"[FAIL] Check 4/5: Primary key column(s) {missing_pks} not found in table '{table}'. "
                f"Available columns: {list(col_map.keys())}"
            )
        print(f"[PASS] Check 4/5: Primary key column(s) {pks} verified.")
    else:
        print("[PASS] Check 4/5: No primary key specified.")

    # 5. Sample Preview
    try:
        dialect = engine.dialect.name
        if dialect == "mssql":
            full_table_name = f"[{source_schema}].[{table}]" if source_schema else f"[{table}]"
            query_sql = f"SELECT TOP 5 * FROM {full_table_name}"  # noqa: S608 - identifier is validated by source contract
        elif dialect == "mysql":
            full_table_name = f"`{source_schema}`.`{table}`" if source_schema else f"`{table}`"
            query_sql = f"SELECT * FROM {full_table_name} LIMIT 5"  # noqa: S608 - identifier is validated by source contract
        else:
            full_table_name = f'"{source_schema}"."{table}"' if source_schema else f'"{table}"'
            query_sql = f"SELECT * FROM {full_table_name} LIMIT 5"  # noqa: S608 - identifier is validated by source contract

        with engine.connect() as conn:
            result = conn.execute(sqlalchemy.text(query_sql))
            sample_rows = result.fetchmany(5)
            col_names = list(result.keys())
            print(
                f"[PASS] Check 5/5: Successfully fetched {len(sample_rows)} sample rows. "
                f"Columns ({len(col_names)}): {', '.join(col_names)}"
            )
    except Exception as e:
        raise RuntimeError(f"[FAIL] Check 5/5: Failed to fetch sample rows: {e}") from e

    print("=== All 5 Preflight Checks PASSED! ===")


with DAG(
    dag_id="preflight_check",
    schedule=None,
    start_date=datetime(2026, 1, 1, tzinfo=UTC),
    catchup=False,
    is_paused_upon_creation=False,
    max_active_runs=16,
    dagrun_timeout=timedelta(minutes=5),
    tags=["platform", "preflight"],
) as dag:
    preflight = PythonOperator(
        task_id="preflight",
        python_callable=run_preflight_check,
    )
