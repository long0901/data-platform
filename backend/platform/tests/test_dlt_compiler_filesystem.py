import pytest

from app.bundle.schema import SourceSpec
from app.compiler.dlt_compiler import compile_dlt_source


def _fs_spec(**kw):
    base = dict(source_type="filesystem", file_format="csv", file_glob="sales/*.csv",
                dest_table="daily_sales", write_disposition="append")
    base.update(kw)
    return SourceSpec(**base)


def test_compile_dlt_filesystem_uses_native_dlt_reader():
    """Không còn transformer pandas tự viết — dùng reader native của dlt.

    Bản cũ tự viết parse_csv/parse_excel/parse_parquet gần y hệt nhau, tự ghép lại đường
    dẫn từ file_url (chỉ chạy được với local disk), và emit CẢ 3 nhánh với so sánh
    hằng-với-hằng nên phần lớn artifact là code chết.
    """
    code = compile_dlt_source(_fs_spec(), "daily_sales")
    compile(code, "<string>", "exec")

    assert "from dlt.sources.filesystem import filesystem, read_csv_duckdb" in code
    assert "files | read_csv_duckdb(use_pyarrow=True)" in code
    assert ".with_name('daily_sales')" in code
    # incremental truyền vào filesystem() để dlt áp đúng row_order
    assert 'incremental=dlt.sources.incremental("modification_date")' in code
    # dấu vết của bản cũ phải sạch
    assert "import pandas" not in code
    assert "pd.read_" not in code
    assert "file_url.replace" not in code
    assert "@dlt.transformer" not in code


def test_compile_dlt_filesystem_emits_only_the_selected_format():
    """Compiler biết file_format tại compile time -> chỉ emit đúng 1 reader.

    Bản cũ sinh ra `if 'csv' == "csv": ... elif 'csv' == "excel": ...` (hằng so hằng),
    khiến ~81/156 dòng mỗi artifact không bao giờ chạy được.
    """
    csv_code = compile_dlt_source(_fs_spec(file_format="csv"), "s")
    assert "read_csv_duckdb" in csv_code
    assert "read_parquet" not in csv_code and "read_jsonl" not in csv_code
    assert "== \"excel\"" not in csv_code and "== \"parquet\"" not in csv_code

    pq_code = compile_dlt_source(_fs_spec(file_format="parquet", file_glob="d/*.parquet"), "s")
    assert "read_parquet()" in pq_code
    assert "read_csv_duckdb" not in pq_code

    jsonl_code = compile_dlt_source(_fs_spec(file_format="jsonl", file_glob="d/*.jsonl"), "s")
    assert "read_jsonl()" in jsonl_code
    assert "read_csv_duckdb" not in jsonl_code


def test_compile_dlt_filesystem_forwards_encoding_only_for_csv():
    code = compile_dlt_source(_fs_spec(encoding="latin-1"), "s")
    assert "read_csv_duckdb(use_pyarrow=True, encoding='latin-1')" in code


def test_compile_dlt_filesystem_rejects_excel():
    """Excel bị bỏ vì dlt không có reader; escape hatch là source_type: python."""
    with pytest.raises(ValueError):
        compile_dlt_source(SourceSpec(source_type="filesystem", file_format="csv",
                                      file_glob="f/*.xlsx", dest_table="t").model_copy(
            update={"file_format": "excel"}), "t")


def test_compile_dlt_filesystem_raises_on_failed_jobs():
    code = compile_dlt_source(_fs_spec(), "daily_sales")
    assert "raise_on_failed_jobs()" in code
