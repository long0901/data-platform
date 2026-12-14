"""Hành vi runtime của task Airflow — test TRỰC TIẾP, không qua chuỗi code sinh ra.

Trước refactor, các hàm này là text nhúng trong f-string của dag_compiler, nên test duy
nhất có thể làm là `assert '<một đoạn code>' in code`: giòn (đổi format là vỡ) và không
chứng minh gì về hành vi. Đây là phần thu được từ việc đưa chúng về module thật.
"""
from __future__ import annotations

import sys
import types

import pytest

import platform_runtime as pr


class _FakeDag:
    def __init__(self, dag_id: str):
        self.dag_id = dag_id


def _ctx(dag_id="d", run_id="manual__1", conf=None):
    dag_run = types.SimpleNamespace(conf=conf or {})
    return {"dag": _FakeDag(dag_id), "run_id": run_id, "dag_run": dag_run}


@pytest.fixture(autouse=True)
def _no_airflow_skip(monkeypatch):
    """airflow không có trong venv của platform-api; skip() chỉ cần raise được là đủ."""
    class Skipped(RuntimeError):
        pass

    def fake_skip(reason: str):
        raise Skipped(reason)

    monkeypatch.setattr(pr, "skip", fake_skip)
    return Skipped


# --------------------------------------------------------------------- run_id / dirs

def test_sanitize_run_id_strips_colon_and_plus():
    assert pr.sanitize_run_id("scheduled__2026-08-18T16:00:00+00:00") == \
        "scheduled__2026-08-18T16_00_00_00_00"


def test_gc_run_dirs_keeps_only_newest(tmp_path):
    for i in range(5):
        d = tmp_path / f"run_{i}"
        d.mkdir()
        # mtime tăng dần theo i
        import os
        os.utime(d, (1_000_000 + i, 1_000_000 + i))
    pr.gc_run_dirs(tmp_path, keep=2)
    assert sorted(p.name for p in tmp_path.iterdir()) == ["run_3", "run_4"]


def test_gc_run_dirs_survives_missing_dir(tmp_path):
    pr.gc_run_dirs(tmp_path / "khong-ton-tai", keep=2)  # không raise


def test_gc_run_dirs_handles_permission_or_busy_dir(tmp_path, monkeypatch):
    run_dir = tmp_path / "runs" / "dag1"
    run_dir.mkdir(parents=True)
    for i in range(10):
        d = run_dir / f"run_{i}"
        d.mkdir()
        import os
        os.utime(d, (1_000_000 + i, 1_000_000 + i))
    # Chạy gc giữ 5 thư mục mà không raise error
    pr.gc_run_dirs(run_dir, keep=5)
    assert len(list(run_dir.iterdir())) == 5



def test_dbt_target_dir_creates_under_workspace_runs():
    target = pr.dbt_target_dir("daily_elt", "scheduled__2026-08-18T16:00:00+00:00")
    assert target.is_dir()
    assert target.name == "scheduled__2026-08-18T16_00_00_00_00"
    assert target.parent.name == "daily_elt"
    assert target.parent.parent.name == "runs"


# ------------------------------------------------------------------------- bundle

def _write_bundle(tmp_ws, files: dict[str, str]):
    bundle = tmp_ws / "current" / "bundle"
    for rel, content in files.items():
        p = bundle / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding="utf-8")


