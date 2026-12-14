from app.api import TriggerRunBody, TriggerRunResponse


def test_trigger_run_models():
    req = TriggerRunBody(source="sales_source")
    assert req.source == "sales_source"

    resp = TriggerRunResponse(
        dag_id="daily_elt",
        dag_run_id="run_123",
        state="queued",
        triggered_by="upload",
        downstream_models=["stg_sales", "fct_sales"],
        skip_dbt=False,
    )
    assert resp.dag_id == "daily_elt"
    assert resp.downstream_models == ["stg_sales", "fct_sales"]
    assert resp.skip_dbt is False
