"""Ingestion Status service — aggregates 3 layers of truth:
1. Workspace YAML Bundle (declared source specs & DAG definitions).
2. Airflow REST API (live task execution states, DAG run histories, paused state).
3. PostgreSQL RAW metadata (raw._dlt_loads, raw._dlt_pipeline_state, actual table row counts).
"""

from __future__ import annotations

import base64
import json
import logging
import zlib
from typing import Any

from psycopg2 import sql
from psycopg2.extras import RealDictCursor

from app.services import airflow_client, store
from app.services.catalog import _get_pool
from app.compiler.dbt_manifest_lineage import find_downstream_models_from_lineage

logger = logging.getLogger(__name__)


def _parse_dlt_state_blob(s: Any) -> Any:
    """Parse dlt pipeline state blob, handling plain JSON or base64-encoded zlib compression."""
    if not isinstance(s, str):
        return s
    try:
        return json.loads(s)
    except Exception:
        try:
            raw_bytes = base64.b64decode(s)
            decompressed = zlib.decompress(raw_bytes)
            return json.loads(decompressed)
        except Exception:
            return s


def _query_pg_raw_metadata() -> dict[str, Any]:
    """Query recent dlt loads and pipeline states from raw schema in Postgres."""
    result: dict[str, Any] = {
        "loads_by_schema": {},
        "state_by_pipeline": {},
        "table_stats": {},
    }

    try:
        pool = _get_pool()
        conn = pool.getconn()
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                # 1. Query _dlt_loads
                try:
                    cur.execute(
                        """
                        SELECT load_id, schema_name, status, inserted_at
                        FROM raw._dlt_loads
                        ORDER BY inserted_at DESC
                        LIMIT 100
                        """
                    )
                    for row in cur.fetchall():
                        s_name = row["schema_name"]
                        if s_name not in result["loads_by_schema"]:
                            result["loads_by_schema"][s_name] = {
                                "load_id": row["load_id"],
                                "status": row["status"],
                                "inserted_at": row["inserted_at"].isoformat() if row["inserted_at"] else None,
                            }
                except Exception as e:
                    conn.rollback()
                    logger.debug("raw._dlt_loads query skipped or table not created yet: %s", e)

                # 2. Query _dlt_pipeline_state
                try:
                    cur.execute(
                        """
                        SELECT pipeline_name, state, created_at
                        FROM raw._dlt_pipeline_state
                        ORDER BY created_at DESC
                        LIMIT 50
                        """
                    )
                    for row in cur.fetchall():
                        p_name = row["pipeline_name"]
                        if p_name not in result["state_by_pipeline"]:
                            state_val = _parse_dlt_state_blob(row["state"])
                            result["state_by_pipeline"][p_name] = {
                                "state": state_val,
                                "created_at": row["created_at"].isoformat() if row["created_at"] else None,
                            }
                except Exception as e:
                    conn.rollback()
                    logger.debug("raw._dlt_pipeline_state query skipped: %s", e)

                # 3. Table metadata mọi bảng raw — query pg_class + pg_stat_user_tables lấy exact n_live_tup
                try:
                    cur.execute(
                        """
                        SELECT c.relname AS table_name,
                               GREATEST(c.reltuples::bigint, s.n_live_tup, 0) AS row_count
                        FROM pg_class c
                        JOIN pg_namespace n ON n.oid = c.relnamespace
                        LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
                        WHERE n.nspname = 'raw'
                          AND c.relkind IN ('r', 'p', 'm')
                          AND c.relname NOT LIKE '\\_dlt%'
                        """
                    )
                    for r in cur.fetchall():
                        t = r["table_name"]
                        cnt = r.get("row_count") if "row_count" in r else r.get("reltuples", 0)
                        estimate = int(cnt) if cnt is not None and cnt >= 0 else 0
                        result["table_stats"][t] = {
                            "exists": True,
                            "row_count": estimate,
                            "is_estimate": True,
                        }
                except Exception as e:
                    conn.rollback()
                    logger.warning("Row count query in raw schema skipped: %s", e)
        finally:
            pool.putconn(conn)
    except Exception as e:
        logger.warning("Error fetching Postgres RAW metadata: %s", e)

    return result


