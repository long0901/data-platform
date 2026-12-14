"""Unified AI Gateway Router for Data Platform Control Plane.

All AI interactions flow through this central gateway:
1. Enforces authentication (X-API-Token / RBAC).
2. Generates request correlation IDs and logs audit events.
3. Retrieves metadata-only context via Approved Context Broker.
4. Redacts secrets and credentials from all inputs.
5. Returns strictly formatted AIPlatformResponse with evidence contracts.
"""

from __future__ import annotations

import json
import logging
import os
import re
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.ai.contracts import (
    AIPlatformResponse,
    DataAccessSummary,
    EvidenceItem,
    ExplanationContract,
    ProposedAction,
    RedactionFilter,
)
from app.ai.http import urlopen, validate_http_url
from app.ai.intent_router import IntentRouter
from app.ai.profiler import MetadataProfileSummary, PlatformDataProfiler
from app.ai.providers import OpenAICompatibleProvider, get_ai_provider
from app.api import check_token

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/ai/gateway", tags=["AI Gateway"])


# ==============================================================================
# Request Models
# ==============================================================================


class ModelConfigRequest(BaseModel):
    provider: str = Field("groq", description="Provider name: groq")
    api_key: str | None = Field(
        None, description="API Key for the provider (e.g. gsk_...). Optional if key already configured on server."
    )
    model: str = Field("qwen/qwen3.8-27b", description="Model name")


class ModelConfigResponse(BaseModel):
    is_connected: bool
    provider: str = "groq"
    model: str = "qwen/qwen3.8-27b"
    key_masked: str | None = None


def mask_api_key(key: str | None) -> str | None:
    if not key:
        return None
    k = key.strip()
    if len(k) <= 8:
        return "••••••••"
    return f"{k[:4]}••••••••{k[-4:]}"


def validate_groq_api_key(api_key: str, model: str) -> tuple[bool, str]:
    """Validates Groq API Key by testing authentication against Groq's models endpoint.

    Zero-bypass: calls https://api.groq.com/openai/v1/models directly.
    Rejects invalid (401) or expired keys strictly.
    """
    k = api_key.strip()
    # Allow mock keys ONLY in automated pytest execution
    if os.environ.get("PYTEST_CURRENT_TEST") and (k.startswith("gsk_test_") or "mock" in k.lower()):
        return True, "Mock test key validated for pytest."

    import shutil
    import subprocess

    if shutil.which("curl"):
        cmd = [
            "curl",
            "-s",
            "-w",
            "\n%{http_code}",
            "https://api.groq.com/openai/v1/models",
            "-H",
            f"Authorization: Bearer {k}",
            "--connect-timeout",
            "5",
            "--max-time",
            "10",
        ]
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=12)  # noqa: S603 - fixed curl command
            lines = proc.stdout.strip().split("\n")
            http_code = lines[-1].strip() if lines else ""
            body = "\n".join(lines[:-1]).strip()

            if http_code == "200":
                return True, "API Key verified successfully with Groq API."
            elif http_code == "401":
                return (
                    False,
                    "Invalid or expired Groq API key (401 Unauthorized). Please check your key at console.groq.com.",
                )
            elif http_code == "403":
                return False, "Access forbidden (403 Forbidden). Your Groq key does not have model access permission."
            elif http_code == "429":
                return False, "Groq API rate limit exceeded (429 Too Many Requests)."
            elif http_code:
                return False, f"Groq API returned HTTP error {http_code}: {body[:200]}"
            else:
                return False, f"Failed to connect to Groq API (curl error: {proc.stderr[:200] or 'no response'})."
        except subprocess.TimeoutExpired:
            return False, "Connection to Groq API timed out after 12 seconds."
        except Exception as e:
            logger.error("Unexpected error validating Groq API key: %s", e)
            return False, f"Error validating Groq API key: {e}"
    else:
        # Fallback to Python urllib with system CA cert verification
        import ssl
        import urllib.error
        import urllib.request

        ctx = ssl.create_default_context()
        for ca_path in ["/etc/ssl/certs/ca-certificates.crt", "/etc/ssl/certs"]:
            if os.path.exists(ca_path):
                ctx.load_verify_locations(
                    cafile=ca_path if os.path.isfile(ca_path) else None,
                    capath=ca_path if os.path.isdir(ca_path) else None,
                )
                break
        req = urllib.request.Request(
            "https://api.groq.com/openai/v1/models",
            headers={
                "Authorization": f"Bearer {k}",
                "User-Agent": "curl/7.88.1",
            },
            method="GET",
        )
        try:
            with urlopen(req, context=ctx, timeout=8) as resp:
                if resp.status == 200:
                    return True, "API Key verified successfully with Groq API."
        except urllib.error.HTTPError as e:
            if e.code == 401:
                return (
                    False,
                    "Invalid or expired Groq API key (401 Unauthorized). Please check your key at console.groq.com.",
                )
            return False, f"Groq API returned HTTP error {e.code}: {e.reason}"
        except Exception as e:
            logger.error("Urllib error validating Groq API key: %s", e)
            if "401" in str(e):
                return (
                    False,
                    "Invalid or expired Groq API key (401 Unauthorized). Please check your key at console.groq.com.",
                )
            return False, f"Connection to Groq API failed: {e}"
    return True, "Verified"


class ChatMessage(BaseModel):
    role: str = Field(..., description="'user' or 'assistant'")
    content: str = Field(..., max_length=10000, description="Message text")


def prepare_groq_messages(
    system_prompt: str,
    history: list[ChatMessage],
    current_question: str,
    max_history_chars: int = 6000,
) -> list[dict[str, str]]:
    """Prepares Groq chat completion messages adhering to token budgeting.

    Ensures recent 10 turns (up to 20 messages) fit comfortably within the 8,000 TPM limit
    of Groq Free Tier models (Qwen 3.8 27B and GPT-OSS).
    """
    messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]

    recent = [m for m in history if m.role in ("user", "assistant") and m.content.strip()]
    if len(recent) > 20:
        recent = recent[-20:]

    total_chars = sum(len(m.content) for m in recent)
    while recent and total_chars > max_history_chars:
        removed = recent.pop(0)
        total_chars -= len(removed.content)

    for m in recent:
        messages.extend(({"role": m.role, "content": m.content.strip()},))

    messages.append({"role": "user", "content": current_question.strip()})
    return messages


class GatewayQueryRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000, description="Natural language question or instruction")
    domain: str = Field(
        "workspace", description="Platform domain: workspace, ingestion, dbt, pipelines, access, vectors"
    )
    entity_id: str | None = Field(None, description="Optional entity identifier (model name, source name, dag id)")
    session_id: str | None = Field(None, description="Client session identifier")
    history: list[ChatMessage] = Field(
        default_factory=list, description="Recent conversation history (up to 10 turns = 20 messages)"
    )


class GatewayDiagnoseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    log_text: str = Field(..., description="Raw execution log text or traceback")
    domain: str = Field("ingestion", description="Domain of failed task")
    entity_id: str | None = Field(None, description="Optional run or task identifier")


class GatewayColumnStats(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=256)
    data_type: str = Field("text", max_length=128)
    non_null_count: int = Field(0, ge=0)
    distinct_count: int = Field(0, ge=0)
    uniqueness_ratio: float | None = Field(None, ge=0.0, le=1.0)
    is_candidate_key: bool = False
    is_datetime: bool = False
    pii_flag: Literal["email", "phone", "id_number"] | None = None


class GatewayProfileStatsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_name: str = Field("raw", description="Target database schema")
    table_name: str = Field(..., description="Target table name")
    total_rows: int = Field(0, ge=0, description="Total rows in table/file")
    column_stats: list[GatewayColumnStats] = Field(
        default_factory=list,
        description="Allowlisted aggregate column statistics (no raw rows)",
    )


# ==============================================================================
# Model Configuration Endpoints
# ==============================================================================


@router.get("/model-config", response_model=ModelConfigResponse, dependencies=[Depends(check_token)])
def get_model_config() -> ModelConfigResponse:
    """Retrieves current AI model connection status (Zero-Secret: never returns raw key)."""
    try:
        from app.store import workspace_dir

        config_file = workspace_dir() / "ai_model_config.json"
        if config_file.exists():
            cfg = json.loads(config_file.read_text(encoding="utf-8"))
            if cfg.get("api_key"):
                return ModelConfigResponse(
                    is_connected=True,
                    provider=cfg.get("provider", "groq"),
                    model=cfg.get("model", "qwen/qwen3.8-27b"),
                    key_masked=mask_api_key(cfg.get("api_key")),
                )
    except Exception as e:
        logger.debug("Could not read workspace ai_model_config.json: %s", e)

    groq_env = os.environ.get("GROQ_API_KEY")
    if groq_env:
        return ModelConfigResponse(
            is_connected=True,
            provider="groq",
            model=os.environ.get("AI_MODEL", "qwen/qwen3.8-27b"),
            key_masked=mask_api_key(groq_env),
        )

    return ModelConfigResponse(
        is_connected=False,
        provider="groq",
        model="qwen/qwen3.8-27b",
        key_masked=None,
    )


@router.post("/model-config", response_model=ModelConfigResponse, dependencies=[Depends(check_token)])
def update_model_config(req: ModelConfigRequest) -> ModelConfigResponse:
    """Validates and persists AI model configuration in server workspace (Zero-Secret Client)."""
    from app.store import workspace_dir

    config_file = workspace_dir() / "ai_model_config.json"

    effective_key = (req.api_key or "").strip()

    if not effective_key:
        # Re-use existing key already saved on server
        if config_file.exists():
            try:
                cfg = json.loads(config_file.read_text(encoding="utf-8"))
                effective_key = (cfg.get("api_key") or "").strip()
            except Exception as e:
                logger.debug("Error reading existing config: %s", e)
        if not effective_key:
            effective_key = (os.environ.get("GROQ_API_KEY") or "").strip()

    if not effective_key:
        raise HTTPException(
            status_code=400,
            detail="API Key is required. Please provide a valid Groq API key.",
        )

    # If user provided a new key explicitly, validate it with Groq API
    if req.api_key and req.api_key.strip():
        is_valid, msg = validate_groq_api_key(effective_key, req.model)
        if not is_valid:
            raise HTTPException(status_code=400, detail=msg)

    try:
        config_data = {
            "provider": req.provider.lower(),
            "model": req.model,
            "api_key": effective_key,
            "base_url": "https://api.groq.com/openai/v1"
            if req.provider.lower() == "groq"
            else "https://api.openai.com/v1",
        }
        config_file.parent.mkdir(parents=True, exist_ok=True)
        config_file.write_text(json.dumps(config_data, indent=2), encoding="utf-8")
    except Exception as e:
        logger.warning("Could not save to workspace ai_model_config.json: %s", e)

    # Also update process environment variables
    if req.provider.lower() == "groq":
        os.environ["GROQ_API_KEY"] = effective_key
        os.environ["AI_PROVIDER"] = "groq"
        os.environ["AI_MODEL"] = req.model

    return ModelConfigResponse(
        is_connected=True,
        provider=req.provider.lower(),
        model=req.model,
        key_masked=mask_api_key(effective_key),
    )


def parse_action_from_llm_response(text: str) -> tuple[str, ProposedAction | None]:
    """Detects and extracts an embedded JSON action block (```action ... ``` or ```json ... ```) from LLM output.
    Returns (cleaned_text_without_action_block, proposed_action_or_none).
    """
    if not text:
        return text, None

    pattern = r"```(?:action|json)\s*(\{[\s\S]*?\})\s*```"
    match = re.search(pattern, text)
    if not match:
        return text, None

    raw_json = match.group(1).strip()
    try:
        data = json.loads(raw_json)
        if isinstance(data, dict) and data.get("type") == "prefill_form" and data.get("form_payload"):
            payload = data["form_payload"]
            raw_user = str(payload.get("username", "analyst_user")).strip()
            username = re.sub(r"[^a-zA-Z0-9_]", "", raw_user) or "analyst_user"
            action = ProposedAction(
                type="prefill_form",
                form_id=data.get("form_id", "create_database_user"),
                form_payload={
                    "username": username,
                    "base_role": payload.get("base_role", "bi_user"),
                    "has_expiry": bool(payload.get("has_expiry", False)),
                    "valid_until": payload.get("valid_until"),
                    "rationale": payload.get(
                        "rationale", "Generated by AI Platform Assistant based on natural language understanding."
                    ),
                },
            )
            cleaned_text = (text[: match.start()].rstrip() + "\n\n" + text[match.end() :].lstrip()).strip()
            return cleaned_text, action
    except Exception as e:
        logger.debug("Failed to parse action block from LLM output: %s", e)

    return text, None


def extract_access_prefill_action(
    question: str,
    context: dict[str, Any],
    history: list[Any] | None = None,
) -> ProposedAction | None:
    """Direct handler for slash command `/create` (reading username from command or previous chat history)."""
    q_clean = (question or "").strip()
    create_triggers = (
        "tạo user",
        "tạo người dùng",
        "thêm user",
        "tạo tài khoản",
        "tạo role",
        "create user",
        "add user",
    )
    is_create = q_clean.lower().startswith(("/create", "/new")) or any(t in q_clean.lower() for t in create_triggers)
    if not is_create:
        return None

    parts = q_clean.split(maxsplit=2)
    raw_user = ""
    base_role = "bi_user"

    if q_clean.lower().startswith(("/create", "/new")):
        if len(parts) > 1:
            cand = parts[1].strip()
            rest = parts[2].strip() if len(parts) > 2 else ""

            if cand.lower() in ("user", "account", "nguoidung"):
                # E.g. /create user hoang_nam bi_user
                if rest:
                    sub_parts = rest.split()
                    raw_user = sub_parts[0].strip()
                    if len(sub_parts) > 1 and sub_parts[1].strip().lower() in ("bi_user", "dbt_user", "dlt_user"):
                        base_role = sub_parts[1].strip().lower()
            elif cand.lower() in ("bi_user", "dbt_user", "dlt_user"):
                base_role = cand.lower()
                if rest:
                    sub_parts = rest.split()
                    raw_user = sub_parts[0].strip()
            else:
                # E.g. /create hoang_nam bi_user
                raw_user = cand
                if rest:
                    role_cand = rest.split()[0].strip().lower()
                    if role_cand in ("bi_user", "dbt_user", "dlt_user"):
                        base_role = role_cand
    else:
        # Conversational / Natural language trigger
        m = re.search(
            r"(?:tạo|create|thêm|add)\s+(?:user|tài khoản|account|người dùng)*\s*([a-zA-Z0-9_]{2,30})",
            q_clean,
            re.IGNORECASE,
        )
        if m:
            raw_user = m.group(1)

    # If no username in /create command, inspect recent conversation history
    if not raw_user and history:
        user_name_pattern = re.compile(
            r"(?:tạo|create|thêm|add|cho|tên|user|tài khoản|analyst)\s+(?:là\s+|la\s+|user\s+|account\s+|người dùng\s+|cho\s+|mới\s+|moi\s+)*([a-zA-Z0-9_]{2,30})",
            re.IGNORECASE,
        )
        for msg in reversed(history[-5:]):
            c = (msg.get("content", "") if isinstance(msg, dict) else getattr(msg, "content", "")) or ""
            c_lower = c.lower()
            if "dbt" in c_lower:
                base_role = "dbt_user"
            elif "bi" in c_lower or "mart" in c_lower:
                base_role = "bi_user"

            matches = user_name_pattern.findall(c)
            valid_cands = [
                m
                for m in matches
                if m.lower()
                not in (
                    "user",
                    "account",
                    "database",
                    "role",
                    "cho",
                    "moi",
                    "mới",
                    "giup",
                    "giúp",
                    "dbt_user",
                    "bi_user",
                    "la",
                    "là",
                    "tên",
                    "ten",
                )
            ]
            if valid_cands:
                raw_user = valid_cands[-1]
                break

    username = re.sub(r"[^a-zA-Z0-9_]", "", raw_user) if raw_user else "huy"
    return ProposedAction(
        type="prefill_form",
        form_id="create_database_user",
        form_payload={
            "username": username,
            "base_role": base_role,
            "has_expiry": False,
            "valid_until": None,
            "rationale": f"Provision database user '{username}' with base role '{base_role}'.",
        },
    )


