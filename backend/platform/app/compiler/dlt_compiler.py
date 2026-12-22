"""Compiler: dlt_source spec -> Python code (đích raw, mục 9).

Hỗ trợ 3 nhóm source:
1. SQL-family (navision, mysql, postgres, sql): Đơn lẻ hoặc multi-entity (15 công ty Navision)
   với add_map gắn _legal_entity vào RAW schema.
2. Filesystem (csv, parquet, jsonl): Đọc file từ landing zone (/opt/landing) theo glob
   bằng READER NATIVE của dlt (read_csv_duckdb/read_parquet/read_jsonl) — không tự viết
   transformer pandas. Excel không hỗ trợ (dlt không có reader); dùng source_type: python.
3. Custom Python: Nạp module @dlt.source từ bundle (sources/custom/*.py).

An toàn injection: MỌI giá trị chuỗi tự do được nhúng bằng !r (repr)."""

# ruff: noqa: S608 — SQL appears only in generated source templates.

from __future__ import annotations

from app.bundle.schema import SourceSpec
from app.bundle.validator import require_valid_name
from app.services.connections import env_var_for


def _format_pk(pk: str | list[str] | None) -> str:
    if pk is None:
        return "None"
    if isinstance(pk, list):
        return repr(pk)
    return repr(pk)


_SAVE_LOAD_METRICS_CODE = '''
def _save_load_metrics(pipeline, load_info, source_name: str, dataset_name: str) -> None:
    """Trích xuất LoadInfo & Trace của dlt và lưu vào raw._dlt_load_metrics."""
    try:
        import json
        trace = getattr(pipeline, "last_trace", None)
        row_counts = {}
        if trace and getattr(trace, "last_normalize_info", None):
            row_counts = getattr(trace.last_normalize_info, "row_counts", {}) or {}

        jobs_list = []
        summary_text = ""
        elapsed = None
        started_at = None
        finished_at = None

        if load_info:
            try:
                summary_text = load_info.asstr(verbosity=2)
            except Exception:
                summary_text = str(load_info)

            started_at = getattr(load_info, "started_at", None)
            finished_at = getattr(load_info, "finished_at", None)
            if started_at and finished_at:
                try:
                    elapsed = (finished_at - started_at).total_seconds()
                except Exception:
                    pass

            for pkg in getattr(load_info, "load_packages", []) or []:
                for job in getattr(pkg, "jobs", []) or []:
                    jobs_list.append({
                        "job_id": getattr(job, "job_id", ""),
                        "table_name": getattr(job, "table_name", ""),
                        "file_format": getattr(job, "file_format", ""),
                        "file_size": getattr(job, "file_size", 0),
                        "elapsed": getattr(job, "elapsed", 0.0),
                        "state": getattr(job, "state", ""),
                        "failed_message": getattr(job, "failed_message", None),
                    })

        loads_ids = getattr(load_info, "loads_ids", []) if load_info else []
        load_id = loads_ids[0] if loads_ids else (getattr(load_info, "load_packages", [None])[0].load_id if getattr(load_info, "load_packages", None) else None)
        if not load_id:
            return

        with pipeline.sql_client() as client:
            client.execute_sql(
                """
                INSERT INTO raw._dlt_load_metrics (
                    load_id, source_name, pipeline_name, dataset_name, status,
                    row_counts, jobs, summary_text, elapsed_seconds, started_at, finished_at
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (load_id) DO UPDATE SET
                    status = EXCLUDED.status,
                    row_counts = EXCLUDED.row_counts,
                    jobs = EXCLUDED.jobs,
                    summary_text = EXCLUDED.summary_text,
                    elapsed_seconds = EXCLUDED.elapsed_seconds,
                    finished_at = EXCLUDED.finished_at;
                """,
                str(load_id),
                source_name,
                pipeline.pipeline_name,
                dataset_name,
                0 if not getattr(load_info, "has_failed_jobs", False) else 1,
                json.dumps(row_counts),
                json.dumps(jobs_list),
                summary_text,
                elapsed,
                started_at,
                finished_at,
            )
    except Exception as e:
        import logging
        logging.getLogger("dlt.metrics").warning("Failed to persist dlt load metrics: %s", e)
'''