def _resource_matches_table(res_key: str, table_name: str) -> bool:
    """res_key trong state dlt có khớp bảng `table_name` không.

    Chỉ 2 dạng hợp lệ, khớp đúng cách compiler đặt tên resource (dlt_compiler.py):
      - single source  -> res_key == table_name
      - multi-entity   -> res_key == f"{table_name}__{entity_code}"  (tên bảng là TIỀN TỐ)

    Bản cũ dùng `table_name in res_key` (substring): source `orders` khớp nhầm resource
    `orders_archive` và trả cursor của bảng khác — sai âm thầm, không có lỗi nào được ném.
    """
    return res_key == table_name or res_key.startswith(f"{table_name}__")


def _extract_cursor_value(state_obj: Any, table_name: str, incremental_key: str | None) -> Any:
    """Extract high-water mark cursor from dlt pipeline state JSON."""
    if not isinstance(state_obj, dict):
        return None
    sources = state_obj.get("sources", {})
    if not isinstance(sources, dict):
        return None

    for schema_data in sources.values():
        if not isinstance(schema_data, dict):
            continue
        resources = schema_data.get("resources", {})
        if not isinstance(resources, dict):
            continue
        for res_key, res_data in resources.items():
            if _resource_matches_table(res_key, table_name) and isinstance(res_data, dict):
                inc_data = res_data.get("incremental", {})
                if isinstance(inc_data, dict):
                    val = None
                    if incremental_key and incremental_key in inc_data:
                        val = inc_data[incremental_key].get("last_value")
                    if val is None:
                        for inc_item in inc_data.values():
                            if isinstance(inc_item, dict) and "last_value" in inc_item:
                                val = inc_item["last_value"]
                                break
                    if val is not None:
                        if isinstance(val, str):
                            # dlt prepends unicode indicator \uf027 for date/datetime
                            val = val.lstrip("\uf027")
                        return str(val)
    return None


