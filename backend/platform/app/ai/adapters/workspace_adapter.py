"""Workspace Studio Domain Adapter for Data Platform AI.

Handles:
1. Declarative bundle metadata (pipelines, dbt models, dlt sources).
2. Workspace slash command resolution (/create, /list, /info, /plan).
3. Workspace action validation (enforcing pipelines/ and transformation/ bundle paths).
4. Metadata-only audit (zero SQL catalog tables queried).
"""

from __future__ import annotations

import re
from typing import Any

from app.ai.contracts import ProposedAction


class WorkspaceAssistantAdapter:
    """Domain adapter for Declarative Workspace Bundle & Data Modeling Studio."""

    domain: str = "workspace"

    def resolve_context(
        self,
        entity_id: str | None = None,
        question: str = "",
        matched_scenario_id: str | None = None,
    ) -> dict[str, Any]:
        """Delegates to ContextBroker for workspace bundle metadata snapshot."""
        from app.ai.context_broker import ContextBroker

        return ContextBroker.resolve_context(
            domain="workspace",
            entity_id=entity_id,
            question=question,
            matched_scenario_id=matched_scenario_id,
        )

    def resolve_command(
        self,
        clean_question: str,
        context: dict[str, Any],
        lang: str = "vi",
        history: list[Any] | None = None,
    ) -> str | None:
        """Executes workspace slash commands (/create, /list, /info, /plan)."""
        from app.ai.gateway_router import generate_workspace_metadata_answer

        return generate_workspace_metadata_answer(clean_question, context, lang=lang, history=history)

    def validate_action(self, action: ProposedAction) -> ProposedAction:
        """Normalizes file paths to strict declarative bundle specifications."""
        act_dict = action.model_dump()
        path = act_dict.get("path")

        if path:
            # 1. Normalize legacy dags/ to pipelines/
            if path.startswith("dags/"):
                act_dict["path"] = re.sub(r"^dags/", "pipelines/", path)
            # 2. Normalize legacy models/<layer>/<name>.sql to transformation/<layer>/<name>.yaml
            elif path.startswith("models/"):
                m = re.match(r"^models/([^/]+)/([a-zA-Z0-9_]+)\.(?:sql|ya?ml)$", path)
                if m:
                    layer, model_name = m.group(1), m.group(2)
                    act_dict["path"] = f"transformation/{layer}/{model_name}.yaml"

        return ProposedAction.model_validate(act_dict)

    def get_queried_tables(self, context: dict[str, Any]) -> list[str]:
        """Workspace operations reason strictly over declarative bundle files."""
        return []
