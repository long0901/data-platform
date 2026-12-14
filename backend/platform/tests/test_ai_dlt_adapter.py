import pytest
from app.ai.contracts import ProposedAction
from app.ai.adapters.base import get_domain_adapter, DomainAssistantAdapter
from app.ai.adapters.dlt_adapter import DltAssistantAdapter


def test_dlt_adapter_protocol_compliance():
    """Verify DltAssistantAdapter implements DomainAssistantAdapter protocol."""
    adapter = DltAssistantAdapter()
    assert isinstance(adapter, DomainAssistantAdapter)
    assert adapter.domain == "ingestion"


def test_dlt_adapter_context_resolution():
    """Verify DltAssistantAdapter extracts sources metadata with zero raw data leakage."""
    adapter = DltAssistantAdapter()
    ctx = adapter.resolve_context(question="Kiểm tra các nguồn ingestion")
    assert ctx["domain"] == "ingestion"
    assert ctx["data_access_mode"] == "metadata_only"
    assert "sources" in ctx["metadata"]
    assert isinstance(ctx["metadata"]["sources"], list)
    assert adapter.get_queried_tables(ctx) == []


def test_dlt_adapter_slash_command_list():
    """Verify /list renders structured markdown list of active database sources."""
    adapter = DltAssistantAdapter()
    mock_ctx = {
        "domain": "ingestion",
        "data_access_mode": "metadata_only",
        "metadata": {
            "sources": [
                {
                    "name": "pos_mysql",
                    "source_type": "mysql",
                    "table": "raw.pos_orders",
                    "primary_key": "id, _legal_entity",
                    "write_disposition": "merge",
                },
                {
                    "name": "crm_postgres",
                    "source_type": "postgres",
                    "table": "raw.crm_leads",
                    "primary_key": "lead_id",
                    "write_disposition": "append",
                },
            ]
        },
    }
    answer = adapter.resolve_command("/list", mock_ctx, lang="vi")
    assert answer is not None
    assert "pos_mysql" in answer
    assert "crm_postgres" in answer
    assert "Danh Sách Nguồn Dữ Liệu" in answer


def test_dlt_adapter_slash_command_info():
    """Verify /info <source> provides deep inspection of connection and primary keys."""
    adapter = DltAssistantAdapter()
    mock_ctx = {
        "domain": "ingestion",
        "data_access_mode": "metadata_only",
        "metadata": {
            "sources": [
                {
                    "name": "pos_mysql",
                    "source_type": "mysql",
                    "table": "raw.pos_orders",
                    "primary_key": "id, _legal_entity",
                    "write_disposition": "merge",
                }
            ]
        },
    }
    answer = adapter.resolve_command("/info pos_mysql", mock_ctx, lang="vi")
    assert answer is not None
    assert "pos_mysql" in answer
    assert "mysql" in answer
    assert "id, _legal_entity" in answer
    assert "merge" in answer


def test_dlt_adapter_slash_command_test_smoke_isolation():
    """Verify /test <source> explains isolated smoke testing into raw_smoke schema."""
    adapter = DltAssistantAdapter()
    mock_ctx = {
        "domain": "ingestion",
        "data_access_mode": "metadata_only",
        "metadata": {
            "sources": [{"name": "pos_mysql", "source_type": "mysql", "table": "raw.pos_orders"}]
        },
    }
    answer = adapter.resolve_command("/test pos_mysql", mock_ctx, lang="vi")
    assert answer is not None
    assert "raw_smoke" in answer
    assert "100" in answer
    assert "pos_mysql" in answer


def test_dlt_adapter_validate_action():
    """Verify validate_action normalizes target_tab for spotlight_source."""
    adapter = DltAssistantAdapter()
    action = ProposedAction(
        type="spotlight_source",
        target_tab="invalid_tab_name",
        label="Focus source",
    )
    validated = adapter.validate_action(action)
    assert validated.target_tab in ("overview", "preview", "yaml", "execution", "packages", "files")


def test_dlt_adapter_slash_command_files():
    """Verify /files lists landing zone files."""
    adapter = DltAssistantAdapter()
    mock_ctx = {
        "domain": "ingestion",
        "data_access_mode": "metadata_only",
        "metadata": {
            "landing_files": [
                {
                    "filename": "orders_2026.csv",
                    "format": "CSV",
                    "size_formatted": "1.2 MB",
                    "matched_source": "sales_filesystem",
                }
            ]
        },
    }
    answer = adapter.resolve_command("/files", mock_ctx, lang="vi")
    assert answer is not None
    assert "orders_2026.csv" in answer
    assert "1.2 MB" in answer
    assert "sales_filesystem" in answer


