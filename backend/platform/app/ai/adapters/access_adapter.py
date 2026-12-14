"""Access Studio Domain Adapter for Data Platform AI.

Handles:
1. PostgreSQL live roles, active sessions, and permissions matrix context.
2. Access slash command resolution (/list, /info, /grant, /sessions).
3. Access action normalization (2-pane studio tab alignment, dynamic base role).
4. Accurate reporting of audited PostgreSQL catalog tables.
"""

from __future__ import annotations

from typing import Any

from app.ai.contracts import ProposedAction


class AccessAssistantAdapter:
    """Domain adapter for PostgreSQL Access Governance and Security Studio."""

    domain: str = "access"

    def resolve_context(
        self,
        entity_id: str | None = None,
        question: str = "",
        matched_scenario_id: str | None = None,
    ) -> dict[str, Any]:
        """Delegates to ContextBroker for access governance metadata snapshot."""
        from app.ai.context_broker import ContextBroker

        return ContextBroker.resolve_context(
            domain="access",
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
        """Executes access slash commands (/list, /info, /grant, /sessions)."""
        from app.ai.gateway_router import generate_access_metadata_answer

        return generate_access_metadata_answer(clean_question, context, lang=lang, history=history)

    def validate_action(self, action: ProposedAction) -> ProposedAction:
        """Enforces 2-pane Access Studio tab topology and dynamic base role validation."""
        act_dict = action.model_dump()

        if action.type == "spotlight_role":
            # Target tab must be 'rls' in current 2-pane layout (matrix is deprecated)
            act_dict["target_tab"] = "rls"
            role = action.target_role or "bi_user"
            act_dict["label"] = f"Spotlight {role} in Access Studio"

        elif action.type == "prefill_form":
            payload = dict(action.form_payload or {})
            if action.form_id == "create_database_user" or not action.form_id:
                # Ensure base_role defaults safely
                if not payload.get("base_role"):
                    payload["base_role"] = "bi_user"
            act_dict["form_payload"] = payload

        return ProposedAction.model_validate(act_dict)

    def get_queried_tables(self, context: dict[str, Any]) -> list[str]:
        """Returns the actual PostgreSQL catalog views queried for live posture."""
        if context.get("data_access_mode") == "degraded":
            return []
        return [
            "pg_roles",
            "pg_stat_activity",
            "pg_class",
            "pg_namespace",
            "dwh.dim_user_entity_access",
        ]
