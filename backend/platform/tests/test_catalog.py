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
    create_schema,
    drop_schema,
    create_table,
    drop_table,
    create_view,
    drop_view,
    insert_row,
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
        {"nspname": "analytics_sandbox", "owner": "postgres"},
        {"nspname": "public", "owner": "postgres"},
        {"nspname": "mart", "owner": "dbt_user"},
        {"nspname": "raw", "owner": "dlt_user"},
    ]
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor
    mock_conn.__enter__.return_value = mock_conn
    mock_get_conn.return_value = mock_conn

    schemas = list_schemas()
    assert len(schemas) == 4
    assert schemas[0] == {"name": "raw", "owner": "dlt_user", "is_protected": True}
    assert schemas[1] == {"name": "mart", "owner": "dbt_user", "is_protected": True}
    assert schemas[2] == {"name": "analytics_sandbox", "owner": "postgres", "is_protected": False}
    assert schemas[3] == {"name": "public", "owner": "postgres", "is_protected": False}


@patch("app.catalog.get_connection")
def test_overview_view_skips_size(mock_get_conn):
    mock_cursor = MagicMock()
    mock_cursor.__enter__.return_value = mock_cursor
    mock_cursor.fetchone.side_effect = [
        {"oid": 12345, "relkind": "v", "owner": "dbt_user"},
        {"viewdef": "SELECT id, name FROM raw.orders;"},
    ]
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor
    mock_conn.__enter__.return_value = mock_conn
    mock_get_conn.return_value = mock_conn

    res = overview("staging", "stg_orders")
    assert res["type"] == "view"
    assert res["owner"] == "dbt_user"
    assert res["total_size_bytes"] == 0
    assert "SELECT" in res["view_definition"]


@patch("app.catalog.get_connection")
def test_overview_materialized_view(mock_get_conn):
    mock_cursor = MagicMock()
    mock_cursor.__enter__.return_value = mock_cursor
    mock_cursor.fetchone.side_effect = [
        {"oid": 12346, "relkind": "m", "reltuples": 100, "owner": "dbt_user"},
        {"viewdef": "SELECT * FROM mart.sales;"},
        {"size_bytes": 65536},
        {"cnt": 100},
    ]
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor
    mock_conn.__enter__.return_value = mock_conn
    mock_get_conn.return_value = mock_conn

    res = overview("mart", "sales_summary")
    assert res["type"] == "materialized_view"
    assert res["owner"] == "dbt_user"
    assert res["total_size_bytes"] == 65536
    assert res["exact_row_count"] == 100
    assert "SELECT" in res["view_definition"]


@patch("app.catalog.get_connection")
def test_overview_skips_count_when_large_unless_exact(mock_get_conn):
    mock_cursor = MagicMock()
    mock_cursor.__enter__.return_value = mock_cursor
    # Table with 500_000 estimate
    mock_cursor.fetchone.side_effect = [
        {"relkind": "r", "reltuples": 500000, "owner": "platform_user"},
        {"size_bytes": 1024 * 1024 * 50},
        {"cnt": 500123},  # only returned if count query is run
    ]
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor
    mock_conn.__enter__.return_value = mock_conn
    mock_get_conn.return_value = mock_conn

    # 1. exact=False with large estimate -> skips count
    res = overview("public", "large_table", exact=False)
    assert res["row_estimate"] == 500000
    assert res["exact_row_count"] is None
    assert mock_cursor.execute.call_count == 2  # rel metadata + size

    # 2. exact=True with large estimate -> executes count
    mock_cursor.reset_mock()
    mock_cursor.fetchone.side_effect = [
        {"relkind": "r", "reltuples": 500000, "owner": "platform_user"},
        {"size_bytes": 1024 * 1024 * 50},
        {"cnt": 500123},
    ]
    res_exact = overview("public", "large_table", exact=True)
    assert res_exact["exact_row_count"] == 500123
    assert mock_cursor.execute.call_count == 3


@patch("app.catalog.get_connection")
def test_overview_auto_counts_when_small(mock_get_conn):
    mock_cursor = MagicMock()
    mock_cursor.__enter__.return_value = mock_cursor
    # Table with 500 estimate (< 100_000)
    mock_cursor.fetchone.side_effect = [
        {"relkind": "r", "reltuples": 500, "owner": "platform_user"},
        {"size_bytes": 16384},
        {"cnt": 542},
    ]
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor
    mock_conn.__enter__.return_value = mock_conn
    mock_get_conn.return_value = mock_conn

    res = overview("public", "small_table", exact=False)
    assert res["row_estimate"] == 500
    assert res["exact_row_count"] == 542
    assert mock_cursor.execute.call_count == 3


