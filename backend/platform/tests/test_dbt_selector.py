"""Phase A (Dynamic Pipeline): dbt_selector + model tags + validator rules."""
from __future__ import annotations

import pytest

from app.bundle.schema import DagSpec, ModelSpec, ResourceDoc, WorkspaceDoc, SystemSpec
from app.bundle.validator import validate_workspace, require_valid_selector
from app.compiler.dag_compiler import compile_dag
from app.compiler.dbt_compiler import compile_dbt_model


def _ws(resources: list[ResourceDoc]) -> WorkspaceDoc:
    return WorkspaceDoc(system=SystemSpec(), resources=resources)


def _src(name: str, path: str = "") -> ResourceDoc:
    return ResourceDoc(
        kind="dlt_source", version=1,
        metadata={"name": name, "pipeline": "sales"},
        spec={"source_type": "mysql", "connection": "mysql_orders",
              "table": name, "primary_key": "id"},
        path=path or f"sources/{name}.yaml",
    )


def _dag(name: str, sources: list[str], selector: str | None = None,
         dag_id: str | None = None, path: str = "") -> ResourceDoc:
    spec: dict = {"dag_id": dag_id or name, "dlt_sources": sources}
    if selector is not None:
        spec["dbt_selector"] = selector
    return ResourceDoc(kind="dag", version=1,
                       metadata={"name": name, "pipeline": "sales"},
                       spec=spec, path=path or f"dags/{name}.yaml")


# --- compiler: dag ---

def test_compile_dag_with_selector_adds_select_flag_to_build():
    spec = DagSpec(dag_id="daily_sales", dlt_sources=["orders"], dbt_selector="tag:sales")
    code = compile_dag(spec, "sales")
    # Selector là đối số Python của runner (platform_runtime.make_dbt_callable), không còn
    # là chuỗi bash ghép trong DAG. Việc nó có thành `--select` hay không là hành vi của
    # run_dbt() và được test riêng ở test_platform_runtime.py.
    assert "make_dbt_callable(\n            \"build\", 'tag:sales'" in code


def test_compile_dag_without_selector_builds_all_models_unchanged():
    spec = DagSpec(dag_id="daily_sales", dlt_sources=["orders"])
    code = compile_dag(spec, "sales")
    # Không có dbt_selector -> truyền chuỗi rỗng, runner bỏ hẳn --select => build toàn project.
    assert "make_dbt_callable(\n            \"build\", ''" in code


def test_compile_dag_rejects_shell_metachar_in_selector():
    spec = DagSpec(dag_id="daily_sales", dlt_sources=["orders"],
                   dbt_selector='tag:sales"; rm -rf /')
    with pytest.raises(ValueError):
        compile_dag(spec, "sales")


def test_require_valid_selector_accepts_dbt_syntax():
    for ok in ["tag:sales", "+tag:sales", "stg_orders+", "tag:a,tag:b", "@sel", "path.to.model", "*", "source:raw.orders+ source:raw.customers+", "tag:sales tag:finance"]:
        require_valid_selector(ok)
    for bad in ["tag:sales; ls", "$(x)", "`x`", "a'b", 'a"b', "a&b", "a|b", ""]:
        with pytest.raises(ValueError):
            require_valid_selector(bad)


# --- compiler: dbt model tags ---

def test_compile_dbt_model_renders_tags_in_config():
    spec = ModelSpec(layer="staging", sql="select 1 as id", tags=["sales", "core"])
    _, schema_yml = compile_dbt_model(spec, "stg_orders")
    assert "tags:" in schema_yml and "- sales" in schema_yml and "- core" in schema_yml


def test_compile_dbt_model_without_tags_has_no_tags_key():
    spec = ModelSpec(layer="staging", sql="select 1 as id")
    _, schema_yml = compile_dbt_model(spec, "stg_orders")
    assert "tags:" not in schema_yml


# --- validator ---

def test_validator_rejects_source_claimed_by_two_dags():
    ws = _ws([
        _src("orders"),
        _dag("dag_a", ["orders"], dag_id="dag_a"),
        _dag("dag_b", ["orders"], dag_id="dag_b"),
    ])
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert any("đã thuộc DAG khác" in e for e in errors)


