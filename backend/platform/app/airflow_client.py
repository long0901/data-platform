"""Airflow REST client (Airflow 3 public API v2 + JWT) — control plane KHÔNG chạy dlt/dbt.

Module này CHỈ gọi HTTP tới Airflow api-server (mục 2 của thiết kế): không import
dlt/dbt, không subprocess. Creds chỉ được require lúc gọi thật (_headers), không
lúc import — cho phép api.py import lazy mà không cần Airflow env lúc test các
endpoint khác (plan/apply/...).

Đã verify trên Airflow 3.3.0 thật (xem task-7-brief.md):
- POST {base}/auth/token -> HTTP 201, body có access_token.
- GET /api/v2/dags -> {dags, total_entries}.
- GET /api/v2/dags/{id}/dagRuns?state=queued&state=running -> {dag_runs, total_entries,
  next_cursor, previous_cursor}; param state lặp được -> count_active_runs dùng
  total_entries là đúng.
- POST /api/v2/dags/{id}/dagRuns -> HTTP 200, body có dag_run_id.
- GET .../taskInstances/{task_id}/logs/{try} -> {content, continuation_token}, trong đó
  content là LIST OF DICT, key-set không đồng nhất (xem _format_log_entry)."""

from __future__ import annotations

from datetime import UTC

import requests

from app.config import get_settings, require_airflow_creds

_token_cache: dict[str, str | None] = {"token": None}


def token_url() -> str:
    return f"{get_settings().airflow_api_url.rstrip('/')}/auth/token"


def api_url(path: str) -> str:
    return f"{get_settings().airflow_api_url.rstrip('/')}/api/v2{path}"


def build_auth_headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def get_access_token(username: str, password: str) -> str:
    resp = requests.post(token_url(), json={"username": username, "password": password}, timeout=10)
    resp.raise_for_status()
    data = resp.json()
    token = data.get("access_token") or data.get("token")
    if not token:
        raise RuntimeError(f"no token in response: {list(data)}")
    return token


def _headers(force: bool = False) -> dict:
    token = _token_cache.get("token")
    if force or token is None:
        u, p = require_airflow_creds(get_settings())
        token = get_access_token(u, p)
        _token_cache["token"] = token
    return build_auth_headers(token)


def _request(method: str, path: str, body: dict | None = None, params: dict | None = None) -> dict:
    resp = requests.request(method, api_url(path), json=body, params=params, headers=_headers(), timeout=30)
    if resp.status_code == 401:  # JWT hết hạn -> refresh 1 lần
        resp = requests.request(
            method, api_url(path), json=body, params=params, headers=_headers(force=True), timeout=30
        )
    resp.raise_for_status()
    return resp.json()


def trigger_dag_run(dag_id: str, conf: dict | None = None) -> str:
    from datetime import datetime

    body = {
        "logical_date": datetime.now(UTC).isoformat(),
        "conf": conf or {},
    }
    data = _request("POST", f"/dags/{dag_id}/dagRuns", body)
    return data["dag_run_id"]


def get_dag_run_state(dag_id: str, dag_run_id: str) -> str:
    return _request("GET", f"/dags/{dag_id}/dagRuns/{dag_run_id}")["state"]


def get_dag_info(dag_id: str) -> dict:
    """Retrieve DAG details including is_paused status."""
    return _request("GET", f"/dags/{dag_id}")


def list_dag_runs(dag_id: str, limit: int = 5, order_by: str = "-start_date") -> list[dict]:
    """List recent DAG runs sorted by start_date."""
    data = _request("GET", f"/dags/{dag_id}/dagRuns", params={"limit": limit, "order_by": order_by})
    return data.get("dag_runs", [])


def list_recent_dag_runs(limit: int = 50, order_by: str = "-start_date") -> list[dict]:
    """List up to 50 recent DAG runs across all DAGs via Airflow 3 /dags/~/dagRuns."""
    data = _request("GET", "/dags/~/dagRuns", params={"limit": limit, "order_by": order_by})
    return data.get("dag_runs", [])


def list_task_instances(dag_id: str, dag_run_id: str) -> list[dict]:
    """List all task instances for a specific DAG run."""
    data = _request("GET", f"/dags/{dag_id}/dagRuns/{dag_run_id}/taskInstances")
    return data.get("task_instances", [])


