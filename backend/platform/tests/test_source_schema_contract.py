"""Hợp đồng giữa SourceSpec (backend) và form tạo source (frontend).

Bug đã xảy ra: backend bỏ "excel" khỏi SourceSpec.file_format và _compile_filesystem()
raise thẳng cho format lạ, nhưng SourceFormModal.tsx vẫn render radio EXCEL + field
`sheet`. User chọn Excel -> tạo được spec -> lỗi mãi tới bước Plan mới hiện.

Test này khoá hằng FILE_FORMATS trong file TSX bằng danh sách Literal thật của pydantic,
nên lần lệch tiếp theo gãy ở CI chứ không gãy ở tay người dùng.
"""
from __future__ import annotations

import json
import pathlib
import re

from fastapi.testclient import TestClient

from app.bundle.schema import SourceSpec
from app.main import app

_parents = pathlib.Path(__file__).resolve().parents
REPO_ROOT = _parents[3] if len(_parents) > 3 else pathlib.Path("/workspace")
SOURCE_FORM = REPO_ROOT / "frontend" / "src" / "components" / "ui" / "SourceFormModal.tsx"


def _backend_file_formats() -> list[str]:
    schema = SourceSpec.model_json_schema()
    prop = schema["properties"]["file_format"]
    # Optional[Literal[...]] -> anyOf: [{enum: [...]}, {type: "null"}]
    for branch in prop.get("anyOf", [prop]):
        if "enum" in branch:
            return list(branch["enum"])
    raise AssertionError(f"không tìm thấy enum file_format trong schema: {json.dumps(prop)}")


def _frontend_file_formats() -> list[str]:
    if not SOURCE_FORM.exists():
        import pytest
        pytest.skip("SOURCE_FORM not mounted inside test container")
    src = SOURCE_FORM.read_text(encoding="utf-8")
    m = re.search(r"const FILE_FORMATS = \[(.*?)\] as const;", src, re.S)
    assert m, "không tìm thấy hằng FILE_FORMATS trong SourceFormModal.tsx"
    return re.findall(r'"([^"]+)"', m.group(1))


def test_form_file_formats_match_backend_literal():
    assert sorted(_frontend_file_formats()) == sorted(_backend_file_formats())


def test_excel_is_not_offered_anywhere_in_the_form():
    """Excel phải vắng mặt ở CẢ danh sách format lẫn field `sheet` đi kèm."""
    if not SOURCE_FORM.exists():
        import pytest
        pytest.skip("SOURCE_FORM not mounted inside test container")
    assert "excel" not in _frontend_file_formats()
    src = SOURCE_FORM.read_text(encoding="utf-8")
    assert 'spec.sheet' not in src, "field `sheet` (Excel) không còn được gửi lên backend"
    assert 'setFileFormat("excel")' not in src


def test_schema_source_endpoint_serves_the_same_enum():
    client = TestClient(app)
    resp = client.get("/api/schema/source")
    assert resp.status_code == 200
    prop = resp.json()["properties"]["file_format"]
    enums = [b["enum"] for b in prop.get("anyOf", [prop]) if "enum" in b]
    assert enums and sorted(enums[0]) == sorted(_backend_file_formats())
