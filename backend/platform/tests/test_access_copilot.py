import pytest
from app.ai.contracts import ProposedAction, AIPlatformResponse
from app.ai.context_broker import ContextBroker
from app.ai.gateway_router import extract_access_prefill_action


def test_proposed_action_prefill_contract():
    """Verify ProposedAction supports prefill_form type and form payloads."""
    action = ProposedAction(
        type="prefill_form",
        form_id="create_database_user",
        form_payload={
            "username": "test_analyst",
            "base_role": "bi_user",
            "has_expiry": False,
            "valid_until": None,
            "rationale": "Least privilege mart access",
        }
    )
    assert action.type == "prefill_form"
    assert action.form_id == "create_database_user"
    assert action.form_payload["username"] == "test_analyst"
    assert action.form_payload["base_role"] == "bi_user"


def test_context_broker_access_enrichment():
    """Verify ContextBroker provides roles list and permissions matrix for access domain."""
    ctx = ContextBroker.resolve_context("access", question="Danh sách role trong hệ thống")
    assert ctx["domain"] == "access"
    assert ctx["data_access_mode"] == "metadata_only"
    assert "metadata" in ctx
    meta = ctx["metadata"]
    assert "posture" in meta
    assert "roles_list" in meta
    assert isinstance(meta["roles_list"], list)
    assert "permissions_matrix" in meta
    assert isinstance(meta["permissions_matrix"], list)
    # Ensure standard system roles exist in roles_list
    role_names = [r["name"] for r in meta["roles_list"]]
    assert any(r in role_names for r in ("postgres", "bi_user", "dbt_user"))


def test_extract_access_prefill_action_slash_create():
    """Verify slash command /create directly extracts target username."""
    ctx = {"metadata": {"roles_list": []}}
    action = extract_access_prefill_action("/create huy", ctx)
    assert action is not None
    assert action.type == "prefill_form"
    assert action.form_id == "create_database_user"
    assert action.form_payload["username"] == "huy"
    assert action.form_payload["base_role"] == "bi_user"


def test_extract_access_prefill_action_slash_new():
    """Verify slash command /new extracts username."""
    ctx = {"metadata": {"roles_list": []}}
    action = extract_access_prefill_action("/new marketing_analyst", ctx)
    assert action is not None
    assert action.form_payload["username"] == "marketing_analyst"
    assert action.form_payload["base_role"] == "bi_user"


def test_generate_access_metadata_answer():
    """Verify accurate metadata response for role permissions query."""
    from app.ai.gateway_router import generate_access_metadata_answer
    ctx = {
        "metadata": {
            "roles_list": [{"name": "bi_user"}, {"name": "dlt_user"}],
            "permissions_matrix": [
                {"role_name": "bi_user", "schemas": {"mart": ["USAGE", "SELECT"]}},
                {"role_name": "dlt_user", "schemas": {"raw": ["USAGE", "CREATE"]}},
            ]
        }
    }
    ans = generate_access_metadata_answer("User bi_user và dlt_user có những quyền gì trên các schema?", ctx, "vi")
    assert ans is not None
    assert "bi_user" in ans
    assert "dlt_user" in ans
    assert "mart" in ans
    assert "raw" in ans


def test_parse_action_from_llm_response():
    """Verify parse_action_from_llm_response correctly parses ```action JSON and cleans response text."""
    from app.ai.gateway_router import parse_action_from_llm_response

    llm_sample = """Tôi sẽ chuẩn bị cấu hình tạo người dùng Huy cho bạn:
- Tên: huy
- Vai trò: bi_user

```action
{
  "type": "prefill_form",
  "form_id": "create_database_user",
  "form_payload": {
    "username": "huy",
    "base_role": "bi_user",
    "has_expiry": false,
    "valid_until": null,
    "rationale": "Cấp quyền truy cập cho user huy"
  }
}
```
Vui lòng xem thông tin bên dưới."""

    cleaned_text, action = parse_action_from_llm_response(llm_sample)
    assert action is not None
    assert action.type == "prefill_form"
    assert action.form_payload["username"] == "huy"
    assert action.form_payload["base_role"] == "bi_user"
    assert "```action" not in cleaned_text
    assert "Tôi sẽ chuẩn bị cấu hình tạo người dùng Huy cho bạn:" in cleaned_text
    assert "Vui lòng xem thông tin bên dưới." in cleaned_text


