"""Compiler: dag spec -> Airflow 3 DAG (sơ đồ mục 10).

DAG sinh ra chỉ còn phần KHAI BÁO (dag_id, schedule, task, dependency); toàn bộ phần
THỰC THI nằm ở module `platform_runtime` trong DAGS_FOLDER. Trước đây các hàm
make_dlt_callable/make_dbt_callable/make_notify_callable/_gc_run_dirs được nhúng nguyên
văn vào một chuỗi f-string — 170/272 dòng của file này là code bị đóng ngoặc kép, escape
`{{ }}` khắp nơi, không unit-test trực tiếp được, và mỗi version đã apply đóng băng một
bản sao (sửa bug phải re-apply mọi bundle mới ăn fix).

An toàn injection: mọi giá trị chuỗi tự do (schedule, notify, dag_id) được nhúng bằng !r;
mọi NAME sẽ thành Python identifier/path segment được chặn bằng backstop
require_valid_name (nguồn thật: app/bundle/validator.py, chạy sớm ở Plan)."""

from __future__ import annotations

from app.bundle.schema import DagSpec
from app.bundle.validator import parse_notify_message, require_valid_name, require_valid_selector

# Số thư mục dbt target giữ lại mỗi DAG (cron 5 phút => 288 thư mục/ngày nếu không dọn).
# Giá trị thật dùng lúc chạy nằm ở platform_runtime.DBT_RUN_DIRS_KEEP; ở đây chỉ nhúng
# vào DAG khi muốn override.
DBT_RUN_DIRS_KEEP = 50


def _resolve_notify(spec: DagSpec) -> dict:
    """Quy `notify` / `notify_command` về một dict thuần để nhúng vào DAG.

    `notify_command` là field cũ, từng được nhúng thẳng vào bash_command của BashOperator
    (bề mặt RCE — xem validator). Nay nó chỉ còn là thông điệp log: lấy phần sau `echo`,
    bỏ nháy bao ngoài. Backstop: dạng khác `echo ...` bị từ chối ngay tại compile.
    """
    if spec.notify:
        n = spec.notify.model_dump()
        if n.get("type") == "webhook" and not str(n.get("url") or "").startswith("https://"):
            raise ValueError(f"notify.type=webhook yêu cầu url https://, nhận: {n.get('url')!r}")
        return n

    message = parse_notify_message(spec.notify_command or "")
    if message is None:
        raise ValueError(
            "notify_command không còn chạy qua shell — chỉ chấp nhận `echo <thông điệp>`; "
            "dùng `notify: {type: webhook, url: https://...}` cho webhook"
        )
    return {"type": "log", "message": message, "url": None, "payload": {}, "timeout_seconds": 10}


