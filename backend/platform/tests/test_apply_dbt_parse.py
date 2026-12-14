"""Unit tests for apply hook dbt parse execution (Task 4)."""
import json
from unittest.mock import MagicMock, patch

from app import apply_engine


def test_dbt_parse_strict_success():
    compiled = {
        "dbt/dbt_project.yml": "name: test\n",
        "dbt/models/staging/stg.sql": "select 1",
    }
    manifest_mock = {
        "nodes": {
            "model.test.stg": {
                "name": "stg",
                "resource_type": "model",
                "original_file_path": "models/staging/stg.sql",
                "depends_on": {"nodes": []},
            }
        },
        "sources": {},
    }

    def mock_subprocess(*args, **kwargs):
        cwd = kwargs.get("cwd")
        if cwd:
            import pathlib
            target = pathlib.Path(cwd) / "target"
            target.mkdir(parents=True, exist_ok=True)
            (target / "manifest.json").write_text(json.dumps(manifest_mock))
        res = MagicMock()
        res.returncode = 0
        res.stdout = "Parsed successfully"
        res.stderr = ""
        return res

    with patch("shutil.which", return_value="/usr/local/bin/dbt"), \
         patch("subprocess.run", side_effect=mock_subprocess):
        lineage, errors, warnings = apply_engine._run_dbt_parse(compiled, parse_mode="strict")
        assert errors == []
        assert warnings == []
        assert lineage is not None
        assert lineage["origin"] == "manifest"
        assert lineage["nodes"][0]["id"] == "stg"


def test_dbt_parse_strict_failure():
    compiled = {
        "dbt/dbt_project.yml": "name: test\n",
        "dbt/models/staging/stg.sql": "select 1",
    }

    def mock_subprocess(*args, **kwargs):
        res = MagicMock()
        res.returncode = 1
        res.stdout = "Parsing error"
        res.stderr = "Compilation Error: model not found"
        return res

    with patch("shutil.which", return_value="/usr/local/bin/dbt"), \
         patch("subprocess.run", side_effect=mock_subprocess):
        lineage, errors, warnings = apply_engine._run_dbt_parse(compiled, parse_mode="strict")
        assert lineage is None
        assert any("Compilation Error" in e for e in errors)
        assert warnings == []


def test_dbt_parse_warn_mode_does_not_fail():
    compiled = {
        "dbt/dbt_project.yml": "name: test\n",
        "dbt/models/staging/stg.sql": "select 1",
    }

    def mock_subprocess(*args, **kwargs):
        res = MagicMock()
        res.returncode = 1
        res.stdout = "Parsing error"
        res.stderr = "Compilation Error: model not found"
        return res

    with patch("shutil.which", return_value="/usr/local/bin/dbt"), \
         patch("subprocess.run", side_effect=mock_subprocess):
        lineage, errors, warnings = apply_engine._run_dbt_parse(compiled, parse_mode="warn")
        assert lineage is None
        assert errors == []
        assert any("Compilation Error" in w for w in warnings)


def test_dbt_parse_missing_binary_strict_fails():
    compiled = {
        "dbt/dbt_project.yml": "name: test\n",
        "dbt/models/staging/stg.sql": "select 1",
    }
    with patch("shutil.which", return_value=None):
        lineage, errors, warnings = apply_engine._run_dbt_parse(compiled, parse_mode="strict")
        assert lineage is None
        assert any("dbt binary không tìm thấy" in e for e in errors)
        assert warnings == []


def test_dbt_parse_missing_binary_warn_skips_with_warning():
    compiled = {
        "dbt/dbt_project.yml": "name: test\n",
        "dbt/models/staging/stg.sql": "select 1",
    }
    with patch("shutil.which", return_value=None):
        lineage, errors, warnings = apply_engine._run_dbt_parse(compiled, parse_mode="warn")
        assert lineage is None
        assert errors == []
        assert any("dbt validation skipped" in w for w in warnings)


def test_dbt_parse_off_mode():
    compiled = {
        "dbt/dbt_project.yml": "name: test\n",
        "dbt/models/staging/stg.sql": "select 1",
    }
    with patch("shutil.which", return_value="/usr/local/bin/dbt"), \
         patch("subprocess.run") as mock_sub:
        lineage, errors, warnings = apply_engine._run_dbt_parse(compiled, parse_mode="off")
        assert lineage is None
        assert errors == []
        assert any("PLATFORM_DBT_PARSE=off" in w for w in warnings)
        mock_sub.assert_not_called()