_TAG_INGESTED_AT_CODE = '''
def _tag_ingested_at(item):
    """Gắn _ingested_at vào data item (ISO timestamp UTC)."""
    import datetime
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    if isinstance(item, dict):
        return {**item, "_ingested_at": now_iso}
    if isinstance(item, list):
        return [{**d, "_ingested_at": now_iso} for d in item]
    try:
        import pyarrow as pa
    except ImportError:
        return item
    if isinstance(item, pa.Table):
        now_dt = datetime.datetime.now(datetime.timezone.utc)
        ts_arr = pa.repeat(pa.scalar(now_dt, type=pa.timestamp("us", tz="UTC")), item.num_rows)
        return item.append_column("_ingested_at", ts_arr)
    return item
'''


def _compile_sql(spec: SourceSpec, name: str) -> str:
    dest_table = spec.dest_table or spec.table or name
    pipeline_name = name
    incremental_expr = f"dlt.sources.incremental({spec.incremental_key!r})" if spec.incremental_key else "None"
    schema_kwarg = f"        schema={spec.source_schema!r},\n" if spec.source_schema else ""
    pk_repr = _format_pk(spec.primary_key)

    if spec.entities:
        # Multi-entity: Sinh danh sách resource cho từng pháp nhân/chi nhánh, gắn dynamic entity_column
        entity_col = spec.entity_column or "_legal_entity"
        entity_resources_code = []
        for ent in spec.entities:
            conn_env = env_var_for(ent.connection)
            res_name = f"{spec.table}__{ent.code}"
            entity_resources_code.append(f"""    # Entity: {ent.code} ({ent.connection})
    r_{ent.code} = sql_table(
        credentials=os.environ[{conn_env!r}],
        table={spec.table!r},
{schema_kwarg}        incremental={incremental_expr},
        chunk_size={spec.chunk_size},
        backend={spec.backend!r},
    ).with_name({res_name!r})
    r_{ent.code}.add_map(lambda item: _tag_entity(item, {ent.code!r}))
    r_{ent.code}.add_map(_tag_ingested_at)
    r_{ent.code}.apply_hints(
        table_name={dest_table!r},
        primary_key={pk_repr},
        write_disposition={spec.write_disposition!r},
        schema_contract={{"data_type": "freeze"}},
    )
    resources.append(r_{ent.code})""")
        entity_blocks = "\n".join(entity_resources_code)

        return f'''"""Compiled by Declarative Platform — dlt multi-entity source: {name}."""
from __future__ import annotations

import os

import dlt
from dlt.sources.sql_database import sql_table
{_TAG_INGESTED_AT_CODE}


def _tag_entity(item, code: str):
    """Gắn {entity_col} vào data item.

    add_map chạy trên từng data item, và HÌNH DẠNG item phụ thuộc backend:
    backend "sqlalchemy" trả dict/list[dict], backend "pyarrow" trả pyarrow.Table.
    """
    col = {entity_col!r}
    if isinstance(item, dict):
        return {{**item, col: code}}
    if isinstance(item, list):
        return [{{**d, col: code}} for d in item]
    try:
        import pyarrow as pa
    except ImportError:
        return item
    if isinstance(item, pa.Table):
        return item.append_column(col, pa.array([code] * item.num_rows, pa.string()))
    return item


def build_resources():
    resources = []
{entity_blocks}
    return resources


# Thư mục state RIÊNG cho mỗi lần smoke, xoá ngay sau khi chạy.
def _smoke_pipelines_dir():
    import tempfile
    return tempfile.mkdtemp(prefix="dlt_smoke_")
{_SAVE_LOAD_METRICS_CODE}

def ingest(test_mode: bool = False):
    res = build_resources()
    if test_mode:
        for r in res:
            # count_rows=True: add_limit mặc định đếm SỐ BATCH, không phải số dòng.
            r.add_limit(100, count_rows=True)
    smoke_dir = _smoke_pipelines_dir() if test_mode else None
    try:
        pipeline = dlt.pipeline(
            pipeline_name=f"{pipeline_name}__smoke" if test_mode else {pipeline_name!r},
            destination="postgres",
            dataset_name="raw_smoke" if test_mode else "raw",
            **({{"pipelines_dir": smoke_dir}} if smoke_dir else {{}}),
        )
        # loader_file_format csv -> postgres dùng COPY thay vì INSERT ... VALUES
        load_info = pipeline.run(res, loader_file_format={spec.loader_file_format!r})
        _save_load_metrics(pipeline, load_info, {name!r}, "raw_smoke" if test_mode else "raw")
        return load_info
    finally:
        if smoke_dir:
            import shutil
            shutil.rmtree(smoke_dir, ignore_errors=True)


if __name__ == "__main__":
    ingest()
'''

    # Single connection
    conn_env = env_var_for(spec.connection or name)
    if spec.entity_code:
        entity_col = spec.entity_column or "_entity_code"
        pk = spec.primary_key
        if isinstance(pk, list):
            pk_list = pk if entity_col in pk else [*pk, entity_col]
        elif pk:
            pk_list = [pk, entity_col]
        else:
            pk_list = ["id", entity_col]
        pk_repr = repr(pk_list)

        tag_fn = f'''def _tag_entity(item, code: str):
    """Gắn {entity_col} vào data item."""
    col = {entity_col!r}
    if isinstance(item, dict):
        return {{**item, col: code}}
    if isinstance(item, list):
        return [{{**d, col: code}} for d in item]
    try:
        import pyarrow as pa
    except ImportError:
        return item
    if isinstance(item, pa.Table):
        return item.append_column(col, pa.array([code] * item.num_rows, pa.string()))
    return item


'''
        tag_call = f"    resource.add_map(lambda item: _tag_entity(item, {spec.entity_code!r}))\n"
    else:
        tag_fn = ""
        tag_call = ""

    return f'''"""Compiled by Declarative Platform — dlt source: {name}."""
from __future__ import annotations

import os

import dlt
from dlt.sources.sql_database import sql_table
{_TAG_INGESTED_AT_CODE}

{tag_fn}def build_resource():
    resource = sql_table(
        credentials=os.environ[{conn_env!r}],
        table={spec.table!r},
{schema_kwarg}        incremental={incremental_expr},
        chunk_size={spec.chunk_size},
        backend={spec.backend!r},
    ).with_name({dest_table!r})
{tag_call}    resource.add_map(_tag_ingested_at)
    resource.apply_hints(
        table_name={dest_table!r},
        primary_key={pk_repr},
        write_disposition={spec.write_disposition!r},
        schema_contract={{"data_type": "freeze"}},
    )
    return resource


# Thư mục state RIÊNG cho mỗi lần smoke, xoá ngay sau khi chạy.
def _smoke_pipelines_dir():
    import tempfile
    return tempfile.mkdtemp(prefix="dlt_smoke_")
{_SAVE_LOAD_METRICS_CODE}

def ingest(test_mode: bool = False):
    res = build_resource()
    if test_mode:
        # count_rows=True: mặc định add_limit đếm SỐ BATCH chứ không phải số dòng — với
        # chunk_size lớn, add_limit(100) sẽ kéo về hàng trăm nghìn dòng cho một smoke test.
        res.add_limit(100, count_rows=True)
    smoke_dir = _smoke_pipelines_dir() if test_mode else None
    try:
        pipeline = dlt.pipeline(
            pipeline_name=f"{pipeline_name}__smoke" if test_mode else {pipeline_name!r},
            destination="postgres",
            dataset_name="raw_smoke" if test_mode else "raw",
            **({{"pipelines_dir": smoke_dir}} if smoke_dir else {{}}),
        )
        # loader_file_format csv -> postgres dùng COPY thay vì INSERT ... VALUES
        load_info = pipeline.run(res, loader_file_format={spec.loader_file_format!r})
        _save_load_metrics(pipeline, load_info, {name!r}, "raw_smoke" if test_mode else "raw")
        return load_info
    finally:
        if smoke_dir:
            import shutil
            shutil.rmtree(smoke_dir, ignore_errors=True)


if __name__ == "__main__":
    ingest()
'''