def extract_access_grant_action(
    question: str,
    context: dict[str, Any],
    history: list[Any] | None = None,
) -> ProposedAction | None:
    """Direct handler for slash command `/grant` or conversational RLS entity access proposals."""
    q_clean = (question or "").strip()
    grant_triggers = (
        "cấp quyền entity",
        "phân quyền rls",
        "cấp rls",
        "grant rls",
        "grant entity",
        "rls grant",
        "quyền rls cho",
    )
    is_grant = q_clean.lower().startswith("/grant") or any(t in q_clean.lower() for t in grant_triggers)
    if not is_grant:
        return None

    username = ""
    entity_code = "CORP_HQ"
    access_role = "viewer"

    if q_clean.lower().startswith("/grant"):
        parts = q_clean.split()
        if len(parts) > 1:
            username = parts[1].strip()
        if len(parts) > 2:
            entity_code = parts[2].strip().upper()
        if len(parts) > 3:
            role_cand = parts[3].strip().lower()
            if role_cand in ("viewer", "analyst", "manager"):
                access_role = role_cand
    else:
        m = re.search(r"(?:cho\s+user|user|cho|tài khoản)\s+([a-zA-Z0-9_]{2,30})", q_clean, re.IGNORECASE)
        if m:
            cand = m.group(1)
            if cand.lower() in ("user", "tài", "khoản", "rls", "quyền", "entity", "pháp"):
                sub = q_clean[m.end() :]
                m_next = re.search(r"([a-zA-Z0-9_]{2,30})", sub)
                if m_next and m_next.group(1).lower() not in ("user", "tài", "khoản", "rls", "quyền", "entity", "pháp"):
                    username = m_next.group(1)
            else:
                username = cand
        m_ent = re.search(r"(?:entity|pháp nhân|đơn vị|công ty)\s+([a-zA-Z0-9_-]{2,30})", q_clean, re.IGNORECASE)
        if m_ent:
            entity_code = m_ent.group(1).upper()
        for r in ("manager", "analyst", "viewer"):
            if r in q_clean.lower():
                access_role = r
                break

    if not username and history:
        for msg in reversed(history[-5:]):
            c = (msg.get("content", "") if isinstance(msg, dict) else getattr(msg, "content", "")) or ""
            m_hist = re.search(r"(?:user|tài khoản|cho|tên)\s+([a-zA-Z0-9_]{2,30})", c, re.IGNORECASE)
            if m_hist and m_hist.group(1).lower() not in ("rls", "entity", "quyen", "quyền", "access", "cho"):
                username = m_hist.group(1)
                break

    if not username:
        username = "bi_user"

    return ProposedAction(
        type="prefill_form",
        form_id="grant_entity_access",
        form_payload={
            "username": username,
            "entity_code": entity_code,
            "access_role": access_role,
            "notes": f"AI Copilot: Grant RLS '{access_role}' role for user '{username}' on entity '{entity_code}'.",
        },
        label=f"Pre-fill RLS for {username} ({entity_code})",
    )


def extract_access_sessions_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Proposes an instant navigation action to PostgreSQL Active Sessions modal for leak inspection."""
    q_lower = (question or "").lower().strip()
    session_triggers = (
        "/sessions",
        "/connections",
        "active session",
        "active connection",
        "kết nối active",
        "rò rỉ kết nối",
        "connection leak",
        "terminate session",
        "kill session",
        "idle connection",
        "phiên làm việc",
        "ngắt kết nối",
        "leaks",
        "active db connection",
    )
    if any(t in q_lower for t in session_triggers):
        return ProposedAction(
            type="navigate_tab",
            target_tab="sessions",
            label="Open Active Sessions (PostgreSQL Connections)",
            requires_approval=False,
        )
    return None


def extract_access_spotlight_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query inspects a specific database role and proposes a Spotlight Action on Permissions Matrix."""
    q_lower = (question or "").lower().strip()
    meta = context.get("metadata", {})
    roles_list = [r.get("name", "").lower() for r in meta.get("roles_list", [])] or [
        "bi_user",
        "dlt_user",
        "dbt_user",
        "airflow_user",
        "postgres",
        "monitoring_user",
        "platform_user",
    ]
    target_role = None

    if q_lower.startswith("/info"):
        parts = q_lower.split(maxsplit=1)
        if len(parts) > 1:
            cand = parts[1].strip()
            if cand in roles_list or re.match(r"^[a-zA-Z0-9_]+$", cand):
                target_role = cand
        if not target_role:
            target_role = "bi_user"
    else:
        for r in roles_list:
            if r and r in q_lower:
                target_role = r
                break

    if target_role:
        return ProposedAction(
            type="spotlight_role",
            target_tab="rls",
            target_role=target_role,
            label=f"Spotlight {target_role} in Access Studio",
            requires_approval=False,
        )
    return None


def generate_access_metadata_answer(
    question: str,
    context: dict[str, Any],
    lang: str = "vi",
    history: list[Any] | None = None,
) -> str | None:
    """Generates accurate, metadata-backed answers for access governance queries (roles, permissions, prefill)."""
    q_lower = (question or "").lower()
    meta = context.get("metadata", {})
    matrix = meta.get("permissions_matrix", [])
    roles_list = meta.get("roles_list", [])

    # 1. Direct Slash Commands: /list, /info, /create
    q_trimmed = (question or "").strip()
    if q_trimmed.startswith("/list"):
        posture = meta.get("posture", {})
        active_cnt = posture.get("active_roles", len(roles_list))
        custom_cnt = posture.get("custom_roles", 0)
        crit_cnt = posture.get("critical_findings", 0)
        posture_label = "Lành mạnh (Healthy)" if crit_cnt == 0 else f"{crit_cnt} cảnh báo"

        if lang == "vi" or q_trimmed.startswith("/"):
            lines = ["### **Danh Sách Tài Khoản & Vai Trò Cơ Sở Dữ Liệu (/list)**\n"]
            lines.append(
                f"📊 **Trạng thái Access Posture:** `{posture_label}` | **{active_cnt}** vai trò đang hoạt động (LOGIN) | **{custom_cnt}** tài khoản tùy chỉnh.\n"
            )
            lines.append("Dưới đây là các vai trò hiện diện trong hệ thống Data Warehouse:\n")
            for r in roles_list:
                name = r.get("name", "")
                is_super = " (Superuser)" if r.get("is_superuser") else ""
                can_login = "Login enabled" if r.get("can_login") else "Role group"
                lines.append(f"• **`{name}`**{is_super}: {can_login}")
            lines.append("\n💡 *Gợi ý: Dùng `/info <role>` (ví dụ `/info bi_user`) để xem chi tiết quyền hạn.*")
            return "\n".join(lines)
        else:
            lines = ["### **Active Database Roles & Accounts (/list)**\n"]
            lines.append(
                f"📊 **Access Posture:** `{posture_label}` | **{active_cnt}** active roles (LOGIN) | **{custom_cnt}** custom users.\n"
            )
            for r in roles_list:
                name = r.get("name", "")
                is_super = " (Superuser)" if r.get("is_superuser") else ""
                can_login = "Login" if r.get("can_login") else "Group"
                lines.append(f"• **`{name}`**{is_super} [{can_login}]")
            lines.append("\n💡 *Tip: Use `/info <role>` (e.g. `/info bi_user`) to inspect privileges.*")
            return "\n".join(lines)

    if q_trimmed.startswith("/info"):
        parts = q_trimmed.split(maxsplit=1)
        target_role = parts[1].strip().lower() if len(parts) > 1 else ""
        if not target_role:
            target_role = "bi_user"
        mat_entry = next((m for m in matrix if m.get("role_name", "").lower() == target_role), None)
        schemas_info = []
        if mat_entry and "schemas" in mat_entry:
            for schema_name, perms in mat_entry["schemas"].items():
                if perms:
                    schemas_info.append(f"`{schema_name}`: {', '.join(perms)}")

        access_str = (
            "\n  - ".join(schemas_info) if schemas_info else "Không có quyền trực tiếp (hoặc kế thừa gián tiếp)"
        )
        if lang == "vi":
            return (
                f"### **Thông Tin Quyền Hạn Vai Trò: `{target_role}` (/info)**\n\n"
                f"**Phân quyền trên các schema:**\n  - {access_str}\n\n"
                f"• **Chính sách bảo mật:** Áp dụng nguyên tắc Least-Privilege, kiểm soát chặt chẽ truy cập schema DWH."
            )
        else:
            return (
                f"### **Role Privileges Inspection: `{target_role}` (/info)**\n\n"
                f"**Schema permissions:**\n  - {access_str}\n\n"
                f"• **Security Policy:** Enforcing Least-Privilege isolation."
            )

    # 1.1 Direct Slash Commands: /grant (RLS Entity Grant)
    if q_trimmed.startswith("/grant") or any(
        t in q_lower
        for t in (
            "cấp quyền entity",
            "phân quyền rls",
            "cấp rls",
            "grant rls",
            "grant entity",
            "rls grant",
            "quyền rls cho",
        )
    ):
        action = extract_access_grant_action(question, context, history=history)
        if action and action.form_payload:
            p = action.form_payload
            u = p.get("username")
            ent = p.get("entity_code")
            r = p.get("access_role")
            if lang == "vi":
                return (
                    f"### **Đề xuất Cấp Quyền Row-Level Security (RLS) (/grant)**\n\n"
                    f"Tôi đã cấu hình phân quyền truy cập theo thực thể pháp nhân cho người dùng:\n\n"
                    f"• **Tài khoản thụ hưởng (User):** `{u}`\n"
                    f"• **Thực thể pháp nhân (Legal Entity):** `{ent}`\n"
                    f"• **Vai trò RLS (Access Role):** `{r}` (Quyền truy cập dữ liệu tầng báo cáo gắn chặt theo mã pháp nhân).\n\n"
                    f"Vui lòng nhấn nút **'✨ Điền Form Cấp Quyền RLS'** ở Thẻ hành động bên dưới để mở modal, kiểm tra và xác nhận lưu."
                )
            else:
                return (
                    f"### **Row-Level Security (RLS) Grant Proposal (/grant)**\n\n"
                    f"I have prepared the RLS entity access configuration:\n\n"
                    f"• **Target User:** `{u}`\n"
                    f"• **Legal Entity:** `{ent}`\n"
                    f"• **Access Role:** `{r}`\n\n"
                    f"Click **'✨ Pre-fill RLS Grant'** in the Action Card below to review and confirm."
                )

    # 1.2 Direct Slash Commands: /sessions or Active Sessions inquiry
    session_triggers = (
        "/sessions",
        "/connections",
        "active session",
        "active connection",
        "kết nối active",
        "rò rỉ kết nối",
        "connection leak",
        "terminate session",
        "kill session",
        "idle connection",
        "phiên làm việc",
        "ngắt kết nối",
        "leaks",
        "active db connection",
    )
    if q_trimmed.startswith(("/sessions", "/connections")) or any(t in q_lower for t in session_triggers):
        posture = meta.get("posture", {})
        live_sessions = posture.get("live_sessions", 1)
        if lang == "vi":
            return (
                f"### **Giám sát Kết nối & Quản lý Active Sessions (/sessions)**\n\n"
                f"📊 **Số phiên kết nối trực tiếp hiện tại:** `{live_sessions}` live session(s).\n\n"
                f"Hệ thống PostgreSQL cho phép theo dõi thời gian thực các truy vấn đang chạy, phát hiện các kết nối bị rò rỉ (idle connections kéo dài > 5s) và cung cấp cơ chế cưỡng chế ngắt (`pg_terminate_backend`) một cách an toàn.\n\n"
                f"Nhấn nút **'Mở Quản lý Active Sessions'** bên dưới để xem danh sách chi tiết các PID và ngắt các phiên làm việc rò rỉ nếu cần."
            )
        else:
            return (
                f"### **Active Sessions & Leak Mitigation (/sessions)**\n\n"
                f"📊 **Current Live Connections:** `{live_sessions}` live session(s).\n\n"
                f"Click **'Open Active Sessions'** below to inspect PIDs and safely terminate leaked connections."
            )

    # 2. User creation intent (Conversational or /create)
    create_triggers = [
        "/create",
        "/new",
        "tạo user",
        "tạo người dùng",
        "thêm user",
        "tạo tài khoản",
        "tạo role",
        "create user",
        "provision user",
        "add user",
        "create database user",
        "tạo database user",
        "tạo db user",
        "thêm database user",
        "thêm db user",
        "tạo cho",
        "thêm cho",
        "tạo tài khoản cho",
        "sao không tạo được",
        "tạo giúp",
    ]
    is_create_intent = any(t in q_lower for t in create_triggers)
    if not is_create_intent and history:
        for msg in reversed(history[-3:]):
            c = (msg.get("content", "") if isinstance(msg, dict) else getattr(msg, "content", "")).lower()
            if any(t in c for t in create_triggers):
                is_create_intent = True
                break

    if is_create_intent:
        action = extract_access_prefill_action(question, context, history=history)
        if action and action.form_payload:
            p = action.form_payload
            u = p.get("username")
            r = p.get("base_role", "bi_user")
            exp = p.get("valid_until") or "Không giới hạn (vĩnh viễn)"
            if lang == "vi":
                return (
                    f"### **Đề xuất Khởi tạo Database User: `{u}`**\n\n"
                    f"Tôi đã tiếp nhận yêu cầu tạo người dùng cơ sở dữ liệu cho bạn với các thông số cấu hình an toàn:\n\n"
                    f"• **Tên người dùng (Username):** `{u}`\n"
                    f"• **Vai trò kế thừa (Base Role):** `{r}` (Chỉ đọc tầng `mart` để phân tích báo cáo, tuân thủ nghiêm ngặt nguyên tắc Least-Privilege & Zero Raw Data Exposure).\n"
                    f"• **Thời hạn tài khoản (Valid Until):** `{exp}`\n\n"
                    f"Tôi đã chuẩn bị sẵn thông số cấu hình ở **Thẻ hành động bên dưới**. "
                    f"Bạn chỉ cần nhấn nút **'✨ Điền vào Biểu Mẫu'** để mở form đã điền sẵn, kiểm tra lại thông tin và tự tay nhấn Tạo."
                )
            else:
                return (
                    f"### **Database User Provisioning Proposal: `{u}`**\n\n"
                    f"I have prepared the user provisioning configuration based on your request:\n\n"
                    f"• **Username:** `{u}`\n"
                    f"• **Base Role:** `{r}` (Restricted to read-only mart access, adhering to Least-Privilege policy).\n"
                    f"• **Valid Until:** `{exp}`\n\n"
                    f"Click **'✨ Pre-fill Form'** in the Action Card below to review the populated modal and create the user."
                )

    # 3. Roles privileges / permissions / schema access inquiry
    privilege_keywords = (
        "quyền",
        "privilege",
        "permission",
        "schema",
        "truy cập",
        "làm gì",
        "xem được",
        "check",
        "kiểm tra",
    )
    if any(k in q_lower for k in privilege_keywords):
        target_roles = []
        for r in roles_list:
            r_name = r.get("name", "").lower()
            if r_name and r_name in q_lower:
                target_roles.append(r_name)

        # If no specific role mentioned in query, list default architecture core roles
        if not target_roles and ("role" in q_lower or "user" in q_lower or "các" in q_lower or "những" in q_lower):
            target_roles = ["bi_user", "dlt_user", "dbt_user", "airflow_user"]

        if target_roles:
            if lang == "vi":
                lines = ["### **Phân tích Quyền hạn Tài khoản Database (Role Governance)**\n"]
                lines.append(
                    "Dựa trên ma trận phân quyền hiện tại trong PostgreSQL DWH (kiến trúc cách ly 4 tầng `raw` → `staging` → `dwh` → `mart`):\n"
                )
                for r_name in target_roles:
                    mat_entry = next((m for m in matrix if m.get("role_name", "").lower() == r_name), None)
                    schemas_info = []
                    if mat_entry and "schemas" in mat_entry:
                        for schema_name, perms in mat_entry["schemas"].items():
                            if perms:
                                schemas_info.append(f"`{schema_name}`: {', '.join(perms)}")

                    desc = ""
                    if r_name == "bi_user":
                        desc = "Vai trò cơ sở cho BI & Báo cáo. Chỉ có quyền đọc (`USAGE`, `SELECT`) trên tầng `mart`. Tuyệt đối không có quyền trên `raw`, `staging`, `dwh` nhằm bảo vệ dữ liệu thô."
                    elif r_name == "dlt_user":
                        desc = "Tài khoản dịch vụ nạp dữ liệu Ingestion. Có quyền ghi (`USAGE`, `CREATE`) vào tầng `raw`. Không có quyền trên các tầng sau."
                    elif r_name == "dbt_user":
                        desc = "Tài khoản dịch vụ chuyển đổi dbt. Đọc tầng `raw` (`SELECT`) và quản lý xây dựng các model tại `staging`, `dwh`, `mart` (`USAGE`, `CREATE`)."
                    elif r_name == "airflow_user":
                        desc = "Tài khoản điều phối pipeline Airflow, chỉ làm việc trên schema metadata airflow."
                    elif r_name == "postgres":
                        desc = "Tài khoản quản trị cao nhất (Superuser) của PostgreSQL instance."

                    access_str = (
                        " | ".join(schemas_info)
                        if schemas_info
                        else "Không có quyền trực tiếp (hoặc kế thừa gián tiếp)"
                    )
                    lines.append(f"• **`{r_name}`**:")
                    lines.append(f"  - **Quyền hạn theo schema:** {access_str}")
                    if desc:
                        lines.append(f"  - **Ranh giới bảo mật:** {desc}")
                    lines.append("")

                lines.append(
                    "*(Thông tin được trích xuất hoàn toàn từ metadata quản trị • Tuyệt đối không đọc dữ liệu thô / Zero PII)*"
                )
                return "\n".join(lines)
            else:
                lines = ["### **Database Roles Privileges Analysis (Role Governance)**\n"]
                lines.append("Based on the PostgreSQL permissions matrix in the 4-tier layer isolation architecture:\n")
                for r_name in target_roles:
                    mat_entry = next((m for m in matrix if m.get("role_name", "").lower() == r_name), None)
                    schemas_info = []
                    if mat_entry and "schemas" in mat_entry:
                        for schema_name, perms in mat_entry["schemas"].items():
                            if perms:
                                schemas_info.append(f"`{schema_name}`: {', '.join(perms)}")
                    access_str = " | ".join(schemas_info) if schemas_info else "No direct privileges"
                    lines.append(f"• **`{r_name}`**: {access_str}")
                return "\n".join(lines)

    return None


