"""Unit tests for AI Platform Playbook Knowledge Engine."""
import pytest
from app.ai.playbooks import PlaybookResolver, PlaybookScenario, PlaybookStep


def test_playbook_resolver_matches_provision_user_scenario_en():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="How do I create a new BI user step by step?",
    )
    assert scenario is not None
    assert isinstance(scenario, PlaybookScenario)
    assert scenario.scenario_id == "provision_bi_user"
    assert "bi_user" in scenario.deep_explanation
    assert len(scenario.step_by_step) >= 4
    # Verifies updated UI selectors
    assert any("#input-username" in s.ui_element for s in scenario.step_by_step)
    assert any("#btn-submit-create-user" in s.ui_element for s in scenario.step_by_step)


def test_playbook_resolver_matches_provision_user_scenario_vi():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="Làm thế nào để tạo user mới cho phân tích viên BI?",
    )
    assert scenario is not None
    assert scenario.scenario_id == "provision_bi_user"


def test_playbook_resolver_matches_rls_scenario_en():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="How do I configure row level security for a branch entity?",
    )
    assert scenario is not None
    assert scenario.scenario_id == "configure_rls_entity_mapping"
    assert "dim_user_entity_access" in scenario.deep_explanation
    assert any("#tab-rls-entitlements" in s.ui_element for s in scenario.step_by_step)


def test_playbook_resolver_matches_rls_scenario_vi():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="Cách phân quyền rls theo mã pháp nhân chi nhánh CORP_HQ?",
    )
    assert scenario is not None
    assert scenario.scenario_id == "configure_rls_entity_mapping"


def test_playbook_resolver_matches_audit_matrix_scenario_en():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="Audit schema permissions matrix across raw staging dwh mart",
    )
    assert scenario is not None
    assert scenario.scenario_id == "audit_privileges_matrix"
    assert any("raw" in s.action.lower() or "dwh" in s.action.lower() for s in scenario.step_by_step)


def test_playbook_resolver_matches_audit_matrix_scenario_vi():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="Soi ma trận phân quyền để kiểm tra quyền hạn các role dlt và dbt",
    )
    assert scenario is not None
    assert scenario.scenario_id == "audit_privileges_matrix"


def test_playbook_resolver_matches_manage_sessions_scenario_en():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="How can I kill a hanging database connection or terminate an idle session?",
    )
    assert scenario is not None
    assert scenario.scenario_id == "manage_active_sessions_and_leaks"
    assert any("#tab-active-sessions" in s.ui_element or "#btn-global-active-sessions" in s.ui_element for s in scenario.step_by_step)


def test_playbook_resolver_matches_manage_sessions_scenario_vi():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="Kiểm tra rò rỉ kết nối và ngắt các phiên làm việc idle thế nào?",
    )
    assert scenario is not None
    assert scenario.scenario_id == "manage_active_sessions_and_leaks"


def test_playbook_resolver_matches_inherited_role_scenario_vi():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="Kế thừa vai trò bi_user nghĩa là gì và nên chọn role nào?",
    )
    assert scenario is not None
    assert scenario.scenario_id == "explain_inherited_base_roles"


def test_playbook_resolver_fallback_to_overview():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="What can I do on this page? Give me an overview.",
    )
    assert scenario is not None
    assert scenario.scenario_id == "access_overview"
    assert len(scenario.step_by_step) >= 3
    # Check 2-pane Studio references
    assert any("sidebar" in s.action.lower() or "canvas" in s.action.lower() for s in scenario.step_by_step)


def test_playbook_resolver_fallback_to_overview_vi():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="Cho tôi xem tổng quan giao diện và hướng dẫn trang access studio",
    )
    assert scenario is not None
    assert scenario.scenario_id == "access_overview"


def test_playbook_resolver_unknown_domain():
    scenario = PlaybookResolver.match_scenario(
        domain="nonexistent_domain",
        question="Something",
    )
    assert scenario is None


def test_playbook_resolver_get_scenario_by_id():
    scenario = PlaybookResolver.get_scenario_by_id("access", "provision_bi_user")
    assert scenario is not None
    assert scenario.scenario_id == "provision_bi_user"

    not_found = PlaybookResolver.get_scenario_by_id("access", "nonexistent_scenario")
    assert not_found is None


def test_workspace_playbooks_seeded_and_searchable():
    ws_scenarios = PlaybookResolver.list_scenarios_for_domain("workspace")
    assert len(ws_scenarios) >= 3
    s_ids = [s.scenario_id for s in ws_scenarios]
    assert "scaffold_declarative_pipeline" in s_ids
    assert "review_zipper_diff_and_apply" in s_ids
    assert "rollback_failed_release" in s_ids

    # Query matching test
    matched = PlaybookResolver.match_scenario("workspace", "Làm thế nào để tạo pipeline mới bằng giao diện?")
    assert matched is not None
    assert matched.scenario_id == "scaffold_declarative_pipeline"

    matched_diff = PlaybookResolver.match_scenario("workspace", "How do I review zipper diff and apply changes?")
    assert matched_diff is not None
    assert matched_diff.scenario_id == "review_zipper_diff_and_apply"