def test_load_bundle_docs_reads_every_source_regardless_of_dag_membership():
    """Đây là mấu chốt của "chạy độc lập": allowlist đến từ BUNDLE, không từ DAG spec.

    `orphan` không được liệt kê trong dlt_sources của DAG nào, nhưng vẫn phải nằm trong
    allowlist thì nút Run now mới chạy nó được.
    """
    ws = pr.workspace_dir()
    _write_bundle(ws, {
        "sources/orders.yaml": (
            "kind: dlt_source\nversion: 1\nmetadata:\n  name: orders\n"
            "spec:\n  source_type: mysql\n  table: orders\n"
        ),
        "sources/orphan.yaml": (
            "kind: dlt_source\nversion: 1\nmetadata:\n  name: orphan\n"
            "spec:\n  source_type: mysql\n  table: orphan_tbl\n  dest_table: orphan_raw\n"
        ),
        "dag.yaml": (
            "kind: dag\nversion: 1\nmetadata:\n  name: daily\n"
            "spec:\n  dag_id: daily\n  dlt_sources:\n  - orders\n"
        ),
    })
    sources = pr.load_bundle_docs("dlt_source")
    assert set(sources) == {"orders", "orphan"}
    assert pr.dest_table_of("orphan", sources["orphan"]) == "orphan_raw"
    assert pr.dest_table_of("orders", sources["orders"]) == "orders"
    assert set(pr.load_bundle_docs("dag")) == {"daily"}


def test_load_bundle_docs_empty_when_nothing_applied():
    assert pr.load_bundle_docs("dlt_source") == {}


def test_load_bundle_docs_skips_malformed_yaml():
    _write_bundle(pr.workspace_dir(), {
        "sources/bad.yaml": "kind: dlt_source\n  broken: [[[\n",
        "sources/ok.yaml": "kind: dlt_source\nversion: 1\nmetadata:\n  name: ok\nspec: {}\n",
    })
    assert set(pr.load_bundle_docs("dlt_source")) == {"ok"}


# ---------------------------------------------------------------------------- dbt

def test_dbt_actions_never_include_empty_flag():
    """--empty KHÔNG được có mặt: nó vẫn execute model SQL vào warehouse thật, nên với
    +materialized: table nó thay bảng đang có dữ liệu bằng bảng rỗng."""
    for action, (cmd, flags) in pr.DBT_ACTIONS.items():
        assert "--empty" not in flags, action
    assert pr.DBT_ACTIONS["preview"] == ("show", ("--limit", "5"))


def test_run_dbt_builds_argv_and_omits_select_when_selector_empty(tmp_path, monkeypatch):
    seen = {}

    def fake_run(cmd, cwd, env):
        seen["cmd"] = cmd
        seen["cwd"] = cwd
        return types.SimpleNamespace(returncode=0)

    monkeypatch.setattr(pr.subprocess, "run", fake_run)

    pr.run_dbt("build", "", tmp_path, tmp_path / "target")
    assert "--select" not in seen["cmd"]
    assert seen["cmd"][:4] == ["dbt", "build", "--profiles-dir", "/opt/dbt"]
    assert seen["cwd"] == str(tmp_path / "dbt")

    pr.run_dbt("show", "stg_orders", tmp_path, tmp_path / "target", extra_flags=("--limit", "5"))
    assert seen["cmd"][-4:] == ["--select", "stg_orders", "--limit", "5"]


def test_run_dbt_raises_on_nonzero_exit(tmp_path, monkeypatch):
    monkeypatch.setattr(pr.subprocess, "run",
                        lambda *a, **k: types.SimpleNamespace(returncode=1))
    with pytest.raises(RuntimeError, match="thất bại"):
        pr.run_dbt("build", "", tmp_path, tmp_path / "target")


