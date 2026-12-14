import yaml
from app.bundle.yaml_util import safe_dump_yaml


def test_safe_dump_yaml_multiline_block_scalar():
    data = {
        "kind": "dbt_model",
        "spec": {
            "sql": "SELECT\n  order_id,\n  customer_name\nFROM raw.orders",
            "description": "Multiline description line 1\nMultiline description line 2",
            "layer": "staging",
        }
    }
    dumped = safe_dump_yaml(data)
    
    # Assert block scalar style '|' is used
    assert "sql: |" in dumped
    assert "description: |" in dumped
    # Assert NO escaped \n in dumped YAML
    assert "\\n" not in dumped
    assert '"SELECT' not in dumped
    
    # Assert data parses back identically
    parsed = yaml.safe_load(dumped)
    assert parsed["spec"]["sql"] == data["spec"]["sql"]
    assert parsed["spec"]["description"] == data["spec"]["description"]


def test_safe_dump_yaml_unicode_vietnamese():
    data = {
        "metadata": {
            "name": "mart_sales",
            "description": "Bảng tổng hợp doanh thu theo vùng miền và danh mục sản phẩm",
        }
    }
    dumped = safe_dump_yaml(data)
    # Unicode must be preserved and NOT escaped as \u...
    assert "Bảng tổng hợp doanh thu theo vùng miền và danh mục sản phẩm" in dumped
    assert "\\u" not in dumped


def test_safe_dump_yaml_single_line_plain():
    data = {
        "kind": "dbt_model",
        "spec": {
            "layer": "dwh",
            "materialized": "table",
        }
    }
    dumped = safe_dump_yaml(data)
    assert "layer: dwh" in dumped
    assert "materialized: table" in dumped
    assert "|" not in dumped
