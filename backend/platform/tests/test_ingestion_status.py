"""Tests for Ingestion Status service and API endpoint."""
from __future__ import annotations

import json
from unittest.mock import MagicMock, patch
import pytest
from fastapi.testclient import TestClient

from app.ingestion_status import (
    _extract_cursor_value,
    get_ingestion_runtime_status,
)
from app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("PLATFORM_WORKSPACE_DIR", str(tmp_path / "workspace"))
    monkeypatch.setenv("PLATFORM_API_TOKEN", "test-token")
    return TestClient(app)


def test_extract_cursor_value():
    state = {
        "sources": {
            "sales__orders_navision": {
                "resources": {
                    "orders_navision": {
                        "incremental": {
                            "updated_at": {
                                "last_value": "2026-08-15T12:00:00Z"
                            }
                        }
                    }
                }
            }
        }
    }

    # Match exact resource and key
    val = _extract_cursor_value(state, "orders_navision", "updated_at")
    assert val == "2026-08-15T12:00:00Z"

    # Non-existent key
    val_none = _extract_cursor_value(state, "non_existent", "updated_at")
    assert val_none is None


def test_ingestion_status_empty_workspace():
    with patch("app.store.get_workspace_docs", return_value=None):
        res = get_ingestion_runtime_status()
        assert res["sources"] == []
        assert res["summary"]["total_sources"] == 0
        assert res["airflow_connected"] is False


def test_ingestion_status_with_mocked_services():
    from app.bundle.schema import SourceSpec, ResourceDoc

    mock_src_spec = SourceSpec(
        source_type="postgres",
        connection="pg_prod",
        table="orders",
        dest_table="orders",
        primary_key="id",
        incremental_key="updated_at",
        write_disposition="merge",
    )
    mock_src_doc = ResourceDoc(
        kind="dlt_source",
        version=1,
        metadata={"name": "orders_pg"},
        spec=mock_src_spec,
    )

    mock_dag_doc = ResourceDoc(
        kind="dag",
        version=1,
        metadata={"name": "daily_elt_sales"},
        spec={
            "dag_id": "daily_elt_sales",
            "schedule": "0 6 * * *",
            "dlt_sources": ["orders_pg"],
        },
    )

    mock_docs = [mock_src_doc, mock_dag_doc]

    mock_pg_meta = {
        "loads_by_schema": {
            "sales__orders_pg": {
                "load_id": "1723720000.123",
                "status": 0,
                "inserted_at": "2026-08-15T10:00:00Z",
            }
        },
        "state_by_pipeline": {
            "sales__orders_pg": {
                "state": {
                    "sources": {
                        "sales__orders_pg": {
                            "resources": {
                                "orders": {
                                    "incremental": {"updated_at": {"last_value": "2026-08-15 10:00:00"}}
                                }
                            }
                        }
                    }
                },
                "created_at": "2026-08-15T10:00:00Z",
            }
        },
        "table_stats": {
            "orders": {"exists": True, "row_count": 1500}
        },
    }

    with patch("app.store.get_workspace_docs", return_value=mock_docs), \
         patch("app.airflow_client.get_dag_info", return_value={"is_paused": False}), \
         patch("app.airflow_client.list_dag_runs", return_value=[{"dag_run_id": "run_1", "state": "success", "start_date": "2026-08-15T10:00:00Z"}]), \
         patch("app.airflow_client.list_task_instances", return_value=[{"task_id": "dlt_orders_pg", "state": "success", "duration": 12.5}]), \
         patch("app.ingestion_status._query_pg_raw_metadata", return_value=mock_pg_meta):

        res = get_ingestion_runtime_status()
        assert len(res["sources"]) == 1
        src = res["sources"][0]
        assert src["name"] == "orders_pg"
        assert src["task_state"] == "success"
        assert src["raw_table"]["row_count"] == 1500
        assert src["last_load"]["load_id"] == "1723720000.123"
        assert src["incremental_cursor"] == "2026-08-15 10:00:00"
        assert res["summary"]["total_sources"] == 1
        assert res["summary"]["active_sources"] == 1
        assert res["summary"]["total_rows_raw"] == 1500


