"""Tests for 3-tier dlt ingestion compilation & validation."""
from __future__ import annotations

import pytest
from app.bundle.schema import EntitySpec, SourceSpec, WorkspaceDoc, ResourceDoc
from app.bundle.validator import validate_workspace
from app.compiler.dlt_compiler import compile_dlt_source
from app.compiler.dbt_compiler import compile_sources_yml


def test_compile_sql_multi_entity_navision():
    spec = SourceSpec(
        source_type="navision",
        table="orders",
        source_schema="dbo",
        entities=[
            EntitySpec(code="vn01", connection="nav_vn01"),
            EntitySpec(code="vn02", connection="nav_vn02"),
        ],
        primary_key=["id", "_legal_entity"],
        incremental_key="updated_at",
        write_disposition="merge",
    )
    code = compile_dlt_source(spec, name="orders_navision")
    assert "dlt multi-entity source: orders_navision" in code
    assert "r_vn01 = sql_table" in code
    assert "r_vn02 = sql_table" in code
    assert ".with_name('orders__vn01')" in code
    assert ".with_name('orders__vn02')" in code
    assert "PLATFORM_CONN_NAV_VN01" in code
    assert "PLATFORM_CONN_NAV_VN02" in code
    # _legal_entity gắn qua _tag_entity (hiểu cả dict lẫn pyarrow.Table) thay vì dict literal,
    # vì backend mặc định là pyarrow -> data item là Arrow Table chứ không phải dict.
    assert "_tag_entity(item, 'vn01')" in code
    assert "_tag_entity(item, 'vn02')" in code
    assert "def _tag_entity(item, code: str):" in code
    assert "pa.Table" in code
    assert "primary_key=['id', '_legal_entity']" in code


def test_compile_filesystem_csv_and_parquet():
    spec_csv = SourceSpec(
        source_type="filesystem",
        file_format="csv",
        file_glob="sales/*.csv",
        dest_table="sales_csv",
        write_disposition="append",
    )
    code_csv = compile_dlt_source(spec_csv, name="sales_csv")
    assert "dlt filesystem source: sales_csv" in code_csv
    assert "read_csv_duckdb" in code_csv
    assert "'sales/*.csv'" in code_csv
    assert 'incremental("modification_date")' in code_csv

    spec_pq = SourceSpec(
        source_type="filesystem",
        file_format="parquet",
        file_glob="finance/*.parquet",
        dest_table="finance_pq",
        write_disposition="replace",
    )
    code_pq = compile_dlt_source(spec_pq, name="finance_pq")
    # read_parquet của dlt dùng pq.ParquetFile().iter_batches() -> stream thật,
    # khác pd.read_parquet() cũ nạp trọn file vào RAM
    assert "read_parquet()" in code_pq
    assert "pd.read_parquet" not in code_pq


def test_excel_no_longer_accepted_by_schema():
    """Excel bị loại ở tầng schema (Literal) — dlt không có reader excel."""
    with pytest.raises(Exception):
        SourceSpec(source_type="filesystem", file_format="excel", file_glob="f/*.xlsx")


def test_compile_custom_python():
    spec = SourceSpec(
        source_type="python",
        code_file="sources/custom/crm_hook.py",
        dest_table="crm_raw",
    )
    code = compile_dlt_source(spec, name="crm_hook")
    assert "dlt python hook: crm_hook" in code
    assert "sources/custom/crm_hook.py" in code
    assert 'Path(workspace_dir) / "current" / "bundle"' in code


def test_python_source_requires_existing_utf8_python_file():
    ws = WorkspaceDoc.load_from_entries({
        "system.yaml": b"kind: system\nversion: 1\nmetadata:\n  name: ws\nspec: {}\n",
        "sources/crm.yaml": b"kind: dlt_source\nversion: 1\nmetadata:\n  name: crm\nspec:\n  source_type: python\n  code_file: sources/custom/crm.py\n",
    })

    errors = validate_workspace(ws)

    assert any("code_file" in error and "không tìm thấy" in error for error in errors)


def test_validator_rejects_multi_entity_missing_legal_entity_in_pk():
    doc = ResourceDoc(
        kind="dlt_source",
        metadata={"name": "nav_orders"},
        spec={
            "source_type": "navision",
            "table": "orders",
            "entities": [
                {"code": "vn01", "connection": "nav_vn01"}
            ],
            "primary_key": "id",  # Missing _legal_entity
            "write_disposition": "merge",
        }
    )
    ws = WorkspaceDoc(version="1.0", resources=[doc])
    errors = validate_workspace(ws, known_connections={"nav_vn01"})
    assert any("multi-entity merge yêu cầu '_legal_entity' trong primary_key" in e for e in errors)