def test_dlt_ingestion_playbooks_seeded_and_searchable():
    """Verify DLT Database & File Ingestion playbooks are registered and searchable."""
    dlt_scenarios = PlaybookResolver.list_scenarios_for_domain("ingestion")
    assert len(dlt_scenarios) == 7
    s_ids = [s.scenario_id for s in dlt_scenarios]
    assert "dlt_composite_primary_key_recipe" in s_ids
    assert "dlt_smoke_test_isolation" in s_ids
    assert "dlt_write_disposition_strategy" in s_ids
    assert "dlt_schema_evolution_disposition" in s_ids
    assert "dlt_file_format_strictness" in s_ids
    assert "dlt_file_profiling_and_type_drift" in s_ids
    assert "dlt_file_composite_key_and_glob" in s_ids

    # Query matching test for Composite PK
    matched_pk = PlaybookResolver.match_scenario("ingestion", "Cách cấu hình khóa chính kép composite primary key trong dlt source?")
    assert matched_pk is not None
    assert matched_pk.scenario_id == "dlt_composite_primary_key_recipe"
    assert any("#source-tab-yaml" in s.ui_element for s in matched_pk.step_by_step)

    # Query matching test for Smoke Test Isolation
    matched_smoke = PlaybookResolver.match_scenario("ingestion", "Chạy smoke test 100 dòng vào raw_smoke để cô lập lỗi như thế nào?")
    assert matched_smoke is not None
    assert matched_smoke.scenario_id == "dlt_smoke_test_isolation"
    assert any("#btn-run-source-test" in s.ui_element for s in matched_smoke.step_by_step)

    # Query matching test for Write Disposition
    matched_disp = PlaybookResolver.match_scenario("ingestion", "Nên chọn write disposition append vs replace hay merge cho bảng lớn?")
    assert matched_disp is not None
    assert matched_disp.scenario_id == "dlt_write_disposition_strategy"

    # Query matching test for File Format Strictness
    matched_format = PlaybookResolver.match_scenario("ingestion", "Tại sao hệ thống cấm nạp trực tiếp file excel xlsx?")
    assert matched_format is not None
    assert matched_format.scenario_id == "dlt_file_format_strictness"

    # Query matching test for File Profiling
    matched_profile = PlaybookResolver.match_scenario("ingestion", "Làm sao inspect file profile delimiter và sample rows?")
    assert matched_profile is not None
    assert matched_profile.scenario_id == "dlt_file_profiling_and_type_drift"


def test_dbt_transformation_playbooks_seeded_and_searchable():
    """Verify dbt Transformation playbooks are registered and searchable."""
    dbt_scenarios = PlaybookResolver.list_scenarios_for_domain("dbt")
    assert len(dbt_scenarios) == 3
    s_ids = [s.scenario_id for s in dbt_scenarios]
    assert "dbt_four_layer_architecture" in s_ids
    assert "dbt_incremental_strategy_and_indexes" in s_ids
    assert "dbt_safe_model_preview_guardrail" in s_ids

    # 1. 4-Layer Architecture query match
    matched_arch = PlaybookResolver.match_scenario("dbt", "Quy chuẩn kiến trúc 4 layer raw staging dwh mart và cấm intermediate?")
    assert matched_arch is not None
    assert matched_arch.scenario_id == "dbt_four_layer_architecture"
    assert any("intermediate" in g for g in matched_arch.guardrails)

    # 2. Incremental & Indexes query match
    matched_inc = PlaybookResolver.match_scenario("dbt", "Cách cấu hình incremental unique_key và PostgreSQL btree brin indexes trong dbt?")
    assert matched_inc is not None
    assert matched_inc.scenario_id == "dbt_incremental_strategy_and_indexes"

    # 3. Safe Preview & Banned dbt --empty query match
    matched_prev = PlaybookResolver.match_scenario("dbt", "Tại sao cấm chạy dbt --empty trên bảng table và làm sao preview an toàn limit 5?")
    assert matched_prev is not None
    assert matched_prev.scenario_id == "dbt_safe_model_preview_guardrail"
    assert any("dbt --empty" in g for g in matched_prev.guardrails)


