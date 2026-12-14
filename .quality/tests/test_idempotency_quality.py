from pathlib import Path
import sys
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from idempotency_quality import (
    inspect_idempotency_quality,
    inspect_raw_sql_models,
    inspect_yaml_bundle,
)


def test_merge_without_primary_key_fails(tmp_path: Path):
    ingest_dir = tmp_path / "ingestion"
    ingest_dir.mkdir(parents=True)
    src_file = ingest_dir / "bad_source.yaml"
    src_file.write_text(
        """
kind: dlt_source
metadata:
  name: bad_source
spec:
  source_type: mysql
  table: users
  write_disposition: merge
  # Missing primary_key
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_yaml_bundle(tmp_path)
    assert any(e.rule_id == "IDEM-01" for e in errors), "Phải bắt lỗi IDEM-01 khi merge thiếu primary_key"


def test_merge_with_primary_key_passes(tmp_path: Path):
    ingest_dir = tmp_path / "ingestion"
    ingest_dir.mkdir(parents=True)
    src_file = ingest_dir / "good_source.yaml"
    src_file.write_text(
        """
kind: dlt_source
metadata:
  name: good_source
spec:
  source_type: mysql
  table: users
  write_disposition: merge
  primary_key: user_id
  incremental_key: updated_at
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_yaml_bundle(tmp_path)
    assert not any(e.rule_id == "IDEM-01" for e in errors)


def test_incremental_without_unique_key_fails(tmp_path: Path):
    trans_dir = tmp_path / "transformation" / "dwh"
    trans_dir.mkdir(parents=True)
    model_file = trans_dir / "fct_daily.yaml"
    model_file.write_text(
        """
kind: dbt_model
metadata:
  name: fct_daily
spec:
  layer: dwh
  materialized: incremental
  # Missing unique_key
  sql: "select * from raw.events"
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_yaml_bundle(tmp_path)
    assert any(e.rule_id == "IDEM-02" for e in errors), "Phải bắt lỗi IDEM-02 khi incremental thiếu unique_key"


def test_incremental_with_unique_key_passes(tmp_path: Path):
    trans_dir = tmp_path / "transformation" / "dwh"
    trans_dir.mkdir(parents=True)
    model_file = trans_dir / "fct_daily.yaml"
    model_file.write_text(
        """
kind: dbt_model
metadata:
  name: fct_daily
spec:
  layer: dwh
  materialized: incremental
  unique_key: event_id
  sql: "select * from raw.events"
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_yaml_bundle(tmp_path)
    assert not any(e.rule_id == "IDEM-02" for e in errors)


def test_append_without_incremental_key_warns(tmp_path: Path):
    ingest_dir = tmp_path / "ingestion"
    ingest_dir.mkdir(parents=True)
    src_file = ingest_dir / "append_source.yaml"
    src_file.write_text(
        """
kind: dlt_source
metadata:
  name: append_source
spec:
  source_type: filesystem
  write_disposition: append
  # Missing incremental_key
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_yaml_bundle(tmp_path)
    assert any(w.rule_id == "IDEM-05" for w in warnings), "Phải có cảnh báo IDEM-05 khi append thiếu incremental_key"


def test_dest_table_replace_conflict_fails(tmp_path: Path):
    ingest_dir = tmp_path / "ingestion"
    ingest_dir.mkdir(parents=True)

    (ingest_dir / "src_a.yaml").write_text(
        """
kind: dlt_source
metadata:
  name: src_a
spec:
  dest_table: shared_users
  write_disposition: merge
  primary_key: id
""",
        encoding="utf-8",
    )

    (ingest_dir / "src_b.yaml").write_text(
        """
kind: dlt_source
metadata:
  name: src_b
spec:
  dest_table: shared_users
  write_disposition: replace
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_yaml_bundle(tmp_path)
    assert any(e.rule_id == "IDEM-03" for e in errors), "Phải bắt lỗi IDEM-03 khi chung dest_table có source dùng replace"


def test_raw_sql_dbt_incremental_missing_unique_key_fails(tmp_path: Path):
    sql_dir = tmp_path / "workspace" / "models"
    sql_dir.mkdir(parents=True)
    sql_file = sql_dir / "bad_incremental.sql"
    sql_file.write_text(
        """
{{ config(
    materialized='incremental'
) }}

select * from {{ ref('stg_orders') }}
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_raw_sql_models(tmp_path)
    assert any(e.rule_id == "IDEM-04" for e in errors), "Phải bắt lỗi IDEM-04 trong file SQL dbt khi thiếu unique_key"


def test_repo_idempotency_passes():
    """Kiểm tra toàn bộ repo hiện tại: không được có bất kỳ lỗi ERROR nào."""
    repo_root = Path(__file__).resolve().parent.parent.parent
    errors, _ = inspect_idempotency_quality(repo_root)
    assert len(errors) == 0, f"Repo có lỗi Idempotency: {[e.message for e in errors]}"