# Reader native của dlt theo file_format — KHÔNG tự viết transformer pandas nữa.
#
# Bản cũ tự viết parse_csv/parse_excel/parse_parquet gần y hệt nhau và có 3 vấn đề thật:
#   1. emit CẢ 3 nhánh với so sánh hằng-với-hằng (`elif 'csv' == "excel":`) => 81/156 dòng
#      mỗi artifact là code không bao giờ chạy được, và luôn kéo theo `import pandas`.
#   2. `pd.read_parquet(path)` nạp TRỌN file vào RAM; reader của dlt dùng
#      pq.ParquetFile().iter_batches() nên stream thật.
#   3. tự ghép lại đường dẫn từ file_url (`file_url.replace("file://", "")`, lặp 3 lần)
#      => CHỈ chạy được với local disk; reader của dlt dùng FileItemDict.open() qua fsspec
#      nên hoạt động với cả s3://, sftp://...
#
# Excel: dlt KHÔNG có reader excel -> đã bỏ hỗ trợ. Cần đọc xlsx thì dùng source_type:
# python (escape hatch) và tự chọn thư viện trong file .py của mình.
#
# CSV dùng read_csv_duckdb thay vì read_csv: read_csv của dlt cũng dựa trên pandas, còn
# bản duckdb trả Arrow batch (đi thẳng PyArrow writer -> COPY, không vòng qua dict Python).
#
# KHÔNG dùng filename=True: trong dlt 1.30 nhánh đó không tương thích use_pyarrow=True —
# nó chạy `record["filename"] = ...` trên từng phần tử của batch, mà với Arrow batch thì
# phần tử là pyarrow array (cột), nên nổ TypeError:
#   'pyarrow.lib.StringArray' object does not support item assignment
# Đã verify trực tiếp trên worker: (use_pyarrow=True, filename=True) FAIL,
# (use_pyarrow=True) OK. Provenance vẫn có qua _dlt_load_id mà dlt tự thêm (join
# raw._dlt_loads để biết load nào), chỉ mất tên file cụ thể.
_FS_READERS = {
    "csv": "read_csv_duckdb(use_pyarrow=True{csv_kwargs})",
    "parquet": "read_parquet()",
    "jsonl": "read_jsonl()",
}


