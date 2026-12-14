"""Mỗi test độc lập (conftest cấp workspace tạm riêng) — không order-dependent như v1."""
import io
import zipfile
from contextlib import nullcontext
from pathlib import Path

import pytest
import yaml

from app.bundle.zipper import zip_entries
from app.plan_store import save_plan
from app.apply_engine import apply_plan, rollback
from app import store


def _bundle_zip(table="orders"):
    return zip_entries({
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1,
                                       "metadata": {"name": "ws"}, "spec": {}}),
        "pipelines/sales/sources/orders.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "orders", "pipeline": "sales"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": table, "primary_key": "id",
                     "write_disposition": "merge"}}),
        "pipelines/sales/dag.yaml": yaml.safe_dump({
            "kind": "dag", "version": 1,
            "metadata": {"name": "daily_elt_sales"},
            "spec": {"dag_id": "daily_elt_sales", "dlt_sources": ["orders"]}}),
    })


def _plan_and_apply(table="orders", base=None):
    plan_id = save_plan(_bundle_zip(table), {"summary": {}, "details": []},
                        base_apply_id=base if base is not None else store.get_active_apply_id())
    return apply_plan(plan_id)


def _bundle_with_vector_profile(table="orders"):
    with zipfile.ZipFile(io.BytesIO(_bundle_zip(table))) as archive:
        entries = {name: archive.read(name) for name in archive.namelist()}
    entries["vectors/customers.yaml"] = yaml.safe_dump({
        "kind": "vector_profile", "version": 1,
        "metadata": {"name": "customers_vector"},
        "spec": {
            "relation": "mart.customers",
            "content_columns": ["name"],
            "index": {"method": "none"},
        },
    })
    return zip_entries(entries)


def test_apply_creates_active_version_with_build_split():
    res = _plan_and_apply()
    assert res["status"] == "applied"
    current = store.current_link()
    assert (current / "bundle" / "system.yaml").exists()
    assert (current / "build" / "sources" / "orders.py").exists()
    assert (current / "build" / "dags" / "daily_elt_sales.py").exists()
    assert (current / "build" / "dbt" / "macros" / "generate_schema_name.sql").exists()
    assert (current / "manifest.json").exists()
    assert "sql_table" in (current / "build" / "sources" / "orders.py").read_text()
    assert store.get_active_dag_ids() == ["daily_elt_sales"]


def test_apply_stale_plan_rejected():
    _plan_and_apply("orders")
    # plan dựa trên base cũ (None) trong khi workspace đã có version -> stale
    stale_plan = save_plan(_bundle_zip("orders_v2"), {"summary": {}, "details": []},
                           base_apply_id=None)
    res = apply_plan(stale_plan)
    assert res["status"] == "stale"
    assert apply_plan(stale_plan, force=True)["status"] == "applied"


def test_apply_then_rollback():
    first = _plan_and_apply("orders")
    second = _plan_and_apply("orders_v2")
    assert second["apply_id"] != first["apply_id"]
    out = rollback(first["apply_id"])
    assert out["status"] == "rolled_back"
    docs = store.get_workspace_docs()
    assert any(d.spec.get("table") == "orders" for d in docs)


def test_rollback_is_blocked_when_a_dag_run_is_active(monkeypatch):
    first = _plan_and_apply("orders")
    _plan_and_apply("orders_v2")

    import app.apply_engine as apply_engine
    monkeypatch.setattr(apply_engine, "_guard_active_runs", lambda: (True, ["run active"]))

    assert rollback(first["apply_id"]) == {"status": "blocked", "errors": ["run active"]}


def test_apply_preserves_current_version_when_vector_migration_fails(monkeypatch):
    first = _plan_and_apply("orders")
    plan_id = save_plan(_bundle_with_vector_profile("orders_v2"), {"summary": {}, "details": []}, base_apply_id=first["apply_id"])

    import app.apply_engine as apply_engine
    monkeypatch.setattr("app.catalog.get_connection", lambda: nullcontext(object()))

    def fail_migration(_ws, _conn, strict=False):
        raise RuntimeError("vector migration failed")

    monkeypatch.setattr(apply_engine, "apply_vector_profile_migrations", fail_migration)

    result = apply_plan(plan_id)

    assert result["status"] == "failed"
    assert result["reason"] == "invalid_bundle"
    assert store.get_active_apply_id() == first["apply_id"]


