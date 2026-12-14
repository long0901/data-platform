"""Unit tests cho Observability Quality Inspector (.quality/observability_quality.py)."""
from __future__ import annotations

import pathlib
import sys
import textwrap
import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from observability_quality import (
    inspect_repository_observability,
    validate_fastapi_observability_contracts,
    validate_python_logging_hygiene,
)


def test_detects_raw_print_in_backend_code(tmp_path: pathlib.Path):
    bad_code = tmp_path / "bad_logging.py"
    bad_code.write_text(
        textwrap.dedent(
            """
            def process_request():
                print("Processing started")
                return True
            """
        ),
        encoding="utf-8",
    )
    errors, warnings = validate_python_logging_hygiene(bad_code)
    assert any("print()" in e for e in errors)

    good_code = tmp_path / "good_logging.py"
    good_code.write_text(
        textwrap.dedent(
            """
            import logging
            logger = logging.getLogger(__name__)

            def process_request():
                logger.info("Processing started")
                return True
            """
        ),
        encoding="utf-8",
    )
    errors2, warnings2 = validate_python_logging_hygiene(good_code)
    assert errors2 == []


def test_detects_silent_exception_swallowing(tmp_path: pathlib.Path):
    swallow_code = tmp_path / "swallow.py"
    swallow_code.write_text(
        textwrap.dedent(
            """
            def do_risky():
                try:
                    risky_op()
                except Exception:
                    pass
            """
        ),
        encoding="utf-8",
    )
    errors, warnings = validate_python_logging_hygiene(swallow_code)
    assert any("Silent exception swallowing" in w for w in warnings)


def test_detects_missing_fastapi_observability_contracts(tmp_path: pathlib.Path):
    empty_api = tmp_path / "api.py"
    empty_api.write_text("# empty api", encoding="utf-8")

    empty_main = tmp_path / "main.py"
    empty_main.write_text("# empty main", encoding="utf-8")

    errors = validate_fastapi_observability_contracts(empty_api, empty_main)
    assert any("GET /health" in e for e in errors)
    assert any("GET /ready" in e for e in errors)
    assert any("/metrics" in e for e in errors)
    assert any("RequestIdMiddleware" in e for e in errors)


def test_observability_repo_self_inspection():
    repo_root = pathlib.Path(__file__).resolve().parent.parent.parent
    is_success, errors, warnings, stats = inspect_repository_observability(repo_root)

    assert is_success, f"Phát hiện lỗi Observability nghiêm trọng: {errors}"
    assert len(errors) == 0
    assert stats["backend_files_checked"] > 10
    assert stats["service_contracts_checked"] == 4
