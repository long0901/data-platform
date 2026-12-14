"""Test app/airflow_client.py (Task 7): URL/header xây dựng, format log, và các hàm
gọi HTTP (mock — KHÔNG cần Airflow thật). Xem carry-forward Task 6: test blocked->423
nằm ở tests/test_api.py (cần TestClient + apply_plan)."""
from __future__ import annotations

import pytest

from app.airflow_client import (
    _format_error_detail,
    _format_log_entry,
    api_url,
    build_auth_headers,
    count_active_runs,
    get_access_token,
    get_dag_run_state,
    get_task_log,
    list_dags,
    token_url,
    trigger_dag_run,
)
from app.config import Settings, require_airflow_creds


@pytest.fixture(autouse=True)
def _reset_token_cache():
    """_token_cache là module-level dict — nếu không reset, token cache ở test này
    có thể leak sang test khác (đặc biệt nguy hiểm với monkeypatch requests.post
    khác nhau giữa các test)."""
    import app.airflow_client as ac
    ac._token_cache["token"] = None
    yield
    ac._token_cache["token"] = None


# ---- Step 1 (brief): URL/header/creds ----

def test_build_auth_headers_bearer():
    assert build_auth_headers("jwt123") == {"Authorization": "Bearer jwt123"}


def test_urls_airflow3_v2(monkeypatch):
    monkeypatch.setenv("PLATFORM_AIRFLOW_API_URL", "http://airflow-api-server:8080/")
    assert token_url() == "http://airflow-api-server:8080/auth/token"     # KHÔNG /api/v1
    assert api_url("/dags") == "http://airflow-api-server:8080/api/v2/dags"


def test_require_creds_fails_without_env():
    s = Settings(airflow_username=None, airflow_password=None)
    with pytest.raises(RuntimeError):
        require_airflow_creds(s)   # không default admin/admin (mục 11)


# ---- get_access_token (HTTP 201, key access_token) ----

class _FakeResp:
    def __init__(self, status_code=200, json_body=None):
        self.status_code = status_code
        self._json = json_body or {}

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"http {self.status_code}")

    def json(self):
        return self._json


def test_get_access_token_reads_access_token_field(monkeypatch):
    captured = {}

    def fake_post(url, json=None, timeout=None):
        captured["url"] = url
        captured["json"] = json
        return _FakeResp(201, {"access_token": "jwt-abc"})

    monkeypatch.setenv("PLATFORM_AIRFLOW_API_URL", "http://af:8080")
    monkeypatch.setattr("app.airflow_client.requests.post", fake_post)
    token = get_access_token("u", "p")
    assert token == "jwt-abc"
    assert captured["url"] == "http://af:8080/auth/token"
    assert captured["json"] == {"username": "u", "password": "p"}


def test_get_access_token_raises_when_no_token_key(monkeypatch):
    monkeypatch.setattr("app.airflow_client.requests.post",
                        lambda url, json=None, timeout=None: _FakeResp(201, {"foo": "bar"}))
    with pytest.raises(RuntimeError):
        get_access_token("u", "p")


# ---- _request-based functions: mock requests.request, header injection qua env creds ----

def _set_creds(monkeypatch):
    monkeypatch.setenv("PLATFORM_AIRFLOW_USERNAME", "admin")
    monkeypatch.setenv("PLATFORM_AIRFLOW_PASSWORD", "secret")
    monkeypatch.setenv("PLATFORM_AIRFLOW_API_URL", "http://af:8080")


def _patch_token(monkeypatch, token="jwt-xyz"):
    monkeypatch.setattr("app.airflow_client.get_access_token", lambda u, p: token)


