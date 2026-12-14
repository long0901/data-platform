"""Fast Intent Classifier & Query Rewriter (Pass 1).

Lightweight first-stage compound pipeline step (< 300ms, max_tokens: 120):
1. Analyzes user questions in Vietnamese, English, or mixed vernacular.
2. Resolves follow-up contexts and anaphoric references from recent conversation turns.
3. Rewrites the query into crisp, self-contained technical English.
4. Directly pins the exact Playbook Scenario ID from the page knowledge base.
5. Employs an instant circuit breaker fallback to avoid any request degradation.
"""

# ruff: noqa: S608 — SQL-like words are prompt text and never executed here.

from __future__ import annotations

import json
import logging
import re
import urllib.request
from typing import Any

from pydantic import BaseModel, Field

from app.ai.http import urlopen, validate_http_url
from app.ai.playbooks import PlaybookResolver

logger = logging.getLogger(__name__)


def is_vietnamese_text(text: str) -> bool:
    """Heuristic check for Vietnamese characters, common Vietnamese words, or platform slash commands."""
    text_trimmed = (text or "").strip()
    if text_trimmed.startswith("/"):
        # Standard platform slash commands default to natural Vietnamese communication
        return True
    vn_chars = set("àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđĐ")
    text_lower = text_trimmed.lower()
    if any(c in vn_chars for c in text_lower):
        return True
    common_vn = [
        "lam sao",
        "nhu the nao",
        "the nao",
        "phan quyen",
        "tao user",
        "chi nhanh",
        "nguoi dung",
        "giup toi",
        "kiem tra",
        "xem",
        "danh sach",
        "thong tin",
    ]
    return any(w in text_lower for w in common_vn)


class IntentResolutionResult(BaseModel):
    rewritten_query_en: str
    matched_scenario_id: str | None = None
    keywords: list[str] = Field(default_factory=list)
    is_follow_up: bool = False
    detected_language: str = "en"  # "vi" | "en"
    resolution_mode: str = "heuristic_fallback"  # llm_classified | heuristic_fallback | circuit_breaker_fallback