def _compile_filesystem(spec: SourceSpec, name: str) -> str:
    dest_table = spec.dest_table or spec.table or name
    pipeline_name = name
    file_format = spec.file_format or "csv"
    if file_format not in _FS_READERS:
        raise ValueError(
            f"file_format {file_format!r} không được hỗ trợ (chỉ csv/parquet/jsonl). Excel: dùng source_type: python."
        )
    file_glob = spec.file_glob or "*.csv"

    # Entity tagging for filesystem
    if spec.entity_code:
        entity_col = spec.entity_column or "_entity_code"
        pk = spec.primary_key
        if isinstance(pk, list):
            pk_list = pk if entity_col in pk else [*pk, entity_col]
        elif pk:
            pk_list = [pk, entity_col]
        else:
            pk_list = ["id", entity_col]
        pk_repr = repr(pk_list)

        tag_fn = f'''def _tag_entity(item, code: str):
    """Gắn {entity_col} vào data item."""
    col = {entity_col!r}
    if isinstance(item, dict):
        return {{**item, col: code}}
    if isinstance(item, list):
        return [{{**d, col: code}} for d in item]
    try:
        import pyarrow as pa
    except ImportError:
        return item
    if isinstance(item, pa.Table):
        return item.append_column(col, pa.array([code] * item.num_rows, pa.string()))
    return item


'''
        tag_call = f"    reader.add_map(lambda item: _tag_entity(item, {spec.entity_code!r}))\n"
    else:
        tag_fn = ""
        tag_call = ""
        pk_repr = _format_pk(spec.primary_key)

    # Column mapping for filesystem
    if spec.columns_map:
        rename_fn = '''def _rename_columns(item, mapping: dict[str, str]):
    """Đổi tên cột theo columns_map."""
    if isinstance(item, dict):
        return {mapping.get(k, k): v for k, v in item.items()}
    if isinstance(item, list):
        return [{mapping.get(k, k): v for k, v in d.items()} if isinstance(d, dict) else d for d in item]
    try:
        import pyarrow as pa
    except ImportError:
        return item
    if isinstance(item, pa.Table):
        new_names = [mapping.get(col, col) for col in item.column_names]
        return item.rename_columns(new_names)
    return item


'''
        rename_call = f"    reader.add_map(lambda item: _rename_columns(item, {spec.columns_map!r}))\n"
    else:
        rename_fn = ""
        rename_call = ""

    csv_kwargs = f", encoding={spec.encoding!r}" if spec.encoding else ""
    reader_call = _FS_READERS[file_format].format(csv_kwargs=csv_kwargs)
    reader_import = reader_call.split("(")[0]

    return f'''"""Compiled by Declarative Platform — dlt filesystem source: {name}."""
from __future__ import annotations

import os

import dlt
from dlt.sources.filesystem import filesystem, {reader_import}
{_TAG_INGESTED_AT_CODE}

{tag_fn}{rename_fn}def build_resource():
    base_dir = os.environ.get("LANDING_DIR", "/opt/landing")
    # incremental truyền vào filesystem() (không phải apply_hints) để dlt áp đúng row_order
    files = filesystem(
        bucket_url=base_dir,
        file_glob={file_glob!r},
        incremental=dlt.sources.incremental("modification_date"),
    )
    reader = (files | {reader_call}).with_name({dest_table!r})
{tag_call}{rename_call}    reader.add_map(_tag_ingested_at)
    reader.apply_hints(
        primary_key={pk_repr},
        write_disposition={spec.write_disposition!r},
        schema_contract={{"data_type": "freeze"}},
    )
    return reader


# Thư mục state RIÊNG cho mỗi lần smoke, xoá ngay sau khi chạy.
def _smoke_pipelines_dir():
    import tempfile
    return tempfile.mkdtemp(prefix="dlt_smoke_")
{_SAVE_LOAD_METRICS_CODE}

def ingest(test_mode: bool = False):
    res = build_resource()
    if test_mode:
        # count_rows=True: add_limit mặc định đếm SỐ BATCH, không phải số dòng.
        res.add_limit(100, count_rows=True)
    smoke_dir = _smoke_pipelines_dir() if test_mode else None
    try:
        pipeline = dlt.pipeline(
            pipeline_name=f"{pipeline_name}__smoke" if test_mode else {pipeline_name!r},
            destination="postgres",
            dataset_name="raw_smoke" if test_mode else "raw",
            **({{"pipelines_dir": smoke_dir}} if smoke_dir else {{}}),
        )
        # loader_file_format csv -> postgres dùng COPY thay vì INSERT ... VALUES
        load_info = pipeline.run(res, loader_file_format={spec.loader_file_format!r})
        if hasattr(load_info, "raise_on_failed_jobs"):
            load_info.raise_on_failed_jobs()
        _save_load_metrics(pipeline, load_info, {name!r}, "raw_smoke" if test_mode else "raw")
        return load_info
    finally:
        if smoke_dir:
            import shutil
            shutil.rmtree(smoke_dir, ignore_errors=True)


if __name__ == "__main__":
    ingest()
'''


