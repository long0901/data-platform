from dlt.extract.source import DltSource

from pipelines.loaders import as_dlt_source
from pipelines.loaders import table_resource


def test_table_resource_metadata():
    rows = [
        {"id": 1, "updated_at": "2026-01-01T00:00:00"},
        {"id": 2, "updated_at": "2026-01-02T00:00:00"},
    ]
    res = table_resource(
        "orders", fetch=lambda: iter(rows), pk="id", inc_key="updated_at"
    )
    assert res.name == "orders"
    assert res.write_disposition == "merge"
    assert list(res()) == rows
    assert res.incremental is not None


def test_table_resource_append_no_incremental():
    rows = [{"a": 1}]
    res = table_resource("event_log", fetch=lambda: iter(rows))
    assert res.write_disposition == "append"
    assert res.incremental is None


def test_as_dlt_source_is_dlt_source():
    res = table_resource("orders", fetch=lambda: iter([]), pk="id")
    src = as_dlt_source({"orders": res})
    assert isinstance(src, DltSource)