def test_validator_rejects_filesystem_path_traversal():
    doc = ResourceDoc(
        kind="dlt_source",
        metadata={"name": "bad_file"},
        spec={
            "source_type": "filesystem",
            "file_format": "csv",
            "file_glob": "../etc/passwd",
        }
    )
    ws = WorkspaceDoc(version="1.0", resources=[doc])
    errors = validate_workspace(ws)
    assert any("không được là absolute path hoặc chứa '..'" in e for e in errors)


def test_dbt_sources_yml_includes_all_dest_tables():
    specs = [
        ("nav", SourceSpec(source_type="navision", table="orders", dest_table="raw_orders")),
        ("py", SourceSpec(source_type="python", dest_tables=["raw_cust", "raw_txn"])),
    ]
    yml = compile_sources_yml(specs)
    assert "raw_orders" in yml
    assert "raw_cust" in yml
    assert "raw_txn" in yml


# --- fast path: backend pyarrow + COPY, thay mặc định chậm của dlt ---

def test_compile_sql_defaults_to_pyarrow_backend_and_csv_copy():
    spec = SourceSpec(
        source_type="mysql", connection="mysql_orders", table="orders",
        primary_key="order_id", incremental_key="updated_at",
    )
    code = compile_dlt_source(spec, name="orders_src")
    compile(code, "<gen>", "exec")
    # dlt mặc định backend="sqlalchemy" (mỗi dòng thành object Python) -> chậm 10-50x ở 300GB
    assert "backend='pyarrow'" in code
    # postgres nạp csv bằng COPY, thay vì insert_values (INSERT ... VALUES)
    assert "loader_file_format='csv'" in code


def test_compile_sql_backend_and_loader_format_are_overridable():
    spec = SourceSpec(
        source_type="mysql", connection="mysql_orders", table="orders",
        backend="sqlalchemy", loader_file_format="insert_values",
    )
    code = compile_dlt_source(spec, name="orders_src")
    compile(code, "<gen>", "exec")
    assert "backend='sqlalchemy'" in code
    assert "loader_file_format='insert_values'" in code
    assert "backend='pyarrow'" not in code


def test_compile_sql_multi_entity_dynamic_column():
    spec = SourceSpec(
        source_type="sql",
        table="orders",
        entities=[
            EntitySpec(code="hn", connection="pg_hn"),
            EntitySpec(code="hcm", connection="pg_hcm"),
        ],
        entity_column="_branch_code",
        primary_key=["order_id", "_branch_code"],
        write_disposition="merge",
    )
    code = compile_dlt_source(spec, name="orders_branch")
    compile(code, "<gen>", "exec")
    assert "col = '_branch_code'" in code
    assert "primary_key=['order_id', '_branch_code']" in code
    assert "_tag_entity(item, 'hn')" in code


def test_compile_sql_single_connection_composite_pk():
    spec = SourceSpec(
        source_type="sql",
        connection="mssql_analytics",
        table="sales_orders",
        primary_key=["order_id", "store_id"],
        write_disposition="merge",
    )
    code = compile_dlt_source(spec, name="mssql_sales_orders")
    compile(code, "<gen>", "exec")
    assert "primary_key=['order_id', 'store_id']" in code


def test_compile_sql_single_source_with_entity_code():
    spec = SourceSpec(
        source_type="sql",
        connection="mysql_hn",
        table="orders",
        dest_table="orders",
        primary_key="order_id",
        entity_code="HN",
        entity_column="_entity_code",
        write_disposition="merge",
    )
    code = compile_dlt_source(spec, name="hn_orders")
    compile(code, "<gen>", "exec")
    assert "def _tag_entity(item, code: str):" in code
    assert "_tag_entity(item, 'HN')" in code
    assert "primary_key=['order_id', '_entity_code']" in code


def test_compile_sql_single_source_without_entity_code():
    spec = SourceSpec(
        source_type="sql",
        connection="pg_analytics",
        table="users",
        primary_key="user_id",
        write_disposition="merge",
    )
    code = compile_dlt_source(spec, name="pg_users")
    compile(code, "<gen>", "exec")
    assert "def _tag_entity" not in code
    assert "primary_key='user_id'" in code
