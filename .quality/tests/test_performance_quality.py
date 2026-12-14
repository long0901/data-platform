"""Unit tests cho Performance Quality Inspector (.quality/performance_quality.py)."""
from __future__ import annotations

import pathlib
import textwrap
import pytest

import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from performance_quality import (
    inspect_repository_performance,
    validate_frontend_bundle_hygiene,
    validate_python_file,
    validate_sql_performance,
)


def test_detects_blocking_calls_in_async_func(tmp_path: pathlib.Path):
    bad_file = tmp_path / "bad_async.py"
    bad_file.write_text(
        textwrap.dedent(
            """
            import asyncio
            import time
            import requests

            async def handle_request():
                time.sleep(2)
                resp = requests.get("https://example.com")
                return resp.status_code

            def sync_worker():
                time.sleep(1)  # Sync function should be allowed
                return True
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = validate_python_file(bad_file)
    assert any("time.sleep()" in e and "handle_request" in e for e in errors)
    assert any("requests.get()" in e and "handle_request" in e for e in errors)
    # Sync worker does not produce errors
    assert not any("sync_worker" in e for e in errors)


def test_allows_asyncio_sleep_and_clean_async(tmp_path: pathlib.Path):
    good_file = tmp_path / "good_async.py"
    good_file.write_text(
        textwrap.dedent(
            """
            import asyncio

            async def fetch_clean():
                await asyncio.sleep(0.1)
                return {"status": "ok"}
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = validate_python_file(good_file)
    assert errors == []


def test_detects_inefficient_json_clone_pattern(tmp_path: pathlib.Path):
    file_with_clone = tmp_path / "clone_demo.py"
    file_with_clone.write_text(
        textwrap.dedent(
            """
            import json

            def duplicate_dict(payload):
                cloned = json.loads(json.dumps(payload))
                return cloned
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = validate_python_file(file_with_clone)
    assert any("json.loads(json.dumps(...))" in e for e in errors)


def test_detects_dataframe_iterrows_anti_pattern(tmp_path: pathlib.Path):
    df_file = tmp_path / "df_process.py"
    df_file.write_text(
        textwrap.dedent(
            """
            def process_rows(df):
                results = []
                for idx, row in df.iterrows():
                    results.append(row["val"] * 2)
                return results
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = validate_python_file(df_file)
    assert any("df.iterrows()" in e for e in errors)


def test_detects_sql_distinct_star_and_cross_join():
    bad_sql = "SELECT DISTINCT * FROM raw.orders;"
    errors, warnings = validate_sql_performance(bad_sql, "test.sql")
    assert any("SELECT DISTINCT *" in e for e in errors)

    cross_sql = "SELECT a.id, b.id FROM raw.users a CROSS JOIN raw.orders b;"
    errors2, warnings2 = validate_sql_performance(cross_sql, "test2.sql")
    assert any("CROSS JOIN" in w for w in warnings2)


def test_detects_frontend_barrel_import(tmp_path: pathlib.Path):
    bad_tsx = tmp_path / "BadIcon.tsx"
    bad_tsx.write_text(
        'import * as Icons from "lucide-react";\nexport const Icon = () => <Icons.ArrowRight />;',
        encoding="utf-8",
    )
    errors, warnings = validate_frontend_bundle_hygiene(bad_tsx)
    assert any("Barrel import" in e and "lucide-react" in e for e in errors)

    good_tsx = tmp_path / "GoodIcon.tsx"
    good_tsx.write_text(
        'import { ArrowRight } from "lucide-react";\nexport const Icon = () => <ArrowRight />;',
        encoding="utf-8",
    )
    errors2, warnings2 = validate_frontend_bundle_hygiene(good_tsx)
    assert errors2 == []


def test_detects_unbounded_api_pagination(tmp_path: pathlib.Path):
    bad_api = tmp_path / "bad_api.py"
    bad_api.write_text(
        textwrap.dedent(
            """
            @router.get("/items")
            def list_items(limit: int = 100):
                return {"limit": limit}
            """
        ),
        encoding="utf-8",
    )
    errors, _ = validate_python_file(bad_api)
    assert any("nhận tham số pagination 'limit' nhưng không có hard-cap" in e for e in errors)

    good_api = tmp_path / "good_api.py"
    good_api.write_text(
        textwrap.dedent(
            """
            @router.get("/items")
            def list_items(limit: int = 100):
                limit = min(max(1, limit), 500)
                return {"limit": limit}

            @router.get("/paged")
            def list_paged(limit: int = Query(20, le=100)):
                return {"limit": limit}
            """
        ),
        encoding="utf-8",
    )
    errors2, _ = validate_python_file(good_api)
    assert errors2 == []


def test_detects_unbounded_fetchall_on_data_table(tmp_path: pathlib.Path):
    bad_query = tmp_path / "bad_query.py"
    bad_query.write_text(
        textwrap.dedent(
            """
            def read_all_orders(cur):
                cur.execute("SELECT * FROM raw.orders")
                rows = cur.fetchall()
                return rows
            """
        ),
        encoding="utf-8",
    )
    errors, _ = validate_python_file(bad_query)
    assert any("Unbounded fetchall() trên data table" in e for e in errors)

    good_query = tmp_path / "good_query.py"
    good_query.write_text(
        textwrap.dedent(
            """
            def read_some_orders(cur):
                cur.execute("SELECT * FROM raw.orders LIMIT 100")
                rows = cur.fetchall()
                return rows

            def read_metadata(cur):
                cur.execute("SELECT * FROM information_schema.columns")
                rows = cur.fetchall()
                return rows
            """
        ),
        encoding="utf-8",
    )
    errors2, _ = validate_python_file(good_query)
    assert errors2 == []


def test_detects_unbounded_collect_and_to_pandas(tmp_path: pathlib.Path):
    bad_collect = tmp_path / "bad_collect.py"
    bad_collect.write_text(
        textwrap.dedent(
            """
            def collect_everything(lazy_df):
                df = lazy_df.filter(col("x") > 1).collect()
                return df
            """
        ),
        encoding="utf-8",
    )
    errors, _ = validate_python_file(bad_collect)
    assert any("Unbounded '.collect()' trên Lazy dataset" in e for e in errors)

    good_collect = tmp_path / "good_collect.py"
    good_collect.write_text(
        textwrap.dedent(
            """
            def collect_bounded(lazy_df):
                df = lazy_df.filter(col("x") > 1).limit(100).collect()
                return df
            """
        ),
        encoding="utf-8",
    )
    errors2, _ = validate_python_file(good_collect)
    assert errors2 == []


def test_detects_unbounded_file_read(tmp_path: pathlib.Path):
    bad_read = tmp_path / "bad_read.py"
    bad_read.write_text(
        textwrap.dedent(
            """
            async def upload_file(file):
                data = await file.read()
                return len(data)
            """
        ),
        encoding="utf-8",
    )
    errors, _ = validate_python_file(bad_read)
    assert any("Unbounded 'file.read()' không truyền byte size" in e for e in errors)

    good_read = tmp_path / "good_read.py"
    good_read.write_text(
        textwrap.dedent(
            """
            async def upload_file_chunked(file):
                chunks = []
                while chunk := await file.read(1024 * 1024):
                    chunks.append(chunk)
                return chunks
            """
        ),
        encoding="utf-8",
    )
    errors2, _ = validate_python_file(good_read)
    assert errors2 == []


def test_performance_quality_repo_self_inspection():
    repo_root = pathlib.Path(__file__).resolve().parent.parent.parent
    is_success, errors, warnings, stats = inspect_repository_performance(repo_root)

    assert is_success, f"Phát hiện lỗi hiệu năng nghiêm trọng: {errors}"
    assert len(errors) == 0
    assert stats["python_files_checked"] > 10
    assert stats["frontend_files_checked"] > 10

