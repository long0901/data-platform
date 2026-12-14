import io
import pytest
from app.landing import (
    ALLOWED_EXTENSIONS,
    list_landing_files,
    resolve_upload_target,
    save_landing_file,
    validate_file_name,
)


def test_validate_file_name():
    assert validate_file_name("sales.csv")[1] == ".csv"
    assert validate_file_name("ledger.xlsx")[1] == ".xlsx"
    assert validate_file_name("data.parquet")[1] == ".parquet"
    assert ".xls" not in ALLOWED_EXTENSIONS

    with pytest.raises(ValueError):
        validate_file_name("test.xls")

    with pytest.raises(ValueError):
        validate_file_name("../evil.csv")


def test_save_landing_file_stream():
    content = b"header1,header2\nval1,val2\n"
    stream = io.BytesIO(content)
    result = save_landing_file("stream_test.csv", stream)
    assert result["filename"] == "stream_test.csv"
    assert result["size_bytes"] == len(content)
    assert result["status"] in ["matched", "pending"]
