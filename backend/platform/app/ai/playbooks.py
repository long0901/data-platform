"""Platform Page Playbook Engine.

Provides structured, in-memory authoritative operational knowledge for platform pages.
Enables AI Assistant to give exact step-by-step UI recipes, technical explanations,
and safety guardrails with sub-millisecond latency (< 0.01ms) and zero database dependency.
"""

from __future__ import annotations

import logging
import unicodedata

from pydantic import BaseModel, Field

from app.ai.playbooks_seed import (
    ACCESS_PLAYBOOK_SCENARIOS,
    DBT_PLAYBOOK_SCENARIOS,
    DLT_PLAYBOOK_SCENARIOS,
    PIPELINES_PLAYBOOK_SCENARIOS,
    POSTGRES_PLAYBOOK_SCENARIOS,
    VECTORS_PLAYBOOK_SCENARIOS,
    WORKSPACE_PLAYBOOK_SCENARIOS,
)

logger = logging.getLogger(__name__)


def strip_accents(text: str) -> str:
    """Strips Vietnamese diacritics using standard library unicodedata."""
    if not text:
        return ""
    norm = unicodedata.normalize("NFD", text)
    stripped = "".join(c for c in norm if unicodedata.category(c) != "Mn")
    return stripped.replace("đ", "d").replace("Đ", "D")


class PlaybookStep(BaseModel):
    step: int
    action: str
    ui_element: str
    tip: str | None = None


class PlaybookScenario(BaseModel):
    domain: str
    scenario_id: str
    title: str
    ui_tab: str
    trigger_keywords: list[str] = Field(default_factory=list)
    summary: str
    step_by_step: list[PlaybookStep] = Field(default_factory=list)
    deep_explanation: str
    guardrails: list[str] = Field(default_factory=list)


# Authoritative in-memory registry initialized with domain blueprints
LOCAL_PLAYBOOK_REGISTRY: dict[str, list[PlaybookScenario]] = {
    "access": [PlaybookScenario.model_validate(s) for s in ACCESS_PLAYBOOK_SCENARIOS],
    "workspace": [PlaybookScenario.model_validate(s) for s in WORKSPACE_PLAYBOOK_SCENARIOS],
    "ingestion": [PlaybookScenario.model_validate(s) for s in DLT_PLAYBOOK_SCENARIOS],
    "dlt": [PlaybookScenario.model_validate(s) for s in DLT_PLAYBOOK_SCENARIOS],
    "dbt": [PlaybookScenario.model_validate(s) for s in DBT_PLAYBOOK_SCENARIOS],
    "pipelines": [PlaybookScenario.model_validate(s) for s in PIPELINES_PLAYBOOK_SCENARIOS],
    "postgres": [PlaybookScenario.model_validate(s) for s in POSTGRES_PLAYBOOK_SCENARIOS],
    "vectors": [PlaybookScenario.model_validate(s) for s in VECTORS_PLAYBOOK_SCENARIOS],
}


def init_playbooks_schema() -> None:
    """No-op compatibility stub. Playbook engine operates purely in-memory."""
    logger.info("Playbook engine initialized with authoritative in-memory registry.")


class PlaybookResolver:
    """Resolves relevant operational recipes based on domain and question keywords."""

    @classmethod
    def get_scenario_by_id(cls, domain: str, scenario_id: str) -> PlaybookScenario | None:
        """Retrieves a specific playbook scenario by scenario_id."""
        scenarios = cls.list_scenarios_for_domain(domain)
        target_id = (scenario_id or "").strip().lower()
        for s in scenarios:
            if s.scenario_id.lower() == target_id:
                return s
        return None

    @classmethod
    def list_scenarios_for_domain(cls, domain: str) -> list[PlaybookScenario]:
        """Lists all registered scenarios for a given domain in sub-millisecond memory lookup."""
        safe_domain = (domain or "").strip().lower()
        return LOCAL_PLAYBOOK_REGISTRY.get(safe_domain, [])

    @classmethod
    def match_scenario(cls, domain: str, question: str) -> PlaybookScenario | None:
        """Matches a user question to the most relevant operational scenario for the domain.

        Uses weighted bilingual phrase and keyword matching (accent-insensitive)
        with fallback to {domain}_overview.
        """
        safe_domain = (domain or "").strip().lower()
        scenarios = cls.list_scenarios_for_domain(safe_domain)
        if not scenarios:
            return None

        clean_q = (question or "").lower()
        ascii_q = strip_accents(clean_q)

        def score_scenario(scenario: PlaybookScenario) -> int:
            score = 0
            for kw in scenario.trigger_keywords:
                kw_clean = kw.lower()
                kw_ascii = strip_accents(kw_clean)
                # Check both accented and unaccented matches
                matched = False
                if kw_clean in clean_q or (kw_ascii and kw_ascii in ascii_q):
                    matched = True

                if matched:
                    # Longer phrase matches carry significantly higher weight
                    score += 6 if " " in kw_clean else 2
            return score

        scored = [(score_scenario(s), s) for s in scenarios]
        scored.sort(key=lambda item: item[0], reverse=True)

        if scored and scored[0][0] > 0:
            return scored[0][1]

        # Fallback: find {domain}_overview or return first scenario
        for s in scenarios:
            if s.scenario_id == f"{safe_domain}_overview" or "overview" in s.scenario_id:
                return s

        return scenarios[0] if scenarios else None