class IntentRouter:
    """Fast Intent Classifier and Query Rewriting Engine for Data Platform AI Gateway."""

    @classmethod
    def build_classification_prompt(
        cls,
        domain: str,
        question: str,
        history: list[Any],
    ) -> str:
        """Constructs a compact, zero-waste prompt for fast intent classification."""
        scenarios = PlaybookResolver.list_scenarios_for_domain(domain)
        scenarios_catalog = "\n".join([f"  - {s.scenario_id}: {s.title}" for s in scenarios]) or "  - None available"

        history_lines: list[str] = []
        if history:
            # Take up to the last 2 turns (4 messages) to stay strictly token-budgeted
            recent = [
                m
                for m in history
                if getattr(m, "role", "") in ("user", "assistant") and getattr(m, "content", "").strip()
            ]
            for m in recent[-4:]:
                history_lines.extend((f"[{m.role.upper()}]: {m.content[:200]}",))

        history_section = "\n".join(history_lines) if history_lines else "None (fresh conversation)"

        return f"""You are an Intent Classifier & Query Rewriter for Data Platform ({domain} domain).
Analyze the user's latest query, which may be in Vietnamese or English.

AVAILABLE OPERATIONAL SCENARIOS:
{scenarios_catalog}

RECENT CONVERSATION HISTORY:
{history_section}

CURRENT USER QUERY:
"{question}"

TASK:
1. Detect user's language ('vi' for Vietnamese, 'en' for English).
2. Determine if this query is a follow-up referring to previous turns (anaphora resolution like 'nó', 'họ', 'that user', 'next step').
3. Rewrite the query into clear, concise, self-contained technical English.
4. Select the best matched_scenario_id from the AVAILABLE OPERATIONAL SCENARIOS list above. If none match, choose the overview scenario or null.
5. Extract 2-4 core search keywords.

Strictly return ONLY a valid JSON object in this exact schema (no markdown, no extra text):
{{
  "detected_language": "vi",
  "rewritten_query_en": "concise query in English",
  "matched_scenario_id": "scenario_id_from_list",
  "keywords": ["keyword1", "keyword2"],
  "is_follow_up": false
}}
"""

    @classmethod
    def _parse_llm_result(
        cls,
        raw_text: str,
        domain: str,
        original_question: str,
    ) -> IntentResolutionResult:
        """Parses and validates LLM JSON output with safe fallback."""
        clean_text = raw_text.strip()
        # Strip markdown code fencing if model wrapped output in ```json
        if clean_text.startswith("```"):
            clean_text = re.sub(r"^```(?:json)?\s*", "", clean_text, flags=re.MULTILINE)
            clean_text = re.sub(r"\s*```$", "", clean_text, flags=re.MULTILINE)
            clean_text = clean_text.strip()

        default_lang = "vi" if is_vietnamese_text(original_question) else "en"

        try:
            data = json.loads(clean_text)
            scenario_id = data.get("matched_scenario_id")
            detected_lang = (data.get("detected_language") or "").strip().lower()
            if original_question.strip().startswith("/"):
                detected_lang = "vi"
            elif detected_lang not in ("vi", "en"):
                detected_lang = default_lang

            # Validate scenario_id against known domain scenarios
            valid_scenarios = {s.scenario_id for s in PlaybookResolver.list_scenarios_for_domain(domain)}
            if scenario_id and scenario_id not in valid_scenarios:
                # Try prefix/fuzzy matching or fallback to overview
                matched_cand = [sid for sid in valid_scenarios if sid in scenario_id]
                scenario_id = matched_cand[0] if matched_cand else None

            # If still null, run heuristic
            if not scenario_id:
                fallback_scenario = PlaybookResolver.match_scenario(
                    domain, data.get("rewritten_query_en") or original_question
                )
                scenario_id = fallback_scenario.scenario_id if fallback_scenario else None

            return IntentResolutionResult(
                rewritten_query_en=data.get("rewritten_query_en") or original_question,
                matched_scenario_id=scenario_id,
                keywords=data.get("keywords") if isinstance(data.get("keywords"), list) else [],
                is_follow_up=bool(data.get("is_follow_up", False)),
                detected_language=detected_lang,
                resolution_mode="llm_classified",
            )
        except Exception as e:
            logger.debug("Failed to parse intent classifier JSON (%s): %s", e, raw_text[:120])
            fallback_scenario = PlaybookResolver.match_scenario(domain, original_question)
            return IntentResolutionResult(
                rewritten_query_en=original_question,
                matched_scenario_id=fallback_scenario.scenario_id if fallback_scenario else None,
                keywords=fallback_scenario.trigger_keywords[:3] if fallback_scenario else [],
                is_follow_up=False,
                detected_language=default_lang,
                resolution_mode="heuristic_fallback",
            )

    @classmethod
    def classify_and_rewrite(
        cls,
        question: str,
        domain: str,
        history: list[Any],
        provider: Any,
    ) -> IntentResolutionResult:
        """Classifies intent and rewrites user question via fast LLM Pass 1 or circuit breaker fallback."""
        clean_question = (question or "").strip()
        if not clean_question:
            return IntentResolutionResult(
                rewritten_query_en="",
                matched_scenario_id=None,
                resolution_mode="heuristic_fallback",
            )

        # 1. Fallback immediately if provider is not live OpenAI/Groq compatible
        from app.ai.providers import MockProvider

        api_key = getattr(provider, "api_key", None)
        base_url = getattr(provider, "base_url", None)
        model = getattr(provider, "model", None)

        if not api_key or not base_url or not model or isinstance(provider, MockProvider):
            fallback_scenario = PlaybookResolver.match_scenario(domain, clean_question)
            return IntentResolutionResult(
                rewritten_query_en=clean_question,
                matched_scenario_id=fallback_scenario.scenario_id if fallback_scenario else None,
                keywords=fallback_scenario.trigger_keywords[:3] if fallback_scenario else [],
                is_follow_up=False,
                detected_language="vi" if is_vietnamese_text(clean_question) else "en",
                resolution_mode="heuristic_fallback",
            )

        # 2. Invoke fast LLM Pass 1
        prompt = cls.build_classification_prompt(domain, clean_question, history)
        payload = {
            "model": model,
            "messages": [
                {
                    "role": "user",
                    "content": prompt,
                }
            ],
            "max_tokens": 120,
            "temperature": 0.0,
        }

        try:
            req_http = urllib.request.Request(  # noqa: S310 - URL passed through validate_http_url
                validate_http_url(f"{base_url}/chat/completions"),
                data=json.dumps(payload).encode("utf-8"),
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                method="POST",
            )
            with urlopen(req_http, timeout=6.0) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                raw_answer = data["choices"][0]["message"]["content"].strip()
                return cls._parse_llm_result(raw_answer, domain, clean_question)
        except Exception as err:
            logger.warning("Pass 1 IntentRouter call failed: %s", err)

        # Fallback when retries exhausted or severe error
        fallback_scenario = PlaybookResolver.match_scenario(domain, clean_question)
        return IntentResolutionResult(
            rewritten_query_en=clean_question,
            matched_scenario_id=fallback_scenario.scenario_id if fallback_scenario else None,
            keywords=fallback_scenario.trigger_keywords[:3] if fallback_scenario else [],
            is_follow_up=False,
            detected_language="vi" if is_vietnamese_text(clean_question) else "en",
            resolution_mode="circuit_breaker_fallback",
        )
