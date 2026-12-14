"""Unit tests cho Error Handling & Resilience Quality Inspector (.quality/error_handling_quality.py)."""
from __future__ import annotations

import pathlib
import sys
import textwrap
import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from error_handling_quality import (
    inspect_repository_error_handling,
    validate_python_error_handling,
)


def test_detects_bare_except(tmp_path: pathlib.Path):
    bad_code = tmp_path / "bare_except.py"
    bad_code.write_text(
        textwrap.dedent(
            """
            def dangerous_worker():
                try:
                    do_something()
                except:
                    pass
            """
        ),
        encoding="utf-8",
    )
    errors, warnings = validate_python_error_handling(bad_code)
    assert any("bare 'except:'" in e for e in errors)


def test_detects_swallowed_broad_exception(tmp_path: pathlib.Path):
    swallow_code = tmp_path / "swallow_broad.py"
    swallow_code.write_text(
        textwrap.dedent(
            """
            def process_job():
                try:
                    run_job()
                except Exception:
                    pass
            """
        ),
        encoding="utf-8",
    )
    errors, warnings = validate_python_error_handling(swallow_code)
    assert any("Swallowed exception" in w for w in warnings)


def test_detects_missing_http_timeout(tmp_path: pathlib.Path):
    no_timeout = tmp_path / "no_timeout.py"
    no_timeout.write_text(
        textwrap.dedent(
            """
            import requests

            def call_webhook(url):
                resp = requests.post(url, json={"msg": "ping"})
                return resp.status_code
            """
        ),
        encoding="utf-8",
    )
    errors, warnings = validate_python_error_handling(no_timeout)
    assert any("thiếu tham số 'timeout=' bắt buộc" in e for e in errors)


def test_allows_http_call_with_timeout(tmp_path: pathlib.Path):
    has_timeout = tmp_path / "has_timeout.py"
    has_timeout.write_text(
        textwrap.dedent(
            """
            import requests

            def call_webhook(url):
                resp = requests.post(url, json={"msg": "ping"}, timeout=10)
                return resp.status_code
            """
        ),
        encoding="utf-8",
    )
    errors, warnings = validate_python_error_handling(has_timeout)
    assert errors == []


def test_detects_missing_db_connect_timeout(tmp_path: pathlib.Path):
    no_db_timeout = tmp_path / "no_db_timeout.py"
    no_db_timeout.write_text(
        textwrap.dedent(
            """
            import psycopg2

            def get_conn():
                return psycopg2.connect(host="localhost", dbname="dwh")
            """
        ),
        encoding="utf-8",
    )
    errors, warnings = validate_python_error_handling(no_db_timeout)
    assert any("thiếu tham số 'connect_timeout=' bắt buộc" in e for e in errors)


def test_allows_db_connect_with_timeout(tmp_path: pathlib.Path):
    has_db_timeout = tmp_path / "has_db_timeout.py"
    has_db_timeout.write_text(
        textwrap.dedent(
            """
            import psycopg2

            def get_conn():
                return psycopg2.connect(host="localhost", dbname="dwh", connect_timeout=5)
            """
        ),
        encoding="utf-8",
    )
    errors, warnings = validate_python_error_handling(has_db_timeout)
    assert errors == []


def test_error_handling_repo_self_inspection():
    repo_root = pathlib.Path(__file__).resolve().parent.parent.parent
    is_success, errors, warnings, stats = inspect_repository_error_handling(repo_root)

    assert is_success, f"Phát hiện lỗi Error Handling nghiêm trọng: {errors}"
    assert len(errors) == 0
    assert stats["backend_files_checked"] > 10
    assert stats["airflow_files_checked"] > 0