def test_dlt_adapter_slash_command_info_landing_file():
    """Verify /info <file> returns file metadata inspection."""
    adapter = DltAssistantAdapter()
    mock_ctx = {
        "domain": "ingestion",
        "data_access_mode": "metadata_only",
        "metadata": {
            "landing_files": [
                {
                    "filename": "orders_2026.csv",
                    "format": "CSV",
                    "size_formatted": "1.2 MB",
                    "matched_source": "sales_filesystem",
                }
            ]
        },
    }
    answer = adapter.resolve_command("/info orders_2026.csv", mock_ctx, lang="vi")
    assert answer is not None
    assert "orders_2026.csv" in answer
    assert "CSV" in answer
    assert "1.2 MB" in answer


def test_dlt_adapter_slash_command_info_disallow_xlsx():
    """Verify /info <file.xlsx> triggers format strictness warning."""
    adapter = DltAssistantAdapter()
    mock_ctx = {
        "domain": "ingestion",
        "data_access_mode": "metadata_only",
        "metadata": {"landing_files": []},
    }
    answer = adapter.resolve_command("/info legacy_data.xlsx", mock_ctx, lang="vi")
    assert answer is not None
    assert "CẢNH BÁO QUY CHUẨN ĐỊNH DẠNG" in answer
    assert "không cho phép nạp trực tiếp file Excel (.xlsx)" in answer


def test_dlt_adapter_slash_command_profile():
    """Verify /profile <file> returns structural profile."""
    adapter = DltAssistantAdapter()
    mock_ctx = {
        "domain": "ingestion",
        "data_access_mode": "metadata_only",
        "metadata": {
            "landing_files": [
                {"filename": "orders_2026.parquet", "format": "Parquet", "size_formatted": "450 KB"}
            ]
        },
    }
    answer = adapter.resolve_command("/profile orders_2026.parquet", mock_ctx, lang="vi")
    assert answer is not None
    assert "orders_2026.parquet" in answer
    assert "Parquet" in answer
    assert "Delimiter" in answer


def test_dlt_adapter_validate_landing_file_actions():
    """Verify landing file actions (spotlight, inspect, prefill) are validated."""
    adapter = DltAssistantAdapter()

    # 1. Spotlight landing file
    act_spotlight = ProposedAction(
        type="spotlight_landing_file",
        file_name="orders.csv",
        label="Spotlight File",
    )
    val_spotlight = adapter.validate_action(act_spotlight)
    assert val_spotlight.target_tab == "files"

    # 2. Inspect file profile
    act_inspect = ProposedAction(
        type="inspect_file_profile",
        file_name="orders.csv",
        label="Inspect Profile",
    )
    val_inspect = adapter.validate_action(act_inspect)
    assert val_inspect.target_tab == "preview"

    # 3. Prefill file source
    act_prefill = ProposedAction(
        type="prefill_file_source",
        form_payload={"file_glob": "sales/*.csv"},
        label="Prefill File Source",
    )
    val_prefill = adapter.validate_action(act_prefill)
    assert val_prefill.target_tab == "files"
    assert val_prefill.form_payload["source_type"] == "filesystem"


def test_extract_dlt_spotlight_action_zero_filesystem_and_no_blind_fallback():
    """Verify that extract_dlt_spotlight_action never targets filesystem landing sources

    and returns None instead of blind-fallbacking to sources[0] when no database source is mentioned.
    """
    from app.ai.gateway_router import extract_dlt_spotlight_action

    context_with_filesystem_first = {
        "metadata": {
            "sources": [
                {"name": "filesystem_sales_targets", "source_type": "filesystem"},
                {"name": "pos_mysql", "source_type": "mysql"},
            ]
        }
    }

    # Case 1: Generic question with no source mentioned -> MUST NOT fallback to sources[0] ("filesystem_sales_targets")
    act_generic = extract_dlt_spotlight_action("Làm thế nào để cấu hình composite primary key?", context_with_filesystem_first)
    assert act_generic is None

    # Case 2: Only filesystem sources present -> MUST return None
    context_filesystem_only = {
        "metadata": {
            "sources": [
                {"name": "filesystem_sales_targets", "source_type": "filesystem"}
            ]
        }
    }
    act_fs = extract_dlt_spotlight_action("Thông tin nguồn dữ liệu", context_filesystem_only)
    assert act_fs is None

    # Case 3: Explicitly mentions database source "pos_mysql" -> returns spotlight for "pos_mysql"
    act_db = extract_dlt_spotlight_action("Xem chi tiết nguồn pos_mysql", context_with_filesystem_first)
    assert act_db is not None
    assert act_db.source_name == "pos_mysql"
    assert act_db.type == "spotlight_source"