def test_gc_keeps_recent_and_active():
    ids = [_plan_and_apply(f"t{i}")["apply_id"] for i in range(4)]
    store.gc_versions(keep=2)
    remaining = {p.name for p in store.versions_dir().iterdir()}
    assert ids[-1] in remaining and ids[-2] in remaining
    assert ids[0] not in remaining


def test_gc_spares_active_version_outside_keep_window():
    """Load-bearing cho nhánh 'active không bị gc dù ngoài cửa sổ keep': rollback về
    version CŨ NHẤT rồi gc(keep=2) — nếu ai đó xoá nhánh `if old.name == active: continue`
    trong gc_versions(), test này fail (khác test_gc_keeps_recent_and_active ở trên, nơi
    active luôn trùng với version mới nhất nên nhánh active không bao giờ được thực thi)."""
    ids = [_plan_and_apply(f"g{i}")["apply_id"] for i in range(4)]
    rollback(ids[0])
    assert store.get_active_apply_id() == ids[0]

    store.gc_versions(keep=2)
    remaining = {p.name for p in store.versions_dir().iterdir()}
    assert ids[0] in remaining, "gc đã xoá version đang active dù nó nằm ngoài cửa sổ keep"
    assert ids[-1] in remaining and ids[-2] in remaining


def test_gc_keep_zero_deletes_nothing():
    """Pin ngữ nghĩa keep=0 = 'không giới hạn' -> không xóa gì (v1: dirs[:-0] khi keep=0 lặp
    rỗng -> không xóa). Bản vá zip-slip/manifest ở vòng review trước đã vô tình đổi
    `complete[-keep:] if keep else []` (rỗng) thành xóa SẠCH mọi version trừ active — pin
    lại đây để không lặp lại quiết định ngầm định lần nữa."""
    ids = [_plan_and_apply(f"z{i}")["apply_id"] for i in range(3)]
    removed = store.gc_versions(keep=0)
    remaining = {p.name for p in store.versions_dir().iterdir()}
    assert removed == []
    assert remaining == set(ids)


def test_apply_duplicate_compiled_output_fails_cleanly():
    """Carry-forward Task 4: 2 dag (daily, nightly) cùng pipeline, không set dag_id ->
    pass validate_workspace (dedupe theo (kind, name), tên khác nhau) nhưng compile_workspace
    raise ValueError (cùng ra dags/daily_elt_sales.py). apply_plan phải trả status=failed,
    không để ValueError thoát ra ngoài (Task 6 mới không biến nó thành HTTP 500)."""
    zb = zip_entries({
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1,
                                       "metadata": {"name": "ws"}, "spec": {}}),
        "pipelines/sales/sources/orders.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "orders", "pipeline": "sales"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": "orders", "primary_key": "id",
                     "write_disposition": "merge"}}),
        "pipelines/sales/dag_daily.yaml": yaml.safe_dump({
            "kind": "dag", "version": 1,
            "metadata": {"name": "daily", "pipeline": "sales"},
            "spec": {"dlt_sources": ["orders"]}}),
        "pipelines/sales/dag_nightly.yaml": yaml.safe_dump({
            "kind": "dag", "version": 1,
            "metadata": {"name": "nightly", "pipeline": "sales"},
            "spec": {"dlt_sources": ["orders"]}}),
    })
    plan_id = save_plan(zb, {"summary": {}, "details": []},
                        base_apply_id=store.get_active_apply_id())
    res = apply_plan(plan_id)
    assert res["status"] == "failed"
    assert res["errors"]
    assert store.get_active_apply_id() is None   # không version rác nào được activate


def test_activate_version_never_unlinks_current(monkeypatch):
    """Chống regression về pattern v1 (unlink current rồi symlink lại — có khoảng hở
    current biến mất, dag-processor scan đúng lúc đó thấy 0 DAG). activate_version() chỉ
    được phép unlink file TẠM (.current_tmp_*), không bao giờ unlink current_link()."""
    store.create_version({"system.yaml": b"x"}, {}, "apply_A", manifest={"apply_id": "apply_A"})
    store.activate_version("apply_A")
    store.create_version({"system.yaml": b"y"}, {}, "apply_B", manifest={"apply_id": "apply_B"})

    current = store.current_link()
    original_unlink = Path.unlink

    def guarded_unlink(self, *a, **kw):
        assert self != current, (
            "activate_version() đã unlink current_link() trực tiếp — vi phạm atomic swap, "
            "phải dùng symlink tạm + os.replace")
        return original_unlink(self, *a, **kw)

    monkeypatch.setattr(Path, "unlink", guarded_unlink)
    store.activate_version("apply_B")
    assert store.get_active_apply_id() == "apply_B"


