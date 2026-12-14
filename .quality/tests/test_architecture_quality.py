from pathlib import Path
import sys
import textwrap
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from architecture_quality import (
    build_import_graph,
    find_dependency_cycles,
    get_module_layer,
    inspect_architecture_quality,
)


def test_layer_inversion_infra_importing_service_fails(tmp_path: Path):
    app_dir = tmp_path / "app"
    app_dir.mkdir(parents=True)

    # store (infra_core) import catalog (service) ở top-level -> Vi phạm!
    (app_dir / "catalog.py").write_text("def get_catalog(): pass\n", encoding="utf-8")
    (app_dir / "store.py").write_text(
        textwrap.dedent(
            """
            from app.catalog import get_catalog

            def init_store():
                return get_catalog()
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_architecture_quality(app_dir)
    assert any(e.rule_id == "ARCH-01" for e in errors), "Phải bắt lỗi ARCH-01 khi infra import service"


def test_service_importing_presentation_top_level_fails(tmp_path: Path):
    app_dir = tmp_path / "app"
    app_dir.mkdir(parents=True)

    (app_dir / "api.py").write_text("def my_route(): pass\n", encoding="utf-8")
    (app_dir / "landing.py").write_text(
        textwrap.dedent(
            """
            from app.api import my_route

            def process_file():
                pass
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_architecture_quality(app_dir)
    assert any(e.rule_id == "ARCH-01" for e in errors), "Phải bắt lỗi ARCH-01 khi service import presentation top-level"


def test_compiler_isolation_violation_fails(tmp_path: Path):
    app_dir = tmp_path / "app"
    comp_dir = app_dir / "compiler"
    comp_dir.mkdir(parents=True)

    (app_dir / "airflow_client.py").write_text("class AirflowClient: pass\n", encoding="utf-8")
    (comp_dir / "dbt_compiler.py").write_text(
        textwrap.dedent(
            """
            from app.airflow_client import AirflowClient

            def compile_dbt():
                client = AirflowClient()
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_architecture_quality(app_dir)
    assert any(e.rule_id == "ARCH-03" for e in errors), "Phải bắt lỗi ARCH-03 khi compiler import airflow_client"


def test_top_level_circular_dependency_fails(tmp_path: Path):
    app_dir = tmp_path / "app"
    app_dir.mkdir(parents=True)

    (app_dir / "mod_x.py").write_text(
        textwrap.dedent(
            """
            from app.mod_y import func_y
            def func_x(): pass
            """
        ),
        encoding="utf-8",
    )
    (app_dir / "mod_y.py").write_text(
        textwrap.dedent(
            """
            from app.mod_x import func_x
            def func_y(): pass
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_architecture_quality(app_dir)
    assert any(e.rule_id == "ARCH-02" and e.severity == "ERROR" for e in errors), "Phải bắt lỗi ARCH-02 ERROR khi có cycle top-level"


def test_lazy_circular_dependency_warns(tmp_path: Path):
    app_dir = tmp_path / "app"
    app_dir.mkdir(parents=True)

    (app_dir / "mod_a.py").write_text(
        textwrap.dedent(
            """
            from app.mod_b import func_b
            def func_a(): pass
            """
        ),
        encoding="utf-8",
    )
    (app_dir / "mod_b.py").write_text(
        textwrap.dedent(
            """
            def func_b():
                from app.mod_a import func_a
                return func_a()
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_architecture_quality(app_dir)
    assert any(w.rule_id == "ARCH-02" and w.severity == "WARN" for w in warnings), "Phải cảnh báo ARCH-02 WARN khi có lazy cycle"


def test_repo_architecture_has_zero_errors():
    """Toàn bộ repo hiện tại phải có 0 lỗi vi phạm kiến trúc nghiêm trọng (zero top-level cycles & zero layer inversions)."""
    repo_app = Path(__file__).resolve().parent.parent.parent / "backend" / "platform" / "app"
    errors, warnings = inspect_architecture_quality(repo_app)
    assert len(errors) == 0, f"Repo có lỗi Architecture: {[e.message for e in errors]}"
