"""LLM & Embedding Provider Abstraction for AI Serving.

Supports OpenAI, Gemini, Local Ollama (/v1), and MockProvider (offline CI/testing).
"""

# ruff: noqa: S608 — MockProvider returns read-only SQL response text; it never executes SQL.

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
import urllib.error
import urllib.request
from typing import NamedTuple

from app.ai.http import urlopen, validate_http_url

logger = logging.getLogger(__name__)


class AIResponse(NamedTuple):
    sql: str
    explanation: str
    tables_used: list[str]
    chart_suggestion: str  # "bar", "line", "pie", "table"


class BaseLLMProvider:
    """Abstract base provider for LLM and Embedding services."""

    def generate_sql(self, prompt: str, schema_context: str) -> AIResponse:
        raise NotImplementedError

    def generate_embedding(self, text: str) -> list[float]:
        raise NotImplementedError


class MockProvider(BaseLLMProvider):
    """Deterministic, zero-network mock provider for local unit testing & CI."""

    def generate_sql(self, prompt: str, schema_context: str) -> AIResponse:
        p_lower = prompt.lower()

        # Handle test malicious prompts for guardrail unit testing
        if "drop table" in p_lower or "delete from" in p_lower:
            return AIResponse(
                sql="DROP TABLE dwh.fact_unified_sales;",
                explanation="Malicious query blocked by security guardrails.",
                tables_used=["dwh.fact_unified_sales"],
                chart_suggestion="table",
            )

        # Dynamic table detection from schema context
        if "mart_sales_summary" in schema_context or "pháp nhân" in p_lower or "entity" in p_lower:
            return AIResponse(
                sql="""SELECT entity_code, SUM(amount) AS total_revenue
FROM mart.mart_sales_summary
GROUP BY entity_code
ORDER BY total_revenue DESC;""",
                explanation="Truy vấn tổng doanh thu theo từng pháp nhân từ bảng mart_sales_summary.",
                tables_used=["mart.mart_sales_summary"],
                chart_suggestion="bar",
            )

        tables_found = re.findall(r"Table:\s*([a-zA-Z0-9_\.]+)", schema_context)
        chosen_table = None
        for t in tables_found:
            if "mart" in t:
                chosen_table = t
                break
        if not chosen_table:
            for t in tables_found:
                if "dwh" in t:
                    chosen_table = t
                    break
        if not chosen_table and tables_found:
            chosen_table = tables_found[0]
        if not chosen_table:
            chosen_table = "mart.mart_regional_sales"

        if "fact" in chosen_table or "unified" in chosen_table or "sales" in p_lower:
            return AIResponse(
                sql=f"""SELECT region, source_system, COUNT(*) AS order_count, SUM(revenue) AS total_revenue
FROM {chosen_table}
GROUP BY region, source_system
ORDER BY total_revenue DESC;""",
                explanation=f"Truy vấn tổng hợp doanh thu theo khu vực từ bảng {chosen_table}.",
                tables_used=[chosen_table],
                chart_suggestion="bar",
            )

        return AIResponse(
            sql=f"""SELECT *
FROM {chosen_table}
LIMIT 100;""",
            explanation=f"Truy vấn dữ liệu phân tích từ bảng {chosen_table}.",
            tables_used=[chosen_table],
            chart_suggestion="table",
        )

    def generate_embedding(self, text: str, dim: int = 1536) -> list[float]:
        """Generates a deterministic 1536-dimensional normalized vector from text hash."""
        # Use SHA-256 hash seeds to generate pseudo-random embedding
        h = hashlib.sha256(text.lower().strip().encode("utf-8")).digest()
        vec: list[float] = []
        for i in range(dim):
            byte_val = h[i % len(h)]
            float_val = ((byte_val / 255.0) - 0.5) * (1.0 + ((i % 7) * 0.1))
            vec.append(float_val)

        # L2 Normalize
        norm = math.sqrt(sum(x * x for x in vec)) or 1.0
        return [x / norm for x in vec]


