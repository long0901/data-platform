"""Base Protocol and Registry for Enterprise Domain Assistant Adapters.

Enforces:
1. Static domain contract with zero dynamic code injection.
2. Honest data access auditing via get_queried_tables.
3. Domain-specific action payload validation and path normalization.
"""

from __future__ import annotations

from typing import Any, Protocol, runtime_checkable

from app.ai.contracts import ProposedAction


@runtime_checkable
class DomainAssistantAdapter(Protocol):
    """Protocol defining the required capabilities of a domain copilot adapter."""

    domain: str

    def resolve_context(
        self,
        entity_id: str | None = None,
        question: str = "",
        matched_scenario_id: str | None = None,
    ) -> dict[str, Any]:
        """Fetches metadata-only context snapshot for the domain."""
        ...

    def resolve_command(
        self,
        clean_question: str,
        context: dict[str, Any],
        lang: str = "vi",
        history: list[Any] | None = None,
    ) -> str | None:
        """Executes deterministic slash command reasoning for the domain."""
        ...

    def validate_action(self, action: ProposedAction) -> ProposedAction:
        """Validates and normalizes domain action parameters before presentation to user."""
        ...

    def get_queried_tables(self, context: dict[str, Any]) -> list[str]:
        """Returns the actual database tables queried during context resolution."""
        ...


_ADAPTER_REGISTRY: dict[str, DomainAssistantAdapter] = {}


def register_domain_adapter(adapter: DomainAssistantAdapter) -> None:
    """Registers a domain adapter instance in the static registry."""
    _ADAPTER_REGISTRY[adapter.domain.lower().strip()] = adapter


def get_domain_adapter(domain: str) -> DomainAssistantAdapter:
    """Retrieves the registered adapter for a platform domain, with fallback to workspace."""
    # Lazy registration of built-in concrete adapters to prevent circular imports
    if not _ADAPTER_REGISTRY:
        from app.ai.adapters.access_adapter import AccessAssistantAdapter
        from app.ai.adapters.dbt_adapter import DbtAssistantAdapter
        from app.ai.adapters.dlt_adapter import DltAssistantAdapter
        from app.ai.adapters.pipelines_adapter import PipelinesAssistantAdapter
        from app.ai.adapters.postgres_adapter import PostgresAssistantAdapter
        from app.ai.adapters.vectors_adapter import VectorsAssistantAdapter
        from app.ai.adapters.workspace_adapter import WorkspaceAssistantAdapter

        register_domain_adapter(AccessAssistantAdapter())
        register_domain_adapter(WorkspaceAssistantAdapter())
        register_domain_adapter(DltAssistantAdapter())
        register_domain_adapter(DbtAssistantAdapter())
        register_domain_adapter(PipelinesAssistantAdapter())
        register_domain_adapter(PostgresAssistantAdapter())
        register_domain_adapter(VectorsAssistantAdapter())

    safe_domain = (domain or "workspace").lower().strip()
    if safe_domain == "dlt":
        safe_domain = "ingestion"
    elif safe_domain == "transformation":
        safe_domain = "dbt"
    elif safe_domain in ("airflow", "pipeline"):
        safe_domain = "pipelines"
    elif safe_domain in ("database", "explorer"):
        safe_domain = "postgres"
    elif safe_domain in ("vector", "embedding", "embeddings"):
        safe_domain = "vectors"

    if safe_domain in _ADAPTER_REGISTRY:
        return _ADAPTER_REGISTRY[safe_domain]

    return _ADAPTER_REGISTRY.get("workspace") or next(iter(_ADAPTER_REGISTRY.values()))