def compile_dag(spec: DagSpec, default_dag_id: str, source_dest: dict[str, str] | None = None) -> str:
    dag_id = spec.dag_id or default_dag_id
    require_valid_name(dag_id, "dag_id")
    for s in spec.dlt_sources:
        require_valid_name(s, "dag dlt_sources entry")
    for target in spec.refresh_targets:
        require_valid_name(target, "dag refresh_targets entry")

    source_dest_clean = source_dest or {}
    for k, v in source_dest_clean.items():
        require_valid_name(k, "source_dest key")
        require_valid_name(v, "source_dest value")

    resolved_selector = " ".join(f"+{target}" for target in spec.refresh_targets)
    if not resolved_selector and spec.dbt_selector:
        require_valid_selector(spec.dbt_selector)
        resolved_selector = spec.dbt_selector
    if not resolved_selector and not spec.no_dbt and spec.dlt_sources and source_dest_clean:
        # Tự động track toàn bộ dbt model hạ nguồn (downstream) của các dlt sources
        auto_sources = [source_dest_clean[s] for s in spec.dlt_sources if s in source_dest_clean]
        if auto_sources:
            resolved_selector = " ".join(f"source:raw.{tbl}+" for tbl in auto_sources)

    notify_spec_repr = repr(_resolve_notify(spec))

    if spec.start_date:
        from datetime import date

        d = date.fromisoformat(str(spec.start_date))
        start_date_expr = f"datetime({d.year}, {d.month}, {d.day}, tzinfo=timezone.utc)"
    else:
        start_date_expr = "datetime(2026, 1, 1, tzinfo=timezone.utc)"

    if spec.retries < 0 or spec.retry_delay_minutes < 0 or spec.max_active_runs < 1:
        raise ValueError("retries/retry_delay_minutes phải >= 0 và max_active_runs phải >= 1")
    if spec.dagrun_timeout_hours is None:
        dagrun_timeout_expr = "None"  # không giới hạn — cho initial load nhiều giờ
        dlt_timeout_expr = "None"
        dbt_timeout_expr = "None"
    elif spec.dagrun_timeout_hours < 1:
        raise ValueError("dagrun_timeout_hours phải >= 1 hoặc null (không giới hạn)")
    else:
        dagrun_timeout_expr = f"timedelta(hours={spec.dagrun_timeout_hours})"
        if spec.dagrun_timeout_hours <= 1:
            dlt_timeout_expr = f"timedelta(minutes=min(45, {spec.dagrun_timeout_hours * 60}))"
        else:
            dlt_timeout_expr = f"timedelta(hours={spec.dagrun_timeout_hours})"
        dbt_timeout_expr = f"timedelta(hours={spec.dagrun_timeout_hours})"

    dlt_tasks = "\n".join(
        f"    dlt_{s} = PythonOperator(\n"
        f"        task_id={('dlt_' + s)!r},\n"
        f"        execution_timeout={dlt_timeout_expr},\n"
        f"        python_callable=make_dlt_callable({s!r}, BUILD_DIR),\n"
        f"    )"
        for s in spec.dlt_sources
    )
    dlt_ids = ", ".join(f"dlt_{s}" for s in spec.dlt_sources)

    dlt_count = len(spec.dlt_sources)
    if dlt_count > 1:
        dlt_chain_prefix = f"[{dlt_ids}]"
    elif dlt_count == 1:
        dlt_chain_prefix = f"dlt_{spec.dlt_sources[0]}"
    else:
        dlt_chain_prefix = ""

    if spec.no_dbt:
        dbt_tasks_block = ""
        if dlt_chain_prefix:
            dep_chain = f"    {dlt_chain_prefix} >> refresh_notify"
        else:
            dep_chain = "    refresh_notify"
    else:
        # KHÔNG có task dbt_test riêng: `dbt build` = run + test + seed + snapshot, đã chạy test
        # ngay sau mỗi model. Task dbt_test cũ chạy lại đúng tập test đó (công thừa 100%), và ở
        # nhánh cron nó không có selector nên còn test cả model ngoài dbt_selector.
        dbt_tasks_block = f"""    dbt_build = PythonOperator(
        task_id="dbt_build",
        execution_timeout={dbt_timeout_expr},
        trigger_rule="none_failed_min_one_success",
        python_callable=make_dbt_callable(
            "build", {resolved_selector!r}, {source_dest_clean!r}, BUILD_DIR,
        ),
    )
"""
        if dlt_chain_prefix:
            dep_chain = f"    {dlt_chain_prefix} >> dbt_build >> refresh_notify"
        else:
            dep_chain = "    dbt_build >> refresh_notify"

    tasks_body = f"{dlt_tasks}\n{dbt_tasks_block}" if dlt_tasks else dbt_tasks_block

    return f'''"""Compiled DAG — {dag_id} (Declarative Platform)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from airflow.providers.standard.operators.python import PythonOperator
from airflow.sdk import DAG

# platform_runtime nằm trong DAGS_FOLDER (Airflow tự thêm vào sys.path) và bị
# .airflowignore loại khỏi vòng quét DAG. Sửa logic chạy task thì sửa ở đó — KHÔNG phải
# ở đây, và không cần re-apply bundle.
from platform_runtime import make_dbt_callable, make_dlt_callable, make_notify_callable

# build/dags/<file>.py -> BUILD_DIR = .../versions/<apply_id>/build
# resolve() xuyên symlink `current` ngay lúc parse, nên một dag run giữ nguyên code
# version của nó kể cả khi có Apply mới giữa chừng — dlt + dbt trong CÙNG version dir.
BUILD_DIR = Path(__file__).resolve().parent.parent

DEFAULT_ARGS = {{
    "retries": {spec.retries},
    "retry_delay": timedelta(minutes={spec.retry_delay_minutes}),
    "retry_exponential_backoff": True,
    "max_retry_delay": timedelta(minutes=30),
    "owner": "data",
}}

with DAG(
    dag_id={dag_id!r},
    schedule={spec.schedule!r},
    start_date={start_date_expr},
    catchup={spec.catchup},
    # Static declarative DAGs must be runnable immediately after Plan/Apply.
    # Airflow otherwise pauses newly discovered DAGs according to its global default.
    is_paused_upon_creation=False,
    max_active_runs={spec.max_active_runs},
    dagrun_timeout={dagrun_timeout_expr},
    default_args=DEFAULT_ARGS,
    tags=["phase1", "elt", "platform", {dag_id!r}],
) as dag:

{tasks_body}    refresh_notify = PythonOperator(
        task_id="refresh_notify",
        trigger_rule="all_done",
        execution_timeout=timedelta(minutes=5),
        python_callable=make_notify_callable({notify_spec_repr}),
    )

{dep_chain}
'''