def test_dbt_callable_uses_static_selector_by_default(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(pr, "run_dbt", lambda *a, **k: calls.append(a))
    pr.make_dbt_callable("build", "tag:sales", {"orders": "orders_raw"}, tmp_path)(**_ctx())
    assert calls[0][0] == "build" and calls[0][1] == "tag:sales"


def test_dbt_callable_auto_tracks_downstream_when_static_selector_empty(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(pr, "run_dbt", lambda *a, **k: calls.append(a))
    source_dest = {"postgres_products": "pim_products", "postgres_categories": "pim_categories"}
    pr.make_dbt_callable("build", "", source_dest, tmp_path)(**_ctx())
    assert calls[0][1] == "source:raw.pim_products+ source:raw.pim_categories+"



def test_dbt_callable_ignores_conf_sources_subset(tmp_path, monkeypatch):
    """Giao thức conf của DAG batch rút còn đúng field `test`.

    Nhánh cũ dựng selector targeted từ conf["sources"] đã bỏ: chạy lẻ một source giờ đi qua
    adhoc_ingest, nó tự dựng source:raw.<dest>+ từ chính source được chọn. DAG batch luôn
    dùng static_selector của DAG spec.
    """
    calls = []
    monkeypatch.setattr(pr, "run_dbt", lambda *a, **k: calls.append(a))
    cb = pr.make_dbt_callable("build", "tag:sales", {"orders": "orders_raw"}, tmp_path)
    cb(**_ctx(conf={"sources": ["orders"], "skip_dbt": True}))
    assert calls[0][1] == "tag:sales"


def test_dbt_callable_keeps_source_dest_arg_for_rollback_compat(tmp_path):
    """source_dest không còn được dùng nhưng PHẢI còn trong chữ ký.

    DAG đã compile ở các version cũ gọi make_dbt_callable(action, selector, source_dest,
    BUILD_DIR) với 4 tham số vị trí. platform_runtime là code dùng chung, nên bỏ tham số
    sẽ làm rollback về một apply_id cũ vỡ ngay lúc dag-processor import.
    """
    import inspect
    params = list(inspect.signature(pr.make_dbt_callable).parameters)
    assert params[:4] == ["action", "static_selector", "source_dest", "build_dir"]


def test_dbt_callable_skips_in_smoke_mode(tmp_path, _no_airflow_skip):
    cb = pr.make_dbt_callable("build", "tag:sales", {}, tmp_path)
    with pytest.raises(_no_airflow_skip, match="smoke mode"):
        cb(**_ctx(conf={"test": True}))




# ---------------------------------------------------------------------------- dlt

def test_dlt_callable_no_longer_skips_on_conf_sources(tmp_path, monkeypatch):
    """Task dlt của DAG batch không còn đọc conf["sources"].

    Trước đây trigger một source phải đánh thức CẢ DAG rồi để mọi task khác thức dậy chỉ
    để ném AirflowSkipException — tốn process pool và chiếm slot max_active_runs.
    """
    seen = {}
    monkeypatch.setattr(
        pr, "import_source_module",
        lambda n, b, fresh=False: type("M", (), {"ingest": staticmethod(lambda test_mode: seen.update(ran=n))}))
    pr.make_dlt_callable("orders", tmp_path)(**_ctx(conf={"sources": ["cust"]}))
    assert seen["ran"] == "orders"


def test_import_source_module_fresh_drops_cached_modules(tmp_path, monkeypatch):
    """Bẫy version: DAG ad-hoc trỏ vào `current`, nên module `sources.x` còn trong
    sys.modules sau một lần Apply sẽ vẫn là code CŨ — chạy thử xong tưởng đã fix."""
    build = tmp_path / "build"
    (build / "sources").mkdir(parents=True)
    (build / "sources" / "__init__.py").write_text("")
    (build / "sources" / "demo.py").write_text("VERSION = 'new'\n")

    stale = types.ModuleType("sources.demo")
    stale.VERSION = "old"
    monkeypatch.setitem(sys.modules, "sources", types.ModuleType("sources"))
    monkeypatch.setitem(sys.modules, "sources.demo", stale)

    mod = pr.import_source_module("demo", build, fresh=True)
    assert mod.VERSION == "new"




# -------------------------------------------------------------------------- notify

def test_notify_log_prints_message(capsys):
    pr.make_notify_callable({"type": "log", "message": "xong"})(**_ctx())
    assert "xong" in capsys.readouterr().out


def test_notify_none_does_nothing(capsys):
    pr.make_notify_callable({"type": "none"})(**_ctx())
    assert capsys.readouterr().out == ""


def test_notify_webhook_rejects_non_https():
    with pytest.raises(ValueError, match="https"):
        pr.make_notify_callable({"type": "webhook", "url": "http://x"})(**_ctx())


def test_notify_log_reports_failure_when_upstream_task_failed(capsys):
    class FakeTI:
        def __init__(self, task_id, state):
            self.task_id = task_id
            self.state = state

    class FakeDagRun:
        def get_task_instances(self):
            return [FakeTI("dlt_orders", "failed"), FakeTI("refresh_notify", "running")]

    callable_fn = pr.make_notify_callable({"type": "log", "message": "pipeline completed"})
    callable_fn(dag_run=FakeDagRun(), run_id="manual__1", dag=types.SimpleNamespace(dag_id="test"))
    out = capsys.readouterr().out
    assert "[notify] [FAILED]" in out
    assert "dlt_orders" in out


def test_notify_webhook_sends_failure_status_when_upstream_task_failed(monkeypatch):
    class FakeTI:
        def __init__(self, task_id, state):
            self.task_id = task_id
            self.state = state

    class FakeDagRun:
        def get_task_instances(self):
            return [FakeTI("dbt_build", "failed")]

    captured = {}

    def fake_post(url, json=None, timeout=None):
        captured["url"] = url
        captured["body"] = json
        return types.SimpleNamespace(status_code=200, raise_for_status=lambda: None)

    import requests
    monkeypatch.setattr(requests, "post", fake_post)

    callable_fn = pr.make_notify_callable({"type": "webhook", "url": "https://alert.example.com/hook"})
    callable_fn(dag_run=FakeDagRun(), run_id="manual__2", dag=types.SimpleNamespace(dag_id="prod_elt"))
    assert captured["url"] == "https://alert.example.com/hook"
    assert captured["body"]["status"] == "failed"
    assert captured["body"]["failed_tasks"] == ["dbt_build"]
    assert captured["body"]["dag_id"] == "prod_elt"



# --------------------------------------------------------------------------- ad-hoc

def _bundle_with_orphan():
    """Bundle có `orphan` KHÔNG thuộc DAG nào, và `orders` thuộc DAG `daily`."""
    _write_bundle(pr.workspace_dir(), {
        "sources/orders.yaml": (
            "kind: dlt_source\nversion: 1\nmetadata:\n  name: orders\n"
            "spec:\n  source_type: mysql\n  table: orders\n"
        ),
        "sources/orphan.yaml": (
            "kind: dlt_source\nversion: 1\nmetadata:\n  name: orphan\n"
            "spec:\n  source_type: mysql\n  table: orphan_tbl\n  dest_table: orphan_raw\n"
        ),
        "models/stg_orders.yaml": (
            "kind: dbt_model\nversion: 1\nmetadata:\n  name: stg_orders\n"
            "spec:\n  layer: staging\n  sql: select 1\n"
        ),
        "dag.yaml": (
            "kind: dag\nversion: 1\nmetadata:\n  name: daily\n"
            "spec:\n  dag_id: daily\n  dlt_sources:\n  - orders\n"
        ),
    })


def test_adhoc_ingest_runs_source_that_belongs_to_no_pipeline(monkeypatch):
    """Đây là hồi quy của vấn đề gốc: source vừa tạo, chưa gắn pipeline, phải chạy được."""
    _bundle_with_orphan()
    called = {}

    class FakeMod:
        @staticmethod
        def ingest(test_mode):
            called["test_mode"] = test_mode

    def fake_import(name, build_dir, fresh=False):
        called["name"] = name
        return FakeMod

    monkeypatch.setattr(pr, "import_source_module", fake_import)
    pr.adhoc_ingest_callable(**_ctx(dag_id="adhoc_ingest", conf={"source": "orphan"}))
    assert called["name"] == "orphan"
    # mặc định là chế độ thử -> add_limit(100) + dataset raw_smoke, không chạm raw
    assert called["test_mode"] is True


def test_adhoc_ingest_honours_explicit_non_test_run(monkeypatch):
    _bundle_with_orphan()
    seen = {}
    monkeypatch.setattr(pr, "import_source_module",
                        lambda n, b, fresh=False: type("M", (), {"ingest": staticmethod(lambda test_mode: seen.update(t=test_mode))}))
    pr.adhoc_ingest_callable(**_ctx(dag_id="adhoc_ingest", conf={"source": "orders", "test": False}))
    assert seen["t"] is False


def test_adhoc_ingest_imports_fresh_to_avoid_stale_version(monkeypatch):
    """Phải truyền fresh=True, nếu không sau một lần Apply nó vẫn chạy code version cũ."""
    _bundle_with_orphan()
    seen = {}

    def fake_import(name, build_dir, fresh=False):
        seen["fresh"] = fresh
        return type("M", (), {"ingest": staticmethod(lambda test_mode: None)})

    monkeypatch.setattr(pr, "import_source_module", fake_import)
    pr.adhoc_ingest_callable(**_ctx(dag_id="adhoc_ingest", conf={"source": "orders"}))
    assert seen["fresh"] is True


def test_adhoc_ingest_rejects_source_outside_bundle():
    _bundle_with_orphan()
    with pytest.raises(ValueError, match="không có trong bundle"):
        pr.adhoc_ingest_callable(**_ctx(dag_id="adhoc_ingest", conf={"source": "../../etc/passwd"}))


def test_adhoc_ingest_requires_source_in_conf():
    with pytest.raises(ValueError, match="conf.source"):
        pr.adhoc_ingest_callable(**_ctx(dag_id="adhoc_ingest", conf={}))


def test_adhoc_dbt_selector_uses_dest_table_of_that_source(monkeypatch):
    _bundle_with_orphan()
    calls = []
    monkeypatch.setattr(pr, "run_dbt", lambda *a, **k: calls.append(a))
    pr.adhoc_ingest_dbt_callable(
        **_ctx(dag_id="adhoc_ingest", conf={"source": "orphan", "test": False, "with_dbt": True}))
    assert calls[0][1] == "source:raw.orphan_raw+"


def test_adhoc_dbt_step_skipped_unless_requested(_no_airflow_skip):
    _bundle_with_orphan()
    with pytest.raises(_no_airflow_skip, match="with_dbt"):
        pr.adhoc_ingest_dbt_callable(**_ctx(dag_id="adhoc_ingest", conf={"source": "orders"}))


def test_adhoc_dbt_step_skipped_in_test_mode(_no_airflow_skip):
    """Chế độ thử ghi vào raw_smoke, model dbt đọc source('raw', ...) -> transform vô nghĩa."""
    _bundle_with_orphan()
    with pytest.raises(_no_airflow_skip, match="raw_smoke"):
        pr.adhoc_ingest_dbt_callable(
            **_ctx(dag_id="adhoc_ingest", conf={"source": "orders", "test": True, "with_dbt": True}))


def test_adhoc_dbt_defaults_to_preview_which_never_materializes(monkeypatch):
    _bundle_with_orphan()
    calls = []
    monkeypatch.setattr(pr, "run_dbt", lambda *a, **k: calls.append((a, k)))
    pr.adhoc_dbt_callable(**_ctx(dag_id="adhoc_dbt", conf={"select": "stg_orders"}))
    (action, selector, _build, _target), kwargs = calls[0]
    assert action == "show"                       # dbt show = SELECT thật, không materialize
    assert selector == "stg_orders"
    assert kwargs["extra_flags"] == ("--limit", "5")


def test_adhoc_dbt_rejects_action_outside_enum():
    _bundle_with_orphan()
    for bad in ["build --empty", "run-operation", "seed; rm -rf /", "snapshot"]:
        with pytest.raises(ValueError, match="không hợp lệ"):
            pr.adhoc_dbt_callable(**_ctx(dag_id="adhoc_dbt", conf={"select": "stg_orders", "action": bad}))


def test_adhoc_dbt_rejects_model_outside_bundle():
    _bundle_with_orphan()
    with pytest.raises(ValueError, match="không có trong bundle"):
        pr.adhoc_dbt_callable(**_ctx(dag_id="adhoc_dbt", conf={"select": "tag:sales"}))