class OpenAICompatibleProvider(BaseLLMProvider):
    """Provider for OpenAI API and OpenAI-compatible endpoints (Ollama, vLLM, DeepSeek)."""

    def __init__(
        self,
        api_key: str | None = None,
        base_url: str | None = None,
        model: str = "gpt-4o-mini",
        embedding_model: str = "text-embedding-3-small",
    ):
        self.api_key = api_key or os.environ.get("OPENAI_API_KEY", "")
        self.base_url = (base_url or os.environ.get("AI_API_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
        self.model = model
        self.embedding_model = embedding_model

    def generate_sql(self, prompt: str, schema_context: str) -> AIResponse:
        if not self.api_key and "localhost" not in self.base_url and "127.0.0.1" not in self.base_url:
            # Fallback to MockProvider if no API key is provided
            return MockProvider().generate_sql(prompt, schema_context)

        system_prompt = f"""You are a senior PostgreSQL Data Warehouse AI Assistant.
Generate a valid PostgreSQL 18 SELECT query based on the user's question and schema context below.

CRITICAL RULES:
1. ONLY return a JSON object with keys: "sql", "explanation", "tables_used", "chart_suggestion".
2. The SQL query MUST be strictly read-only (SELECT / WITH).
3. NEVER generate DROP, DELETE, UPDATE, INSERT, ALTER, TRUNCATE statements.
4. Prefer querying tables in 'mart' or 'dwh' schemas.

SCHEMA CONTEXT:
{schema_context}
"""
        payload = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": prompt},
            ],
            "response_format": {"type": "json_object"},
            "temperature": 0.1,
        }

        req = urllib.request.Request(  # noqa: S310 - URL passed through validate_http_url
            validate_http_url(f"{self.base_url}/chat/completions"),
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.api_key}",
            },
            method="POST",
        )

        try:
            with urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                content = data["choices"][0]["message"]["content"]
                parsed = json.loads(content)
                return AIResponse(
                    sql=parsed.get("sql", "").strip(),
                    explanation=parsed.get("explanation", ""),
                    tables_used=parsed.get("tables_used", []),
                    chart_suggestion=parsed.get("chart_suggestion", "table"),
                )
        except Exception as e:
            logger.error("AI Provider API call failed: %s", e)
            raise RuntimeError(f"AI Provider ({self.base_url}) unavailable: {e}") from None

    def generate_embedding(self, text: str) -> list[float]:
        if not self.api_key and "localhost" not in self.base_url and "127.0.0.1" not in self.base_url:
            return MockProvider().generate_embedding(text)

        payload = {
            "model": self.embedding_model,
            "input": text,
        }
        req = urllib.request.Request(  # noqa: S310 - URL passed through validate_http_url
            validate_http_url(f"{self.base_url}/embeddings"),
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.api_key}",
            },
            method="POST",
        )
        try:
            with urlopen(req, timeout=10) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                return data["data"][0]["embedding"]
        except Exception as e:
            logger.warning("OpenAI Embedding call failed, falling back to mock: %s", e)
            return MockProvider().generate_embedding(text)


def get_ai_provider() -> BaseLLMProvider:
    """Factory creating the configured AI provider based on workspace config or environment variables."""
    # 1. Check persistent workspace model config first
    try:
        from app.services.store import workspace_dir

        config_path = workspace_dir() / "ai_model_config.json"
        if config_path.exists():
            cfg = json.loads(config_path.read_text(encoding="utf-8"))
            if cfg.get("api_key"):
                provider_type = cfg.get("provider", "groq").lower()
                if provider_type == "groq":
                    return OpenAICompatibleProvider(
                        api_key=cfg["api_key"],
                        base_url="https://api.groq.com/openai/v1",
                        model=cfg.get("model", "llama-3.3-70b-versatile"),
                    )
                elif provider_type in ("openai", "ollama"):
                    return OpenAICompatibleProvider(
                        api_key=cfg["api_key"],
                        base_url=cfg.get("base_url", "https://api.openai.com/v1"),
                        model=cfg.get("model", "gpt-4o-mini"),
                    )
    except Exception as e:
        logger.debug("Could not read workspace ai_model_config.json: %s", e)

    # 2. Check GROQ_API_KEY environment variable
    groq_key = os.environ.get("GROQ_API_KEY")
    if groq_key:
        return OpenAICompatibleProvider(
            api_key=groq_key,
            base_url=os.environ.get("AI_API_BASE_URL", "https://api.groq.com/openai/v1"),
            model=os.environ.get("AI_MODEL", "llama-3.3-70b-versatile"),
        )

    # 3. Check generic AI_PROVIDER environment variable
    provider_type = os.environ.get("AI_PROVIDER", "mock").lower()
    if provider_type == "groq":
        return OpenAICompatibleProvider(
            api_key=os.environ.get("GROQ_API_KEY", ""),
            base_url="https://api.groq.com/openai/v1",
            model=os.environ.get("AI_MODEL", "llama-3.3-70b-versatile"),
        )
    elif provider_type in ("openai", "ollama"):
        return OpenAICompatibleProvider()

    return MockProvider()