def count_active_runs(dag_id: str) -> int:
    """Guard cho apply engine (Task 5): số run đang queued/running."""
    data = _request("GET", f"/dags/{dag_id}/dagRuns", params={"state": ["queued", "running"], "limit": 1})
    return int(data.get("total_entries", 0))


def _format_error_detail(detail) -> str:
    """`error_detail` khi task fail KHÔNG phải string — đã verify thật trên Airflow
    3.3.0 (trigger 1 task dlt fail thật, đọc log qua REST): nó là LIST OF DICT, 1 phần
    tử / exception trong chain (`__cause__`/`__context__`), key-set gồm `exc_type`,
    `exc_value`, `frames` (list rất dài, không hiển thị), `is_cause`, `exc_notes`,
    `syntax_error`. VD thật: [{"exc_type": "PipelineStepFailed", "exc_value": "...",
    "is_cause": False, ...}, {"exc_type": "FileNotFoundError", "exc_value": "...",
    "is_cause": True, ...}]. Chỉ lấy exc_type/exc_value từng phần tử, nối bằng
    "caused by" — KHÔNG được str(list)/str(dict) (ra repr Python đầy `frames` không
    đọc được, đúng failure mode mà test_format_log_entry_no_str_dict_repr chặn).

    Phòng hờ các shape khác list/str (review Task 17 chỉ ra: 1 dict đơn — trường hợp
    exception KHÔNG có chain — hoặc giá trị không xác định trước được): 1 dict đơn
    được coi như chain 1 phần tử (tái dùng cùng logic lọc exc_type/exc_value, không
    bao giờ rơi vào nhánh str(dict) thô). Nếu không rút được exc_type/exc_value nào
    (dict lạ không đúng shape, hoặc list rỗng) -> trả về placeholder rõ ràng thay vì
    im lặng str() ra 1 chuỗi khó đọc. Chỉ những kiểu vô hướng thật sự (str/int/float/
    bool/None — không có cấu trúc lồng nhau nên str() luôn đọc được) mới rơi xuống
    str(detail) ở cuối."""
    if isinstance(detail, str):
        return detail
    if isinstance(detail, dict):
        detail = [detail]  # 1 exception đơn (không chain) -> coi như chain 1 phần tử
    if isinstance(detail, list):
        parts = []
        for item in detail:
            if not isinstance(item, dict):
                if item not in (None, ""):
                    parts.append(str(item))
                continue
            exc_type = item.get("exc_type")
            exc_value = item.get("exc_value")
            if exc_type and exc_value:
                parts.append(f"{exc_type}: {exc_value}")
            elif exc_value:
                parts.append(str(exc_value))
            elif exc_type:
                parts.append(str(exc_type))
        if parts:
            return " caused by ".join(parts)
        return "(error_detail rỗng hoặc thiếu exc_type/exc_value)"
    # Chỉ còn lại kiểu vô hướng (int/float/bool/None/...) — không có key `frames`
    # lồng nhau nên str() ở đây không tái tạo failure mode "raw dict/list repr".
    return str(detail)


def _format_log_entry(entry: dict) -> str:
    """1 entry log Airflow 3 -> 1 dòng người đọc được.

    Đã verify trên Airflow 3.3.0 thật: `content` là LIST OF DICT với key-set không đồng nhất
    (event-only group marker · +level/logger/timestamp · +filename/lineno · +dag_id/task_id/
    run_id/try_number/ti_id/map_index · +category (warning) · +bundle_* (dòng parse)).
    Thông điệp nằm ở `event`; các key khác có thể vắng mặt hoàn toàn -> đọc defensively.

    Riêng khi task fail: Airflow đặt traceback thật vào `error_detail`, còn `event` chỉ
    có "Task failed with exception" (vô nghĩa với người dùng). Nếu có `error_detail`,
    nối thêm vào dòng log để terminal UI không "câm" đúng lúc user cần xem lỗi nhất
    (finding từ review live run — xem task-17-worklist.md §D)."""
    event = entry.get("event", "")
    error_detail = entry.get("error_detail")
    if error_detail:
        formatted_detail = _format_error_detail(error_detail)
        event = f"{event} — {formatted_detail}" if event else formatted_detail
    ts = entry.get("timestamp")
    level = entry.get("level")
    prefix = " ".join(p for p in (ts, f"[{level}]" if level else None) if p)
    return f"{prefix} {event}".strip() if prefix else str(event)