def test_ingestion_status_api_endpoint(client):
    headers = {"X-API-Token": "test-token"}
    res = client.get("/api/ingestion/status", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert "sources" in data
    assert "summary" in data
    assert "airflow_connected" in data


def test_get_source_detail_not_found():
    from app.ingestion_status import get_source_detail
    with patch("app.store.get_workspace_docs", return_value=[]):
        res = get_source_detail("non_existent")
        assert res is None


def test_get_source_detail_found():
    from app.ingestion_status import get_source_detail
    from app.bundle.schema import SourceSpec, ResourceDoc

    mock_src_spec = SourceSpec(
        source_type="mysql",
        connection="mysql_orders",
        table="app_events",
        dest_table="app_events_mysql",
        primary_key="event_id",
        incremental_key="occurred_at",
        write_disposition="merge",
    )
    mock_src_doc = ResourceDoc(
        kind="dlt_source",
        version=1,
        metadata={"name": "app_events_mysql"},
        spec=mock_src_spec,
    )
    mock_dag_doc = ResourceDoc(
        kind="dag",
        version=1,
        metadata={"name": "daily_elt_sales"},
        spec={"dag_id": "daily_elt_sales", "dlt_sources": ["app_events_mysql"]},
    )

    mock_docs = [mock_src_doc, mock_dag_doc]

    mock_cursor = MagicMock()
    # 1. table size
    # 2. columns
    # 3. rows_per_load
    # 4. _dlt_loads
    # 5. _dlt_version
    mock_cursor.fetchall.side_effect = [
        # table columns
        [
            {"column_name": "event_id", "data_type": "bigint", "is_nullable": "NO"},
            {"column_name": "event_name", "data_type": "text", "is_nullable": "YES"},
            {"column_name": "_dlt_load_id", "data_type": "text", "is_nullable": "NO"},
        ],
        # rows_per_load
        [{"_dlt_load_id": "1786795000.1", "cnt": 55}],
        # _dlt_loads
        [
            {
                "load_id": "1786795000.1",
                "schema_name": "sales_app_events_mysql",
                "status": 0,
                "inserted_at": None,
            }
        ],
        # _dlt_version
        [{"version": 1, "schema_name": "sales_app_events_mysql", "inserted_at": None}],
        # pipeline_state
        [],
    ]
    mock_cursor.fetchone.side_effect = [
        {"cnt": 1},           # table exists check
        {"reltuples": 55},    # table reltuples estimate
        {"size": "32 kB"},    # table size
    ]

    mock_conn = MagicMock()
    mock_conn.__enter__.return_value = mock_conn
    mock_conn.cursor.return_value.__enter__.return_value = mock_cursor

    mock_pool = MagicMock()
    mock_pool.getconn.return_value = mock_conn

    with patch("app.store.get_workspace_docs", return_value=mock_docs), \
         patch("app.ingestion_status._get_pool", return_value=mock_pool), \
         patch("app.airflow_client.list_dag_runs", return_value=[{"dag_run_id": "run_1", "state": "success", "start_date": "2026-08-15T10:00:00Z"}]), \
         patch("app.airflow_client.list_task_instances", return_value=[{"task_id": "dlt_app_events_mysql", "state": "success", "duration": 12.5}]):

        detail = get_source_detail("app_events_mysql")
        assert detail is not None
        assert detail["source"]["name"] == "app_events_mysql"
        assert detail["source"]["dest_table"] == "app_events_mysql"
        assert detail["kpi"]["total_rows"] == 55
        assert detail["kpi"]["table_size"] == "32 kB"
        assert len(detail["loads"]) == 1
        assert detail["loads"][0]["load_id"] == "1786795000.1"
        assert detail["loads"][0]["rows"] == 55
        assert detail["loads"][0]["status_label"] == "Completed"
        assert len(detail["schema"]["columns"]) == 3
        assert detail["schema"]["columns"][2]["is_system"] is True
        assert len(detail["runs"]) == 1



def test_parse_dlt_state_blob_compressed_and_cursor_extracted():
    import base64
    import json
    import zlib
    from app.ingestion_status import _parse_dlt_state_blob, _extract_cursor_value

    payload = {
        "sources": {
            "sales_e2e_mysql_events": {
                "resources": {
                    "app_events": {
                        "incremental": {
                            "occurred_at": {
                                "last_value": "\uf0272026-08-16T11:10:00"
                            }
                        }
                    }
                }
            }
        }
    }
    raw_compressed = base64.b64encode(zlib.compress(json.dumps(payload).encode("utf-8"))).decode("utf-8")
    parsed = _parse_dlt_state_blob(raw_compressed)
    assert isinstance(parsed, dict)
    cursor = _extract_cursor_value(parsed, "app_events", "occurred_at")
    assert cursor == "2026-08-16T11:10:00"


def test_ingestion_status_unassigned_source():
    from app.bundle.schema import SourceSpec, ResourceDoc

    mock_src_spec = SourceSpec(
        source_type="postgres",
        connection="pg_prod",
        table="standalone_orders",
    )
    mock_src_doc = ResourceDoc(
        kind="dlt_source",
        version=1,
        metadata={"name": "standalone_orders"},
        spec=mock_src_spec,
    )
    mock_docs = [mock_src_doc]  # No DAG claims this source

    with patch("app.store.get_workspace_docs", return_value=mock_docs), \
         patch("app.ingestion_status._query_pg_raw_metadata", return_value={"loads_by_schema": {}, "state_by_pipeline": {}, "table_stats": {}}):
        res = get_ingestion_runtime_status()
        assert len(res["sources"]) == 1
        src = res["sources"][0]
        assert src["name"] == "standalone_orders"
        assert src["dag_id"] is None
        assert src["task_state"] == "unassigned"





# --- row count: KHÔNG được seq scan mọi bảng raw mỗi lần poll ---

def _fake_pg_conn(rels):
    """Cursor giả ghi lại mọi SQL đã chạy; trả `rels` cho query pg_class."""
    executed: list[str] = []

    cur = MagicMock()

    def _execute(q, params=None):
        # psycopg2.sql.Composed cần connection thật để as_string() -> dùng repr, đủ để
        # kiểm tra bảng nào bị count(*) (repr chứa cả SQL literal lẫn Identifier).
        executed.append(q if isinstance(q, str) else repr(q))

    def _fetchall():
        last = executed[-1]
        if "pg_class" in last:
            return [{"table_name": t, "reltuples": n} for t, n in rels]
        return []

    def _fetchone():
        return {"cnt": 42}

    cur.execute.side_effect = _execute
    cur.fetchall.side_effect = _fetchall
    cur.fetchone.side_effect = _fetchone
    cur.__enter__ = lambda s: cur
    cur.__exit__ = lambda s, *a: False

    conn = MagicMock()
    conn.cursor.return_value = cur
    pool = MagicMock()
    pool.getconn.return_value = conn
    return pool, executed


def test_raw_row_counts_use_reltuples_and_skip_count_for_large_tables():
    from app.ingestion_status import _query_pg_raw_metadata

    # Mọi bảng đều dùng ước lượng reltuples, KHÔNG count(*)
    pool, executed = _fake_pg_conn([("orders", 5_000_000), ("small", 10)])

    with patch("app.ingestion_status._get_pool", return_value=pool):
        res = _query_pg_raw_metadata()

    stats = res["table_stats"]
    assert stats["orders"]["row_count"] == 5_000_000
    assert stats["orders"]["is_estimate"] is True
    assert stats["small"]["row_count"] == 10
    assert stats["small"]["is_estimate"] is True

    counts = [q for q in executed if "count(*)" in q]
    assert not any("orders" in q for q in counts), f"bảng lớn bị seq scan: {counts}"
    assert not any("small" in q for q in counts), f"bảng nhỏ bị seq scan: {counts}"
    # và tuyệt đối không dùng lại information_schema.tables (bản cũ dẫn tới N+1)
    assert not any("information_schema.tables" in q for q in executed)


def test_no_fallback_to_unrelated_source_load():
    """Source chưa từng chạy phải trả last_load = None, KHÔNG lấy load của source khác.

    Bản cũ có nhánh `next(iter(loads_by_schema.values()), None)`: kết hợp LIMIT 100 ở query
    _dlt_loads, source ít chạy luôn rơi vào nhánh đó và UI hiển thị load của source khác.
    """
    from app.bundle.schema import ResourceDoc
    from app.ingestion_status import get_ingestion_runtime_status

    docs = [
        ResourceDoc(kind="dlt_source", version=1, metadata={"name": "never_ran"},
                    spec={"source_type": "mysql", "connection": "c", "table": "t",
                          "dest_table": "t"}),
    ]
    pg_meta = {
        "loads_by_schema": {"some_other_source": {"load_id": "999", "status": 0,
                                                  "inserted_at": "2026-08-18T00:00:00"}},
        "state_by_pipeline": {},
        "table_stats": {},
    }
    with patch("app.store.get_workspace_docs", return_value=docs), \
         patch("app.ingestion_status._query_pg_raw_metadata", return_value=pg_meta):
        res = get_ingestion_runtime_status()

    src = res["sources"][0]
    assert src["name"] == "never_ran"
    assert not src.get("last_load"), f"không được mượn load của source khác: {src.get('last_load')}"


def test_extract_cursor_does_not_match_table_by_substring():
    """`orders` KHÔNG được lấy cursor của resource `orders_archive`.

    Bản cũ dùng `if table_name in res_key` nên source `orders` khớp nhầm mọi resource có
    tên chứa nó — trả cursor của bảng khác mà không có lỗi nào được ném ra (sai âm thầm).
    """
    state = {
        "sources": {
            "sales": {
                "resources": {
                    "orders_archive": {
                        "incremental": {"updated_at": {"last_value": "2020-01-01T00:00:00Z"}}
                    }
                }
            }
        }
    }
    assert _extract_cursor_value(state, "orders", "updated_at") is None


def test_extract_cursor_matches_multi_entity_resource_by_prefix():
    """Multi-entity: dlt_compiler đặt tên resource `<table>__<entity_code>` (bảng là TIỀN TỐ)."""
    state = {
        "sources": {
            "sales": {
                "resources": {
                    "orders__vn01": {
                        "incremental": {"updated_at": {"last_value": "2026-08-19T09:00:00Z"}}
                    }
                }
            }
        }
    }
    assert _extract_cursor_value(state, "orders", "updated_at") == "2026-08-19T09:00:00Z"


def test_ingestion_status_summary_last_run_at_from_dlt_loads(client):
    headers = {"X-API-Token": "test-token"}
    from app.bundle.schema import SourceSpec, ResourceDoc
    mock_src = ResourceDoc(
        kind="dlt_source",
        version=1,
        metadata={"name": "test_src"},
        spec=SourceSpec(source_type="mysql", table="test_table", connection="conn1")
    )
    with patch("app.ingestion_status._query_pg_raw_metadata") as mock_meta, \
         patch("app.airflow_client.list_dag_runs", return_value=[]), \
         patch("app.store.get_workspace_docs", return_value=[mock_src]):
        mock_meta.return_value = {
            "loads_by_schema": {
                "test_src": {"load_id": "1", "status": 0, "inserted_at": "2026-08-20T12:18:43"}
            },
            "state_by_pipeline": {},
            "table_stats": {"test_table": {"exists": True, "row_count": 10}}
        }
        res = client.get("/api/ingestion/status", headers=headers)
        assert res.status_code == 200
        data = res.json()
        assert data["summary"]["last_run_at"] == "2026-08-20T12:18:43"