def test_trigger_dag_run_posts_and_returns_dag_run_id(monkeypatch):
    _set_creds(monkeypatch)
    _patch_token(monkeypatch)
    captured = {}

    def fake_request(method, url, json=None, params=None, headers=None, timeout=None):
        captured.update(method=method, url=url, json=json, headers=headers)
        return _FakeResp(200, {"dag_run_id": "run_123"})

    monkeypatch.setattr("app.airflow_client.requests.request", fake_request)
    run_id = trigger_dag_run("daily_elt_sales", conf={"test": "true"})
    assert run_id == "run_123"
    assert captured["json"]["conf"] == {"test": "true"}
    assert "logical_date" in captured["json"]
    assert captured["headers"] == {"Authorization": "Bearer jwt-xyz"}


def test_get_dag_run_state_returns_state_field(monkeypatch):
    _set_creds(monkeypatch)
    _patch_token(monkeypatch)
    monkeypatch.setattr("app.airflow_client.requests.request",
                        lambda *a, **kw: _FakeResp(200, {"state": "running"}))
    assert get_dag_run_state("daily_elt_sales", "run_123") == "running"


def test_count_active_runs_reads_total_entries(monkeypatch):
    _set_creds(monkeypatch)
    _patch_token(monkeypatch)
    captured = {}

    def fake_request(method, url, json=None, params=None, headers=None, timeout=None):
        captured.update(params=params)
        return _FakeResp(200, {"dag_runs": [], "total_entries": 2})

    monkeypatch.setattr("app.airflow_client.requests.request", fake_request)
    assert count_active_runs("daily_elt_sales") == 2
    assert captured["params"]["state"] == ["queued", "running"]


def test_count_active_runs_zero_when_no_field(monkeypatch):
    _set_creds(monkeypatch)
    _patch_token(monkeypatch)
    monkeypatch.setattr("app.airflow_client.requests.request",
                        lambda *a, **kw: _FakeResp(200, {}))
    assert count_active_runs("x") == 0


def test_list_dags_returns_dags_list(monkeypatch):
    _set_creds(monkeypatch)
    _patch_token(monkeypatch)
    monkeypatch.setattr("app.airflow_client.requests.request",
                        lambda *a, **kw: _FakeResp(200, {"dags": [{"dag_id": "a"}], "total_entries": 1}))
    assert list_dags() == [{"dag_id": "a"}]


def test_request_refreshes_token_once_on_401(monkeypatch):
    """JWT hết hạn -> 401 lần đầu -> refresh token (force=True) -> retry 1 lần."""
    _set_creds(monkeypatch)
    token_calls = []

    def fake_get_access_token(u, p):
        token_calls.append((u, p))
        return f"jwt-{len(token_calls)}"

    monkeypatch.setattr("app.airflow_client.get_access_token", fake_get_access_token)

    call_count = {"n": 0}

    def fake_request(method, url, json=None, params=None, headers=None, timeout=None):
        call_count["n"] += 1
        if call_count["n"] == 1:
            return _FakeResp(401, {})
        return _FakeResp(200, {"state": "success"})

    monkeypatch.setattr("app.airflow_client.requests.request", fake_request)
    state = get_dag_run_state("d", "r")
    assert state == "success"
    assert call_count["n"] == 2
    assert len(token_calls) == 2   # 1 lần đầu cache miss + 1 lần force refresh sau 401


# ---- get_task_log / _format_log_entry: content là LIST OF DICT, key-set không đồng nhất ----

def test_format_log_entry_event_only():
    """Group marker: chỉ có {event} — không được crash, không được str(dict)."""
    assert _format_log_entry({"event": "::group::Log message source details"}) \
        == "::group::Log message source details"


def test_format_log_entry_with_level_timestamp():
    line = _format_log_entry({
        "event": "Starting task", "level": "info", "logger": "airflow.task",
        "timestamp": "2026-08-13T10:00:00Z",
    })
    assert line == "2026-08-13T10:00:00Z [info] Starting task"


def test_format_log_entry_with_filename_lineno_extra_keys():
    line = _format_log_entry({
        "event": "task started", "level": "info", "logger": "x",
        "timestamp": "2026-08-13T10:00:01Z", "filename": "taskinstance.py", "lineno": 42,
        "dag_id": "d", "task_id": "t", "run_id": "r", "try_number": 1,
        "ti_id": "abc", "map_index": -1,
    })
    assert "task started" in line
    assert "2026-08-13T10:00:01Z" in line
    assert "[info]" in line