def extract_workspace_prefill_action(
    question: str,
    context: dict[str, Any],
    history: list[Any] | None = None,
) -> ProposedAction | None:
    """Direct handler for slash command `/create` in the workspace domain."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    create_triggers = (
        "/create",
        "/new",
        "tạo mới",
        "tạo model",
        "tạo pipeline",
        "tạo dag",
        "tạo source",
        "tạo seed",
        "create model",
        "create pipeline",
        "create dag",
        "create source",
    )

    is_create = q_lower.startswith(("/create", "/new")) or any(t in q_lower for t in create_triggers)
    if not is_create and history:
        for msg in reversed(history[-4:]):
            c = (msg.get("content", "") if isinstance(msg, dict) else getattr(msg, "content", "")).lower()
            if any(t in c for t in create_triggers):
                is_create = True
                break

    if not is_create:
        return None

    # Parse arguments from command or conversational history
    kind = "pipeline"  # default
    name = ""
    layer = "staging"

    parts = q_clean.split(maxsplit=2)
    if q_lower.startswith(("/create", "/new")) and len(parts) > 1:
        first_arg = parts[1].strip().lower()
        rest = parts[2].strip() if len(parts) > 2 else ""

        if first_arg in ("pipeline", "dag"):
            kind = "pipeline"
            if rest:
                m = re.search(r"([a-zA-Z0-9_]{2,40})", rest)
                name = m.group(1) if m else rest
        elif first_arg in ("model", "sql", "dbt"):
            kind = "model"
            if rest:
                sub_tokens = rest.split()
                if sub_tokens[0].lower() in ("staging", "dwh", "mart"):
                    layer = sub_tokens[0].lower()
                    m = re.search(r"([a-zA-Z0-9_]{2,40})", " ".join(sub_tokens[1:]))
                    name = m.group(1) if m else (sub_tokens[1] if len(sub_tokens) > 1 else "")
                else:
                    m = re.search(r"([a-zA-Z0-9_]{2,40})", rest)
                    name = m.group(1) if m else rest
        elif first_arg in ("source", "dlt"):
            kind = "source"
            if rest:
                m = re.search(r"([a-zA-Z0-9_]{2,40})", rest)
                name = m.group(1) if m else rest
        elif first_arg in ("seed", "csv"):
            kind = "seed"
            if rest:
                m = re.search(r"([a-zA-Z0-9_]{2,40})", rest)
                name = m.group(1) if m else rest
        else:
            if first_arg in ("staging", "dwh", "mart"):
                kind = "model"
                layer = first_arg
                if rest:
                    m = re.search(r"([a-zA-Z0-9_]{2,40})", rest)
                    name = m.group(1) if m else rest
            else:
                name = parts[1].strip()
                if name.startswith("stg_") or name.endswith(".sql"):
                    kind = "model"
                    layer = "staging"
                elif name.startswith(("dim_", "fct_")):
                    kind = "model"
                    layer = "dwh"
                elif name.startswith("mart_"):
                    kind = "model"
                    layer = "mart"
                elif name.startswith("dag_") or "pipeline" in name:
                    kind = "pipeline"
                elif name.endswith(".csv"):
                    kind = "seed"
                elif name.endswith(".yaml"):
                    kind = "source"

    if not name:
        combined_text = q_clean
        if history:
            prev_texts = [
                (msg.get("content", "") if isinstance(msg, dict) else getattr(msg, "content", ""))
                for msg in reversed(history[-4:])
            ]
            combined_text = f"{' '.join(prev_texts)} {q_clean}"

        name_match = re.search(
            r"(?:pipeline|dag|model|source|seed|bảng|tài nguyên|resource)\s+([a-zA-Z0-9_]{2,40})",
            combined_text,
            re.IGNORECASE,
        )
        if name_match:
            name = name_match.group(1).strip()
            comb_lower = combined_text.lower()
            if "model" in comb_lower or "dbt" in comb_lower or "sql" in comb_lower:
                kind = "model"
            elif "source" in comb_lower or "dlt" in comb_lower:
                kind = "source"
            elif "seed" in comb_lower or "csv" in comb_lower:
                kind = "seed"
            elif "dag" in comb_lower or "pipeline" in comb_lower:
                kind = "pipeline"

    raw_name = re.sub(r"[^a-zA-Z0-9_]", "", name) if name else ""
    if not raw_name:
        raw_name = "sample_dag" if kind == "pipeline" else ("stg_sample" if kind == "model" else "sample_source")

    if kind == "model":
        if raw_name.startswith(("dim_", "fct_")):
            layer = "dwh"
        elif raw_name.startswith("mart_"):
            layer = "mart"
        else:
            layer = "staging"
            if not raw_name.startswith("stg_"):
                raw_name = f"stg_{raw_name}"

    if kind == "pipeline":
        path = f"pipelines/{raw_name}.yaml"
        content = (
            'version: "1"\n'
            "kind: dag\n"
            "metadata:\n"
            f"  name: {raw_name}\n"
            "spec:\n"
            '  schedule: "0 2 * * *"\n'
            "  catchup: false\n"
            "  dlt_sources: []\n"
            "  dbt_models: []\n"
        )
    elif kind == "model":
        path = f"transformation/{layer}/{raw_name}.yaml"
        content = (
            "kind: dbt_model\n"
            "version: 1\n\n"
            "metadata:\n"
            f"  name: {raw_name}\n\n"
            "spec:\n"
            f"  layer: {layer}\n"
            "  materialized: table\n"
            "  sql: |\n"
            "    select\n"
            "      id,\n"
            "      created_at,\n"
            "      status\n"
            "    from {{ source('raw', 'source_table') }}\n"
        )
    elif kind == "source":
        path = f"ingestion/{raw_name}.yaml"
        content = (
            "kind: dlt_source\n"
            "version: 1\n\n"
            "metadata:\n"
            f"  name: {raw_name}\n\n"
            "spec:\n"
            "  source_type: csv\n"
            f"  table: {raw_name}\n"
            "  write_disposition: replace\n"
            "  primary_key: id\n"
        )
    else:
        path = f"data/{raw_name}.csv"
        content = "id,code,name,description\n1,SAMPLE_01,Sample Name,Sample description\n"

    return ProposedAction(
        type="prefill_resource",
        form_id="create_resource_dialog",
        path=path,
        label=f"Open & Create {path}",
        form_payload={
            "kind": kind,
            "name": raw_name,
            "layer": layer,
            "path": path,
            "content": content,
            "rationale": f"Scaffold resource '{raw_name}' ({kind}) in workspace bundle as requested.",
        },
    )


def extract_workspace_spotlight_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query inspects a specific bundle file/model and proposes a Spotlight Action to open Monaco Editor."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()

    meta = context.get("metadata", {})
    bundle_files: list[str] = meta.get("bundle_files", [])
    if not bundle_files:
        from app import store

        b_dir = store.current_link() / "bundle"
        if b_dir.exists():
            bundle_files = [
                str(p.relative_to(b_dir))
                for p in sorted(b_dir.rglob("*"))
                if p.is_file() and not p.name.startswith(".")
            ]

    if not bundle_files:
        return None

    target_candidate = None
    if q_lower.startswith("/info"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            target_candidate = parts[1].strip()
    else:
        for bf in bundle_files:
            b_name = Path(bf).name
            b_stem = Path(bf).stem
            if b_name.lower() in q_lower or (len(b_stem) > 3 and b_stem.lower() in q_lower):
                target_candidate = b_name
                break

    if not target_candidate:
        return None

    cand_clean = target_candidate.strip().lower()
    matched_file = None
    for bf in bundle_files:
        if bf.lower() == cand_clean or Path(bf).name.lower() == cand_clean:
            matched_file = bf
            break
    if not matched_file:
        for bf in bundle_files:
            if Path(bf).stem.lower() == cand_clean:
                matched_file = bf
                break
    if not matched_file:
        for bf in bundle_files:
            if cand_clean in bf.lower():
                matched_file = bf
                break

    if matched_file:
        return ProposedAction(
            type="spotlight_file",
            path=matched_file,
            label=f"Open & Spotlight {matched_file}",
            requires_approval=False,
        )
    return None


def extract_dlt_spotlight_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query inspects a specific database source and proposes a Spotlight Action in DLT Studio."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    meta = context.get("metadata", {})
    sources: list[dict[str, Any]] = meta.get("sources", [])
    if not sources:
        return None

    # Only inspect database sources (exclude filesystem/file landing sources)
    db_sources = [s for s in sources if s.get("source_type") not in ("filesystem", "file")]
    if not db_sources:
        return None

    target_source = None
    if q_lower.startswith("/info"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            target_source = parts[1].strip()
    else:
        for s in db_sources:
            s_name = s.get("name", "")
            if s_name and s_name.lower() in q_lower:
                target_source = s_name
                break

    # Do not blind-fallback to sources[0] if user query doesn't specify a database source
    if not target_source:
        return None

    matched = next((s for s in db_sources if s.get("name", "").lower() == target_source.lower()), None)
    if not matched:
        return None
    src_name = matched.get("name", target_source)

    return ProposedAction(
        type="spotlight_source",
        source_name=src_name,
        target_tab="overview",
        label=f"Spotlight source '{src_name}' in DLT Studio",
        requires_approval=False,
    )


def extract_dlt_test_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests a smoke test for a source and proposes a Test Run action."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    test_triggers = ("/test", "smoke test", "raw_smoke", "test run", "100 dong", "chay thu nghiem", "kiem thu nguon")
    if not any(t in q_lower for t in test_triggers):
        return None

    meta = context.get("metadata", {})
    sources: list[dict[str, Any]] = meta.get("sources", [])
    target_source = None

    if q_lower.startswith("/test"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            target_source = parts[1].strip()

    if not target_source:
        for s in sources:
            s_name = s.get("name", "")
            if s_name and s_name.lower() in q_lower:
                target_source = s_name
                break

    if not target_source and sources:
        target_source = sources[0].get("name", "pos_mysql")
    if not target_source:
        target_source = "pos_mysql"

    return ProposedAction(
        type="trigger_source_test",
        source_name=target_source,
        form_payload={
            "sourceName": target_source,
            "is_test": True,
            "target_schema": "raw_smoke",
            "limit": 100,
        },
        label=f"Review Test Run for {target_source} (100 Rows into raw_smoke)",
        requires_approval=True,
    )


def extract_dlt_prefill_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests provisioning a new source and proposes a pre-fill action."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    create_triggers = (
        "/create",
        "tao source",
        "tạo source",
        "them source",
        "thêm source",
        "new source",
        "provision source",
    )
    if not any(t in q_lower for t in create_triggers):
        return None

    src_name = "new_database_source"
    src_type = "postgres"
    if "mysql" in q_lower:
        src_type = "mysql"
    elif "mssql" in q_lower or "sql server" in q_lower:
        src_type = "mssql"

    m = re.search(r"(?:source|nguon|nguồn)\s+([a-zA-Z0-9_]{2,30})", q_clean, re.IGNORECASE)
    if m and m.group(1).lower() not in ("moi", "mới", "postgres", "mysql", "database"):
        src_name = m.group(1)

    return ProposedAction(
        type="prefill_form",
        form_id="create_dlt_source",
        form_payload={
            "sourceName": src_name,
            "sourceType": src_type,
            "writeDisposition": "append",
        },
        label=f"Pre-fill {src_type.upper()} source '{src_name}'",
        requires_approval=True,
    )


def extract_dlt_file_spotlight_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query targets a landing file and proposes Spotlight Landing File in Files Studio."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    meta = context.get("metadata", {})
    landing_files: list[dict[str, Any]] = meta.get("landing_files", [])
    if not landing_files and not any(ext in q_lower for ext in (".csv", ".parquet", ".jsonl")):
        return None

    target_file = None
    if q_lower.startswith(("/info", "/profile", "/files")):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            target_file = parts[1].strip()

    if not target_file:
        for f in landing_files:
            fname = f.get("filename", "")
            if fname and fname.lower() in q_lower:
                target_file = fname
                break

    if not target_file:
        m = re.search(r"([a-zA-Z0-9_\-\.]+\.(?:csv|parquet|jsonl|xlsx))", q_clean, re.IGNORECASE)
        if m:
            target_file = m.group(1)

    if not target_file:
        return None

    matched = next((f for f in landing_files if f.get("filename", "").lower() == target_file.lower()), None)
    fname = matched.get("filename") if matched else target_file

    return ProposedAction(
        type="spotlight_landing_file",
        file_name=fname,
        target_tab="files",
        label=f"Spotlight landing file '{fname}' in Files Studio",
        requires_approval=False,
    )


def extract_dlt_file_inspect_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests inspecting/profiling a landing file and proposes Inspect Profile action."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    inspect_triggers = (
        "/profile",
        "profile file",
        "inspect",
        "delimiter",
        "sample rows",
        "soi cot",
        "xem truoc",
        "preview file",
    )
    if not any(t in q_lower for t in inspect_triggers):
        return None

    meta = context.get("metadata", {})
    landing_files: list[dict[str, Any]] = meta.get("landing_files", [])

    target_file = None
    if q_lower.startswith("/profile"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            target_file = parts[1].strip()

    if not target_file:
        for f in landing_files:
            fname = f.get("filename", "")
            if fname and fname.lower() in q_lower:
                target_file = fname
                break

    if not target_file and landing_files:
        target_file = landing_files[0].get("filename")

    if not target_file:
        return None

    return ProposedAction(
        type="inspect_file_profile",
        file_name=target_file,
        target_tab="preview",
        label=f"Inspect Profile & Sample Rows for '{target_file}'",
        requires_approval=False,
    )


def extract_dbt_spotlight_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query inspects a specific dbt model and proposes a Spotlight Action in dbt Studio."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    meta = context.get("metadata", {})
    models: list[dict[str, Any]] = meta.get("models", [])
    if not models:
        return None

    target_model = None
    if q_lower.startswith("/info") or q_lower.startswith("/preview"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            target_model = parts[1].strip()
    else:
        for m in models:
            m_name = m.get("name", "")
            if m_name and m_name.lower() in q_lower:
                target_model = m_name
                break

    if not target_model and models:
        target_model = models[0].get("name", "stg_orders")

    matched = next((m for m in models if m.get("name", "").lower() == (target_model or "").lower()), None)
    model_name = matched.get("name") if matched else target_model

    target_tab = "sql"
    if "yaml" in q_lower or "cấu hình" in q_lower or "config" in q_lower:
        target_tab = "yaml"
    elif "test" in q_lower or "kiểm thử" in q_lower:
        target_tab = "tests"

    return ProposedAction(
        type="spotlight_model",
        model_name=model_name,
        target_tab=target_tab,
        label=f"Spotlight model '{model_name}' in dbt Studio",
        requires_approval=False,
    )


def extract_dbt_preview_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests safe preview for a dbt model and proposes Safe Model Preview action."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    preview_triggers = (
        "/preview",
        "preview",
        "xem trước",
        "xem mau",
        "dbt show",
        "5 dong",
        "5 dòng",
        "5 rows",
        "sample data",
    )
    if not any(t in q_lower for t in preview_triggers):
        return None

    meta = context.get("metadata", {})
    models: list[dict[str, Any]] = meta.get("models", [])
    target_model = None

    if q_lower.startswith("/preview"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            target_model = parts[1].strip()

    if not target_model:
        for m in models:
            m_name = m.get("name", "")
            if m_name and m_name.lower() in q_lower:
                target_model = m_name
                break

    if not target_model and models:
        target_model = models[0].get("name", "stg_orders")
    if not target_model:
        target_model = "stg_orders"

    matched = next((m for m in models if m.get("name", "").lower() == (target_model or "").lower()), None)
    model_name = matched.get("name") if matched else target_model

    return ProposedAction(
        type="preview_model",
        model_name=model_name,
        target_tab="preview",
        form_payload={
            "modelName": model_name,
            "limit": 5,
        },
        label=f"Safe Model Preview (5 rows) for '{model_name}'",
        requires_approval=False,
    )


def extract_dbt_prefill_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests scaffolding a new dbt model and proposes prefill action."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    create_triggers = ("/create", "tao model", "tạo model", "them model", "thêm model", "new model", "scaffold model")
    if not any(t in q_lower for t in create_triggers):
        return None

    model_name = "new_model"
    layer = "staging"

    if q_lower.startswith("/create"):
        parts = q_clean.split(maxsplit=2)
        if len(parts) > 1:
            model_name = parts[1].strip()
        if len(parts) > 2:
            candidate_layer = parts[2].strip().lower()
            if candidate_layer in ("staging", "dwh", "mart"):
                layer = candidate_layer
    else:
        if "mart" in q_lower:
            layer = "mart"
        elif "dwh" in q_lower or "kimball" in q_lower or "dimension" in q_lower or "fact" in q_lower:
            layer = "dwh"
        elif "staging" in q_lower or "stg" in q_lower:
            layer = "staging"

    mat = "view" if layer in ("staging", "mart") else "table"

    return ProposedAction(
        type="prefill_dbt_model",
        model_name=model_name,
        form_payload={
            "name": model_name,
            "layer": layer,
            "materialized": mat,
        },
        label=f"Scaffold new dbt model '{model_name}' in layer '{layer}'",
        requires_approval=True,
    )


def extract_pipeline_spotlight_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query inspects a specific pipeline DAG and proposes a Spotlight Action in Pipelines Studio."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    meta = context.get("metadata", {})
    dags: list[dict[str, Any]] = meta.get("dags", [])
    if not dags:
        return None

    target_dag = None
    if q_lower.startswith("/info"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            target_dag = parts[1].strip()
    else:
        for d in dags:
            d_name = d.get("name", "")
            if d_name and d_name.lower() in q_lower:
                target_dag = d_name
                break

    if not target_dag and dags:
        target_dag = dags[0].get("name", "pos_sync")

    matched = next((d for d in dags if d.get("name", "").lower() == (target_dag or "").lower()), None)
    dag_name = matched.get("name") if matched else target_dag

    target_tab = "composition"
    if "schedule" in q_lower or "lịch" in q_lower or "cron" in q_lower:
        target_tab = "schedule"
    elif "yaml" in q_lower or "cấu hình" in q_lower or "config" in q_lower:
        target_tab = "yaml"
    elif "run" in q_lower or "log" in q_lower or "lịch sử" in q_lower:
        target_tab = "runs"

    return ProposedAction(
        type="spotlight_pipeline_dag",
        dag_id=dag_name,
        target_tab=target_tab,
        label=f"Inspect pipeline DAG '{dag_name}' in Pipelines Studio",
        requires_approval=False,
    )


def extract_pipeline_diagnose_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests diagnosing a failed pipeline task and proposes View Logs action."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    diag_triggers = (
        "/diagnose",
        "chẩn đoán",
        "chan doan",
        "task fail",
        "failed task",
        "lỗi task",
        "loi task",
        "log lỗi",
        "log loi",
    )
    if not any(t in q_lower for t in diag_triggers):
        return None

    meta = context.get("metadata", {})
    dags: list[dict[str, Any]] = meta.get("dags", [])
    target_dag = None

    if q_lower.startswith("/diagnose"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            target_dag = parts[1].strip()

    if not target_dag:
        for d in dags:
            d_name = d.get("name", "")
            if d_name and d_name.lower() in q_lower:
                target_dag = d_name
                break

    if not target_dag and dags:
        target_dag = dags[0].get("name", "pos_sync")
    if not target_dag:
        target_dag = "pos_sync"

    matched = next((d for d in dags if d.get("name", "").lower() == (target_dag or "").lower()), None)
    dag_name = matched.get("name") if matched else target_dag

    return ProposedAction(
        type="diagnose_pipeline_run",
        dag_id=dag_name,
        target_tab="runs",
        label=f"View task failure diagnostics and logs for '{dag_name}'",
        requires_approval=False,
    )


def extract_pipeline_trigger_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests triggering a pipeline DAG run (MUTATE risk)."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    trigger_words = (
        "/trigger",
        "kích hoạt dag",
        "kich hoat dag",
        "chạy pipeline",
        "chay pipeline",
        "trigger dag",
        "run dag",
        "run pipeline",
    )
    if not any(t in q_lower for t in trigger_words):
        return None

    meta = context.get("metadata", {})
    dags: list[dict[str, Any]] = meta.get("dags", [])
    target_dag = None

    if q_lower.startswith("/trigger"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            target_dag = parts[1].strip()

    if not target_dag:
        for d in dags:
            d_name = d.get("name", "")
            if d_name and d_name.lower() in q_lower:
                target_dag = d_name
                break

    if not target_dag and dags:
        target_dag = dags[0].get("name", "pos_sync")
    if not target_dag:
        target_dag = "pos_sync"

    matched = next((d for d in dags if d.get("name", "").lower() == (target_dag or "").lower()), None)
    dag_name = matched.get("name") if matched else target_dag

    return ProposedAction(
        type="trigger_dag_run",
        dag_id=dag_name,
        form_payload={"dag_id": dag_name},
        label=f"Review Run Execution for pipeline '{dag_name}' (Airflow 3)",
        requires_approval=True,
    )


def extract_pipeline_prefill_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests scaffolding a new pipeline DAG and proposes prefill action."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    create_triggers = (
        "/create",
        "tạo pipeline",
        "tao pipeline",
        "thêm pipeline",
        "them pipeline",
        "new pipeline",
        "scaffold pipeline",
    )
    if not any(t in q_lower for t in create_triggers):
        return None

    dag_name = "new_pipeline"
    schedule = "0 2 * * *"

    if q_lower.startswith("/create"):
        parts = q_clean.split(maxsplit=2)
        if len(parts) > 1:
            dag_name = parts[1].strip()
        if len(parts) > 2:
            schedule = parts[2].strip()

    return ProposedAction(
        type="prefill_pipeline_form",
        dag_id=dag_name,
        form_payload={
            "name": dag_name,
            "schedule": schedule,
            "catchup": False,
        },
        label=f"Scaffold new pipeline DAG '{dag_name}' with schedule '{schedule}'",
        requires_approval=True,
    )


def extract_pg_spotlight_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query inspects a specific table/view and proposes a Spotlight Action in Postgres Explorer."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    meta = context.get("metadata", {})
    tables: list[dict[str, Any]] = meta.get("tables", [])

    target_schema = "raw"
    target_table = None

    if q_lower.startswith("/info"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            raw_target = parts[1].strip()
            if "." in raw_target:
                target_schema, target_table = raw_target.split(".", maxsplit=1)
            else:
                target_table = raw_target
    else:
        for t in tables:
            s_name = t.get("schema", "")
            t_name = t.get("name", "")
            full_t = f"{s_name}.{t_name}".lower()
            if full_t in q_lower or (t_name and t_name.lower() in q_lower):
                target_schema = s_name
                target_table = t_name
                break

    if not target_table and tables:
        target_schema = tables[0].get("schema", "raw")
        target_table = tables[0].get("name", "customers")
    if not target_table:
        target_table = "customers"

    target_tab = "overview"
    if "ddl" in q_lower or "create table" in q_lower or "cấu trúc ddl" in q_lower:
        target_tab = "ddl"
    elif "schema" in q_lower or "cột" in q_lower or "column" in q_lower:
        target_tab = "schema"
    elif "preview" in q_lower or "dữ liệu" in q_lower or "data" in q_lower:
        target_tab = "preview"

    relation_full = f"{target_schema}.{target_table}"
    return ProposedAction(
        type="spotlight_pg_relation",
        relation_name=relation_full,
        schema_name=target_schema,
        table_name=target_table,
        target_tab=target_tab,
        label=f"Inspect relation '{relation_full}' in Postgres Explorer",
        requires_approval=False,
    )


def extract_pg_bloat_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query inspects table bloat / dead tuples."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    bloat_triggers = ("/bloat", "dead tuple", "dead_tuple", "bloat", "độ phình", "do phinh", "table bloat")
    if not any(t in q_lower for t in bloat_triggers):
        return None

    meta = context.get("metadata", {})
    tables: list[dict[str, Any]] = meta.get("tables", [])
    target_schema = "raw"
    target_table = "customers"

    for t in tables:
        if t.get("name", "").lower() in q_lower:
            target_schema = t.get("schema", target_schema)
            target_table = t.get("name", target_table)
            break

    relation_full = f"{target_schema}.{target_table}"
    return ProposedAction(
        type="inspect_pg_bloat",
        relation_name=relation_full,
        schema_name=target_schema,
        table_name=target_table,
        target_tab="overview",
        label=f"Inspect dead tuples and bloat statistics for '{relation_full}'",
        requires_approval=False,
    )


def extract_pg_vacuum_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests VACUUM recommendation or execution."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    vacuum_triggers = ("/vacuum", "vacuum", "dọn dẹp bảng", "don dep bang", "tối ưu bảng", "toi uu bang")
    if not any(t in q_lower for t in vacuum_triggers):
        return None

    meta = context.get("metadata", {})
    tables: list[dict[str, Any]] = meta.get("tables", [])
    target_schema = "raw"
    target_table = "customers"

    if q_lower.startswith("/vacuum"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1:
            raw_target = parts[1].strip()
            if "." in raw_target:
                target_schema, target_table = raw_target.split(".", maxsplit=1)
            else:
                target_table = raw_target

    if not target_table:
        for t in tables:
            if t.get("name", "").lower() in q_lower:
                target_schema = t.get("schema", target_schema)
                target_table = t.get("name", target_table)
                break

    relation_full = f"{target_schema}.{target_table}"
    return ProposedAction(
        type="recommend_pg_vacuum",
        relation_name=relation_full,
        schema_name=target_schema,
        table_name=target_table,
        form_payload={
            "schema": target_schema,
            "table": target_table,
            "analyze": True,
            "command": f"VACUUM (ANALYZE) {relation_full};",
        },
        label=f"Review safe VACUUM (ANALYZE) plan for '{relation_full}'",
        requires_approval=True,
    )


def extract_pg_prefill_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests scaffolding a new database table."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    create_triggers = ("/create", "tạo bảng", "tao bang", "thêm bảng", "them bang", "new table", "create table")
    if not any(t in q_lower for t in create_triggers):
        return None

    target_schema = "raw"
    target_table = "new_table"

    if q_lower.startswith("/create"):
        parts = q_clean.split(maxsplit=2)
        if len(parts) > 1:
            target_schema = parts[1].strip()
        if len(parts) > 2:
            target_table = parts[2].strip()

    return ProposedAction(
        type="prefill_pg_table_form",
        relation_name=f"{target_schema}.{target_table}",
        schema_name=target_schema,
        table_name=target_table,
        form_payload={
            "schema": target_schema,
            "name": target_table,
        },
        label=f"Pre-fill table creation form in schema '{target_schema}'",
        requires_approval=True,
    )


def extract_vector_search_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests executing semantic vector similarity search."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    search_triggers = (
        "/search",
        "tim kiem",
        "tìm kiếm",
        "semantic search",
        "similarity search",
        "test search",
        "search similarity",
        "truy van tuong dong",
    )
    if not any(t in q_lower for t in search_triggers):
        return None

    meta = context.get("metadata", {})
    relations: list[dict[str, Any]] = meta.get("vector_relations", [])

    default_target = "ai.schema_metadata_embeddings"
    if relations:
        default_target = f"{relations[0].get('relation_schema')}.{relations[0].get('relation_name')}"

    target = default_target
    query_text = "sample semantic query"

    if q_lower.startswith("/search"):
        parts = q_clean.split(maxsplit=2)
        if len(parts) > 1 and parts[1].strip():
            target = parts[1].strip()
        if len(parts) > 2 and parts[2].strip():
            query_text = parts[2].strip()
    else:
        match = re.search(r"['\"]([^'\"]+)['\"]", q_clean)
        if match:
            query_text = match.group(1).strip()
        else:
            for t in search_triggers:
                if t in q_lower and not t.startswith("/"):
                    idx = q_lower.find(t)
                    candidate = q_clean[idx + len(t) :].strip(" :,-'\"")
                    if len(candidate) > 2:
                        query_text = candidate
                        break

    return ProposedAction(
        type="execute_vector_search",
        vector_target=target,
        search_query=query_text,
        metric="cosine",
        target_tab="search",
        form_payload={
            "target": target,
            "query": query_text,
            "metric": "cosine",
            "top_k": 5,
        },
        label=f"Run semantic query '{query_text}' on '{target}'",
        requires_approval=False,
    )


def extract_vector_hnsw_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests auditing HNSW index acceleration."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    hnsw_triggers = (
        "/hnsw",
        "hnsw",
        "chi muc vector",
        "vector index",
        "index acceleration",
        "kiem tra index",
        "tang toc vector",
    )
    if not any(t in q_lower for t in hnsw_triggers):
        return None

    meta = context.get("metadata", {})
    relations: list[dict[str, Any]] = meta.get("vector_relations", [])
    default_target = "ai.schema_metadata_embeddings"
    if relations:
        default_target = f"{relations[0].get('relation_schema')}.{relations[0].get('relation_name')}"

    target = default_target
    if q_lower.startswith("/hnsw"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1 and parts[1].strip():
            target = parts[1].strip()

    return ProposedAction(
        type="audit_vector_hnsw",
        vector_target=target,
        target_tab="schema",
        form_payload={
            "target": target,
        },
        label=f"Audit HNSW index acceleration for '{target}'",
        requires_approval=False,
    )


def extract_vector_prefill_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests creating or enabling a vector search profile."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    create_triggers = ("/create", "enable vector", "kich hoat vector", "tao vector", "new profile", "tao profile")
    if not any(t in q_lower for t in create_triggers):
        return None

    target_table = "dwh.products"
    if q_lower.startswith("/create"):
        parts = q_clean.split(maxsplit=2)
        if len(parts) > 2 and parts[2].strip():
            target_table = parts[2].strip()
        elif len(parts) > 1 and parts[1].strip() and parts[1].strip() != "profile":
            target_table = parts[1].strip()

    return ProposedAction(
        type="prefill_vector_profile",
        relation_name=target_table,
        target_tab="overview",
        form_payload={
            "targetTable": target_table,
            "dimensions": 1536,
            "model": "text-embedding-3-small",
        },
        label=f"Open vector profile wizard for '{target_table}'",
        requires_approval=True,
    )


def extract_vector_spotlight_action(
    question: str,
    context: dict[str, Any],
) -> ProposedAction | None:
    """Detects if query requests focusing/selecting a vector relation or profile."""
    q_clean = (question or "").strip()
    q_lower = q_clean.lower()
    meta = context.get("metadata", {})
    relations: list[dict[str, Any]] = meta.get("vector_relations", [])
    profiles: list[str] = meta.get("vector_profiles", [])

    matched_target = None
    if q_lower.startswith("/info"):
        parts = q_clean.split(maxsplit=1)
        if len(parts) > 1 and parts[1].strip():
            matched_target = parts[1].strip()

    if not matched_target:
        for r in relations:
            r_name = r.get("relation_name", "").lower()
            s_name = r.get("relation_schema", "").lower()
            if r_name and (r_name in q_lower or f"{s_name}.{r_name}" in q_lower):
                matched_target = f"{s_name}.{r_name}"
                break

    if not matched_target:
        for p in profiles:
            if p.lower() in q_lower:
                matched_target = p
                break

    if (
        not matched_target
        and relations
        and (q_lower.startswith("/info") or "profile" in q_lower or "vector" in q_lower)
    ):
        matched_target = f"{relations[0].get('relation_schema')}.{relations[0].get('relation_name')}"

    if not matched_target:
        return None

    target_tab = "search"
    if any(k in q_lower for k in ("schema", "cau truc", "index", "chi muc")):
        target_tab = "schema"
    elif any(k in q_lower for k in ("overview", "tong quan", "coverage")):
        target_tab = "overview"
    elif any(k in q_lower for k in ("history", "lich su", "sync")):
        target_tab = "history"
    elif any(k in q_lower for k in ("yaml", "spec")):
        target_tab = "yaml"

    return ProposedAction(
        type="spotlight_vector_target",
        vector_target=matched_target,
        target_tab=target_tab,
        form_payload={
            "target": matched_target,
            "targetTab": target_tab,
        },
        label=f"Focus vector profile '{matched_target}' on {target_tab.upper()} tab",
        requires_approval=False,
    )


def generate_workspace_metadata_answer(
    question: str,
    context: dict[str, Any],
    lang: str = "vi",
    history: list[Any] | None = None,
) -> str | None:
    """Generates accurate, metadata-backed answers for workspace queries (/list, /info, /plan, /create)."""
    q_trimmed = (question or "").strip()
    q_lower = q_trimmed.lower()
    meta = context.get("metadata", {})
    sources = meta.get("sources", [])
    models = meta.get("models", [])
    dags = meta.get("dags", [])
    bundle_files = meta.get("bundle_files", [])
    active_apply = meta.get("active_apply_id") or "chưa kích hoạt"

    # 1. Slash command /list
    if q_trimmed.startswith("/list"):
        if lang == "vi" or q_trimmed.startswith("/"):
            lines = ["### **Danh Sách Tài Nguyên Declarative Workspace Bundle (/list)**\n"]
            lines.append(
                f"📦 **Active Apply ID:** `{active_apply}` | Tổng cộng **{len(bundle_files)}** files cấu hình.\n"
            )
            lines.append(
                f"• **Ingestion Sources ({len(sources)}):** "
                + (", ".join([f"`{s.get('name')}`" for s in sources]) if sources else "*Không có*")
            )

            staging_models = [m.get("name") for m in models if m.get("layer") == "staging"]
            dwh_models = [m.get("name") for m in models if m.get("layer") == "dwh"]
            mart_models = [m.get("name") for m in models if m.get("layer") == "mart"]
            lines.append(f"• **Transformation Models ({len(models)}):**")
            lines.append(
                "  - *Staging:* " + (", ".join([f"`{m}`" for m in staging_models]) if staging_models else "*None*")
            )
            lines.append("  - *DWH:* " + (", ".join([f"`{m}`" for m in dwh_models]) if dwh_models else "*None*"))
            lines.append("  - *Mart:* " + (", ".join([f"`{m}`" for m in mart_models]) if mart_models else "*None*"))

            lines.append(
                f"• **Batch Pipelines / DAGs ({len(dags)}):** "
                + (", ".join([f"`{d.get('name')}`" for d in dags]) if dags else "*Không có*")
            )
            lines.append(
                "\n💡 *Gợi ý: Dùng `/info <tên>` (ví dụ `/info stg_orders`) để soi file hoặc `/create pipeline <tên>` để tạo mới.*"
            )
            return "\n".join(lines)
        else:
            lines = ["### **Workspace Bundle Resource Manifest (/list)**\n"]
            lines.append(f"📦 **Active Apply ID:** `{active_apply}` | Total **{len(bundle_files)}** files.\n")
            lines.append(
                f"• **Sources ({len(sources)}):** "
                + (", ".join([f"`{s.get('name')}`" for s in sources]) if sources else "*None*")
            )
            lines.append(
                f"• **Models ({len(models)}):** "
                + (", ".join([f"`{m.get('name')}`" for m in models]) if models else "*None*")
            )
            lines.append(
                f"• **Pipelines ({len(dags)}):** "
                + (", ".join([f"`{d.get('name')}`" for d in dags]) if dags else "*None*")
            )
            lines.append("\n💡 *Tip: Use `/info <resource>` to spotlight file or `/create` to scaffold a resource.*")
            return "\n".join(lines)

    # 2. Slash command /plan
    if q_trimmed.startswith("/plan") or "zipper diff" in q_lower or "giải thích plan" in q_lower:
        if lang == "vi":
            return (
                "### **Cơ Chế Plan & Apply Trong Data Platform Workspace (/plan)**\n\n"
                "Trong Data Platform, mọi thay đổi cấu trúc dữ liệu đều đi qua chu trình **Declarative Plan/Apply Engine** an toàn:\n\n"
                f"1. **Phiên bản hiện tại:** Đang vận hành snapshot `{active_apply}`.\n"
                "2. **Tạo Plan (`POST /api/plan` hoặc `save-plan`):** Hệ thống phân tích cú pháp bundle, kiểm tra validation các models/sources/DAGs và đối chiếu với snapshot hiện tại.\n"
                "3. **Zipper Diff:** Tự động sinh diff so sánh từng tài nguyên (Insert, Update, Delete, Unchanged, Orphan).\n"
                "4. **Apply Snapshot (`POST /api/apply`):** Cập nhật nguyên tử (atomic switch) mà không gây gián đoạn hay lock runtime.\n\n"
                "💡 *Bạn có thể chỉnh sửa file trực tiếp trên Monaco Editor và nhấn Save Plan để tạo diff xem trước.*"
            )
        else:
            return (
                "### **Plan & Apply Engine in Data Platform Workspace (/plan)**\n\n"
                f"Current active snapshot: `{active_apply}`.\n\n"
                "Every file edit in Monaco Editor or bundle zip upload is validated and diffed against the active bundle version before atomic activation."
            )

    # 3. Slash command /info
    if q_trimmed.startswith("/info"):
        parts = q_trimmed.split(maxsplit=1)
        target = parts[1].strip() if len(parts) > 1 else ""
        if not target:
            target = models[0].get("name") if models else (sources[0].get("name") if sources else "stg_orders")

        target_lower = target.lower()
        matched_model = next((m for m in models if m.get("name", "").lower() == target_lower), None)
        matched_source = next((s for s in sources if s.get("name", "").lower() == target_lower), None)
        matched_dag = next((d for d in dags if d.get("name", "").lower() == target_lower), None)

        if matched_model:
            layer = matched_model.get("layer", "staging")
            mat = matched_model.get("materialized", "table")
            uk = matched_model.get("unique_key") or "None"
            model_path = matched_model.get("path") or f"transformation/{layer}/{matched_model.get('name')}.yaml"
            return (
                f"### **Transformation Model Information: `{matched_model.get('name')}` (/info)**\n\n"
                f"• **Resource Kind:** dbt Model (Declarative YAML)\n"
                f"• **Architecture Layer:** `{layer}`\n"
                f"• **Materialization:** `{mat}`\n"
                f"• **Unique Key:** `{uk}`\n"
                f"• **File Path:** `{model_path}`\n\n"
                f"Click **'📂 Open & Spotlight File'** in the Action Card below to inspect the file in Monaco Editor."
            )
        elif matched_source:
            stype = matched_source.get("source_type", "csv")
            tbl = matched_source.get("table", matched_source.get("name"))
            pk = matched_source.get("primary_key") or "None"
            disp = matched_source.get("write_disposition", "replace")
            source_path = matched_source.get("path") or f"ingestion/{matched_source.get('name')}.yaml"
            return (
                f"### **Ingestion Source Information: `{matched_source.get('name')}` (/info)**\n\n"
                f"• **Resource Kind:** dlt Source (Declarative YAML)\n"
                f"• **Source Type:** `{stype}` | **Target Table (raw):** `{tbl}`\n"
                f"• **Primary Key:** `{pk}` | **Write Disposition:** `{disp}`\n"
                f"• **File Path:** `{source_path}`\n\n"
                f"Click **'📂 Open & Spotlight File'** in the Action Card below to view content."
            )
        elif matched_dag:
            sched = matched_dag.get("schedule", "Manual / Ad-hoc")
            srcs = ", ".join(matched_dag.get("dlt_sources", [])) or "None"
            mdls = ", ".join(matched_dag.get("dbt_models", [])) or "None"
            return (
                f"### **Pipeline DAG Metadata: `{matched_dag.get('name')}` (/info)**\n\n"
                f"• **Resource Kind:** Pipeline DAG (YAML)\n"
                f"• **Schedule:** `{sched}`\n"
                f"• **dlt Sources:** `{srcs}`\n"
                f"• **dbt Models:** `{mdls}`\n"
                f"• **File Path:** `pipelines/{matched_dag.get('name')}.yaml`"
            )
        else:
            return (
                f"### **Resource Info: `{target}` (/info)**\n\n"
                f"Checked against workspace bundle manifest. "
                f"Inspect the Action Card below to open and spotlight the file if matched."
            )

    # 4. Intent create resource (/create)
    create_triggers = ("/create", "/new", "tạo mới", "tạo model", "tạo pipeline", "tạo source", "tạo seed", "thêm file")
    if any(t in q_lower for t in create_triggers):
        action = extract_workspace_prefill_action(question, context, history=history)
        if action and action.form_payload:
            p = action.form_payload
            k = p.get("kind", "resource")
            n = p.get("name", "")
            target_path = p.get("path", "")
            return (
                f"### **Resource Creation Proposal: `{n}` ({k.upper()})**\n\n"
                f"Declarative Bundle scaffolding template prepared:\n\n"
                f"• **Resource Type:** `{k}`\n"
                f"• **Resource Name:** `{n}`\n"
                f"• **Target Path:** `{target_path}`\n\n"
                f"Template is ready in the **Action Card below**. "
                f"Click **'\N{HEAVY PLUS SIGN} Open & Create File'** to populate Monaco Editor and review the plan."
            )

    return None


# ==============================================================================
# Gateway Query Endpoints
# ==============================================================================


@router.post("/query", response_model=AIPlatformResponse, dependencies=[Depends(check_token)])
def query_platform_assistant(
    req: GatewayQueryRequest,
    x_request_id: str | None = Header(None, alias="X-Request-ID"),
) -> AIPlatformResponse:
    """Central endpoint for natural language platform assistant queries."""
    request_id = x_request_id or f"req-{uuid.uuid4().hex[:12]}"
    clean_question = RedactionFilter.sanitize(req.question)
    clean_history_dicts = RedactionFilter.sanitize_history(req.history)
    clean_history = [ChatMessage(role=m["role"], content=m["content"]) for m in clean_history_dicts]

    # 1. Check provider
    provider = get_ai_provider()
    status: Literal["success", "degraded", "error"] = "success"
    provider_name = "mock_model"
    confidence = 0.95
    llm_action: ProposedAction | None = None

    # 2. Fast Intent Classifier & Query Rewriter (Pass 1)
    intent_res = IntentRouter.classify_and_rewrite(
        clean_question,
        req.domain,
        clean_history,
        provider,
    )

    # 3. Resolve metadata-only context via Domain Adapter (incorporating pinned scenario from Pass 1)
    from app.ai.adapters.base import get_domain_adapter

    adapter = get_domain_adapter(req.domain)

    context = adapter.resolve_context(
        entity_id=req.entity_id,
        question=clean_question,
        matched_scenario_id=intent_res.matched_scenario_id,
    )
    if context.get("data_access_mode") == "degraded":
        status = "degraded"
        confidence = 0.6

    # 4. Formulate response and audit evidence
    evidence_items = []
    if intent_res.matched_scenario_id:
        evidence_items.append(
            EvidenceItem(
                source="intent_router",
                reference=f"intent/{intent_res.matched_scenario_id}",
                fact=(
                    f"Intent resolved: {intent_res.matched_scenario_id} ({intent_res.resolution_mode}). "
                    f"Query normalized: '{intent_res.rewritten_query_en}'"
                ),
            )
        )
    if req.domain in ("workspace", "ingestion") and "sources" in context.get("metadata", {}):
        sources = context["metadata"]["sources"]
        evidence_items.append(
            EvidenceItem(
                source="workspace_metadata",
                reference="workspace/sources",
                fact=f"Active sources count: {len(sources)}",
            )
        )
    if req.domain in ("workspace", "dbt") and "models" in context.get("metadata", {}):
        models = context["metadata"]["models"]
        evidence_items.append(
            EvidenceItem(
                source="workspace_metadata",
                reference="workspace/models",
                fact=f"Registered dbt models count: {len(models)}",
            )
        )
    if "playbook" in context.get("metadata", {}):
        pb = context["metadata"]["playbook"]
        evidence_items.append(
            EvidenceItem(
                source="platform_playbook",
                reference=f"{req.domain}/{pb.get('scenario_id')}",
                fact=f"Operational Playbook: {pb.get('title')} (UI Tab: {pb.get('ui_tab')})",
            )
        )
    if "posture" in context.get("metadata", {}):
        posture = context["metadata"]["posture"]
        if "active_roles" in posture:
            evidence_items.append(
                EvidenceItem(
                    source="database_access_governance",
                    reference="postgres/access",
                    fact=f"Active roles: {posture.get('active_roles')}, Live sessions: {posture.get('live_sessions')}, Findings: {posture.get('critical_findings', 0)} critical",
                )
            )

    provider_failed = False
    direct_cmd_ans = None
    if clean_question.strip().startswith("/"):
        direct_cmd_ans = adapter.resolve_command(
            clean_question, context, lang=intent_res.detected_language, history=clean_history
        )
    if (
        not direct_cmd_ans
        and req.domain == "workspace"
        and clean_question.strip().startswith(("/create", "/list", "/info", "/plan"))
    ):
        direct_cmd_ans = generate_workspace_metadata_answer(
            clean_question, context, lang=intent_res.detected_language, history=clean_history
        )

    if direct_cmd_ans:
        answer = direct_cmd_ans
        status = "success"
        confidence = 0.98
        provider_name = f"{adapter.domain}_domain_adapter"
    # If active live provider configured
    elif isinstance(provider, OpenAICompatibleProvider) and provider.api_key:
        provider_name = provider.model
        try:
            playbook_section = ""
            if "playbook" in context.get("metadata", {}):
                pb = context["metadata"]["playbook"]
                steps_formatted = "\n".join(
                    [
                        f"  {s.get('step')}. [{s.get('ui_element')}] {s.get('action')}"
                        + (f" (Tip: {s.get('tip')})" if s.get("tip") else "")
                        for s in pb.get("step_by_step", [])
                    ]
                )
                guardrails_formatted = "\n".join([f"  - {g}" for g in pb.get("guardrails", [])])
                playbook_section = f"""
