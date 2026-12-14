"""Unit tests for Fast Intent Classifier & Query Rewriter (Pass 1)."""
from unittest.mock import MagicMock, patch
import pytest
from app.ai.intent_router import IntentRouter, IntentResolutionResult
from app.ai.gateway_router import ChatMessage


def test_intent_router_offline_heuristic_fallback():
    # When no live provider or mock provider is passed, IntentRouter falls back to heuristic safely
    res = IntentRouter.classify_and_rewrite(
        question="How do I create a new BI user?",
        domain="access",
        history=[],
        provider=None,
    )
    assert isinstance(res, IntentResolutionResult)
    assert res.matched_scenario_id == "provision_bi_user"
    assert res.resolution_mode == "heuristic_fallback"
    assert "user" in res.rewritten_query_en.lower() or "bi" in res.rewritten_query_en.lower()


def test_intent_router_parses_llm_json_response():
    # Pass 1 LLM accurately translates Vietnamese into English and maps scenario ID
    sample_json = '{"rewritten_query_en": "How to provision a BI user step by step?", "matched_scenario_id": "provision_bi_user", "keywords": ["provision", "bi user"], "is_follow_up": false}'
    res = IntentRouter._parse_llm_result(sample_json, "access", "Làm sao tạo user BI?")
    assert res.matched_scenario_id == "provision_bi_user"
    assert res.rewritten_query_en == "How to provision a BI user step by step?"
    assert res.is_follow_up is False
    assert res.resolution_mode == "llm_classified"
    assert "bi user" in res.keywords


def test_intent_router_handles_malformed_llm_gracefully():
    sample_broken = "I think you should create a user using the button."
    res = IntentRouter._parse_llm_result(sample_broken, "access", "How do I create a new BI user?")
    assert res.matched_scenario_id == "provision_bi_user"
    assert res.resolution_mode == "heuristic_fallback"
    assert res.rewritten_query_en == "How do I create a new BI user?"


def test_intent_router_anaphora_resolution_context():
    history = [
        ChatMessage(role="user", content="Làm sao cấu hình RLS cho chi nhánh?"),
        ChatMessage(role="assistant", content="You should use the RLS Entity Access tab."),
    ]
    prompt = IntentRouter.build_classification_prompt(
        domain="access",
        question="Nếu họ chuyển sang chi nhánh khác thì làm sao?",
        history=history,
    )
    assert "access" in prompt
    assert "configure_rls_entity_mapping" in prompt
    assert "Làm sao cấu hình RLS cho chi nhánh?" in prompt
    assert "Nếu họ chuyển sang chi nhánh khác thì làm sao?" in prompt


def test_intent_router_circuit_breaker_on_timeout_or_error():
    fake_provider = MagicMock()
    fake_provider.api_key = "gsk_" + "test"
    fake_provider.model = "qwen/qwen3.8-27b"
    fake_provider.base_url = "https://api.groq.com/openai/v1"

    # Simulate network timeout/error in urlopen
    with patch("urllib.request.urlopen", side_effect=Exception("Connection timed out")):
        res = IntentRouter.classify_and_rewrite(
            question="How do I create a new BI user?",
            domain="access",
            history=[],
            provider=fake_provider,
        )
        assert isinstance(res, IntentResolutionResult)
        assert res.matched_scenario_id == "provision_bi_user"
        assert res.resolution_mode == "circuit_breaker_fallback"