def test_activate_version_rejects_incomplete_version_missing_manifest():
    """Important 2: version dở dang (create_version chết giữa chừng, chưa kịp ghi
    manifest.json) không được phép activate — rollback sau này không được vô tình trỏ
    current vào 1 cây build thiếu file."""
    vdir = store.versions_dir() / "apply_incomplete"
    (vdir / "bundle").mkdir(parents=True)
    (vdir / "bundle" / "system.yaml").write_bytes(b"kind: system")
    # KHÔNG ghi manifest.json — mô phỏng crash giữa create_version()

    with pytest.raises(FileNotFoundError):
        store.activate_version("apply_incomplete")
    assert store.get_active_apply_id() is None


def _zip_with_raw_member(entries: dict[str, bytes], evil_name: str,
                         evil_content: bytes = b"pwned") -> bytes:
    """zip_entries() không cho phép tên entry tuỳ ý escape kiểm tra path — build zip
    thủ công bằng zipfile.writestr để mô phỏng bundle độc hại từ nguồn không tin cậy."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for path, content in entries.items():
            zf.writestr(path, content)
        zf.writestr(evil_name, evil_content)
    return buf.getvalue()


def test_apply_plan_rejects_zip_slip_bundle_and_writes_nothing():
    """Critical 1: bundle chứa entry 'pipelines/../../../../etc/x' (namelist() trả nguyên
    văn, không sanitize) phải bị apply_plan từ chối SẠCH SẼ (status=failed), và vì
    unzip_entries() raise trước khi create_version() từng được gọi, không version nào —
    càng không phải file nào ngoài workspace — được ghi ra đĩa."""
    zb = _zip_with_raw_member({
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1,
                                       "metadata": {"name": "ws"}, "spec": {}}),
    }, "pipelines/../../../../etc/x")
    plan_id = save_plan(zb, {"summary": {}, "details": []},
                        base_apply_id=store.get_active_apply_id())
    res = apply_plan(plan_id)
    assert res["status"] == "failed"
    assert res["errors"]
    assert store.get_active_apply_id() is None
    assert not store.versions_dir().exists() or not list(store.versions_dir().iterdir())


def test_create_version_rejects_path_traversal_entry_directly():
    """Backstop thứ 2 (defense-in-depth) tại chính create_version(), phòng khi
    bundle_entries không đi qua unzip_entries()."""
    with pytest.raises(ValueError, match="zip-slip|traversal"):
        store.create_version(
            {"pipelines/../../../../etc/x": b"pwned"}, {}, "apply_evil", manifest={})
    # không version nào được tạo ra trên đĩa sau khi raise
    assert not (store.versions_dir() / "apply_evil").exists()


def test_get_workspace_docs_caches_by_version(monkeypatch):
    # create 2 versions
    v1 = store.create_version({"system.yaml": b"kind: system\nversion: 1\nmetadata:\n  name: ws\nspec: {}\n",
                               "models/m1.yaml": b"kind: dbt_model\nversion: 1\nmetadata:\n  name: m1\n  pipeline: p\nspec:\n  layer: staging\n  sql: select 1\n"},
                              {}, "apply_cache_1", {"apply_id": "apply_cache_1"})
    store.activate_version("apply_cache_1")

    # first call scans
    docs1 = store.get_workspace_docs()
    assert len(docs1) == 1
    assert docs1[0].metadata.name == "m1"

    # monkeypatch rglob to verify cache hit
    call_count = 0
    orig_rglob = Path.rglob
    def mock_rglob(self, pattern):
        nonlocal call_count
        call_count += 1
        return orig_rglob(self, pattern)
    monkeypatch.setattr(Path, "rglob", mock_rglob)

    # second call should hit cache (call_count == 0)
    docs2 = store.get_workspace_docs()
    assert len(docs2) == 1
    assert call_count == 0

    # apply new version -> cache misses & reloads
    v2 = store.create_version({"system.yaml": b"kind: system\nversion: 1\nmetadata:\n  name: ws\nspec: {}\n",
                               "models/m2.yaml": b"kind: dbt_model\nversion: 1\nmetadata:\n  name: m2\n  pipeline: p\nspec:\n  layer: staging\n  sql: select 2\n"},
                              {}, "apply_cache_2", {"apply_id": "apply_cache_2"})
    store.activate_version("apply_cache_2")
    docs3 = store.get_workspace_docs()
    assert len(docs3) == 1
    assert docs3[0].metadata.name == "m2"
    assert call_count > 0


def test_corrupt_history_json_logs_warning_and_returns_empty(caplog):
    import logging
    hfile = store.history_file()
    hfile.parent.mkdir(parents=True, exist_ok=True)
    hfile.write_text("{ corrupt json")

    with caplog.at_level(logging.WARNING):
        items = store.list_history()
    assert items == []
    assert any("corrupt" in rec.message or "lỗi định dạng" in rec.message for rec in caplog.records)


def test_save_history_atomic_leaves_no_tmp_files():
    with store.workspace_lock():
        store.save_history({"action": "apply", "apply_id": "a1"})
        store.save_history({"action": "rollback", "to_apply_id": "a1"})

    items = store.list_history()
    assert len(items) == 2
    assert items[0]["action"] == "rollback"
    assert items[1]["action"] == "apply"

    # Check no dangling .tmp files in workspace dir
    tmp_files = list(store.workspace_dir().glob("history_*.tmp"))
    assert tmp_files == []




# ---- Chặn apply khi có run active: quyết định KHÔNG được suy từ text thông báo ----

def test_apply_blocked_when_active_run_regardless_of_message_wording(monkeypatch):
    """Bản cũ chặn bằng `any("đang có" in w for w in warnings)` — số phận của một
    deployment phụ thuộc một cụm tiếng Việt trong message. Đổi câu chữ là hoặc không bao
    giờ chặn, hoặc chặn mọi apply. Test này pin: CỜ BOOL quyết định, không phải text.

    Message dưới đây KHÔNG chứa "đang có" -> logic cũ sẽ cho apply đi qua (bug).
    """
    import app.apply_engine as ae
    monkeypatch.setattr(ae, "_guard_active_runs", lambda: (True, ["run in progress"]))

    plan_id = save_plan(_bundle_zip(), {"summary": {}, "details": []},
                        base_apply_id=store.get_active_apply_id())
    res = apply_plan(plan_id)
    assert res["status"] == "blocked"
    assert res["errors"] == ["run in progress"]


def test_apply_not_blocked_when_no_active_run_even_if_warnings_exist(monkeypatch):
    """Có warning (vd Airflow unreachable) nhưng KHÔNG có run active -> vẫn phải apply."""
    import app.apply_engine as ae
    monkeypatch.setattr(ae, "_guard_active_runs",
                        lambda: (False, ["không kiểm tra được DAG run active (ConnectionError)"]))

    plan_id = save_plan(_bundle_zip(), {"summary": {}, "details": []},
                        base_apply_id=store.get_active_apply_id())
    res = apply_plan(plan_id)
    assert res["status"] == "applied"


def test_guard_active_runs_returns_flag_not_text(monkeypatch):
    from app import apply_engine, store

    monkeypatch.setattr(store, "get_active_dag_ids", lambda: ["d1", "d2"])
    import app.airflow_client as ac
    monkeypatch.setattr(ac, "count_active_runs", lambda dag_id: 2 if dag_id == "d2" else 0)
    has_active, warnings = apply_engine._guard_active_runs()
    assert has_active is True
    assert len(warnings) == 1 and "d2" in warnings[0]

    monkeypatch.setattr(ac, "count_active_runs", lambda dag_id: 0)
    assert apply_engine._guard_active_runs() == (False, [])


def test_guard_active_runs_airflow_unreachable_does_not_block(monkeypatch):
    """Airflow chưa bật/không tới được -> chỉ warning, KHÔNG được chặn apply."""
    from app import apply_engine, store

    monkeypatch.setattr(store, "get_active_dag_ids", lambda: ["d1"])
    import app.airflow_client as ac

    def boom(dag_id):
        raise ConnectionError("refused")

    monkeypatch.setattr(ac, "count_active_runs", boom)
    has_active, warnings = apply_engine._guard_active_runs()
    assert has_active is False
    assert warnings and "không kiểm tra được" in warnings[0]
