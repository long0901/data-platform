from pathlib import Path
import sys
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from security_quality import (
    inspect_pii_exposure,
    inspect_plaintext_uri_credentials,
    inspect_security_quality,
    inspect_sql_injection,
    inspect_yaml_secrets,
)


def test_yaml_hardcoded_secret_detected(tmp_path: Path):
    ws = tmp_path / "workspace" / "bundle"
    ws.mkdir(parents=True)
    yaml_file = ws / "source.yaml"
    yaml_file.write_text(
        """
kind: dlt_source
metadata:
  name: leaky_source
spec:
  source_type: postgres
  connection: postgres_prod
  password: "SuperSecretPassword123!"
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_yaml_secrets(tmp_path)
    assert any(e.rule_id == "SEC-01" for e in errors), "Phải bắt lỗi SEC-01 khi YAML chứa hardcoded secret"


def test_yaml_placeholder_secret_passes(tmp_path: Path):
    ws = tmp_path / "workspace" / "bundle"
    ws.mkdir(parents=True)
    yaml_file = ws / "safe_source.yaml"
    yaml_file.write_text(
        """
kind: dlt_source
metadata:
  name: safe_source
spec:
  source_type: postgres
  connection: postgres_prod
  password: "${POSTGRES_PASSWORD}"
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_yaml_secrets(tmp_path)
    assert not any(e.rule_id == "SEC-01" for e in errors)


def test_plaintext_uri_leak_detected(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    py_file = app_dir / "bad_conn.py"
    py_file.write_text(
        'DB_URL = "postgresql://admin:RealProductionSecret999@postgres.prod:5432/dwh"\n',
        encoding="utf-8",
    )

    errors, warnings = inspect_plaintext_uri_credentials(tmp_path)
    assert any(e.rule_id == "SEC-02" for e in errors), "Phải bắt lỗi SEC-02 khi connection URI chứa password plaintext"


def test_masked_uri_passes(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    py_file = app_dir / "good_conn.py"
    py_file.write_text(
        'DB_URL = "postgresql://admin:***@postgres.prod:5432/dwh"\n',
        encoding="utf-8",
    )

    errors, warnings = inspect_plaintext_uri_credentials(tmp_path)
    assert not any(e.rule_id == "SEC-02" for e in errors)


def test_sql_injection_fstring_in_execute_detected(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    py_file = app_dir / "vulnerable_query.py"
    py_file.write_text(
        """
def get_user(cur, user_id):
    cur.execute(f"SELECT * FROM users WHERE id = '{user_id}'")
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_sql_injection(tmp_path)
    assert any(e.rule_id == "SEC-03" for e in errors), "Phải bắt lỗi SEC-03 khi execute dùng f-string"


def test_sql_injection_percent_in_execute_detected(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    py_file = app_dir / "vulnerable_percent.py"
    py_file.write_text(
        """
def get_user(cur, user_id):
    cur.execute("SELECT * FROM users WHERE id = '%s'" % user_id)
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_sql_injection(tmp_path)
    assert any(e.rule_id == "SEC-03" for e in errors), "Phải bắt lỗi SEC-03 khi execute dùng %"


def test_sql_injection_format_on_literal_detected(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    py_file = app_dir / "vulnerable_format.py"
    py_file.write_text(
        """
def get_user(cur, user_id):
    cur.execute("SELECT * FROM users WHERE id = '{}'".format(user_id))
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_sql_injection(tmp_path)
    assert any(e.rule_id == "SEC-03" for e in errors), "Phải bắt lỗi SEC-03 khi execute dùng str.format trên literal"


def test_safe_parameterized_and_psycopg2_sql_passes(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    py_file = app_dir / "safe_queries.py"
    py_file.write_text(
        """
from psycopg2 import sql

def safe_db_calls(cur, user_id, table_name):
    # Parameterized query an toan
    cur.execute("SELECT * FROM users WHERE id = %s", (user_id,))
    # Dynamic identifier qua psycopg2.sql an toan
    cur.execute(sql.SQL("DROP TABLE IF EXISTS {}").format(sql.Identifier(table_name)))
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_sql_injection(tmp_path)
    assert not any(e.rule_id == "SEC-03" for e in errors)


def test_pii_exposure_in_mart_detected(tmp_path: Path):
    ws = tmp_path / "workspace" / "bundle" / "transformation" / "mart"
    ws.mkdir(parents=True)
    model_file = ws / "mart_customers.yaml"
    model_file.write_text(
        """
kind: dbt_model
metadata:
  name: mart_customers
spec:
  layer: mart
  materialized: table
  sql: |
    select customer_id, email, phone, total_spent
    from ref('stg_customers')
""",
        encoding="utf-8",
    )

    errors, warnings = inspect_pii_exposure(tmp_path)
    assert any(w.rule_id == "SEC-04" for w in warnings), "Phải cảnh báo SEC-04 khi mart chứa cột PII chưa masking"


def test_repo_security_passes():
    """Kiểm tra toàn bộ repo hiện tại: không được có bất kỳ lỗi SEC ERROR nào."""
    repo_root = Path(__file__).resolve().parent.parent.parent
    errors, _ = inspect_security_quality(repo_root)
    assert len(errors) == 0, f"Repo có lỗi Security: {[e.message for e in errors]}"