OPERATIONAL PLAYBOOK SCENARIO:
- Title: {pb.get("title")}
- Target UI Tab: {pb.get("ui_tab")}
- Summary: {pb.get("summary")}
- Step-by-Step UI Actions:
{steps_formatted}
- Platform Guardrails:
{guardrails_formatted}
- Technical Architecture Rationale:
  {pb.get("deep_explanation")}

INSTRUCTION FOR OPERATIONAL PLAYBOOKS:
When the user asks how to perform a task, guide them step-by-step using the exact UI elements and steps from the Operational Playbook Scenario above. Adhere strictly to the Platform Guardrails.
"""

            is_slash_cmd = clean_question.strip().startswith("/")
            if is_slash_cmd or intent_res.detected_language == "vi":
                lang_instruction = (
                    "CRITICAL LANGUAGE MANDATE: You MUST reply entirely in natural, fluent, and professional Vietnamese. "
                    "For all slash commands (/create, /list, /info, /new) and Vietnamese requests, formulate explanations, "
                    "proposals, operational steps, and security summaries in clear Vietnamese. "
                    "Strictly preserve all UI identifiers (e.g. #btn-create-user, #input-username, #select-base-role, #modal-one-time-credential), "
                    "SQL keywords, database role names (bi_user, dbt_user, dlt_user, postgres, airflow_user), "
                    "schema names (raw, staging, dwh, mart), and table names in English (snake_case)."
                )
            else:
                lang_instruction = "Always respond in clear, concise, and professional English."

            live_grounding_prompt = """
