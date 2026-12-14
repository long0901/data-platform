import pytest
from app.ai.adapters.base import get_domain_adapter, DomainAssistantAdapter
from app.ai.adapters.access_adapter import AccessAssistantAdapter
from app.ai.adapters.workspace_adapter import WorkspaceAssistantAdapter
from app.ai.contracts import ProposedAction


def test_domain_adapter_registry_resolves_known_domains():
    access_adapter = get_domain_adapter("access")
    assert isinstance(access_adapter, AccessAssistantAdapter)
    assert access_adapter.domain == "access"

    workspace_adapter = get_domain_adapter("workspace")
    assert isinstance(workspace_adapter, WorkspaceAssistantAdapter)
    assert workspace_adapter.domain == "workspace"


def test_access_adapter_reports_queried_tables():
    adapter = AccessAssistantAdapter()
    context_healthy = {"data_access_mode": "metadata_only", "metadata": {}}
    tables = adapter.get_queried_tables(context_healthy)
    assert "pg_roles" in tables
    assert "pg_stat_activity" in tables

    context_degraded = {"data_access_mode": "degraded", "metadata": {}}
    assert adapter.get_queried_tables(context_degraded) == []


def test_workspace_adapter_validates_and_normalizes_actions():
    adapter = WorkspaceAssistantAdapter()
    raw_action = ProposedAction(
        type="prefill_resource",
        path="dags/old_crm.yaml",
        form_payload={"kind": "pipeline", "name": "old_crm"},
    )
    normalized = adapter.validate_action(raw_action)
    # Must enforce declarative bundle path
    assert normalized.path == "pipelines/old_crm.yaml"


def test_access_adapter_validates_spotlight_action():
    adapter = AccessAssistantAdapter()
    raw_action = ProposedAction(
        type="spotlight_role",
        target_tab="matrix",
        target_role="bi_user",
    )
    normalized = adapter.validate_action(raw_action)
    # Must enforce 2-pane studio tab
    assert normalized.target_tab == "rls"
    assert "Access Studio" in (normalized.label or "")