def test_validator_allows_disjoint_sources_across_dags():
    ws = _ws([
        _src("orders"), _src("customers"),
        _dag("dag_a", ["orders"], dag_id="dag_a"),
        _dag("dag_b", ["customers"], dag_id="dag_b"),
    ])
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert not any("đã thuộc DAG khác" in e for e in errors)


def test_validator_rejects_invalid_selector_at_plan_time():
    ws = _ws([
        _src("orders"),
        _dag("dag_a", ["orders"], selector="tag:sales; rm -rf /", dag_id="dag_a"),
    ])
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert any("dbt_selector" in e for e in errors)


def test_validator_accepts_valid_selector():
    ws = _ws([
        _src("orders"),
        _dag("dag_a", ["orders"], selector="+tag:sales", dag_id="dag_a"),
    ])
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert not any("dbt_selector" in e for e in errors)


# --- Phase C: per-model visibility qua run_results.json ---

def test_compile_dag_writes_run_results_into_shared_workspace_and_propagates_failure():
    """Per-model visibility qua FILE, không qua marker trong stdout.

    Bản cũ: dbt ghi run_results.json vào /tmp trên worker -> task in "DBT_RESULTS: [...]"
    ra stdout -> API kéo TOÀN BỘ log về quét ngược tìm marker. Nay target-path nằm trong
    volume workspace (mount ở cả worker lẫn platform-api) nên API đọc thẳng file.
    """
    import platform_runtime

    spec = DagSpec(dag_id="daily_sales", dlt_sources=["orders"])
    code = compile_dag(spec, "sales")
    assert "print_run_results" not in code
    assert "DBT_RESULTS" not in code

    # target-path nằm dưới workspace/runs/<dag_id>/<run_id>, KHÔNG phải /tmp
    target = platform_runtime.dbt_target_dir("daily_sales", "manual__2026-01-01T00:00:00+00:00")
    assert target.parent.parent.name == "runs"
    assert target.parent.name == "daily_sales"
    assert target.is_dir()


def test_compile_workspace_no_longer_ships_print_run_results_helper():
    from app.compiler import compile_workspace
    ws = _ws([_src("orders"), _dag("dag_a", ["orders"], dag_id="dag_a")])
    out = compile_workspace(ws)
    assert "dbt/print_run_results.py" not in out
    # nhưng project dbt vẫn phải đầy đủ
    assert "dbt/dbt_project.yml" in out
    assert "dbt/macros/generate_schema_name.sql" in out


def test_dbt_run_dir_matches_sanitize_rule_used_in_generated_dag():
    """API và runtime của task phải dùng CÙNG luật sanitize run_id.

    platform-api (app/store.py) và task runtime (platform_runtime) chạy ở 2 container khác
    nhau nên không import chéo được — nếu 2 hằng này lệch, task ghi run_results.json vào
    một đường mà API đọc ở đường khác, và UI im lặng báo "chưa có kết quả".
    """
    import platform_runtime
    from app.store import RUN_DIR_SANITIZE_PATTERN, dbt_run_dir

    assert platform_runtime.RUN_DIR_SANITIZE_PATTERN == RUN_DIR_SANITIZE_PATTERN
    raw_run_id = "scheduled__2026-08-18T16:00:00+00:00"
    assert platform_runtime.sanitize_run_id(raw_run_id) == dbt_run_dir("d", raw_run_id).name
    # run_id thật của Airflow có ':' và '+'
    p = dbt_run_dir("d", "scheduled__2026-08-18T16:00:00+00:00")
    assert p.name == "scheduled__2026-08-18T16_00_00_00_00"
    assert p.parent.name == "d"
    assert p.parent.parent.name == "runs"


def test_compile_dag_auto_tracks_downstream_when_selector_empty():
    spec = DagSpec(
        dag_id="product_ingest",
        dlt_sources=["postgres_products", "postgres_categories"],
        no_dbt=False,
    )
    source_dest = {
        "postgres_products": "pim_products",
        "postgres_categories": "pim_categories",
    }
    code = compile_dag(spec, "product_ingest", source_dest=source_dest)
    assert "make_dbt_callable(\n            \"build\", 'source:raw.pim_products+ source:raw.pim_categories+'" in code

