import pytest

from app.ai.http import validate_http_url


def test_validate_http_url_accepts_http_and_https():
    assert validate_http_url("https://api.example.test/v1") == "https://api.example.test/v1"
    assert validate_http_url("http://127.0.0.1:11434/v1") == "http://127.0.0.1:11434/v1"


def test_validate_http_url_rejects_non_http_schemes():
    with pytest.raises(ValueError, match="http or https"):
        validate_http_url("file:///etc/passwd")
