"""Các helper chung để định nghĩa resource và source dlt."""

from __future__ import annotations

from collections.abc import Callable, Iterable
from typing import Any

import dlt
from dlt.sources import incremental


def table_resource(
    name: str,
    fetch: Callable[[], Iterable[dict[str, Any]]],
    pk: str | None = None,
    inc_key: str | None = None,
    write_disposition: str | None = None,
    chunk_size: int = 10000,
):
    """Tạo resource dlt từ một hàm fetch có thể inject khi kiểm thử.

    ``chunk_size`` là interface dành cho reader nguồn thật; dlt đảm nhiệm việc
    normalize/load theo batch và giữ state incremental.
    """
    del chunk_size
    if write_disposition is None:
        write_disposition = "merge" if (pk or inc_key) else "append"

    @dlt.resource(
        name=name,
        write_disposition=write_disposition,
        primary_key=pk,
        incremental=incremental(inc_key) if inc_key else None,
    )
    def _resource():
        yield from fetch()

    return _resource


def as_dlt_source(resources: dict[str, object]):
    """Bọc một tập resource thành dlt source."""

    @dlt.source
    def _source():
        return list(resources.values())

    return _source()