def get_ingestion_runtime_status() -> dict[str, Any]:
    """Compile and return comprehensive runtime ingestion status for all workspace sources."""
    docs = store.get_workspace_docs()
    if not docs:
        return {
            "sources": [],
            "summary": {"total_sources": 0, "active_sources": 0, "total_rows_raw": 0, "last_run_at": None},
            "airflow_connected": False,
            "airflow_error": "No active workspace bundle",
        }

    # Map DAGs to sources
    source_to_dag_id: dict[str, str] = {}
    dag_is_paused: dict[str, bool] = {}
    for d in docs:
        if d.kind == "dag":
            spec = (
                d.spec if isinstance(d.spec, dict) else (d.spec.model_dump() if hasattr(d.spec, "model_dump") else {})
            )
            dag_id = spec.get("dag_id") or d.metadata.name
            for src_name in spec.get("dlt_sources") or spec.get("sources") or []:
                source_to_dag_id[src_name] = dag_id

    # Fetch Airflow DAG & Task info
    airflow_connected = True
    airflow_error: str | None = None
    dag_runs_cache: dict[str, list[dict]] = {}
    task_instances_cache: dict[str, dict[str, dict]] = {}

    unique_dag_ids = set(source_to_dag_id.values())

    for dag_id in unique_dag_ids:
        try:
            dag_info = airflow_client.get_dag_info(dag_id)
            dag_is_paused[dag_id] = bool(dag_info.get("is_paused", False))

            runs = airflow_client.list_dag_runs(dag_id, limit=1)
            dag_runs_cache[dag_id] = runs
            if runs:
                latest_run_id = runs[0].get("dag_run_id")
                if latest_run_id:
                    tis = airflow_client.list_task_instances(dag_id, latest_run_id)
                    task_instances_cache[dag_id] = {ti["task_id"]: ti for ti in tis if "task_id" in ti}
        except Exception as err:
            airflow_connected = False
            airflow_error = str(err)
            logger.debug("Airflow connection error for DAG %s: %s", dag_id, err)

    # Fetch Postgres RAW metadata
    pg_meta = _query_pg_raw_metadata()
    loads_by_schema = pg_meta.get("loads_by_schema", {})
    state_by_pipeline = pg_meta.get("state_by_pipeline", {})
    table_stats = pg_meta.get("table_stats", {})

    # Read dbt lineage if active
    dbt_lineage = store.get_current_dbt_lineage()

    source_statuses: list[dict[str, Any]] = []
    total_rows_raw = 0
    last_run_timestamps: list[str] = []

    dlt_source_docs = [d for d in docs if d.kind == "dlt_source"]
    for d in sorted(dlt_source_docs, key=lambda x: x.metadata.name):
        name = d.metadata.name
        spec = d.spec if isinstance(d.spec, dict) else (d.spec.model_dump() if hasattr(d.spec, "model_dump") else {})
        dest_table = spec.get("dest_table") or spec.get("table") or name
        table_name = spec.get("table") or name
        source_type = spec.get("source_type", "unknown")

        dag_id = source_to_dag_id.get(name)
        is_paused = dag_is_paused.get(dag_id, False) if dag_id else False

        # Airflow Task state
        expected_task_id = f"dlt_{name}"
        task_data = task_instances_cache.get(dag_id, {}).get(expected_task_id) if dag_id else None
        dag_run = dag_runs_cache.get(dag_id, [{}])[0] if (dag_id and dag_runs_cache.get(dag_id)) else None

        task_state = "unknown"
        task_start = None
        task_end = None
        task_duration = None
        if task_data:
            task_state = task_data.get("state") or "unknown"
            task_start = task_data.get("start_date")
            task_end = task_data.get("end_date")
            task_duration = task_data.get("duration")
            if task_end:
                last_run_timestamps.append(task_end)
        elif not dag_id:
            task_state = "unassigned"
        elif is_paused:
            task_state = "paused"
        elif not dag_run:
            task_state = "not_run"

        # Match _dlt_loads theo TÊN, không có fallback "lấy load bất kỳ".
        # Bản cũ có nhánh cuối `next(iter(loads_by_schema.values()), None)`: source chưa từng
        # chạy sẽ hiển thị last_load CỦA SOURCE KHÁC như thể của nó. Kết hợp LIMIT 100 ở
        # query _dlt_loads, source ít chạy luôn rơi vào nhánh đó => dữ liệu sai âm thầm.
        matched_load = loads_by_schema.get(name) or next(
            (v for k, v in loads_by_schema.items() if k.endswith(f"__{name}")), None
        )
        if matched_load and matched_load.get("inserted_at"):
            last_run_timestamps.append(matched_load["inserted_at"])

        # Match _dlt_pipeline_state with fallback
        matched_state = state_by_pipeline.get(name) or next(
            (v for k, v in state_by_pipeline.items() if k.endswith(f"__{name}")), None
        )
        cursor_val = _extract_cursor_value(
            matched_state.get("state") if matched_state else None,
            table_name,
            spec.get("incremental_key"),
        )

        # Match Table Stats
        t_stat = table_stats.get(dest_table, {"exists": False, "row_count": 0})
        total_rows_raw += t_stat["row_count"]

        # Downstream dbt models
        downstream_models = find_downstream_models_from_lineage(dest_table, dbt_lineage)
        downstream_selector = f"source:raw.{dest_table}+"

        # Parse Connection info (Strict Zero Mock)
        entities = spec.get("entities")
        if source_type == "filesystem":
            connection_name = "landing"
        else:
            connection_name = spec.get("connection") or (
                entities[0].get("connection")
                if (entities and isinstance(entities, list) and len(entities) > 0)
                else "unassigned"
            )
        connection_info: dict[str, Any] = {
            "name": connection_name,
            "type": source_type,
            "is_multi_entity": bool(entities),
            "entities": entities if entities else None,
        }

        source_statuses.append(
            {
                "name": name,
                "dag_id": dag_id,
                "source_type": source_type,
                "connection": connection_info,
                "table": table_name,
                "dest_table": dest_table,
                "primary_key": spec.get("primary_key"),
                "incremental_key": spec.get("incremental_key"),
                "write_disposition": spec.get("write_disposition", "append"),
                "downstream_models": downstream_models,
                "downstream_selector": downstream_selector,
                "task_state": task_state,
                "task_details": {
                    "task_id": expected_task_id,
                    "start_date": task_start,
                    "end_date": task_end,
                    "duration": task_duration,
                }
                if task_data
                else None,
                "dag_run": {
                    "dag_run_id": dag_run.get("dag_run_id"),
                    "state": dag_run.get("state"),
                    "start_date": dag_run.get("start_date"),
                    "is_paused": is_paused,
                }
                if dag_run
                else None,
                "last_load": matched_load,
                "incremental_cursor": cursor_val,
                "raw_table": t_stat,
                "spec": spec,
            }
        )

    last_run_at = max(last_run_timestamps) if last_run_timestamps else None

    return {
        "sources": source_statuses,
        "summary": {
            "total_sources": len(source_statuses),
            "active_sources": sum(1 for s in source_statuses if s["task_state"] in ("success", "running")),
            "total_rows_raw": total_rows_raw,
            "last_run_at": last_run_at,
        },
        "airflow_connected": airflow_connected,
        "airflow_error": airflow_error,
    }


