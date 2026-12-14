"""Domain adapters package for Data Platform AI."""

from app.ai.adapters.access_adapter import AccessAssistantAdapter
from app.ai.adapters.base import (
    DomainAssistantAdapter,
    get_domain_adapter,
    register_domain_adapter,
)
from app.ai.adapters.dbt_adapter import DbtAssistantAdapter
from app.ai.adapters.dlt_adapter import DltAssistantAdapter
from app.ai.adapters.pipelines_adapter import PipelinesAssistantAdapter
from app.ai.adapters.postgres_adapter import PostgresAssistantAdapter
from app.ai.adapters.vectors_adapter import VectorsAssistantAdapter
from app.ai.adapters.workspace_adapter import WorkspaceAssistantAdapter

__all__ = [
    "AccessAssistantAdapter",
    "DbtAssistantAdapter",
    "DltAssistantAdapter",
    "DomainAssistantAdapter",
    "PipelinesAssistantAdapter",
    "PostgresAssistantAdapter",
    "VectorsAssistantAdapter",
    "WorkspaceAssistantAdapter",
    "get_domain_adapter",
    "register_domain_adapter",
]