def test_format_log_entry_with_category_deprecation_warning():
    line = _format_log_entry({
        "event": "deprecated param", "level": "warning", "logger": "x",
        "timestamp": "2026-08-13T10:00:02Z", "category": "DeprecationWarning",
    })
    assert "deprecated param" in line


def test_format_log_entry_with_bundle_parse_keys():
    line = _format_log_entry({
        "event": "DAG parsed", "level": "info", "logger": "x",
        "timestamp": "2026-08-13T10:00:03Z", "bundle_name": "dags-folder",
        "bundle_version": None, "dag_file": "daily_elt_sales.py",
        "dag_file_parse_ms": 12.3, "bundle_prepare_ms": 1.1,
    })
    assert "DAG parsed" in line


def test_format_log_entry_no_str_dict_repr():
    """Failure mode cần chặn: render str({dict}) ra terminal UI không đọc được."""
    entry = {"event": "x", "level": "info", "timestamp": "t"}
    line = _format_log_entry(entry)
    assert "{'event'" not in line and "{\"event\"" not in line


def test_format_log_entry_surfaces_error_detail_on_task_failure():
    """Khi task fail: Airflow REST đặt exception chain thật vào `error_detail` (LIST OF
    DICT, đã verify bằng cách trigger 1 dlt task fail thật trên Airflow 3.3.0 rồi đọc
    log qua REST — KHÔNG phải string), `event` chỉ có 'Task failed with exception' (vô
    nghĩa) -> terminal phải hiện được nội dung lỗi thật, không chỉ dòng event đó
    (controller finding, live run). Payload rút gọn từ 1 lần dlt_mysql fail thật
    (FileNotFoundError khi normalize, wrap trong PipelineStepFailed)."""
    line = _format_log_entry({
        "event": "Task failed with exception", "level": "error", "logger": "task",
        "timestamp": "2026-08-13T13:25:56.494622Z",
        "error_detail": [
            {
                "exc_type": "PipelineStepFailed",
                "exc_value": "Pipeline execution failed at `step=normalize`",
                "is_cause": False,
                "frames": [{"filename": "task_runner.py", "lineno": 1576, "name": "run"}],
            },
            {
                "exc_type": "FileNotFoundError",
                "exc_value": "[Errno 2] No such file or directory: '.../new/123' -> '.../normalized/123'",
                "is_cause": True,
                "frames": [{"filename": "pipeline.py", "lineno": 42, "name": "normalize"}],
            },
        ],
    })
    assert "Task failed with exception" in line  # vẫn giữ context gốc, không thay hẳn
    assert "PipelineStepFailed: Pipeline execution failed at `step=normalize`" in line
    assert "FileNotFoundError: [Errno 2] No such file or directory" in line
    # Không được lộ ra repr Python thô của list/dict (có `frames` rất dài, không đọc được)
    assert "'frames'" not in line and "[{'exc_type'" not in line


def test_format_log_entry_error_detail_string_fallback():
    """Phòng hờ nếu error_detail là string (không phải list) — vẫn hiển thị được,
    không crash, không str() lồng thêm 1 lớp thừa."""
    line = _format_log_entry({
        "event": "Task failed with exception", "level": "error",
        "timestamp": "2026-08-13T10:00:04Z",
        "error_detail": "Traceback (most recent call last):\n  ...\nValueError: boom",
    })
    assert "ValueError: boom" in line
    assert "Task failed with exception" in line


def test_format_log_entry_no_error_detail_key_unaffected():
    """Entry bình thường không có error_detail -> hành vi y hệt trước đây, không đổi."""
    line = _format_log_entry({"event": "Starting task", "level": "info", "timestamp": "t"})
    assert line == "t [info] Starting task"


# ---- _format_error_detail: coverage cho các shape ngoài list/str (review Task 17) ----
# _format_error_detail là hàm private hỗ trợ _format_log_entry — test trực tiếp ở đây
# rẻ hơn và rõ ràng hơn là lúc nào cũng phải bọc qua 1 entry dict đầy đủ.