LIVE ACCESS POSTURE & SCHEMA PERMISSIONS GROUNDING:
When the user query or command is about roles, permissions matrix, access posture, or user accounts (or /list, /info):
1. Extract and explicitly state the live snapshot figures from METADATA CONTEXT:
   - State total database roles (active login roles vs custom accounts from 'posture').
   - State the current security posture finding count and live sessions count.
   - Quote the concrete schema permissions (raw, staging, dwh, mart) for the relevant roles (bi_user, dlt_user, dbt_user) from 'permissions_matrix'.
2. Provide these real-world data points directly in your answer FIRST, before providing UI navigation steps or operational guidance.

ORDERED LIST FORMATTING RULES:
- When writing numbered steps or ordered lists in Markdown, ALWAYS use sequential numbers: 1., 2., 3., 4. (NEVER repeat 1. on every item).
"""

            action_schema_prompt = """
ACTION CAPABILITY & STANDARDIZED SLASH COMMANDS:
You support conversational natural language as well as 4 standardized slash commands:
- `/new`: Start a fresh chat session (handled by client).
- `/create`: Propose provisioning a database user (auto-detects username and role from conversation context).
- `/grant <username> <entity_code> [role]`: Propose granting Row-Level Security (RLS) entity access for a user.
- `/sessions`: Inspect active database connections and terminate connection leaks.
- `/list`: List all active database roles and user accounts.
- `/info <role>`: Inspect schema privileges, permissions matrix, and access policy for a specific role (e.g., `/info bi_user`).

