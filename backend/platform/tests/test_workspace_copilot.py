import pytest
from app.ai.contracts import ProposedAction
from app.ai.context_broker import ContextBroker
from app.ai.gateway_router import (
    extract_workspace_prefill_action,
    extract_workspace_spotlight_action,
    generate_workspace_metadata_answer,
)


def test_proposed_action_workspace_contract():
    """Verify ProposedAction supports spotlight_file and prefill_resource types."""
    act1 = ProposedAction(
        type="spotlight_file",
        path="models/staging/stg_orders.sql",
        label="Mở & Soi file models/staging/stg_orders.sql",
        requires_approval=False,
    )
    assert act1.type == "spotlight_file"
    assert act1.path == "models/staging/stg_orders.sql"

    act2 = ProposedAction(
        type="prefill_resource",
        form_id="create_resource_dialog",
        path="dags/pos_orders.yaml",
        form_payload={
            "kind": "pipeline",
            "name": "pos_orders",
            "path": "dags/pos_orders.yaml",
            "content": "version: '1'",
        },
    )
    assert act2.type == "prefill_resource"
    assert act2.form_id == "create_resource_dialog"
    assert act2.form_payload["kind"] == "pipeline"


def test_context_broker_workspace_enrichment():
    """Verify ContextBroker extracts bundle metadata for workspace domain."""
    ctx = ContextBroker.resolve_context("workspace", question="Liệt kê danh sách file")
    assert ctx["domain"] == "workspace"
    assert ctx["data_access_mode"] == "metadata_only"
    assert "metadata" in ctx
    meta = ctx["metadata"]
    assert "sources" in meta
    assert "models" in meta
    assert "dags" in meta
    assert "bundle_files" in meta
    assert isinstance(meta["bundle_files"], list)


def test_extract_workspace_prefill_action_pipeline():
    """Verify /create pipeline <name> scaffolds a YAML pipeline DAG."""
    ctx = {"metadata": {}}
    action = extract_workspace_prefill_action("/create pipeline pos_sync", ctx)
    assert action is not None
    assert action.type == "prefill_resource"
    assert action.path == "pipelines/pos_sync.yaml"
    assert action.form_payload["kind"] == "pipeline"
    assert action.form_payload["name"] == "pos_sync"
    assert "kind: dag" in action.form_payload["content"]


def test_extract_workspace_prefill_action_model():
    """Verify /create model stg_payments scaffolds a staging dbt model."""
    ctx = {"metadata": {}}
    action = extract_workspace_prefill_action("/create model stg_payments", ctx)
    assert action is not None
    assert action.type == "prefill_resource"
    assert action.path == "transformation/staging/stg_payments.yaml"
    assert action.form_payload["kind"] == "model"
    assert action.form_payload["layer"] == "staging"
    assert "materialized: table" in action.form_payload["content"]


def test_extract_workspace_prefill_action_from_history():
    """Verify /create with no args reads intent from chat history."""
    ctx = {"metadata": {}}
    history = [
        {"role": "user", "content": "Tôi muốn tạo model dim_customers cho data warehouse"},
        {"role": "assistant", "content": "Tôi có thể hỗ trợ tạo model này."},
    ]
    action = extract_workspace_prefill_action("/create", ctx, history=history)
    assert action is not None
    assert action.type == "prefill_resource"
    assert action.form_payload["kind"] == "model"
    assert "dim_customers" in action.form_payload["name"]
    assert action.form_payload["layer"] == "dwh"
    assert action.path == "transformation/dwh/dim_customers.yaml"


def test_extract_workspace_spotlight_action():
    """Verify /info <resource> proposes spotlighting the corresponding bundle file."""
    ctx = {
        "metadata": {
            "bundle_files": [
                "models/staging/stg_orders.sql",
                "sources/orders.yaml",
                "dags/batch_pipeline.yaml",
            ]
        }
    }
    action = extract_workspace_spotlight_action("/info stg_orders", ctx)
    assert action is not None
    assert action.type == "spotlight_file"
    assert action.path == "models/staging/stg_orders.sql"
    assert "stg_orders.sql" in action.label


def test_generate_workspace_metadata_answer_list():
    """Verify /list summarizes sources, models, and dags in the bundle."""
    ctx = {
        "metadata": {
            "sources": [{"name": "raw_orders"}],
            "models": [
                {"name": "stg_orders", "layer": "staging"},
                {"name": "dim_customers", "layer": "dwh"},
            ],
            "dags": [{"name": "daily_batch"}],
            "bundle_files": ["sources/raw_orders.yaml", "models/staging/stg_orders.sql"],
            "active_apply_id": "apply_20260909_001",
        }
    }
    answer = generate_workspace_metadata_answer("/list", ctx, lang="vi")
    assert answer is not None
    assert "/list" in answer
    assert "raw_orders" in answer
    assert "stg_orders" in answer
    assert "dim_customers" in answer
    assert "daily_batch" in answer
    assert "apply_20260909_001" in answer


def test_generate_workspace_metadata_answer_plan():
    """Verify /plan explains the Zipper Diff and Declarative Plan/Apply engine."""
    ctx = {"metadata": {"active_apply_id": "apply_20260909_001"}}
    answer = generate_workspace_metadata_answer("/plan", ctx, lang="vi")
    assert answer is not None
    assert "Zipper Diff" in answer
    assert "Declarative Plan/Apply" in answer or "Plan & Apply" in answer
    assert "apply_20260909_001" in answer