def test_generate_access_metadata_answer_slash_list():
    """Verify /list slash command returns structured role listing."""
    from app.ai.gateway_router import generate_access_metadata_answer
    ctx = {
        "metadata": {
            "roles_list": [
                {"name": "postgres", "is_superuser": True, "can_login": True},
                {"name": "bi_user", "is_superuser": False, "can_login": True},
            ],
            "permissions_matrix": [],
        }
    }
    ans = generate_access_metadata_answer("/list", ctx, "en")
    assert ans is not None
    assert "/list" in ans
    assert "postgres" in ans
    assert "bi_user" in ans


def test_generate_access_metadata_answer_slash_info():
    """Verify /info <role> slash command returns schema permissions."""
    from app.ai.gateway_router import generate_access_metadata_answer
    ctx = {
        "metadata": {
            "roles_list": [{"name": "bi_user"}],
            "permissions_matrix": [
                {"role_name": "bi_user", "schemas": {"mart": ["USAGE", "SELECT"]}}
            ],
        }
    }
    ans = generate_access_metadata_answer("/info bi_user", ctx, "en")
    assert ans is not None
    assert "bi_user" in ans
    assert "mart" in ans
    assert "SELECT" in ans


def test_extract_access_prefill_action_from_history():
    """Verify /create without arguments extracts username from previous conversation history."""
    from app.ai.gateway_router import extract_access_prefill_action
    ctx = {"metadata": {"roles_list": []}}
    history = [
        {"role": "user", "content": "Chúng ta có một data analyst mới tên là tran_duc cần cấp quyền xem dữ liệu mart."},
        {"role": "assistant", "content": "Chào bạn, tôi đã ghi nhận yêu cầu."},
    ]
    action = extract_access_prefill_action("/create", ctx, history=history)
    assert action is not None
    assert action.type == "prefill_form"
    assert action.form_payload["username"] == "tran_duc"
    assert action.form_payload["base_role"] == "bi_user"


def test_extract_access_spotlight_action():
    """Verify spotlight action is generated when role is inspected."""
    from app.ai.gateway_router import extract_access_spotlight_action
    ctx = {"metadata": {"roles_list": [{"name": "bi_user"}, {"name": "dlt_user"}]}}
    action = extract_access_spotlight_action("/info bi_user", ctx)
    assert action is not None
    assert action.type == "spotlight_role"
    assert action.target_tab == "rls"
    assert action.target_role == "bi_user"


def test_extract_access_prefill_action_with_user_keyword_and_role():
    """Verify /create user <name> <role> parses both username and base role."""
    from app.ai.gateway_router import extract_access_prefill_action
    ctx = {"metadata": {"roles_list": []}}
    action = extract_access_prefill_action("/create user hoang_nam dbt_user", ctx)
    assert action is not None
    assert action.form_payload["username"] == "hoang_nam"
    assert action.form_payload["base_role"] == "dbt_user"


def test_extract_workspace_prefill_action_pipeline():
    """Verify /create pipeline <name> scaffolds a YAML pipeline DAG."""
    from app.ai.gateway_router import extract_workspace_prefill_action
    ctx = {"metadata": {"dags": [], "models": [], "sources": []}}
    action = extract_workspace_prefill_action("/create pipeline crm_sync", ctx)
    assert action is not None
    assert action.type == "prefill_resource"
    assert action.path == "pipelines/crm_sync.yaml"
    assert action.form_payload["kind"] == "pipeline"
    assert action.form_payload["name"] == "crm_sync"