def get_task_log(dag_id: str, dag_run_id: str, task_id: str, try_number: int = 1) -> list[str]:
    """Lấy toàn bộ log của 1 task try.

    ĐÃ THỬ VÀ BỎ: phân trang bằng `continuation_token` của Airflow. Ý tưởng đúng (bản này
    luôn kéo toàn bộ log, `offset` chỉ cắt phía server nên không tiết kiệm chặng
    Airflow->API), nhưng cơ chế đó HỎNG trong Airflow 3.3.0 — đã verify trực tiếp trên
    api-server thật, cả hai nhánh của `routes/public/log.py`:

      * Accept: application/json + token  -> HTTP 500
            TypeError: Invalid log stream type. Expected a generator of
            StructuredLogMessage ... Got islice instead
        (`read_log_chunks` cắt stream bằng itertools.islice, serializer từ chối kiểu đó)

      * Accept: application/x-ndjson + token -> HTTP 200 nhưng KHÔNG incremental:
        mỗi response vẫn bắt đầu từ đầu log (`::group::Log message source details`) và
        chứa nguyên response trước làm prefix. Token (blob ký, decode ra
        {"end_of_log": false, "log_pos": N}) không làm `read_log_stream` bỏ phần đã đọc.

    Dùng token trong tình trạng đó sẽ làm terminal UI hiện log LẶP — tệ hơn hiện tại.
    Cách giảm tải đang áp dụng thay thế: nới nhịp poll + backoff ở RunTerminal.tsx.
    Khi nâng Airflow, kiểm lại 2 nhánh trên; nếu đã sửa thì thêm `token` vào đây và trả
    kèm token tiếp theo cho client.
    """
    data = _request("GET", f"/dags/{dag_id}/dagRuns/{dag_run_id}/taskInstances/{task_id}/logs/{try_number}")
    content = data.get("content", "")
    if isinstance(content, str):  # phòng hờ nếu Airflow đổi shape
        return content.splitlines()
    return [_format_log_entry(e) if isinstance(e, dict) else str(e) for e in content]


def list_task_ids(dag_id: str) -> list[str]:
    data = _request("GET", f"/dags/{dag_id}/tasks")
    return [t["task_id"] for t in data.get("tasks", [])]


def list_dags() -> list[dict]:
    return _request("GET", "/dags", params={"limit": 100}).get("dags", [])


def pause_dag(dag_id: str, is_paused: bool) -> dict:
    """Pause/unpause 1 DAG — PATCH /dags/{id} body {"is_paused": bool} (Airflow public API
    v2). Đây là action có hậu quả thật (pause = ngừng ingestion của pipeline đó), UI (Task
    11) bắt xác nhận qua ConfirmDangerDialog trước khi gọi tới đây — control plane không
    tự chặn, chỉ là REST passthrough giống trigger_dag_run/list_dags ở trên.

    Đã verify trên Airflow 3.3.0 thật (Task 11): PATCH không cần query param `update_mask`
    (test cả 2 cách, cùng hoạt động) -> HTTP 200, body trả về đầy đủ DAGResponse (đã có
    `is_paused` mới). Round-trip live trên DAG `daily_elt` (unpause -> confirm false ->
    pause lại -> confirm true), không để lại thay đổi trạng thái."""
    return _request("PATCH", f"/dags/{dag_id}", {"is_paused": is_paused})


def stop_dag_run(dag_id: str, dag_run_id: str) -> dict:
    """Huỷ/Dừng 1 DAG run đang chạy hoặc queued bằng cách PATCH state -> failed trong Airflow 3 REST API."""
    return _request("PATCH", f"/dags/{dag_id}/dagRuns/{dag_run_id}", {"state": "failed"})


def delete_dag(dag_id: str) -> dict:
    """Xóa DAG và toàn bộ metadata khỏi Airflow qua DELETE /dags/{dag_id} (Airflow 3 REST API)."""
    return _request("DELETE", f"/dags/{dag_id}")
