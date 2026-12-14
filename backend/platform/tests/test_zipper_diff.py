import zipfile
import io

import pytest

from app.bundle.zipper import zip_entries, unzip_entries
from app.bundle.diff import plan_diff, canonical_hash, runtime_file_diff
from app.bundle.schema import ResourceDoc


def _doc(name, table="orders", kind="dlt_source"):
    return ResourceDoc(kind=kind, version=1,
                       metadata={"name": name, "pipeline": "p"},
                       spec={"table": table}, path=f"pipelines/p/{name}.yaml")


def test_zip_roundtrip():
    data = zip_entries({"a.yaml": "kind: x", "b.bin": b"\x00\x01"})
    out = unzip_entries(data)
    assert out["a.yaml"] == b"kind: x"
    assert out["b.bin"] == b"\x00\x01"


def _zip_with_raw_member(name: str, content: bytes = b"pwned") -> bytes:
    """zip_entries() không cho phép tên entry tuỳ ý escape kiểm tra path — build zip
    thủ công bằng zipfile.writestr để mô phỏng bundle độc hại từ nguồn không tin cậy."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("system.yaml", "kind: system")
        zf.writestr(name, content)
    return buf.getvalue()


def test_unzip_rejects_relative_path_traversal_member():
    # namelist() trả nguyên văn 'pipelines/../../../../etc/x' — không sanitize gì
    # (Critical 1) — unzip_entries phải từ chối trước khi caller kịp ghi ra đĩa.
    data = _zip_with_raw_member("pipelines/../../../../etc/x")
    with pytest.raises(ValueError, match="zip-slip|traversal"):
        unzip_entries(data)


def test_unzip_rejects_absolute_path_member():
    data = _zip_with_raw_member("/etc/passwd")
    with pytest.raises(ValueError, match="zip-slip|traversal"):
        unzip_entries(data)


def test_canonical_hash_ignores_path():
    a, b = _doc("orders"), _doc("orders")
    b.path = "khac/duong/dan.yaml"
    assert canonical_hash(a) == canonical_hash(b)


def test_plan_diff_insert_update_orphan():
    zip_docs = [_doc("orders", "orders_v2"), _doc("customers")]
    cur_docs = [_doc("orders", "orders"), _doc("legacy")]
    out = plan_diff(zip_docs, cur_docs)
    actions = {d["name"]: d["action"] for d in out["details"]}
    assert actions["orders"] == "UPDATE"
    assert actions["customers"] == "INSERT"
    assert actions["legacy"] == "ORPHAN"
    assert out["summary"] == {"insert": 1, "update": 1, "unchanged": 0, "orphan": 1}


def test_runtime_file_diff_reports_singular_test_addition():
    changes = runtime_file_diff(
        {"tests/assert_orders.sql": b"select 1"},
        {},
    )

    assert changes == [{
        "path": "tests/assert_orders.sql",
        "action": "ADD",
        "kind": "dbt_test",
    }]


def test_runtime_file_diff_ignores_unreferenced_files():
    assert runtime_file_diff({"notes.md": b"draft"}, {}) == []


def test_unzip_entries_rejects_excessive_member_count():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for i in range(2005):
            zf.writestr(f"file_{i}.txt", b"x")
    with pytest.raises(ValueError, match="quá 2000 files"):
        unzip_entries(buf.getvalue())


def test_unzip_entries_rejects_excessive_uncompressed_size():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("large.txt", b"\x00" * (205 * 1024 * 1024))
    with pytest.raises(ValueError, match="vượt quá giới hạn"):
        unzip_entries(buf.getvalue())