def test_extract_workspace_prefill_action_model_with_layer():
    """Verify /create model staging stg_leads correctly extracts layer and name."""
    from app.ai.gateway_router import extract_workspace_prefill_action
    ctx = {"metadata": {"dags": [], "models": [], "sources": []}}
    action = extract_workspace_prefill_action("/create model staging stg_leads", ctx)
    assert action is not None
    assert action.type == "prefill_resource"
    assert action.path == "transformation/staging/stg_leads.yaml"
    assert action.form_payload["kind"] == "model"
    assert action.form_payload["name"] == "stg_leads"


def test_extract_workspace_prefill_action_from_history():
    """Verify /create without arguments extracts resource name and kind from history."""
    from app.ai.gateway_router import extract_workspace_prefill_action
    ctx = {"metadata": {"dags": [], "models": [], "sources": []}}
    history = [
        {"role": "user", "content": "Chúng ta cần thêm model stg_customer_orders để làm sạch dữ liệu đơn hàng."},
        {"role": "assistant", "content": "Tôi hiểu, model này nên thuộc layer staging."},
    ]
    action = extract_workspace_prefill_action("/create", ctx, history=history)
    assert action is not None
    assert action.type == "prefill_resource"
    assert action.path == "transformation/staging/stg_customer_orders.yaml"
    assert action.form_payload["name"] == "stg_customer_orders"


def test_extract_access_grant_action_slash_grant():
    """Verify /grant <user> <entity> [role] correctly builds RLS grant action."""
    from app.ai.gateway_router import extract_access_grant_action
    ctx = {"metadata": {}}
    action = extract_access_grant_action("/grant hoang_nam CORP_HQ manager", ctx)
    assert action is not None
    assert action.type == "prefill_form"
    assert action.form_id == "grant_entity_access"
    assert action.form_payload["username"] == "hoang_nam"
    assert action.form_payload["entity_code"] == "CORP_HQ"
    assert action.form_payload["access_role"] == "manager"


def test_extract_access_grant_action_conversational():
    """Verify natural language RLS grant extraction."""
    from app.ai.gateway_router import extract_access_grant_action
    ctx = {"metadata": {}}
    action = extract_access_grant_action("Cấp quyền RLS cho user mai_anh pháp nhân STORE_VN quyền analyst", ctx)
    assert action is not None
    assert action.type == "prefill_form"
    assert action.form_id == "grant_entity_access"
    assert action.form_payload["username"] == "mai_anh"
    assert action.form_payload["entity_code"] == "STORE_VN"
    assert action.form_payload["access_role"] == "analyst"


def test_extract_access_sessions_action_slash_sessions():
    """Verify /sessions proposes instant navigation to active sessions modal."""
    from app.ai.gateway_router import extract_access_sessions_action
    ctx = {"metadata": {}}
    action = extract_access_sessions_action("/sessions", ctx)
    assert action is not None
    assert action.type == "navigate_tab"
    assert action.target_tab == "sessions"


def test_extract_access_sessions_action_leak_trigger():
    """Verify connection leak question triggers active sessions navigation."""
    from app.ai.gateway_router import extract_access_sessions_action
    ctx = {"metadata": {}}
    action = extract_access_sessions_action("Có vẻ đang có connection leak, kiểm tra active sessions giúp tôi", ctx)
    assert action is not None
    assert action.type == "navigate_tab"
    assert action.target_tab == "sessions"


def test_generate_access_metadata_answer_slash_grant():
    """Verify metadata answer for /grant describes target user and entity."""
    from app.ai.gateway_router import generate_access_metadata_answer
    ctx = {"metadata": {}}
    ans = generate_access_metadata_answer("/grant hoang_nam CORP_HQ manager", ctx, "vi")
    assert ans is not None
    assert "Row-Level Security" in ans
    assert "hoang_nam" in ans
    assert "CORP_HQ" in ans
    assert "manager" in ans


def test_generate_access_metadata_answer_slash_sessions():
    """Verify metadata answer for /sessions includes live sessions info."""
    from app.ai.gateway_router import generate_access_metadata_answer
    ctx = {"metadata": {"posture": {"live_sessions": 3}}}
    ans = generate_access_metadata_answer("/sessions", ctx, "vi")
    assert ans is not None
    assert "`3` live session(s)" in ans
    assert "Active Sessions" in ans


