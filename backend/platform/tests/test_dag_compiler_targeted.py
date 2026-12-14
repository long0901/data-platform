import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.bundle.schema import DagSpec
from app.compiler.dag_compiler import compile_dag


def test_compile_dag_targeted_conf_and_trigger_rule():
    spec = DagSpec(
        dag_id="test_dag",
        schedule="@daily",
        dlt_sources=["sales_src", "orders_src"],
        dbt_selector="tag:daily",
    )
    source_dest = {"sales_src": "sales_raw", "orders_src": "orders_raw"}
    code = compile_dag(spec, "test_dag", source_dest=source_dest)

    assert 'trigger_rule="none_failed_min_one_success"' in code  # for dbt_build
    assert 'trigger_rule="all_done"' in code  # for refresh_notify
    # source_dest là ĐỐI SỐ Python của runner (không còn nhúng Jinja vào bash).
    # Việc runner dùng nó để dựng `source:raw.<t>+` là hành vi, test ở test_platform_runtime.py.
    assert ("make_dbt_callable(\n            \"build\", 'tag:daily', "
            "{'sales_src': 'sales_raw', 'orders_src': 'orders_raw'}, BUILD_DIR,") in code
    assert "{% for" not in code and "{% if" not in code
    # dbt build đã bao gồm test -> không còn task dbt_test riêng
    assert 'task_id="dbt_test"' not in code
    assert 'refresh_notify' in code

    # Test compilation valid python syntax
    compiled = compile(code, "<string>", "exec")
    assert compiled is not None


# --- Mục 8(b): tham số vận hành lấy từ DagSpec, không hardcode trong compiler ---

def test_operational_params_come_from_spec():
    spec = DagSpec(dag_id="big_load", dlt_sources=["orders"],
                   dagrun_timeout_hours=24, retries=1, retry_delay_minutes=15,
                   max_active_runs=1)
    code = compile_dag(spec, "big_load")
    compile(code, "<gen>", "exec")
    assert "timedelta(hours=24)" in code
    assert '"retries": 1' in code
    assert "timedelta(minutes=15)" in code
    # mặc định cũ (2h/3 lần/5 phút) không còn bị nhúng cứng
    assert "timedelta(hours=2)" not in code


def test_dagrun_timeout_none_means_unlimited():
    """Initial load 300-700GB vượt 2 giờ -> phải tắt được timeout, nếu không dag run bị
    đánh failed và task bị kill giữa chừng rồi retry lại từ đầu."""
    spec = DagSpec(dag_id="big_load", dlt_sources=["orders"], dagrun_timeout_hours=None)
    code = compile_dag(spec, "big_load")
    compile(code, "<gen>", "exec")
    assert "dagrun_timeout=None" in code


def test_defaults_preserve_previous_hardcoded_behaviour():
    code = compile_dag(DagSpec(dag_id="d", dlt_sources=["orders"]), "d")
    assert "dagrun_timeout=timedelta(hours=2)" in code
    assert '"retries": 3' in code
    assert "timedelta(minutes=5)" in code
    assert "max_active_runs=1" in code


def test_rejects_invalid_operational_params():
    import pytest
    for bad in (
        {"dagrun_timeout_hours": 0},
        {"retries": -1},
        {"max_active_runs": 0},
    ):
        with pytest.raises(ValueError):
            compile_dag(DagSpec(dag_id="d", dlt_sources=["orders"], **bad), "d")


def test_compile_dag_with_custom_start_date():
    spec = DagSpec(dag_id="backfill_dag", dlt_sources=["orders"], start_date="2024-01-01")
    code = compile_dag(spec, "backfill_dag")
    assert "start_date=datetime(2024, 1, 1, tzinfo=timezone.utc)" in code


def test_validator_rejects_invalid_start_date():
    from app.bundle.validator import validate_workspace
    from app.bundle.schema import WorkspaceDoc, ResourceDoc, SystemSpec, DocMetadata
    doc = WorkspaceDoc(
        system=SystemSpec(name="test"),
        resources=[
            ResourceDoc(
                kind="dag",
                version=1,
                metadata=DocMetadata(name="invalid_dag"),
                path="dags/invalid.yaml",
                spec={"dag_id": "invalid_dag", "dlt_sources": ["orders"], "start_date": "invalid-date"}
            )
        ]
    )
    errors = validate_workspace(doc)
    assert any("start_date" in err.lower() for err in errors)


def test_task_execution_timeouts_and_backoff():
    spec = DagSpec(
        dag_id="resilient_pipeline",
        dlt_sources=["orders"],
        refresh_targets=["sales_summary"],
        dagrun_timeout_hours=2,
        retries=2,
        retry_delay_minutes=5,
    )
    code = compile_dag(spec, "resilient_pipeline")
    compile(code, "<gen>", "exec")

    # Verify exponential backoff and max retry delay
    assert '"retry_exponential_backoff": True' in code
    assert '"max_retry_delay": timedelta(minutes=30)' in code

    # Verify task-level execution timeouts
    assert "execution_timeout=timedelta(hours=2)" in code
    assert "execution_timeout=timedelta(minutes=5)" in code  # refresh_notify

