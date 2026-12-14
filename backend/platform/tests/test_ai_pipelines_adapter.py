import pytest
from app.ai.adapters.base import DomainAssistantAdapter, get_domain_adapter
from app.ai.adapters.pipelines_adapter import PipelinesAssistantAdapter
from app.ai.contracts import ProposedAction
from app.ai.gateway_router import (
    extract_pipeline_spotlight_action,
    extract_pipeline_diagnose_action,
    extract_pipeline_trigger_action,
    extract_pipeline_prefill_action,
)


def test_pipelines_adapter_protocol_compliance():
    adapter = PipelinesAssistantAdapter()
    assert isinstance(adapter, DomainAssistantAdapter)
    assert adapter.domain == "pipelines"
    assert get_domain_adapter("pipelines") is not None
    assert get_domain_adapter("orchestration") is not None


def test_pipelines_adapter_slash_command_list():
    adapter = PipelinesAssistantAdapter()
    mock_context = {
        "metadata": {
            "dags": [
                {
                    "name": "pos_sync",
                    "schedule": "0 2 * * *",
                    "dlt_sources": ["pos_postgres", "crm_postgres"],
                    "dbt_models": ["stg_orders", "fct_orders"],
                },
                {
                    "name": "daily_reporting",
                    "schedule": "0 4 * * *",
                    "dlt_sources": [],
                    "dbt_models": ["mart_revenue_daily"],
                },
            ]
        }
    }

    resp = adapter.resolve_command("/list", mock_context, lang="vi")
    assert resp is not None
    assert "Danh Mục Pipeline Điều Phối Airflow" in resp
    assert "pos_sync" in resp
    assert "daily_reporting" in resp
    assert "pos_postgres" in resp
    assert "fct_orders" in resp
    assert "LocalExecutor" in resp


def test_pipelines_adapter_slash_command_info():
    adapter = PipelinesAssistantAdapter()
    mock_context = {
        "metadata": {
            "dags": [
                {
                    "name": "pos_sync",
                    "schedule": "0 2 * * *",
                    "path": "pipelines/pos_sync.yaml",
                    "dlt_sources": ["pos_postgres"],
                    "dbt_models": ["stg_orders", "fct_orders"],
                }
            ]
        }
    }

    resp = adapter.resolve_command("/info pos_sync", mock_context, lang="vi")
    assert resp is not None
    assert "Chi Tiết Pipeline DAG: `pos_sync`" in resp
    assert "0 2 * * *" in resp
    assert "catchup: false" in resp
    assert "refresh_notify (all_done)" in resp

    # Test unknown DAG
    unknown = adapter.resolve_command("/info non_existent_dag", mock_context, lang="vi")
    assert unknown is not None
    assert "Không tìm thấy pipeline DAG `non_existent_dag`" in unknown


def test_pipelines_adapter_slash_command_trigger():
    adapter = PipelinesAssistantAdapter()
    mock_context = {
        "metadata": {
            "dags": [{"name": "pos_sync", "schedule": "0 2 * * *"}]
        }
    }

    resp = adapter.resolve_command("/trigger pos_sync", mock_context, lang="vi")
    assert resp is not None
    assert "Kích Hoạt Chạy Pipeline: `pos_sync`" in resp
    assert "MUTATE RISK" in resp
    assert "requires_approval = True" in resp
    assert "Review Run Execution" in resp


def test_pipelines_adapter_slash_command_diagnose():
    adapter = PipelinesAssistantAdapter()
    mock_context = {
        "metadata": {
            "dags": [{"name": "pos_sync", "schedule": "0 2 * * *"}]
        }
    }

    resp = adapter.resolve_command("/diagnose pos_sync", mock_context, lang="vi")
    assert resp is not None
    assert "Chẩn Đoán Sự Cố Pipeline: `pos_sync`" in resp
    assert "dlt_sources" in resp
    assert "dbt_build" in resp
    assert "Clear Task Instance" in resp
    assert "View Error Logs" in resp


def test_pipelines_adapter_slash_command_create():
    adapter = PipelinesAssistantAdapter()
    mock_context = {"metadata": {"dags": []}}

    resp = adapter.resolve_command("/create hourly_sync @hourly", mock_context, lang="vi")
    assert resp is not None
    assert "Khởi Tạo Pipeline DAG Mới: `hourly_sync`" in resp
    assert "@hourly" in resp
    assert "catchup: false" in resp


def test_pipelines_adapter_validate_action():
    adapter = PipelinesAssistantAdapter()

    # Spotlight
    act_spotlight = ProposedAction(
        type="spotlight_pipeline_dag",
        dag_id="pos_sync",
        target_tab="invalid_tab",
        requires_approval=False,
    )
    val_spot = adapter.validate_action(act_spotlight)
    assert val_spot.target_tab == "composition"

    # Diagnose
    act_diag = ProposedAction(
        type="diagnose_pipeline_run",
        dag_id="pos_sync",
        requires_approval=False,
    )
    val_diag = adapter.validate_action(act_diag)
    assert val_diag.target_tab == "runs"

    # Trigger (MUST be requires_approval=True)
    act_trigger = ProposedAction(
        type="trigger_dag_run",
        dag_id="pos_sync",
        requires_approval=False,
    )
    val_trigger = adapter.validate_action(act_trigger)
    assert val_trigger.requires_approval is True

    # Prefill (MUST be requires_approval=True)
    act_prefill = ProposedAction(
        type="prefill_pipeline_form",
        dag_id="new_pipeline",
        requires_approval=False,
    )
    val_pf = adapter.validate_action(act_prefill)
    assert val_pf.requires_approval is True


def test_pipelines_gateway_action_extractors():
    mock_context = {
        "metadata": {
            "dags": [
                {"name": "pos_sync", "schedule": "0 2 * * *"},
                {"name": "analytics_daily", "schedule": "0 6 * * *"},
            ]
        }
    }

    # 1. Spotlight default tab
    spot = extract_pipeline_spotlight_action("/info pos_sync", mock_context)
    assert spot is not None
    assert spot.type == "spotlight_pipeline_dag"
    assert spot.dag_id == "pos_sync"
    assert spot.target_tab == "composition"
    assert spot.requires_approval is False

    # 2. Spotlight schedule tab
    spot_sched = extract_pipeline_spotlight_action("xem lịch chạy cron của pos_sync", mock_context)
    assert spot_sched is not None
    assert spot_sched.dag_id == "pos_sync"
    assert spot_sched.target_tab == "schedule"

    # 3. Diagnose action
    diag = extract_pipeline_diagnose_action("/diagnose pos_sync", mock_context)
    assert diag is not None
    assert diag.type == "diagnose_pipeline_run"
    assert diag.dag_id == "pos_sync"
    assert diag.target_tab == "runs"

    # 4. Trigger action (MUTATE)
    trig = extract_pipeline_trigger_action("/trigger pos_sync", mock_context)
    assert trig is not None
    assert trig.type == "trigger_dag_run"
    assert trig.dag_id == "pos_sync"
    assert trig.requires_approval is True

    # 5. Prefill action
    pf = extract_pipeline_prefill_action("/create ecommerce_sync 0 1 * * *", mock_context)
    assert pf is not None
    assert pf.type == "prefill_pipeline_form"
    assert pf.dag_id == "ecommerce_sync"
    assert pf.form_payload["schedule"] == "0 1 * * *"
    assert pf.form_payload["catchup"] is False
    assert pf.requires_approval is True
