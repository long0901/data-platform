"""Static DAG: chạy LẺ một dbt model, không cần nó thuộc pipeline nào.

Mặc định action="preview" (`dbt show --limit 5`): compile + chạy SELECT thật rồi in vài
dòng ra log, KHÔNG materialize gì — an toàn để bấm thử ngay sau khi viết model.
"build" ghi vào schema thật nên UI phải hỏi xác nhận trước.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from airflow.providers.standard.operators.python import PythonOperator
from airflow.sdk import DAG
from platform_runtime import adhoc_dbt_callable

with DAG(
    dag_id="adhoc_dbt",
    schedule=None,
    start_date=datetime(2026, 1, 1, tzinfo=UTC),
    catchup=False,
    # schedule=None nên DAG này KHÔNG BAO GIỜ tự chạy — để mặc định paused thì
    # nút Run now trigger xong chỉ nằm queue vĩnh viễn, không có lỗi nào hiện ra.
    is_paused_upon_creation=False,
    max_active_runs=5,
    dagrun_timeout=timedelta(minutes=30),
    default_args={"retries": 0, "owner": "data"},
    tags=["platform", "adhoc", "dbt"],
) as dag:
    dbt_run = PythonOperator(
        task_id="dbt_run",
        execution_timeout=timedelta(minutes=15),
        python_callable=adhoc_dbt_callable,
    )