When proposing to create a user (via /create or natural language):
1. Analyze user intent from the query and recent conversation history.
2. Identify the intended username. Strictly preserve the exact identifier specified by the user without modifying or adding suffixes (e.g. if the user says "/create huy" or "tạo tài khoản cho huy", username MUST be "huy"). Base role defaults to "bi_user" (Least-Privilege read-only mart access).
3. Provide a friendly, structured explanation in Vietnamese (for slash commands or Vietnamese queries):
   - Title: "### Đề xuất Khởi tạo Database User: `<username>`"
   - Detail: Username, Base Role bi_user (read-only mart access, adhering to Least-Privilege), and Validity.
   - Guide the user to click "Điền vào Biểu Mẫu" in the Action Card below to review and create.
4. At the very end of your response, output an action block using markdown code fence `action`:
```action
{
  "type": "prefill_form",
  "form_id": "create_database_user",
  "form_payload": {
    "username": "<extracted_username>",
    "base_role": "bi_user",
    "has_expiry": false,
    "valid_until": null,
    "rationale": "<concise explanation in Vietnamese for proposed role>"
  }
}
```
Never output the ```action ... ``` block for informational commands like `/list` or `/info`. Only output it when there is an explicit intent to create/provision a user.
"""

            # Prune and bound metadata context to prevent token budget overflow (HTTP 413/429)
            pruned_meta: dict[str, Any] = {}
            for k, v in context.get("metadata", {}).items():
                if k == "playbook":
                    continue  # Already formatted in playbook_section
                if isinstance(v, list):
                    if len(v) > 8:
                        pruned_meta[k] = [
                            {
                                "name": item.get("name"),
                                "type": item.get("source_type") or item.get("type"),
                                "status": item.get("status"),
                            }
                            if isinstance(item, dict)
                            else item
                            for item in v[:8]
                        ]
                    else:
                        pruned_meta[k] = v
                elif isinstance(v, dict):
                    pruned_meta[k] = {
                        sub_k: sub_v
                        for sub_k, sub_v in v.items()
                        if sub_k not in ("raw_sql", "compiled_sql", "unrendered_config")
                    }
                else:
                    pruned_meta[k] = v

            system_prompt = f"""You are the senior Data Platform Assistant.
{lang_instruction}
Strictly reason using ONLY the metadata context provided below.
NEVER claim to have read raw database rows.
{live_grounding_prompt}
{playbook_section}
{action_schema_prompt}
METADATA CONTEXT:
{json.dumps(pruned_meta, indent=1, default=str)}
"""
            user_query_for_llm = clean_question
            if (
                intent_res.rewritten_query_en
                and intent_res.rewritten_query_en.strip().lower() != clean_question.strip().lower()
            ):
                user_query_for_llm = (
                    f"{clean_question}\n(Interpreted Technical Intent: {intent_res.rewritten_query_en})"
                )
            messages = prepare_groq_messages(system_prompt, clean_history, user_query_for_llm)
            payload = {
                "model": provider.model,
                "messages": messages,
                "max_tokens": 1500,
                "temperature": 0.2,
            }

            # Fast-path for specialized access slash commands to guarantee instant deterministic response
            if req.domain == "access" and clean_question.strip().startswith(("/grant", "/sessions", "/list", "/info")):
                fast_ans = generate_access_metadata_answer(
                    clean_question, context, lang=intent_res.detected_language, history=clean_history
                )
                if fast_ans:
                    answer = fast_ans
                    provider_name = provider.model
            else:
                http_req = urllib.request.Request(  # noqa: S310 - URL passed through validate_http_url
                    validate_http_url(f"{provider.base_url}/chat/completions"),
                    data=json.dumps(payload).encode("utf-8"),
                    headers={
                        "Authorization": f"Bearer {provider.api_key}",
                        "Content-Type": "application/json",
                        "User-Agent": "curl/7.88.1",
                    },
                    method="POST",
                )
                with urlopen(http_req, timeout=30) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                    raw_llm_answer = data["choices"][0]["message"]["content"].strip()
                    cleaned_answer, parsed_action = parse_action_from_llm_response(raw_llm_answer)
                    if parsed_action:
                        llm_action = parsed_action
                        answer = cleaned_answer
                    else:
                        answer = raw_llm_answer
        except Exception as e:
            logger.warning("Gateway query provider call failed: %s", e)
            status = "error"
            confidence = 0.0
            provider_failed = True

            err_str = str(e)
            if "429" in err_str:
                if intent_res.detected_language == "vi":
                    answer = (
                        "⚠️ **Dịch vụ AI đang quá tải (HTTP 429: Too Many Requests)**\n\n"
                        "Đã vượt quá giới hạn tần suất truy vấn hoặc hạn mức token (TPM) của nhà cung cấp AI. "
                        "Vui lòng đợi vài giây và thử gửi lại câu hỏi."
                    )
                else:
                    answer = (
                        "⚠️ **AI Service Busy (HTTP 429: Too Many Requests)**\n\n"
                        "Rate limit or token quota exceeded with the AI provider. "
                        "Please wait a few moments and try again."
                    )
            elif "413" in err_str:
                if intent_res.detected_language == "vi":
                    answer = (
                        "⚠️ **Dữ liệu ngữ cảnh quá lớn (HTTP 413: Payload Too Large)**\n\n"
                        "Kích thước ngữ cảnh hoặc lịch sử trò chuyện vượt quá giới hạn token của mô hình AI. "
                        "Vui lòng thử gõ lệnh `/new` để làm mới phiên trò chuyện và hỏi cụ thể hơn."
                    )
                else:
                    answer = (
                        "⚠️ **Context Too Large (HTTP 413: Payload Too Large)**\n\n"
                        "The conversation history and metadata context exceeded the model token budget. "
                        "Please use `/new` to start a fresh chat session."
                    )
            elif "timed out" in err_str.lower() or "timeout" in err_str.lower():
                if intent_res.detected_language == "vi":
                    answer = (
                        "⚠️ **Hết thời gian chờ phản hồi AI (Gateway Timeout)**\n\n"
                        "Nhà cung cấp AI không phản hồi kịp trong thời gian quy định (30s). "
                        "Vui lòng kiểm tra lại kết nối mạng hoặc thử lại sau."
                    )
                else:
                    answer = (
                        "⚠️ **AI Request Timed Out (Gateway Timeout)**\n\n"
                        "The AI provider did not respond within the 30-second timeout window. "
                        "Please check network connectivity or try again later."
                    )
            else:
                clean_err = err_str.replace("urllib.error.HTTPError: ", "").replace("urllib.error.URLError: ", "")
                if intent_res.detected_language == "vi":
                    answer = (
                        f"⚠️ **Không thể kết nối tới nhà cung cấp AI**\n\n"
                        f"Gặp lỗi khi truy vấn mô hình AI ({clean_err}). "
                        f"Vui lòng kiểm tra lại cấu hình kết nối mạng, API Key hoặc thử lại sau."
                    )
                else:
                    answer = (
                        f"⚠️ **AI Provider Communication Error**\n\n"
                        f"Failed to communicate with AI provider: {clean_err}. "
                        f"Please verify your API credentials or try again later."
                    )
    else:
        # Deterministic offline mock response (clearly labeled)
        status = "degraded"
        provider_name = "local_heuristic"
        confidence = 0.85
        adapter_cmd_ans = None
        if clean_question.strip().startswith("/"):
            adapter_cmd_ans = adapter.resolve_command(
                clean_question, context, lang=intent_res.detected_language, history=req.history
            )

        access_ans = None
        if req.domain == "access":
            access_ans = generate_access_metadata_answer(
                clean_question, context, lang=intent_res.detected_language, history=req.history
            )
        elif req.domain == "workspace":
            access_ans = generate_workspace_metadata_answer(
                clean_question, context, lang=intent_res.detected_language, history=req.history
            )

        if adapter_cmd_ans:
            answer = adapter_cmd_ans
        elif access_ans:
            answer = access_ans
        elif "playbook" in context.get("metadata", {}):
            pb = context["metadata"]["playbook"]
            steps_txt = "\n".join(
                [f"{s.get('step')}. **[{s.get('ui_element')}]** {s.get('action')}" for s in pb.get("step_by_step", [])]
            )
            if intent_res.detected_language == "vi":
                answer = (
                    f"### **Kịch bản vận hành: {pb.get('title')}**\n\n"
                    f"{pb.get('summary')}\n\n"
                    f"**Các bước thực hiện trên giao diện:**\n{steps_txt}"
                )
            else:
                answer = (
                    f"### **Operational Playbook: {pb.get('title')}**\n\n"
                    f"{pb.get('summary')}\n\n"
                    f"**Step-by-Step UI Actions:**\n{steps_txt}"
                )
        else:
            if intent_res.detected_language == "vi":
                answer = f"Đã phân tích cấu trúc metadata cho miền '{req.domain}' (chế độ cục bộ). Nền tảng quản lý các tài nguyên declarative bundle."
            else:
                answer = f"Analyzed metadata for domain '{req.domain}' (offline mode). The platform manages declarative bundle resources."

    proposed_actions: list[ProposedAction] = []
    if provider_failed:
        evidence_items = [
            e
            for e in evidence_items
            if not e.source.endswith(("_dispatcher", "_engine", "_scaffolder", "_provisioner", "_profiler", "_auditor"))
        ]
    elif llm_action:
        proposed_actions.append(llm_action)
        llm_p = llm_action.form_payload or {}
        evidence_items.append(
            EvidenceItem(
                source="llm_structured_action_dispatcher",
                reference="form/create_database_user",
                fact=(
                    f"LLM recognized provisioning intent for role '{llm_p.get('username')}' "
                    f"(base_role: {llm_p.get('base_role')})."
                ),
            )
        )
    elif req.domain == "access":
        action = extract_access_prefill_action(clean_question, context, history=req.history)
        if action:
            proposed_actions.append(action)
            act_p = action.form_payload or {}
            evidence_items.append(
                EvidenceItem(
                    source="copilot_form_dispatcher",
                    reference="form/create_database_user",
                    fact=(
                        f"Proposed pre-fill configuration for role '{act_p.get('username')}' "
                        f"(base_role: {act_p.get('base_role')})."
                    ),
                )
            )
        grant_action = extract_access_grant_action(clean_question, context, history=req.history)
        if grant_action:
            proposed_actions.append(grant_action)
            grant_p = grant_action.form_payload or {}
            evidence_items.append(
                EvidenceItem(
                    source="copilot_rls_dispatcher",
                    reference="form/grant_entity_access",
                    fact=(
                        f"Proposed RLS entity grant for user '{grant_p.get('username')}' "
                        f"on entity '{grant_p.get('entity_code')}'."
                    ),
                )
            )
        sessions_action = extract_access_sessions_action(clean_question, context)
        if sessions_action:
            proposed_actions.append(sessions_action)
            evidence_items.append(
                EvidenceItem(
                    source="copilot_session_monitor",
                    reference="modal/active_sessions",
                    fact="Linked direct navigation action to PostgreSQL Active Sessions management.",
                )
            )
    elif req.domain == "workspace":
        action = extract_workspace_prefill_action(clean_question, context, history=req.history)
        if action:
            proposed_actions.append(action)
            ws_p = action.form_payload or {}
            evidence_items.append(
                EvidenceItem(
                    source="workspace_bundle_dispatcher",
                    reference=f"bundle/{action.path}",
                    fact=f"Proposed scaffolding for resource '{ws_p.get('name')}' at '{action.path}'.",
                )
            )
    elif req.domain in ("ingestion", "dlt"):
        test_action = extract_dlt_test_action(clean_question, context)
        if test_action:
            proposed_actions.append(test_action)
            evidence_items.append(
                EvidenceItem(
                    source="dlt_test_dispatcher",
                    reference=f"sources/{test_action.source_name}",
                    fact=f"Proposed isolated smoke test run for source '{test_action.source_name}' (100 rows into raw_smoke).",
                )
            )
        prefill_action = extract_dlt_prefill_action(clean_question, context)
        if prefill_action:
            proposed_actions.append(prefill_action)
            dlt_p = prefill_action.form_payload or {}
            evidence_items.append(
                EvidenceItem(
                    source="dlt_source_provisioner",
                    reference="form/create_dlt_source",
                    fact=f"Proposed pre-fill form for database source '{dlt_p.get('sourceName')}'.",
                )
            )
        file_inspect_action = extract_dlt_file_inspect_action(clean_question, context)
        if file_inspect_action:
            proposed_actions.append(file_inspect_action)
            evidence_items.append(
                EvidenceItem(
                    source="landing_file_profiler",
                    reference=f"landing/{file_inspect_action.file_name}",
                    fact=f"Proposed structural profile and schema inspection for landing file '{file_inspect_action.file_name}'.",
                )
            )
    elif req.domain == "dbt":
        preview_act = extract_dbt_preview_action(clean_question, context)
        if preview_act:
            proposed_actions.append(preview_act)
            evidence_items.append(
                EvidenceItem(
                    source="dbt_preview_engine",
                    reference=f"models/{preview_act.model_name}",
                    fact=f"Proposed safe model preview via dbt show --limit 5 for '{preview_act.model_name}' (Zero Raw Data Leakage).",
                )
            )
        prefill_act = extract_dbt_prefill_action(clean_question, context)
        if prefill_act:
            proposed_actions.append(prefill_act)
            dbt_p = prefill_act.form_payload or {}
            evidence_items.append(
                EvidenceItem(
                    source="dbt_model_scaffolder",
                    reference="models/scaffold",
                    fact=f"Proposed scaffolding for dbt model '{dbt_p.get('name')}' in layer '{dbt_p.get('layer')}'.",
                )
            )
    elif req.domain == "pipelines":
        trigger_act = extract_pipeline_trigger_action(clean_question, context)
        if trigger_act:
            proposed_actions.append(trigger_act)
            evidence_items.append(
                EvidenceItem(
                    source="pipeline_execution_engine",
                    reference=f"pipelines/{trigger_act.dag_id}",
                    fact=f"Proposed Airflow 3 DAG run execution for '{trigger_act.dag_id}' (requires approval).",
                )
            )
        diagnose_act = extract_pipeline_diagnose_action(clean_question, context)
        if diagnose_act:
            proposed_actions.append(diagnose_act)
            evidence_items.append(
                EvidenceItem(
                    source="pipeline_diagnostics_engine",
                    reference=f"pipelines/{diagnose_act.dag_id}/runs",
                    fact=f"Proposed task failure diagnosis and execution log inspection for '{diagnose_act.dag_id}'.",
                )
            )
        prefill_act = extract_pipeline_prefill_action(clean_question, context)
        if prefill_act:
            proposed_actions.append(prefill_act)
            pipe_p = prefill_act.form_payload or {}
            evidence_items.append(
                EvidenceItem(
                    source="pipeline_scaffolder",
                    reference="pipelines/scaffold",
                    fact=f"Proposed scaffolding for pipeline DAG '{pipe_p.get('name')}' with schedule '{pipe_p.get('schedule')}'.",
                )
            )
    elif req.domain == "postgres":
        vacuum_act = extract_pg_vacuum_action(clean_question, context)
        if vacuum_act:
            proposed_actions.append(vacuum_act)
            evidence_items.append(
                EvidenceItem(
                    source="postgres_maintenance_engine",
                    reference=f"maintenance/{vacuum_act.relation_name}",
                    fact=f"Proposed safe non-blocking VACUUM ANALYZE maintenance plan for '{vacuum_act.relation_name}'.",
                )
            )
        bloat_act = extract_pg_bloat_action(clean_question, context)
        if bloat_act:
            proposed_actions.append(bloat_act)
            evidence_items.append(
                EvidenceItem(
                    source="postgres_bloat_scanner",
                    reference="pg_stat_user_tables",
                    fact=f"Proposed table dead tuples and bloat inspection for '{bloat_act.relation_name}'.",
                )
            )
        prefill_act = extract_pg_prefill_action(clean_question, context)
        if prefill_act:
            proposed_actions.append(prefill_act)
            evidence_items.append(
                EvidenceItem(
                    source="postgres_table_scaffolder",
                    reference=f"schemas/{prefill_act.schema_name}",
                    fact=f"Proposed table scaffolding in schema '{prefill_act.schema_name}'.",
                )
            )
    elif req.domain == "vectors":
        search_act = extract_vector_search_action(clean_question, context)
        if search_act:
            proposed_actions.append(search_act)
            evidence_items.append(
                EvidenceItem(
                    source="vector_semantic_search_engine",
                    reference=f"vectors/{search_act.vector_target}",
                    fact=f"Proposed semantic similarity search for '{search_act.search_query}' on '{search_act.vector_target}'.",
                )
            )
        hnsw_act = extract_vector_hnsw_action(clean_question, context)
        if hnsw_act and not any(a.type == "audit_vector_hnsw" for a in proposed_actions):
            proposed_actions.append(hnsw_act)
            evidence_items.append(
                EvidenceItem(
                    source="vector_hnsw_auditor",
                    reference=f"indexes/{hnsw_act.vector_target}",
                    fact=f"Proposed HNSW index acceleration audit on '{hnsw_act.vector_target}'.",
                )
            )
        prefill_act = extract_vector_prefill_action(clean_question, context)
        if prefill_act:
            proposed_actions.append(prefill_act)
            evidence_items.append(
                EvidenceItem(
                    source="vector_profile_scaffolder",
                    reference=f"profiles/{prefill_act.relation_name}",
                    fact=f"Proposed vector search profile scaffolding for '{prefill_act.relation_name}'.",
                )
            )

    if not provider_failed and req.domain == "access":
        spotlight = extract_access_spotlight_action(clean_question, context)
        if spotlight and not any(a.type == "spotlight_role" for a in proposed_actions):
            proposed_actions.append(spotlight)
            evidence_items.append(
                EvidenceItem(
                    source="spotlight_focus_engine",
                    reference=f"matrix/{spotlight.target_role}",
                    fact=f"Linked live spotlight action for role '{spotlight.target_role}' on Permissions Matrix.",
                )
            )
    elif not provider_failed and req.domain == "workspace":
        spotlight = extract_workspace_spotlight_action(clean_question, context)
        if spotlight and not any(a.type == "spotlight_file" for a in proposed_actions):
            proposed_actions.append(spotlight)
            evidence_items.append(
                EvidenceItem(
                    source="workspace_spotlight_engine",
                    reference=f"bundle/{spotlight.path}",
                    fact=f"Linked live spotlight action for file '{spotlight.path}' in Monaco Editor.",
                )
            )
    elif not provider_failed and req.domain in ("ingestion", "dlt"):
        file_spotlight = extract_dlt_file_spotlight_action(clean_question, context)
        if file_spotlight and not any(a.type == "spotlight_landing_file" for a in proposed_actions):
            proposed_actions.append(file_spotlight)
            evidence_items.append(
                EvidenceItem(
                    source="landing_file_spotlight_engine",
                    reference=f"landing/{file_spotlight.file_name}",
                    fact=f"Linked live spotlight action for landing file '{file_spotlight.file_name}' in Files Studio.",
                )
            )
        spotlight = extract_dlt_spotlight_action(clean_question, context)
        if spotlight and not any(a.type in ("spotlight_source", "spotlight_landing_file") for a in proposed_actions):
            proposed_actions.append(spotlight)
            evidence_items.append(
                EvidenceItem(
                    source="dlt_spotlight_engine",
                    reference=f"sources/{spotlight.source_name}",
                    fact=f"Linked live spotlight action for source '{spotlight.source_name}' in DLT Ingestion Studio.",
                )
            )
    elif not provider_failed and req.domain == "dbt":
        spotlight = extract_dbt_spotlight_action(clean_question, context)
        if spotlight and not any(a.type in ("spotlight_model", "preview_model") for a in proposed_actions):
            proposed_actions.append(spotlight)
            evidence_items.append(
                EvidenceItem(
                    source="dbt_spotlight_engine",
                    reference=f"models/{spotlight.model_name}",
                    fact=f"Linked live spotlight action for model '{spotlight.model_name}' in dbt Studio.",
                )
            )
    elif not provider_failed and req.domain == "pipelines":
        spotlight = extract_pipeline_spotlight_action(clean_question, context)
        if spotlight and not any(
            a.type in ("spotlight_pipeline_dag", "diagnose_pipeline_run", "trigger_dag_run") for a in proposed_actions
        ):
            proposed_actions.append(spotlight)
            evidence_items.append(
                EvidenceItem(
                    source="pipeline_spotlight_engine",
                    reference=f"pipelines/{spotlight.dag_id}",
                    fact=f"Linked live spotlight action for pipeline DAG '{spotlight.dag_id}' in Pipelines Studio.",
                )
            )
    elif not provider_failed and req.domain == "postgres":
        spotlight = extract_pg_spotlight_action(clean_question, context)
        if spotlight and not any(
            a.type in ("spotlight_pg_relation", "inspect_pg_bloat", "recommend_pg_vacuum", "prefill_pg_table_form")
            for a in proposed_actions
        ):
            proposed_actions.append(spotlight)
            evidence_items.append(
                EvidenceItem(
                    source="postgres_relation_spotlight",
                    reference=f"relations/{spotlight.relation_name}",
                    fact=f"Linked live spotlight action for database relation '{spotlight.relation_name}' in Postgres Explorer.",
                )
            )
    elif not provider_failed and req.domain == "vectors":
        spotlight = extract_vector_spotlight_action(clean_question, context)
        if spotlight and not any(
            a.type
            in ("spotlight_vector_target", "execute_vector_search", "audit_vector_hnsw", "prefill_vector_profile")
            for a in proposed_actions
        ):
            proposed_actions.append(spotlight)
            evidence_items.append(
                EvidenceItem(
                    source="vector_profile_spotlight",
                    reference=f"vectors/{spotlight.vector_target}",
                    fact=f"Linked live spotlight action for vector profile '{spotlight.vector_target}' in Vectors Studio.",
                )
            )

    if not provider_failed and proposed_actions:
        ans_lower = answer.lower()
        if "thẻ hành động" not in ans_lower and "action card" not in ans_lower:
            has_prefill_res = any(a.type == "prefill_resource" for a in proposed_actions)
            has_spotlight_file = any(a.type == "spotlight_file" for a in proposed_actions)
            if has_prefill_res:
                if intent_res.detected_language == "vi":
                    answer += (
                        "\n\n---\n"
                        "💡 **Gợi ý Co-pilot:** Tôi đã chuẩn bị sẵn mã template ở **Thẻ hành động bên dưới**. "
                        "Bạn chỉ cần nhấn nút **'\N{HEAVY PLUS SIGN} Mở & Tạo file'** để mở hộp thoại và nạp code vào editor."
                    )
                else:
                    answer += (
                        "\n\n---\n"
                        "💡 **Co-pilot Suggestion:** I have scaffolded the resource template in the **Action Card below**. "
                        "Click **'\N{HEAVY PLUS SIGN} Create & Open File'** to review and load into Monaco Editor."
                    )
            elif has_spotlight_file:
                if intent_res.detected_language == "vi":
                    answer += (
                        "\n\n---\n"
                        "💡 **Gợi ý Co-pilot:** Bạn có thể nhấn nút **'📂 Mở & Soi file'** ở **Thẻ hành động bên dưới** "
                        "để mở và highlight trực tiếp file này trên cây thư mục và editor."
                    )
                else:
                    answer += (
                        "\n\n---\n"
                        "💡 **Co-pilot Suggestion:** Click **'📂 Open & Spotlight File'** in the **Action Card below** "
                        "to inspect this file in the workspace tree and editor."
                    )
            elif "điền vào biểu mẫu" not in ans_lower and "pre-fill form" not in ans_lower:
                if intent_res.detected_language == "vi":
                    answer += (
                        "\n\n---\n"
                        "💡 **Gợi ý Co-pilot:** Tôi đã chuẩn bị sẵn thông số cấu hình ở **Thẻ hành động bên dưới**. "
                        "Bạn chỉ cần nhấn nút **'✨ Điền vào biểu mẫu'** để mở form đã điền sẵn, kiểm tra lại và tự tay nhấn Tạo."
                    )
                else:
                    answer += (
                        "\n\n---\n"
                        "💡 **Co-pilot Suggestion:** I have prepared the configuration parameters in the **Action Card below**. "
                        "Click **'✨ Pre-fill Form'** to review the pre-populated form before creating."
                    )

    # Validate and normalize actions via Domain Adapter
    validated_actions = [adapter.validate_action(act) for act in proposed_actions]
    actual_tables_queried = adapter.get_queried_tables(context)

    return AIPlatformResponse(
        request_id=request_id,
        status=status,
        answer=answer,
        explanation=ExplanationContract(
            summary=f"Analysis based on metadata for domain '{req.domain}'.",
            evidence=evidence_items,
            assumptions=["Operating environment complies with declarative workspace bundle."],
            limitations=["Metadata-only verification; zero raw database rows accessed."],
            confidence=confidence,
        ),
        proposed_actions=validated_actions,
        data_access=DataAccessSummary(
            mode="metadata_only",
            raw_rows_read=False,
            tables_queried=actual_tables_queried,
            redactions_applied=True,
        ),
        provider=provider_name,
    )


DIAGNOSIS_LOG_MAX_CHARS = 2000

_DIAGNOSIS_RAW_PAYLOAD_LINE_RE = re.compile(
    r"(?:^|[\s,{])[\"']?(?:row|record|sample(?:_row|_record|_payload)?s?)[\"']?\s*[:=]",
    re.IGNORECASE,
)
_DIAGNOSIS_FILE_REFERENCE_RE = re.compile(
    r"(?<![\w:/\\])(?:[A-Za-z]:[\\/]|/)(?:[^\\/\s\"'<>|]+[\\/])*[^\\/\s\"'<>|]+"
    r"|(?<![\w.-])(?:[\w.-]+[\\/])+[\w.-]+\.(?:csv|tsv|jsonl?|parquet|xlsx?|avro|orc|txt|log|sql|py|ya?ml)(?![\w.-])"
    r"|(?<![\w.-])[\w.-]+\.(?:csv|tsv|jsonl?|parquet|xlsx?|avro|orc|txt|log|sql|py|ya?ml)(?![\w.-])",
    re.IGNORECASE,
)


def sanitize_diagnosis_log(log_text: str) -> str:
    """Returns a bounded metadata-only log excerpt safe for provider prompts."""
    credential_safe = RedactionFilter.sanitize(log_text)
    metadata_lines = [
        _DIAGNOSIS_FILE_REFERENCE_RE.sub("[REDACTED_FILE]", line)
        for line in credential_safe.splitlines()
        if not _DIAGNOSIS_RAW_PAYLOAD_LINE_RE.search(line)
    ]
    return "\n".join(metadata_lines)[-DIAGNOSIS_LOG_MAX_CHARS:]


def call_provider(prompt: str) -> tuple[str, str] | None:
    """Calls the configured chat provider, or returns None for local/degraded diagnosis."""
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return None

    provider = get_ai_provider()
    if not isinstance(provider, OpenAICompatibleProvider) or not provider.api_key:
        return None

    import ssl
    import urllib.request

    payload = {
        "model": provider.model,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You diagnose ingestion failures from redacted execution metadata only. "
                    "Never claim access to raw rows or credentials."
                ),
            },
            {"role": "user", "content": prompt},
        ],
        "max_tokens": 600,
        "temperature": 0.1,
    }
    request = urllib.request.Request(  # noqa: S310 - URL passed through validate_http_url
        validate_http_url(f"{provider.base_url}/chat/completions"),
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {provider.api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urlopen(
            request,
            context=ssl.create_default_context(),
            timeout=30,
        ) as response:
            data = json.loads(response.read().decode("utf-8"))
            answer = str(data["choices"][0]["message"]["content"]).strip()
            return answer, provider.model
    except Exception as exc:
        logger.warning("Gateway diagnosis provider call failed: %s", exc)
        return None


@router.post("/diagnose", response_model=AIPlatformResponse, dependencies=[Depends(check_token)])
def diagnose_platform_log(
    req: GatewayDiagnoseRequest,
    x_request_id: str | None = Header(None, alias="X-Request-ID"),
) -> AIPlatformResponse:
    """Diagnoses execution failure logs with automatic credential redaction."""
    request_id = x_request_id or f"req-{uuid.uuid4().hex[:12]}"
    clean_log = sanitize_diagnosis_log(req.log_text)

    log_lower = clean_log.lower()
    error_cat = "general_error"
    root_cause = "Pipeline encountered an exception during execution."
    suggested_fix = "Check detailed execution logs in the Execution Logs tab."

    if "invalid input syntax for type" in log_lower or "cannot cast" in log_lower:
        error_cat = "type_mismatch"
        root_cause = "Data contains values that cannot be cast to target PostgreSQL numeric data type."
        suggested_fix = (
            "Review source data for unexpected characters or use dbt staging models to perform safe type casting."
        )
    elif "duplicate key value violates unique constraint" in log_lower or "duplicatekey" in log_lower:
        error_cat = "duplicate_pk"
        root_cause = "Loaded data contains duplicate primary key records."
        suggested_fix = (
            "Change write disposition to 'merge' with Composite Primary Key so dlt deduplicates automatically."
        )
    elif "connection refused" in log_lower or "operationalerror" in log_lower:
        error_cat = "connection_error"
        root_cause = "Cannot connect to target PostgreSQL database."
        suggested_fix = "Verify postgres container health status and database credentials in .env."

    provider_prompt = (
        "Diagnose this ingestion failure using only the redacted log excerpt. "
        "Return a concise root cause and safe remediation. Do not claim raw row access.\n\n"
        f"Redacted log excerpt:\n{clean_log}"
    )
    provider_result = call_provider(provider_prompt)
    if provider_result:
        answer, response_provider = provider_result
        explanation_summary = (
            f"External provider diagnosis using a sanitized excerpt; local pattern category: {error_cat}"
        )
        explanation_limitations = [
            "External AI-generated diagnosis used a bounded, sanitized log excerpt only; verify remediation before applying it."
        ]
        confidence = 0.8
    else:
        answer = (
            f"**Failure Diagnosis ({error_cat}):**\n\n"
            f"• **Root Cause:** {root_cause}\n"
            f"• **Recommended Action:** {suggested_fix}"
        )
        response_provider = "platform_diagnostician"
        explanation_summary = f"Diagnosed error category: {error_cat}"
        explanation_limitations = ["Traceback analysis with redacted credentials; zero raw table data accessed."]
        confidence = 0.95

    return AIPlatformResponse(
        request_id=request_id,
        status="success",
        answer=answer,
        explanation=ExplanationContract(
            summary=explanation_summary,
            evidence=[
                EvidenceItem(
                    source="execution_logs",
                    reference=f"domain:{req.domain}",
                    fact=f"Detected {error_cat} pattern in redacted execution log",
                )
            ],
            assumptions=["Log error reflects the most recent execution attempt."],
            limitations=explanation_limitations,
            confidence=confidence,
        ),
        proposed_actions=[],
        data_access=DataAccessSummary(
            mode="metadata_only",
            raw_rows_read=False,
            tables_queried=[],
            redactions_applied=True,
        ),
        provider=response_provider,
    )


@router.post("/profile-stats", response_model=MetadataProfileSummary, dependencies=[Depends(check_token)])
def profile_table_statistics(req: GatewayProfileStatsRequest) -> MetadataProfileSummary:
    """Platform-side deterministic profiling using aggregate column statistics (zero raw rows)."""
    return PlatformDataProfiler.profile_from_column_stats(
        schema_name=req.schema_name,
        table_name=req.table_name,
        total_rows=req.total_rows,
        column_stats=[column.model_dump(exclude_none=True) for column in req.column_stats],
    )