def test_format_error_detail_bare_dict_no_chain():
    """1 exception ĐƠN không có chain (__cause__/__context__) -> Airflow có thể trả
    thẳng 1 dict thay vì list 1 phần tử. Phải xử lý y hệt list 1 phần tử, không rơi
    vào str(dict) thô."""
    out = _format_error_detail({"exc_type": "ValueError", "exc_value": "boom",
                                "frames": [{"filename": "x.py", "lineno": 1, "name": "f"}]})
    assert out == "ValueError: boom"
    assert "frames" not in out and "{'exc_type'" not in out


def test_format_error_detail_dict_missing_exc_fields():
    """dict lạ, không đúng shape exc_type/exc_value (Airflow đổi shape, hoặc field
    khác hẳn) -> không rút được gì -> trả placeholder rõ ràng, KHÔNG str(dict) thô
    (đúng failure mode test_format_log_entry_no_str_dict_repr chặn)."""
    out = _format_error_detail({"some_other_key": "value", "nested": {"a": 1}})
    assert out == "(error_detail rỗng hoặc thiếu exc_type/exc_value)"
    assert "{" not in out and "'" not in out


def test_format_error_detail_empty_list():
    """List rỗng — hiện tại `_format_log_entry` lọc falsy trước khi gọi (nên path
    này không tới được qua entry thật), nhưng gọi trực tiếp vẫn phải an toàn, không
    crash, không trả chuỗi rỗng vô nghĩa."""
    assert _format_error_detail([]) == "(error_detail rỗng hoặc thiếu exc_type/exc_value)"


def test_format_error_detail_list_with_only_exc_type():
    """1 phần tử chỉ có exc_type (exc_value rỗng/None) -> vẫn hiện được exc_type,
    không rơi hẳn xuống placeholder rỗng."""
    out = _format_error_detail([{"exc_type": "TimeoutError", "exc_value": None}])
    assert out == "TimeoutError"


def test_format_error_detail_scalar_shapes_readable():
    """Kiểu vô hướng thật sự (int/bool/None) không có cấu trúc lồng nhau -> str()
    luôn đọc được, không phải failure mode raw-repr mà các test khác chặn."""
    assert _format_error_detail(42) == "42"
    assert _format_error_detail(True) == "True"
    assert _format_error_detail(None) == "None"


def test_format_log_entry_error_detail_bare_dict_via_full_entry():
    """Integration: bare dict lồng trong 1 entry log thật -> _format_log_entry vẫn
    ra 1 dòng đọc được, không lộ repr."""
    line = _format_log_entry({
        "event": "Task failed with exception", "level": "error",
        "timestamp": "2026-08-13T10:00:05Z",
        "error_detail": {"exc_type": "TimeoutError", "exc_value": "connection timed out"},
    })
    assert line == "2026-08-13T10:00:05Z [error] Task failed with exception — TimeoutError: connection timed out"


def test_get_task_log_formats_list_of_dict(monkeypatch):
    _set_creds(monkeypatch)
    _patch_token(monkeypatch)
    content = [
        {"event": "::group::details"},
        {"event": "Starting", "level": "info", "logger": "x", "timestamp": "t1"},
    ]
    monkeypatch.setattr("app.airflow_client.requests.request",
                        lambda *a, **kw: _FakeResp(200, {"content": content}))
    assert get_task_log("d", "r", "t") == ["::group::details", "t1 [info] Starting"]


def test_get_task_log_handles_string_content_fallback(monkeypatch):
    """Phòng hờ nếu Airflow đổi shape content về string (splitlines)."""
    _set_creds(monkeypatch)
    _patch_token(monkeypatch)
    monkeypatch.setattr("app.airflow_client.requests.request",
                        lambda *a, **kw: _FakeResp(200, {"content": "line1\nline2"}))
    assert get_task_log("d", "r", "t") == ["line1", "line2"]