def _compile_python(spec: SourceSpec, name: str) -> str:
    code_file = spec.code_file or f"sources/custom/{name}.py"
    pipeline_name = name

    return f'''"""Compiled by Declarative Platform — dlt python hook: {name}."""
from __future__ import annotations

import importlib.util
import os
import sys
from pathlib import Path

import dlt


def _load_custom_module():
    workspace_dir = os.environ.get("PLATFORM_WORKSPACE_DIR", "/opt/platform/workspace")
    target = Path(workspace_dir) / "current" / "bundle" / {code_file!r}
    if not target.exists():
        raise FileNotFoundError(f"Custom dlt code file not found: {{target}}")

    mod_name = f"custom_source_{name}"
    spec = importlib.util.spec_from_file_location(mod_name, str(target))
    if spec is None or spec.loader is None:
        raise ImportError(f"Cannot load module from {{target}}")

    module = importlib.util.module_from_spec(spec)
    sys.modules[mod_name] = module
    spec.loader.exec_module(module)
    return module


# Thư mục state RIÊNG cho mỗi lần smoke, xoá ngay sau khi chạy.
def _smoke_pipelines_dir():
    import tempfile
    return tempfile.mkdtemp(prefix="dlt_smoke_")
{_SAVE_LOAD_METRICS_CODE}

def ingest(test_mode: bool = False):
    module = _load_custom_module()
    if hasattr(module, "ingest") and callable(module.ingest):
        import inspect
        sig = inspect.signature(module.ingest)
        if "test_mode" in sig.parameters:
            return module.ingest(test_mode=test_mode)
        else:
            return module.ingest()

    source_fn = None
    for attr_name in dir(module):
        attr = getattr(module, attr_name)
        if callable(attr) and hasattr(attr, "_dlt_source"):
            source_fn = attr
            break

    if source_fn is None:
        raise AttributeError(f"Custom module {name} must export an ingest() function or a @dlt.source function")

    src = source_fn()
    if test_mode:
        src.add_limit(100)

    smoke_dir = _smoke_pipelines_dir() if test_mode else None
    try:
        pipeline = dlt.pipeline(
            pipeline_name=f"{pipeline_name}__smoke" if test_mode else {pipeline_name!r},
            destination="postgres",
            dataset_name="raw_smoke" if test_mode else "raw",
            **({{"pipelines_dir": smoke_dir}} if smoke_dir else {{}}),
        )
        load_info = pipeline.run(src)
        _save_load_metrics(pipeline, load_info, {name!r}, "raw_smoke" if test_mode else "raw")
        return load_info
    finally:
        if smoke_dir:
            import shutil
            shutil.rmtree(smoke_dir, ignore_errors=True)


if __name__ == "__main__":
    ingest()
'''


def compile_dlt_source(spec: SourceSpec, name: str) -> str:
    require_valid_name(name, "dlt_source name")

    if spec.source_type == "filesystem":
        return _compile_filesystem(spec, name)
    elif spec.source_type == "python":
        return _compile_python(spec, name)
    else:
        return _compile_sql(spec, name)