def get_source_detail(source_name: str) -> dict[str, Any] | None:
    """Retrieve in-depth 5-layer dlt & Airflow runtime detail for a single source."""
    docs = store.get_workspace_docs()
    if not docs:
        return None

    # 1. Find source doc
    src_doc = next((d for d in docs if d.kind == "dlt_source" and d.metadata.name == source_name), None)
    if not src_doc:
        return None

    spec = (
        src_doc.spec
        if isinstance(src_doc.spec, dict)
        else (src_doc.spec.model_dump() if hasattr(src_doc.spec, "model_dump") else {})
    )
    dest_table = spec.get("dest_table") or spec.get("table") or source_name
    table_name = spec.get("table") or source_name
    source_type = spec.get("source_type", "unknown")

    # Find DAG ID
    dag_id = None
    for d in docs:
        if d.kind == "dag":
            dspec = (
                d.spec if isinstance(d.spec, dict) else (d.spec.model_dump() if hasattr(d.spec, "model_dump") else {})
            )
            if source_name in (dspec.get("dlt_sources") or []):
                dag_id = dspec.get("dag_id") or d.metadata.name
                break

    # 2. Airflow Runs History
    runs_list: list[dict[str, Any]] = []
    task_state = "unassigned" if not dag_id else "unknown"
    last_run_at: str | None = None
    if dag_id:
        try:
            dag_runs = airflow_client.list_dag_runs(dag_id, limit=10)
            expected_task_id = f"dlt_{source_name}"
            for dr in dag_runs:
                run_id = dr.get("dag_run_id")
                if not run_id:
                    continue
                tis = airflow_client.list_task_instances(dag_id, run_id)
                matching_ti = next((ti for ti in tis if ti.get("task_id") == expected_task_id), None)
                ti_state = matching_ti.get("state") if matching_ti else dr.get("state")
                duration = matching_ti.get("duration") if matching_ti else None
                start_date = (matching_ti.get("start_date") if matching_ti else None) or dr.get("start_date")

                runs_list.append(
                    {
                        "dag_run_id": run_id,
                        "state": dr.get("state"),
                        "start_date": start_date,
                        "duration": duration,
                        "task_state": ti_state or "unknown",
                    }
                )
            if runs_list:
                task_state = runs_list[0]["task_state"]
                last_run_at = runs_list[0]["start_date"]
        except Exception as err:
            logger.debug("Airflow detail query skipped: %s", err)

    # 3. PostgreSQL Raw Metadata Queries
    total_rows = 0
    table_size = "0 B"
    columns_list: list[dict[str, Any]] = []
    loads_list: list[dict[str, Any]] = []
    versions_list: list[dict[str, Any]] = []
    files_list: list[dict[str, Any]] = []
    cursor_val = None

    try:
        pool = _get_pool()
        conn = pool.getconn()
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                # Check table existence
                cur.execute(
                    """
                    SELECT count(*) AS cnt
                    FROM information_schema.tables
                    WHERE table_schema = 'raw' AND table_name = %s
                    """,
                    (dest_table,),
                )
                tbl_exists = (cur.fetchone() or {}).get("cnt", 0) > 0

                rows_by_load: dict[str, int] = {}
                if tbl_exists:
                    # Check source-specific row count (e.g. if entity_code is set)
                    entity_code = spec.get("entity_code")
                    entity_col = spec.get("entity_column") or "_entity_code"
                    source_total_rows = 0
                    try:
                        if entity_code:
                            cur.execute(
                                sql.SQL("SELECT count(*) AS cnt FROM raw.{} WHERE {} = %s").format(
                                    sql.Identifier(dest_table), sql.Identifier(entity_col)
                                ),
                                (entity_code,),
                            )
                            source_total_rows = int((cur.fetchone() or {}).get("cnt", 0))
                        else:
                            cur.execute(
                                """
                                SELECT GREATEST(c.reltuples::bigint, s.n_live_tup, 0) AS row_count
                                FROM pg_class c
                                JOIN pg_namespace n ON n.oid = c.relnamespace
                                LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
                                WHERE n.nspname = 'raw' AND c.relname = %s
                                """,
                                (dest_table,),
                            )
                            cnt_row = cur.fetchone() or {}
                            cnt = cnt_row.get("row_count") if "row_count" in cnt_row else cnt_row.get("reltuples", 0)
                            source_total_rows = int(cnt) if cnt is not None and cnt >= 0 else 0
                    except Exception:
                        conn.rollback()

                    total_rows = source_total_rows

                    # Table size
                    try:
                        cur.execute(
                            "SELECT pg_size_pretty(pg_total_relation_size('raw.\"' || %s || '\"')) AS size",
                            (dest_table,),
                        )
                        size_row = cur.fetchone()
                        if size_row and size_row.get("size"):
                            table_size = size_row["size"]
                    except Exception:
                        conn.rollback()

                    # Columns list
                    try:
                        cur.execute(
                            """
                            SELECT column_name, data_type, is_nullable
                            FROM information_schema.columns
                            WHERE table_schema = 'raw' AND table_name = %s
                            ORDER BY ordinal_position
                            """,
                            (dest_table,),
                        )
                        for col in cur.fetchall():
                            cname = col["column_name"]
                            columns_list.append(
                                {
                                    "name": cname,
                                    "data_type": col["data_type"],
                                    "is_nullable": col["is_nullable"],
                                    "is_primary_key": cname == spec.get("primary_key")
                                    or (
                                        isinstance(spec.get("primary_key"), list)
                                        and cname in spec.get("primary_key", [])
                                    ),
                                    "is_system": cname.startswith("_dlt_"),
                                }
                            )
                    except Exception:
                        conn.rollback()

                    # Rows per load package
                    try:
                        if entity_code:
                            cur.execute(
                                sql.SQL(
                                    "SELECT _dlt_load_id, count(*) AS cnt FROM raw.{} WHERE {} = %s GROUP BY 1"
                                ).format(sql.Identifier(dest_table), sql.Identifier(entity_col)),
                                (entity_code,),
                            )
                        else:
                            cur.execute(
                                sql.SQL("SELECT _dlt_load_id, count(*) AS cnt FROM raw.{} GROUP BY 1").format(
                                    sql.Identifier(dest_table)
                                )
                            )
                        for r in cur.fetchall():
                            if r["_dlt_load_id"]:
                                rows_by_load[r["_dlt_load_id"]] = int(r["cnt"])
                    except Exception:
                        conn.rollback()

                    # Files breakdown for filesystem
                    if source_type == "filesystem":
                        try:
                            cur.execute(
                                sql.SQL(
                                    "SELECT _file_name, count(*) AS rows FROM raw.{} GROUP BY 1 ORDER BY 2 DESC"
                                ).format(sql.Identifier(dest_table))
                            )
                            for r in cur.fetchall():
                                files_list.extend(
                                    (
                                        {
                                            "_file_name": r["_file_name"],
                                            "rows": int(r["rows"]),
                                        },
                                    )
                                )
                        except Exception:
                            conn.rollback()

                # Query _dlt_loads and _dlt_load_metrics strictly for this source / destination table
                try:
                    cur.execute(
                        """
                        SELECT l.load_id, l.schema_name, l.status, l.inserted_at,
                               m.row_counts, m.jobs, m.summary_text, m.elapsed_seconds, m.started_at, m.finished_at
                        FROM raw._dlt_loads l
                        LEFT JOIN raw._dlt_load_metrics m ON m.load_id = l.load_id
                        WHERE l.schema_name = %s OR l.schema_name = %s OR m.source_name = %s
                        ORDER BY l.inserted_at DESC
                        LIMIT 50
                        """,
                        (source_name, dest_table, source_name),
                    )
                    rows_result = cur.fetchall()
                    for idx, r in enumerate(rows_result):
                        lid = r["load_id"]
                        st = r["status"]
                        row_counts = r.get("row_counts") or {}
                        jobs = r.get("jobs") or []
                        summary_text = r.get("summary_text") or ""
                        elapsed = float(r["elapsed_seconds"]) if r.get("elapsed_seconds") is not None else None

                        # Check exact row_counts from dlt Normalize step first
                        pkg_rows = None
                        if isinstance(row_counts, dict) and row_counts:
                            pkg_rows = row_counts.get(dest_table)
                            if pkg_rows is None:
                                pkg_rows = row_counts.get(spec.get("table"))
                            if pkg_rows is None:
                                pkg_rows = row_counts.get(source_name)
                            if pkg_rows is None:
                                pkg_rows = sum(v for k, v in row_counts.items() if not k.startswith("_dlt"))

                        # If not in metrics table, fallback to rows_by_load from raw table query
                        if pkg_rows is None:
                            pkg_rows = rows_by_load.get(lid)
                            if pkg_rows is None:
                                if len(rows_result) == 1:
                                    pkg_rows = source_total_rows
                                else:
                                    pkg_rows = source_total_rows if idx == 0 else 0

                        loads_list.append(
                            {
                                "load_id": lid,
                                "schema_name": r["schema_name"],
                                "status": st,
                                "status_label": "Completed" if st == 0 else "Failed",
                                "inserted_at": r["inserted_at"].isoformat() if r["inserted_at"] else None,
                                "rows": pkg_rows,
                                "row_counts": row_counts,
                                "jobs": jobs,
                                "summary_text": summary_text,
                                "elapsed_seconds": elapsed,
                            }
                        )
                except Exception:
                    conn.rollback()

                # Query _dlt_version strictly for this source / destination table
                try:
                    cur.execute(
                        """
                        SELECT version, schema_name, inserted_at
                        FROM raw._dlt_version
                        WHERE schema_name = %s OR schema_name = %s
                        ORDER BY version DESC
                        LIMIT 20
                        """,
                        (source_name, dest_table),
                    )
                    for r in cur.fetchall():
                        versions_list.extend(
                            (
                                {
                                    "version": r["version"],
                                    "schema_name": r["schema_name"],
                                    "inserted_at": r["inserted_at"].isoformat() if r["inserted_at"] else None,
                                },
                            )
                        )
                except Exception:
                    conn.rollback()

                # Query pipeline state for cursor strictly for this source / destination table
                try:
                    cur.execute(
                        """
                        SELECT pipeline_name, state, created_at
                        FROM raw._dlt_pipeline_state
                        WHERE pipeline_name = %s OR pipeline_name = %s
                        ORDER BY created_at DESC
                        LIMIT 10
                        """,
                        (source_name, dest_table),
                    )
                    for r in cur.fetchall():
                        sval = _parse_dlt_state_blob(r["state"])
                        c = _extract_cursor_value(sval, table_name, spec.get("incremental_key"))
                        if c is not None:
                            cursor_val = c
                            break
                except Exception:
                    conn.rollback()
        finally:
            pool.putconn(conn)

    except Exception as e:
        logger.warning("Error querying PG for source detail %s: %s", source_name, e)

    last_load_rows = loads_list[0]["rows"] if loads_list else (total_rows if total_rows > 0 else 0)

    # Read lineage for downstream models
    dbt_lineage = store.get_current_dbt_lineage()
    downstream_models = find_downstream_models_from_lineage(dest_table, dbt_lineage)
    downstream_selector = f"source:raw.{dest_table}+"

    connection_info = {
        "name": spec.get("connection", "default"),
        "type": source_type,
        "is_multi_entity": bool(spec.get("entities")),
        "entities": spec.get("entities"),
    }

    return {
        "source": {
            "name": source_name,
            "dag_id": dag_id,
            "source_type": source_type,
            "connection": connection_info,
            "table": table_name,
            "dest_table": dest_table,
            "primary_key": spec.get("primary_key"),
            "incremental_key": spec.get("incremental_key"),
            "write_disposition": spec.get("write_disposition", "append"),
            "downstream_models": downstream_models,
            "downstream_selector": downstream_selector,
            "spec": spec,
        },
        "kpi": {
            "task_state": task_state,
            "last_run_at": last_run_at,
            "total_rows": total_rows,
            "last_load_rows": last_load_rows,
            "cursor": str(cursor_val) if cursor_val is not None else None,
            "table_size": table_size,
        },
        "loads": loads_list,
        "runs": runs_list,
        "schema": {
            "columns": columns_list,
            "versions": versions_list,
        },
        "files": files_list,
    }
