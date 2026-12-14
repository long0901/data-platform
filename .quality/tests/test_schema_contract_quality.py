from pathlib import Path
import sys
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from schema_contract_quality import (
    inspect_foreign_key_contracts,
    inspect_model_contracts,
    inspect_safe_type_casting,
    inspect_schema_contract_quality,
    inspect_staging_watermarks,
)


def test_enforced_contract_missing_columns_fails(tmp_path: Path):
    bundle_dir = tmp_path / "transformation" / "dwh"
    bundle_dir.mkdir(parents=True)
    mfile = bundle_dir / "dim_users.yaml"
    mfile.write_text(
        """
kind: dbt_model
metadata:
  name: dim_users
spec:
  layer: dwh
  contract:
    enforced: true
  # Missing columns definition
  sql: "select * from stg_users"
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_model_contracts(tmp_path)
    assert any(e.rule_id == "SCHEMA-01" for e in errors), "Phải bắt lỗi SCHEMA-01 khi contract enforced thiếu columns"


def test_enforced_contract_missing_datatype_fails(tmp_path: Path):
    bundle_dir = tmp_path / "transformation" / "dwh"
    bundle_dir.mkdir(parents=True)
    mfile = bundle_dir / "dim_users.yaml"
    mfile.write_text(
        """
kind: dbt_model
metadata:
  name: dim_users
spec:
  layer: dwh
  contract:
    enforced: true
  columns:
    user_id:
      description: "User PK"
      # Missing data_type
  sql: "select * from stg_users"
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_model_contracts(tmp_path)
    assert any(e.rule_id == "SCHEMA-01" for e in errors), "Phải bắt lỗi SCHEMA-01 khi cột thiếu data_type"


def test_enforced_contract_valid_passes(tmp_path: Path):
    bundle_dir = tmp_path / "transformation" / "dwh"
    bundle_dir.mkdir(parents=True)
    mfile = bundle_dir / "dim_users.yaml"
    mfile.write_text(
        """
kind: dbt_model
metadata:
  name: dim_users
spec:
  layer: dwh
  contract:
    enforced: true
  columns:
    user_id:
      data_type: integer
    username:
      data_type: varchar(255)
  sql: "select user_id, username from stg_users"
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_model_contracts(tmp_path)
    assert not any(e.rule_id == "SCHEMA-01" for e in errors)


def test_staging_missing_watermark_fails(tmp_path: Path):
    bundle_dir = tmp_path / "transformation" / "staging"
    bundle_dir.mkdir(parents=True)
    mfile = bundle_dir / "stg_bad.yaml"
    mfile.write_text(
        """
kind: dbt_model
metadata:
  name: stg_bad
spec:
  layer: staging
  sql: |
    select user_id, user_name
    from source('raw', 'users')
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_staging_watermarks(tmp_path)
    assert any(e.rule_id == "SCHEMA-02" for e in errors), "Phải bắt lỗi SCHEMA-02 khi staging thiếu timestamp watermark"


def test_staging_with_watermark_passes(tmp_path: Path):
    bundle_dir = tmp_path / "transformation" / "staging"
    bundle_dir.mkdir(parents=True)
    mfile = bundle_dir / "stg_good.yaml"
    mfile.write_text(
        """
kind: dbt_model
metadata:
  name: stg_good
spec:
  layer: staging
  sql: |
    select user_id, user_name, coalesce(_ingested_at, current_timestamp) as ingested_at
    from source('raw', 'users')
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_staging_watermarks(tmp_path)
    assert not any(e.rule_id == "SCHEMA-02" for e in errors)


def test_unsafe_numeric_cast_warns(tmp_path: Path):
    bundle_dir = tmp_path / "transformation" / "staging"
    bundle_dir.mkdir(parents=True)
    mfile = bundle_dir / "stg_orders.yaml"
    mfile.write_text(
        """
kind: dbt_model
metadata:
  name: stg_orders
spec:
  layer: staging
  sql: |
    select order_id, total_amount::numeric(14,2)
    from source('raw', 'orders')
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_safe_type_casting(tmp_path)
    assert any(w.rule_id == "SCHEMA-03" for w in warnings), "Phải cảnh báo SCHEMA-03 khi cast numeric không qua coalesce"


def test_safe_coalesce_numeric_cast_passes(tmp_path: Path):
    bundle_dir = tmp_path / "transformation" / "staging"
    bundle_dir.mkdir(parents=True)
    mfile = bundle_dir / "stg_orders.yaml"
    mfile.write_text(
        """
kind: dbt_model
metadata:
  name: stg_orders
spec:
  layer: staging
  sql: |
    select order_id, coalesce(total_amount, 0)::numeric(14,2) as total_amount
    from source('raw', 'orders')
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_safe_type_casting(tmp_path)
    assert not any(w.rule_id == "SCHEMA-03" for w in warnings)


def test_fact_missing_relationships_warns(tmp_path: Path):
    bundle_dir = tmp_path / "transformation" / "dwh"
    bundle_dir.mkdir(parents=True)
    mfile = bundle_dir / "fct_orders.yaml"
    mfile.write_text(
        """
kind: dbt_model
metadata:
  name: fct_orders
spec:
  layer: dwh
  sql: "select order_id, customer_id from stg_orders"
  tests:
    order_id: [unique, not_null]
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_foreign_key_contracts(tmp_path)
    assert any(w.rule_id == "SCHEMA-04" for w in warnings), "Phải cảnh báo SCHEMA-04 khi fact thiếu relationship test"


def test_repo_schema_contract_passes():
    """Kiểm tra toàn bộ repo hiện tại: không được có bất kỳ lỗi SCHEMA ERROR nào."""
    repo_root = Path(__file__).resolve().parent.parent.parent
    errors, _ = inspect_schema_contract_quality(repo_root)
    assert len(errors) == 0, f"Repo có lỗi Schema Contract: {[e.message for e in errors]}"
