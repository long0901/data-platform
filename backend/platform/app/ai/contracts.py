"""Enterprise AI Platform Contracts: Safety, Redaction, Explainability & Response Schemas.

Strictly enforces:
1. Zero raw data leakage (Metadata-only policy)
2. Redaction of all secrets and credentials
3. Required user approval for all proposed actions
4. Transparent degraded states (No silent mock fallback)
"""

from __future__ import annotations

import re
from typing import Any, ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field

# ==============================================================================
# Redaction Engine
# ==============================================================================


class RedactionFilter:
    """Sanitizes raw text, removing credentials, tokens, connection strings and secrets."""

    # Patterns to redact
    PATTERNS: ClassVar[list[tuple[re.Pattern, str]]] = [
        # Database connection URI or user:pass@host credentials
        (
            re.compile(
                r"(?P<prefix>:\/\/)?[a-zA-Z0-9_\-\.]+:(?P<pass>[^@\s/]+)@(?P<host>[a-zA-Z0-9_\-\.:]+)", re.IGNORECASE
            ),
            r"\g<prefix>***:***@\g<host>",
        ),
        # Bearer tokens
        (re.compile(r"Bearer\s+([a-zA-Z0-9_\-\.]{8,})", re.IGNORECASE), "Bearer ***"),
        # OpenAI keys
        (re.compile(r"sk-[a-zA-Z0-9_\-]{16,}"), "[REDACTED]"),
        # Groq keys
        (re.compile(r"gsk_[a-zA-Z0-9_\-]{16,}"), "[REDACTED]"),
        # Google AI keys
        (re.compile(r"AIzaSy[a-zA-Z0-9_\-]{20,}"), "[REDACTED]"),
        # Generic Authorization headers
        (re.compile(r"(Authorization\s*:\s*)([^\r\n]+)", re.IGNORECASE), r"\1***"),
        # JWT tokens
        (re.compile(r"eyJ[a-zA-Z0-9_\-]+\.eyJ[a-zA-Z0-9_\-]+\.[a-zA-Z0-9_\-]+"), "[REDACTED]"),
    ]

    @classmethod
    def sanitize(cls, text: str) -> str:
        """Removes sensitive credentials and returns safe text."""
        if not text:
            return ""
        sanitized = text
        for pattern, replacement in cls.PATTERNS:
            sanitized = pattern.sub(replacement, sanitized)
        return sanitized

    @classmethod
    def sanitize_history(cls, history: list[Any]) -> list[dict[str, str]]:
        """Sanitizes past conversational turns, removing secrets and tokens."""
        if not history:
            return []
        sanitized: list[dict[str, str]] = []
        for msg in history:
            if hasattr(msg, "role") and hasattr(msg, "content"):
                role = str(msg.role)
                content = str(msg.content or "")
            elif isinstance(msg, dict):
                role = str(msg.get("role", "user"))
                content = str(msg.get("content", ""))
            else:
                continue
            sanitized.append(
                {
                    "role": role,
                    "content": cls.sanitize(content).strip(),
                }
            )
        return sanitized


# ==============================================================================
# Data Access & Governance
# ==============================================================================


class DataAccessSummary(BaseModel):
    """Explicit declaration of data boundary accessed during an AI operation."""

    mode: Literal["metadata_only", "degraded"] = "metadata_only"
    raw_rows_read: bool = False
    tables_queried: list[str] = Field(default_factory=list)
    redactions_applied: bool = True


# ==============================================================================
# Action Proposals (Human-in-the-loop)
# ==============================================================================


class ProposedAction(BaseModel):
    """Declarative action proposed by the AI that requires user approval before execution."""

    model_config = ConfigDict(protected_namespaces=())

    type: Literal[
        "create_workspace_file",
        "update_workspace_file",
        "trigger_dag_run",
        "prefill_form",
        "spotlight_role",
        "spotlight_file",
        "prefill_resource",
        "navigate_tab",
        "spotlight_source",
        "trigger_source_test",
        "spotlight_landing_file",
        "inspect_file_profile",
        "prefill_file_source",
        "spotlight_model",
        "preview_model",
        "prefill_dbt_model",
        "spotlight_pipeline_dag",
        "diagnose_pipeline_run",
        "prefill_pipeline_form",
        "spotlight_pg_relation",
        "inspect_pg_bloat",
        "recommend_pg_vacuum",
        "prefill_pg_table_form",
        "spotlight_vector_target",
        "execute_vector_search",
        "audit_vector_hnsw",
        "prefill_vector_profile",
        "spotlight_relation",
        "spotlight_vector",
        "no_op",
    ]
    path: str | None = None
    preview_diff: str | None = None
    requires_approval: bool = True
    plan_id: str | None = None
    form_id: str | None = None
    form_payload: dict[str, Any] | None = None
    target_tab: str | None = None
    target_role: str | None = None
    source_name: str | None = None
    file_name: str | None = None
    model_name: str | None = None
    dag_id: str | None = None
    relation_name: str | None = None
    schema_name: str | None = None
    table_name: str | None = None
    vector_target: str | None = None
    search_query: str | None = None
    metric: str | None = None
    label: str | None = None


# ==============================================================================
# Explainability & Evidence Contract
# ==============================================================================


class EvidenceItem(BaseModel):
    """Specific verifiable metadata fact supporting the AI conclusion."""

    source: str  # e.g., "workspace_metadata", "catalog_schema", "execution_logs"
    reference: str  # e.g., "models/staging/stg_orders.sql", "raw.orders"
    fact: str


class ExplanationContract(BaseModel):
    """Comprehensive explainability payload detailing how conclusion was reached."""

    summary: str
    evidence: list[EvidenceItem] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    confidence: float = Field(0.95, ge=0.0, le=1.0)


# ==============================================================================
# Standard AI Platform Response
# ==============================================================================


class AIPlatformResponse(BaseModel):
    """Unified response envelope returned by all AI Gateway endpoints."""

    request_id: str
    status: Literal["success", "degraded", "error"] = "success"
    answer: str
    explanation: ExplanationContract
    proposed_actions: list[ProposedAction] = Field(default_factory=list)
    data_access: DataAccessSummary = Field(default_factory=DataAccessSummary)
    provider: str = "openai"