def test_drop_schema_protected_raises():
    with pytest.raises(ValueError, match=r"(?i)(không được phép xóa schema hệ thống|cannot drop protected)"):
        drop_schema("raw")


@patch("app.catalog.get_connection")
def test_drop_schema_not_empty_raises(mock_get_conn):
    mock_cursor = MagicMock()
    mock_cursor.__enter__.return_value = mock_cursor
    mock_cursor.fetchone.return_value = {"cnt": 3}
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor
    mock_conn.__enter__.return_value = mock_conn
    mock_get_conn.return_value = mock_conn

    with pytest.raises(ValueError, match="because it contains 3 table\\(s\\)/view\\(s\\)"):
        drop_schema("my_custom_schema")


@patch("app.catalog.get_connection")
def test_drop_schema_empty_succeeds(mock_get_conn):
    mock_cursor = MagicMock()
    mock_cursor.__enter__.return_value = mock_cursor
    mock_cursor.fetchone.return_value = {"cnt": 0}
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor
    mock_conn.__enter__.return_value = mock_conn
    mock_get_conn.return_value = mock_conn

    drop_schema("my_custom_schema")
    assert mock_cursor.execute.call_count == 2


def test_create_view_rejects_query_stacking():
    with pytest.raises(ValueError, match=r"(?i)(chứa nhiều câu lệnh|multiple statements)"):
        create_view("public", "v_bad", "SELECT 1; DROP TABLE users;")


def test_create_view_rejects_non_select():
    with pytest.raises(ValueError, match=r"(?i)(SELECT hoặc WITH|start with SELECT or WITH)"):
        create_view("public", "v_bad", "DELETE FROM users")


def test_create_table_rejects_disallowed_type():
    with pytest.raises(ValueError, match=r"(?i)(không được phép|not permitted)"):
        create_table("public", "tbl_test", [{"name": "id", "data_type": "disallowed_type"}])


@patch("app.catalog.get_connection")
def test_create_schema_executes(mock_get_conn):
    mock_cursor = MagicMock()
    mock_cursor.__enter__.return_value = mock_cursor
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor
    mock_conn.__enter__.return_value = mock_conn
    mock_get_conn.return_value = mock_conn

    create_schema("analytics_dev")
    assert mock_cursor.execute.called


def test_format_safe_default_safe_values():
    from app.catalog import _format_safe_default
    assert _format_safe_default(None) is not None
    assert _format_safe_default(True) is not None
    assert _format_safe_default(100) is not None
    assert _format_safe_default(45.67) is not None
    assert _format_safe_default("now()") is not None
    assert _format_safe_default("gen_random_uuid()") is not None
    assert _format_safe_default("'active'") is not None
    assert _format_safe_default("status_active") is not None


def test_format_safe_default_rejects_sql_injection():
    from app.catalog import _format_safe_default
    malicious = [
        "0; DROP SCHEMA mart CASCADE; --",
        "'active'; DELETE FROM users; --",
        "now() UNION SELECT * FROM secrets",
        "/* comment */ 1; DROP TABLE foo",
    ]
    for payload in malicious:
        with pytest.raises(ValueError, match=r"(?i)(không hợp lệ hoặc không an toàn|invalid or unsafe)"):
            _format_safe_default(payload)


@patch("app.catalog.get_connection")
def test_add_column_rejects_sql_injection(mock_get_conn):
    from app.catalog import add_column
    with pytest.raises(ValueError, match=r"(?i)(không hợp lệ hoặc không an toàn|invalid or unsafe)"):
        add_column("public", "orders", {
            "name": "hacked_col",
            "data_type": "text",
            "default": "0; DROP SCHEMA mart CASCADE; --"
        })


@patch("app.catalog.get_connection")
def test_alter_column_rejects_sql_injection(mock_get_conn):
    from app.catalog import alter_column
    with pytest.raises(ValueError, match=r"(?i)(không hợp lệ hoặc không an toàn|invalid or unsafe)"):
        alter_column("public", "orders", "col1", {
            "default": "0; DROP SCHEMA mart CASCADE; --"
        })


