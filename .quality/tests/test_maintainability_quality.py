from pathlib import Path
import sys
import textwrap
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from maintainability_quality import (
    inspect_circular_imports,
    inspect_maintainability_quality,
    inspect_python_file_maintainability,
    inspect_technical_debt,
    measure_function_complexity,
)


def test_clean_function_passes(tmp_path: Path):
    py_file = tmp_path / "clean.py"
    py_file.write_text(
        textwrap.dedent(
            """
            def add(a: int, b: int) -> int:
                return a + b
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_python_file_maintainability(py_file)
    assert len(errors) == 0
    assert len(warnings) == 0


def test_function_length_warning(tmp_path: Path):
    py_file = tmp_path / "long_fn.py"
    lines = ["def long_runner():\n"]
    for i in range(120):
        lines.append(f"    x_{i} = {i}\n")
    lines.append("    return x_0\n")
    py_file.write_text("".join(lines), encoding="utf-8")

    errors, warnings = inspect_python_file_maintainability(py_file)
    assert any(w.rule_id == "MAINT-01" for w in warnings), "Phải cảnh báo MAINT-01 khi hàm dài > 100 dòng"


def test_cyclomatic_complexity_warning(tmp_path: Path):
    py_file = tmp_path / "complex_fn.py"
    branches = ["def complex_decision(val):\n"]
    for i in range(18):
        branches.append(f"    if val == {i}:\n        return {i}\n")
    branches.append("    return -1\n")
    py_file.write_text("".join(branches), encoding="utf-8")

    errors, warnings = inspect_python_file_maintainability(py_file)
    assert any(w.rule_id == "MAINT-02" for w in warnings), "Phải cảnh báo MAINT-02 khi complexity > 15"


def test_circular_imports_detected(tmp_path: Path):
    app_dir = tmp_path / "app"
    app_dir.mkdir(parents=True)

    # Module A imports Module B
    (app_dir / "mod_a.py").write_text(
        textwrap.dedent(
            """
            from app.mod_b import func_b

            def func_a():
                return func_b()
            """
        ),
        encoding="utf-8",
    )

    # Module B imports Module A -> Circular!
    (app_dir / "mod_b.py").write_text(
        textwrap.dedent(
            """
            from app.mod_a import func_a

            def func_b():
                return func_a()
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_circular_imports(app_dir)
    assert any(e.rule_id == "MAINT-05" for e in errors), "Phải bắt lỗi MAINT-05 khi có Circular Import A <-> B"


def test_technical_debt_ledger_collection(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    py_file = app_dir / "service.py"
    py_file.write_text(
        textwrap.dedent(
            """
            # TODO: refactor this method later
            def step_one():
                pass

            # FIXME: handle edge case with zero division
            def step_two():
                pass
            """
        ),
        encoding="utf-8",
    )

    errors, warnings, ledger = inspect_technical_debt(tmp_path)
    tags = [item["tag"] for item in ledger]
    assert "TODO" in tags
    assert "FIXME" in tags
    assert len(ledger) == 2


def test_repo_maintainability_has_zero_errors():
    """Toàn bộ repo hiện tại không được có bất kỳ lỗi ERROR nào (zero circular imports & zero catastrophic functions)."""
    repo_root = Path(__file__).resolve().parent.parent.parent
    errors, warnings, ledger = inspect_maintainability_quality(repo_root)
    assert len(errors) == 0, f"Repo có lỗi Maintainability: {[e.message for e in errors]}"
