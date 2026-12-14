"""Static DAG: chạy LẺ một dlt source, không cần nó thuộc pipeline nào.

Không do compiler sinh ra — nó chỉ cần resolve workspace/current/build lúc chạy, nên là
DAG tĩnh trong git giống preflight_check. Nhờ vậy dag_compiler không phình thêm dòng nào.

Khoá riêng: max_active_runs=5 và dag_id riêng, nên upload file / bấm Run now KHÔNG còn
đụng max_active_runs=1 của DAG batch (trước đây upload lúc batch đang chạy bị trả 409).
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from airflow.providers.standard.operators.python import PythonOperator
from airflow.sdk import DAG
from platform_runtime import adhoc_ingest_callable, adhoc_ingest_dbt_callable

with DAG(
    dag_id="adhoc_ingest",
    schedule=None,
    start_date=datetime(2026, 1, 1, tzinfo=UTC),
    catchup=False,
    # schedule=None nên DAG này KHÔNG BAO GIỜ tự chạy — để mặc định paused thì
    # nút Run now trigger xong chỉ nằm queue vĩnh viễn, không có lỗi nào hiện ra.
    is_paused_upon_creation=False,
    max_active_runs=5,
    dagrun_timeout=timedelta(hours=1),
    default_args={
        "retries": 1,
        "retry_delay": timedelta(minutes=1),
        "retry_exponential_backoff": True,
        "max_retry_delay": timedelta(minutes=15),
        "owner": "data",
    },
    tags=["platform", "adhoc", "dlt"],
) as dag:
    dlt_ingest = PythonOperator(
        task_id="dlt_ingest",
        execution_timeout=timedelta(minutes=30),
        python_callable=adhoc_ingest_callable,
    )
    dbt_build = PythonOperator(
        task_id="dbt_build",
        execution_timeout=timedelta(minutes=30),
        python_callable=adhoc_ingest_dbt_callable,
    )

    dlt_ingest >> dbt_build