def test_pipelines_playbooks_seeded_and_searchable():
    """Verify Airflow Pipelines playbooks are registered and searchable."""
    pipeline_scenarios = PlaybookResolver.list_scenarios_for_domain("pipelines")
    assert len(pipeline_scenarios) == 4
    s_ids = [s.scenario_id for s in pipeline_scenarios]
    assert "airflow_task_failure_triage" in s_ids
    assert "airflow_schedule_catchup_blueprint" in s_ids
    assert "airflow_dlt_dbt_chain_coordination" in s_ids
    assert "airflow_sla_and_notification_setup" in s_ids

    # 1. Task Failure Triage
    matched_triage = PlaybookResolver.match_scenario("pipelines", "Làm sao đọc log và triage khi task dbt_build trong dag bị failed?")
    assert matched_triage is not None
    assert matched_triage.scenario_id == "airflow_task_failure_triage"
    assert any("#dag-tab-runs" in s.ui_element for s in matched_triage.step_by_step)

    # 2. Schedule Catchup
    matched_sched = PlaybookResolver.match_scenario("pipelines", "Cấu hình lịch cron và tại sao phải tắt catchup false để tránh dồn nén runs?")
    assert matched_sched is not None
    assert matched_sched.scenario_id == "airflow_schedule_catchup_blueprint"
    assert any("catchup" in g.lower() for g in matched_sched.guardrails)

    # 3. Pipeline Chain Coordination
    matched_chain = PlaybookResolver.match_scenario("pipelines", "Giải thích thứ tự thực thi [dlt] >> dbt >> refresh_notify với all_done")
    assert matched_chain is not None
    assert matched_chain.scenario_id == "airflow_dlt_dbt_chain_coordination"

    # 4. SLA setup
    matched_sla = PlaybookResolver.match_scenario("pipelines", "Cấu hình execution timeout và SLA thông báo lỗi cho pipeline")
    assert matched_sla is not None
    assert matched_sla.scenario_id == "airflow_sla_and_notification_setup"


def test_postgres_playbooks_seeded_and_searchable():
    """Verify PostgreSQL database explorer playbooks are registered and searchable."""
    pg_scenarios = PlaybookResolver.list_scenarios_for_domain("postgres")
    assert len(pg_scenarios) == 4
    s_ids = [s.scenario_id for s in pg_scenarios]
    assert "postgres_schema_layer_topology" in s_ids
    assert "postgres_table_bloat_vacuum_strategy" in s_ids
    assert "postgres_connection_pool_tuning" in s_ids
    assert "postgres_ddl_migration_safeguards" in s_ids

    # 1. 4-Layer Schema Topology
    matched_top = PlaybookResolver.match_scenario("postgres", "Giải thích kiến trúc phân tầng 4 layers raw, staging, dwh, mart trong database")
    assert matched_top is not None
    assert matched_top.scenario_id == "postgres_schema_layer_topology"
    assert any("#schema-tree-node" in s.ui_element for s in matched_top.step_by_step)

    # 2. Table Bloat & VACUUM
    matched_bloat = PlaybookResolver.match_scenario("postgres", "Kiểm tra tỷ lệ dead tuples và khuyến nghị VACUUM ANALYZE cho bảng")
    assert matched_bloat is not None
    assert matched_bloat.scenario_id == "postgres_table_bloat_vacuum_strategy"
    assert any("VACUUM FULL" in g for g in matched_bloat.guardrails)

    # 3. Connection Pool & Leaks
    matched_pool = PlaybookResolver.match_scenario("postgres", "Giám sát idle in transaction và phòng chống connection leak trong pool")
    assert matched_pool is not None
    assert matched_pool.scenario_id == "postgres_connection_pool_tuning"

    # 4. DDL Safeguards
    matched_ddl = PlaybookResolver.match_scenario("postgres", "Làm sao thêm cột mới hoặc sửa DDL table an toàn không gây downtime?")
    assert matched_ddl is not None
    assert matched_ddl.scenario_id == "postgres_ddl_migration_safeguards"
    assert any("#table-tab-ddl" in s.ui_element for s in matched_ddl.step_by_step)


def test_vectors_playbooks_seeded_and_searchable():
    """Verify pgvector Knowledge & Embeddings playbooks are registered and searchable."""
    vectors_scenarios = PlaybookResolver.list_scenarios_for_domain("vectors")
    assert len(vectors_scenarios) == 4
    s_ids = [s.scenario_id for s in vectors_scenarios]
    assert "vector_hnsw_index_optimization" in s_ids
    assert "vector_distance_metric_selection" in s_ids
    assert "vector_profile_sync_lifecycle" in s_ids
    assert "vector_chunking_dimension_rules" in s_ids

    # 1. HNSW Index Optimization
    matched_hnsw = PlaybookResolver.match_scenario("vectors", "Làm sao tối ưu HNSW index cho vector cosine ops với m=16?")
    assert matched_hnsw is not None
    assert matched_hnsw.scenario_id == "vector_hnsw_index_optimization"
    assert any("#vector-tab-schema" in s.ui_element for s in matched_hnsw.step_by_step)

    # 2. Distance Metric Selection
    matched_metric = PlaybookResolver.match_scenario("vectors", "So sánh khoảng cách Cosine similarity vs L2 Euclidean vs Inner Product")
    assert matched_metric is not None
    assert matched_metric.scenario_id == "vector_distance_metric_selection"

    # 3. Profile Sync Lifecycle
    matched_sync = PlaybookResolver.match_scenario("vectors", "Quy trình đồng bộ vector embeddings qua Airflow pipeline và source fingerprint")
    assert matched_sync is not None
    assert matched_sync.scenario_id == "vector_profile_sync_lifecycle"

    # 4. Chunking & Dimension Rules
    matched_chunk = PlaybookResolver.match_scenario("vectors", "Quy tắc chia đoạn chunking và khớp dimension 1536 với embedding model")
    assert matched_chunk is not None
    assert matched_chunk.scenario_id == "vector_chunking_dimension_rules"





