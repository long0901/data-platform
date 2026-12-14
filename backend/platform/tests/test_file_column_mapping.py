from __future__ import annotations

import pytest
from app.bundle.schema import SourceSpec
from app.compiler.dlt_compiler import compile_dlt_source


def test_source_spec_with_columns_map():
    spec = SourceSpec(
        source_type="filesystem",
        file_format="csv",
        file_glob="sales_*.csv",
        dest_table="raw_sales",
        columns_map={"CustName": "customer_name", "Total": "revenue"},
    )
    assert spec.columns_map == {"CustName": "customer_name", "Total": "revenue"}


def test_compile_filesystem_with_columns_map():
    spec = SourceSpec(
        source_type="filesystem",
        file_format="csv",
        file_glob="sales_*.csv",
        dest_table="raw_sales",
        columns_map={"CustName": "customer_name", "Total": "revenue"},
    )
    code = compile_dlt_source(spec, "csv_sales_source")
    assert "_rename_columns" in code
    assert "CustName" in code
    assert "customer_name" in code


def test_compile_filesystem_with_columns_map_and_entity_tagging():
    spec = SourceSpec(
        source_type="filesystem",
        file_format="csv",
        file_glob="sales_*.csv",
        dest_table="raw_sales",
        columns_map={"CustName": "customer_name"},
        entity_code="HN",
        entity_column="branch_id",
    )
    code = compile_dlt_source(spec, "csv_sales_source")
    assert "_rename_columns" in code
    assert "_tag_entity" in code
    assert "HN" in code
    assert "branch_id" in code
