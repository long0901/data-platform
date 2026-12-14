from pathlib import Path
from app.plan_store import save_plan, load_plan, plans_dir


def test_plan_roundtrip_and_hash():
    plan = {"summary": {"insert": 1}, "details": []}
    plan_id = save_plan(b"zipbytes", plan, base_apply_id=None)
    assert plan_id.startswith("plan_")
    loaded = load_plan(plan_id)
    assert loaded["zip_bytes"] == b"zipbytes"
    assert loaded["plan"]["summary"]["insert"] == 1
    assert loaded["base_apply_id"] is None


def test_load_unknown_plan_returns_none():
    assert load_plan("plan_khong_ton_tai") is None


def test_load_plan_with_corrupted_bundle_zip():
    """Tampering with bundle.zip after save should make load_plan return None."""
    plan = {"summary": {"insert": 1}, "details": []}
    plan_id = save_plan(b"zipbytes", plan, base_apply_id=None)

    # Corrupt the bundle.zip by overwriting with different data
    pdir = plans_dir() / plan_id
    (pdir / "bundle.zip").write_bytes(b"corrupted_data_different_hash")

    # load_plan should return None due to hash mismatch, not raise
    assert load_plan(plan_id) is None


def test_load_plan_with_corrupted_plan_json():
    """Truncated or malformed plan.json should make load_plan return None, not raise."""
    plan = {"summary": {"insert": 1}, "details": []}
    plan_id = save_plan(b"zipbytes", plan, base_apply_id=None)

    # Truncate plan.json to make it invalid JSON
    pdir = plans_dir() / plan_id
    (pdir / "plan.json").write_text("{")  # Invalid JSON

    # load_plan should return None, not raise JSONDecodeError
    assert load_plan(plan_id) is None


def test_load_plan_with_missing_bundle_zip():
    """Missing bundle.zip should make load_plan return None, not raise FileNotFoundError."""
    plan = {"summary": {"insert": 1}, "details": []}
    plan_id = save_plan(b"zipbytes", plan, base_apply_id=None)

    # Remove the bundle.zip file
    pdir = plans_dir() / plan_id
    (pdir / "bundle.zip").unlink()

    # load_plan should return None, not raise FileNotFoundError
    assert load_plan(plan_id) is None



def test_plan_id_has_microsecond_resolution():
    import re
    plan = {"summary": {}, "details": []}
    plan_id = save_plan(b"dummy", plan, base_apply_id=None)
    # format: plan_YYYYMMDD_HHMMSS_ffffff_xxxxxx
    assert re.match(r"^plan_\d{8}_\d{6}_\d{6}_[0-9a-f]{6}$", plan_id)


def test_plan_gc_keeps_recent_and_removes_nested_subdirs():
    from app.plan_store import _gc
    p_dir = plans_dir()
    p_dir.mkdir(parents=True, exist_ok=True)

    # Create 5 plan dirs with nested subdirectories
    created = []
    for i in range(5):
        d = p_dir / f"plan_20260817_00000{i}_000000_12345{i}"
        d.mkdir(parents=True, exist_ok=True)
        (d / "nested").mkdir(exist_ok=True)
        (d / "nested" / "file.txt").write_text("hello")
        created.append(d)

    _gc(keep=2)
    remaining = [p.name for p in p_dir.iterdir() if p.is_dir()]
    assert len(remaining) == 2
    assert created[-1].name in remaining
    assert created[-2].name in remaining
    assert created[0].name not in remaining

