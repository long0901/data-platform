"""Seed data and Golden Blueprint scenarios for Platform Page Playbooks.

Contains authoritative reference operational scenarios for the Database Access Studio (/postgres/access).
Updated to align 100% with the 2-pane Studio layout, unified user creation modal, inline RLS forms, and active session monitoring.
"""

from __future__ import annotations

from typing import Any

ACCESS_PLAYBOOK_SCENARIOS: list[dict[str, Any]] = [
    {
        "domain": "access",
        "scenario_id": "access_overview",
        "title": "Database Access Governance Overview & Page Map",
        "ui_tab": "canvas",
        "trigger_keywords": [
            "overview",
            "tong quan",
            "giao dien",
            "layout",
            "page map",
            "how does this page work",
            "access page",
            "access studio",
            "architecture",
            "posture",
            "where do i start",
            "general guide",
            "cach dung",
            "huong dan trang",
        ],
        "summary": "Full layout guide and architectural overview of the 2-Pane Access Studio. Explains the Master Roles sidebar, interactive RLS Lineage Canvas, and dual operational tabs (RLS Scope Entitlements & Active Sessions).",
        "step_by_step": [
            {
                "step": 1,
                "action": "Inspect the Access Governance Posture banner and quick stats at the bottom sidebar.",
                "ui_element": "Live Sessions & Posture Status (#access-posture-banner, #btn-global-active-sessions)",
                "tip": "Check live metrics: Active Roles count, Custom Roles, Live Sessions indicator, and credential status.",
            },
            {
                "step": 2,
                "action": "Browse the left Master Sidebar (ROLES & IDENTITIES) to select database identities.",
                "ui_element": "Master Roles Sidebar (#sidebar-roles-identities)",
                "tip": "Roles are grouped into CUSTOM USERS (data analysts, reporting accounts) and SYSTEM ROLES (dlt_user, dbt_user, bi_user, postgres).",
            },
            {
                "step": 3,
                "action": "Inspect the central Role Access Lineage Canvas.",
                "ui_element": "Access Lineage Graph (#access-lineage-graph)",
                "tip": "Visualizes the role's path from identity node to permitted schema layers (DWH, MART) and Row-Level Security scopes with protected table counts.",
            },
            {
                "step": 4,
                "action": "Switch between the two operational tabs below the canvas for detailed management.",
                "ui_element": "Operational Tabs (#tab-rls-entitlements, #tab-active-sessions)",
                "tip": "Tab 1 'RLS Scope Entitlements' manages legal entity access and table lists; Tab 2 'Active Sessions' monitors real-time connections.",
            },
            {
                "step": 5,
                "action": "Use top header actions for provisioning or audit.",
                "ui_element": "Header Actions (#new-user-btn, #btn-global-ai-assistant)",
                "tip": "Click '+ New' to open the unified user creation modal or ask the DE Platform Assistant for guided actions.",
            },
        ],
        "deep_explanation": (
            "PostgreSQL 18 DWH enforces strict least-privilege role separation across 4 schema layers. "
            "ELT pipelines utilize dedicated service accounts (dlt_user for ingestion into raw, dbt_user for transformation, "
            "and airflow_user for metadata). External BI analysts and reporting tools connect through accounts inheriting "
            "from the bi_user base role, strictly isolating them from volatile raw tables and unmasked staging data."
        ),
        "guardrails": [
            "Never grant SUPERUSER or CREATE ROLE permissions to reporting or analytics users.",
            "Protected system roles (postgres, platform_user, airflow_user, dlt_user, dbt_user, bi_user) cannot be dropped or modified.",
            "All operations observe metadata-only isolation; zero raw database rows are displayed in the governance interface.",
        ],
    },
    {
        "domain": "access",
        "scenario_id": "provision_bi_user",
        "title": "Provision a New BI Reporting Database User",
        "ui_tab": "canvas",
        "trigger_keywords": [
            "create user",
            "tao user",
            "them user",
            "tao tai khoan",
            "provision",
            "how to provision",
            "reporting user",
            "bi reporting user",
            "add user",
            "new user",
            "bi user",
            "analyst",
            "password",
            "credential",
            "create database user",
            "grant user",
            "bi_user",
            "tao nguoi dung",
            "khoi tao user",
        ],
        "summary": "Step-by-step recipe for provisioning a dedicated database user for BI analysts or dashboard tools (Metabase, Superset, Tableau) with inherited read_only_mart privileges.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Click the '+ New' button located in the ROLES & IDENTITIES sidebar header.",
                "ui_element": "New User Button (#new-user-btn, #btn-create-user)",
                "tip": "Opens the 'Create Database User' unified modal dialog.",
            },
            {
                "step": 2,
                "action": "Enter a valid username in the 'Username *' field.",
                "ui_element": "Username Input (#input-username)",
                "tip": "Username must start with a letter, be 3-63 characters, and contain only letters, numbers, and underscores (e.g. analyst_lead).",
            },
            {
                "step": 3,
                "action": "(Optional) Specify an expiration date in 'Expiration Date (Optional)'.",
                "ui_element": "Expiration Date Input (#input-valid-until)",
                "tip": "Recommended for contract analysts or temporary auditing accounts. Access automatically revokes after the date.",
            },
            {
                "step": 4,
                "action": "Configure '2. SCHEMA LAYER ACCESS' checkboxes.",
                "ui_element": "Layer Checkboxes (dwh, mart)",
                "tip": "Analysts require access strictly to curated reporting layers (dwh and mart). Raw and staging remain locked.",
            },
            {
                "step": 5,
                "action": "(Optional) Assign initial Row-Level Security (RLS) legal entities in '3. ROW-LEVEL SECURITY SCOPE (RLS)'.",
                "ui_element": "RLS Scope Checkboxes & Custom Code Input",
                "tip": "Select branches (e.g. LE_VN01) or enter custom JIT entity codes to restrict rows to matching operating branches.",
            },
            {
                "step": 6,
                "action": "Click 'Create & Provision User' to submit.",
                "ui_element": "Submit Button (#btn-submit-create-user)",
                "tip": "The backend creates the role with a secure server-generated 24-character password and displays one-time credentials.",
            },
        ],
        "deep_explanation": (
            "Granting the 'bi_user' base role ensures analytical queries can only read validated business marts. "
            "Direct access to 'raw', 'staging', and 'dwh' layers is blocked at the PostgreSQL engine level, preventing "
            "unauthorized schema tampering, read-after-write anomalies during dbt builds, and accidental exposure of raw PII."
        ),
        "guardrails": [
            "Usernames cannot conflict with PostgreSQL reserved keywords or protected system roles.",
            "Passwords are never logged or stored; they must be provided to the user upon initial creation.",
            "The platform enforces least-privilege defaults (dwh and mart read-only) from the UI to prevent privilege escalation.",
        ],
    },
    {
        "domain": "access",
        "scenario_id": "explain_inherited_base_roles",
        "title": "PostgreSQL Role Inheritance & Inherited Base Roles in Data Platform",
        "ui_tab": "canvas",
        "trigger_keywords": [
            "inherited base role",
            "base role",
            "vai tro co so",
            "role inheritance",
            "role ke thua",
            "inherited",
            "which role for analyst",
            "bi_user",
            "dlt_user",
            "dbt_user",
            "base role meaning",
            "chon role gi",
            "chon role nao",
            "chọn role nào",
            "tao user chon role gi",
            "inherited base role la gi",
            "giai thich inherited base role",
            "what is inherited base role",
            "inherited role",
            "role meaning",
            "phan biet cac role",
            "kế thừa vai trò",
            "ke thua vai tro",
            "kế thừa role",
            "ke thua role",
            "kế thừa",
            "ke thua",
        ],
        "summary": "Architectural explanation of PostgreSQL 18 Role Inheritance and comprehensive guidance on selecting the appropriate Inherited Base Role when provisioning database users in Data Platform.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Open the user creation modal by clicking the '+ New' button in the ROLES & IDENTITIES sidebar.",
                "ui_element": "New User Button (#new-user-btn)",
                "tip": "Available at the top of the ROLES & IDENTITIES sidebar on /postgres/access.",
            },
            {
                "step": 2,
                "action": "Review the role hierarchy in PostgreSQL 18.",
                "ui_element": "Roles List & Access Canvas",
                "tip": "In PostgreSQL, roles inherit permissions from parent roles via the IN ROLE clause.",
            },
            {
                "step": 3,
                "action": "Select 'bi_user' from the Base Role Template dropdown (#select-base-role) as the baseline for analysts and BI tools.",
                "ui_element": "Base Role Template Dropdown (#select-base-role)",
                "tip": "RECOMMENDED FOR ANALYSTS: Automatically grants USAGE on schema 'mart' and SELECT on all curated reporting models.",
            },
            {
                "step": 4,
                "action": "Verify pipeline isolation: dlt_user, dbt_user, and airflow_user are dedicated service roles.",
                "ui_element": "SYSTEM ROLES Group",
                "tip": "Human analysts should never inherit pipeline service accounts.",
            },
        ],
        "deep_explanation": (
            "In PostgreSQL and the Data Platform architecture, 'Role Inheritance' (via the IN ROLE clause) "
            "allows newly created accounts to automatically inherit pre-configured privileges and access controls from an "
            "platform base role without requiring manual grant statements on individual tables or schemas.\n\n"
            "The platform enforces strict least-privilege role boundaries across the 4 data layers:\n"
            "1. bi_user (Read-only mart access) — MANDATORY BASELINE FOR ANALYSTS & BI TOOLS: Provides SELECT access strictly "
            "to the 'mart' analytical layer. Direct access to volatile raw tables ('raw'), unmasked staging data ('staging'), "
            "and intermediate warehouse models ('dwh') is blocked, preventing data tampering, PII leaks, and lock contention.\n"
            "2. dlt_user — Dedicated pipeline identity with write privileges into schema 'raw' for ELT ingestion.\n"
            "3. dbt_user — Data modeling identity with read access to 'raw' and DDL/DML privileges in 'staging', 'dwh', and 'mart'.\n"
            "4. monitoring_user — Observability account inheriting 'pg_monitor' for metrics scrapers (e.g. Prometheus Postgres Exporter).\n"
            "5. platform_user & postgres — System service account and Superuser identity, strictly protected and never granted to human analysts.\n\n"
            "Conclusion: When creating a user for an analyst or BI tool, always choose 'bi_user (Read-only mart access)'."
        ),
        "guardrails": [
            "Never grant SUPERUSER or CREATEROLE to analytics or reporting accounts.",
            "Analysts must inherit strictly from 'bi_user' to uphold zero raw data exposure policies.",
            "All credential generation is handled server-side with zero plaintext password storage in logs or databases.",
        ],
    },
    {
        "domain": "access",
        "scenario_id": "audit_privileges_matrix",
        "title": "Audit Layer Permissions Matrix & Verify Zero Privilege Leaks",
        "ui_tab": "canvas",
        "trigger_keywords": [
            "matrix",
            "permission",
            "schema",
            "audit",
            "privilege",
            "raw",
            "staging",
            "dwh",
            "mart",
            "leak",
            "inspect",
            "rights",
            "access level",
            "ma tran",
            "phan quyen",
            "kiem tra quyen",
            "soi ma tran",
        ],
        "summary": "How to audit and verify that role privileges conform to the 4-tier layer isolation model (raw -> staging -> dwh -> mart) with zero cross-layer privilege creep.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Use the AI Assistant Drawer command '/info <role>' or trigger Spotlight Matrix Action.",
                "ui_element": "AI Assistant Drawer (#btn-global-ai-assistant, #btn-spotlight-matrix)",
                "tip": "Directly highlights the role's privilege row on the Permissions Matrix.",
            },
            {
                "step": 2,
                "action": "Review the matrix columns representing the 4 architecture layers: raw, staging, dwh, mart.",
                "ui_element": "Permissions Matrix Grid",
                "tip": "Verify each role's privileges against its operational responsibility.",
            },
            {
                "step": 3,
                "action": "Verify 'dlt_user' isolation: Must have USAGE, CREATE on 'raw', but NO privileges on 'staging', 'dwh', or 'mart'.",
                "ui_element": "Matrix Row: dlt_user",
                "tip": "Ensures the ingestion engine cannot accidentally overwrite transformed data.",
            },
            {
                "step": 4,
                "action": "Verify 'dbt_user' privileges: Must have SELECT on 'raw', and full build rights (USAGE, CREATE) on 'staging', 'dwh', 'mart'.",
                "ui_element": "Matrix Row: dbt_user",
                "tip": "Ensures dbt can read landed ELT data and materialize downstream models.",
            },
            {
                "step": 5,
                "action": "Verify 'bi_user' and reporting analysts: Must ONLY have USAGE on schema 'mart' and SELECT on mart tables.",
                "ui_element": "Matrix Row: bi_user",
                "tip": "Zero privileges on raw, staging, and dwh schemas is the required state.",
            },
        ],
        "deep_explanation": (
            "The 4-tier layer architecture enforces data governance by design. Ingestion processes own raw landing zones, "
            "transformation pipelines own staging and dwh business logic, and consuming tools only interface with stable marts. "
            "The Permissions Matrix provides continuous proof of non-repudiation and audit readiness for SOC2 / ISO 27001."
        ),
        "guardrails": [
            "Do not execute ad-hoc GRANT statements outside of platform migration scripts.",
            "If an anomalous permission is detected, review pg_roles and pg_shdescription.",
            "Custom analytical roles inherit permissions from 'bi_user' and must mirror its schema restrictions.",
        ],
    },
    {
        "domain": "access",
        "scenario_id": "configure_rls_entity_mapping",
        "title": "Configure Row-Level Security (RLS) & Multi-Tenant Entity Scope",
        "ui_tab": "canvas",
        "trigger_keywords": [
            "rls",
            "row level security",
            "entity",
            "branch",
            "tenant",
            "dim_user_entity_access",
            "mapping",
            "scope",
            "filter",
            "legal entity",
            "grant entity",
            "phap nhan",
            "phan quyen rls",
            "cap quyen rls",
            "chi nhanh",
            "ent-001",
            "corp_hq",
        ],
        "summary": "How to restrict database users to specific business branches or legal entities using PostgreSQL Row-Level Security (RLS), the dim_user_entity_access mapping table, and the inline RLS grant form.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Select the target user under 'CUSTOM USERS' in the ROLES & IDENTITIES sidebar.",
                "ui_element": "Custom User Item (#sidebar-roles-identities)",
                "tip": "Loads the 360 User Profile and RLS access lineage in the central canvas.",
            },
            {
                "step": 2,
                "action": "Select the 'RLS Scope Entitlements' tab below the canvas.",
                "ui_element": "RLS Scope Entitlements Tab (#tab-rls-entitlements)",
                "tip": "Displays current legal entity mappings and the inline 'Grant Operating Entity' form.",
            },
            {
                "step": 3,
                "action": "Under 'Grant Operating Entity', select a registered branch or type a JIT entity code.",
                "ui_element": "Directory Entity Dropdown / Or Custom Code (JIT) Input",
                "tip": "Choose from directory entities (e.g. LE_VN01) or enter ad-hoc codes (e.g. CORP_HQ, BRANCH_DANANG).",
            },
            {
                "step": 4,
                "action": "Select the Access Role level (viewer, analyst, or manager) and add optional notes.",
                "ui_element": "Access Role Selector & Notes Input",
                "tip": "'viewer' provides read-only dashboards, 'analyst' allows ad-hoc queries, 'manager' enables full branch reporting.",
            },
            {
                "step": 5,
                "action": "Click 'Grant Operating Entity' to persist the RLS mapping.",
                "ui_element": "Grant Entity Button (#btn-submit-rls-grant)",
                "tip": "Updates dwh.dim_user_entity_access immediately. PostgreSQL RLS policies take effect on the user's next analytical query.",
            },
            {
                "step": 6,
                "action": "Click the entity accordion to expand and inspect protected mart tables restricted by this policy.",
                "ui_element": "Entity Code Accordion (e.g. #accordion-CORP_HQ)",
                "tip": "Lists specific mart models (e.g. mart_sales_performance, mart_financial_summary) governed by RLS.",
            },
        ],
        "deep_explanation": (
            "Data Platform utilizes declarative PostgreSQL Row-Level Security. Reporting models in the 'mart' schema that contain "
            "multi-entity data include a security policy joining against 'dwh.dim_user_entity_access' where username = SESSION_USER. "
            "When an analyst connects, PostgreSQL transparently filters out rows belonging to unassigned branches at the query planner level. "
            "If a user has no active mapping, 0 rows are returned without raising an SQL error."
        ),
        "guardrails": [
            "Superusers automatically bypass Row-Level Security. Always enforce connecting as a non-superuser BI role.",
            "Never apply entity restrictions to ETL pipeline service accounts (dbt_user, airflow_user) as they need cross-entity visibility to compute global summaries.",
            "Revoking an entity grant takes effect on the user's next transaction.",
        ],
    },
    {
        "domain": "access",
        "scenario_id": "manage_active_sessions_and_leaks",
        "title": "Monitor Live Database Sessions & Terminate Connection Leaks",
        "ui_tab": "canvas",
        "trigger_keywords": [
            "session",
            "active connection",
            "kill",
            "terminate",
            "leak",
            "pid",
            "idle in transaction",
            "block",
            "hang",
            "stuck",
            "connection count",
            "ro ri",
            "phien lam viec",
            "ngat ket noi",
            "ket noi active",
            "xu ly leak",
        ],
        "summary": "How to inspect live client connections, identify long-running or idle-in-transaction queries, and safely terminate orphan sessions by PID.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Switch to the 'Active Sessions' tab below the canvas, OR click the 'LIVE SESSIONS' indicator in the sidebar footer.",
                "ui_element": "Active Sessions Tab (#tab-active-sessions) / Global Sessions (#btn-global-active-sessions)",
                "tip": "Opens the real-time session monitor or launches the 'PostgreSQL Active Sessions' modal dialog.",
            },
            {
                "step": 2,
                "action": "Filter and inspect active sessions by state: All, Active, or Slow > 5s.",
                "ui_element": "Session Filter Tabs (All, Active, Slow > 5s)",
                "tip": "Look for sessions in 'idle in transaction' state or running longer than 5 seconds that hold table locks.",
            },
            {
                "step": 3,
                "action": "Review session metadata: PID, Username, Client IP, Application Name, Duration, and Query text.",
                "ui_element": "Sessions Table (#table-active-sessions)",
                "tip": "Confirms which ad-hoc client or BI tool originated the query before terminating.",
            },
            {
                "step": 4,
                "action": "Click 'Terminate Session' (or send '/sessions' command via AI Assistant) to terminate a stuck PID.",
                "ui_element": "Terminate Button (#btn-terminate-pid)",
                "tip": "Backend safely executes SELECT pg_terminate_backend(:pid) to release locks and free connection pool slots.",
            },
        ],
        "deep_explanation": (
            "Clients that leave transactions open ('idle in transaction') hold table-level locks that prevent dbt from replacing "
            "tables during transformation builds. They also consume PostgreSQL max_connections slots. Data Platform provides "
            "monitored session termination without needing root shell access or raw psql."
        ),
        "guardrails": [
            "Never terminate connections belonging to 'platform_api' or 'airflow_scheduler' while batch pipelines are executing.",
            "Verify the 'Application Name' column (e.g. DBeaver, Tableau) before terminating to ensure it is an ad-hoc query.",
        ],
    },
]

WORKSPACE_PLAYBOOK_SCENARIOS: list[dict[str, Any]] = [
    {
        "domain": "workspace",
        "scenario_id": "scaffold_declarative_pipeline",
        "title": "Scaffold & Configure Declarative Pipeline in Workspace Studio",
        "ui_tab": "bundle",
        "trigger_keywords": [
            "tạo pipeline mới",
            "tao pipeline",
            "scaffold pipeline",
            "thêm pipeline",
            "them pipeline",
            "add pipeline",
            "create pipeline",
            "declarative pipeline",
            "pipeline yaml",
            "dag",
            "tao dag",
            "tạo dag",
            "pipeline moi",
        ],
        "summary": "Step-by-step guidance for declaring, scaffolding, and configuring an Airflow 3 batch pipeline in the declarative workspace bundle.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Click the '+ New Resource' button in the PIPELINES sidebar category.",
                "ui_element": "Add Pipeline Button (#btn-add-resource-pipelines)",
                "tip": "Opens the Create Resource dialog with pipeline templates pre-selected.",
            },
            {
                "step": 2,
                "action": "Enter the resource name and select 'Pipeline' as kind.",
                "ui_element": "Resource Name Input (#input-resource-name)",
                "tip": "Pipeline file will be saved under pipelines/<name>.yaml.",
            },
            {
                "step": 3,
                "action": "Configure the cron schedule and dependency list in YAML format.",
                "ui_element": "Monaco Editor (#workspace-monaco-editor)",
                "tip": "Declare upstream dlt_sources and downstream dbt_models for automated DAG construction.",
            },
            {
                "step": 4,
                "action": "Click 'Quick Plan' or save file to generate a declarative Zipper Diff.",
                "ui_element": "Quick Plan Banner (#workspace-quick-plan-banner)",
                "tip": "Validates YAML syntax and verifies that all referenced sources and models exist.",
            },
        ],
        "deep_explanation": (
            "In Data Platform, batch workflows are not written as imperative Python Airflow DAG files directly. "
            "Instead, engineers declare pipelines in concise YAML specifications under pipelines/. The system compiles "
            "them into Airflow 3 LocalExecutor DAGs with automated [dlt_sources] >> dbt_build >> refresh_notify dependency graphs."
        ),
        "guardrails": [
            "All pipeline definitions must reside strictly under 'pipelines/' directory.",
            "Schedule expressions must adhere to standard 5-part cron syntax or standard presets (@daily, @hourly).",
        ],
    },
    {
        "domain": "workspace",
        "scenario_id": "review_zipper_diff_and_apply",
        "title": "Review Zipper Diff & Atomic Apply Lifecycle",
        "ui_tab": "diff",
        "trigger_keywords": [
            "review zipper diff",
            "zipper diff",
            "xem diff",
            "apply changes",
            "áp dụng thay đổi",
            "ap dung thay doi",
            "plan apply",
            "quick plan",
            "save plan",
            "lưu thay đổi",
            "xác nhận apply",
            "apply",
            "xem thay doi",
        ],
        "summary": "Inspect pending additions, modifications, and deletions in the declarative Zipper Diff and execute atomic deployment.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Review modified file buffers in Monaco Editor and click 'Save & Generate Plan'.",
                "ui_element": "Save Plan Button (#btn-save-plan)",
                "tip": "Computes structural differences against the currently active production bundle.",
            },
            {
                "step": 2,
                "action": "Examine the side-by-side or inline Zipper Diff viewer.",
                "ui_element": "Diff Viewer (#workspace-diff-viewer)",
                "tip": "Green lines indicate additions, red lines show deletions.",
            },
            {
                "step": 3,
                "action": "Verify the plan validation badge (0 syntax errors, valid dependencies).",
                "ui_element": "Plan Summary Badge (#plan-summary-badge)",
                "tip": "Never apply a plan with failing validation checks.",
            },
            {
                "step": 4,
                "action": "Click 'Apply Changes' and confirm the atomic deployment dialog.",
                "ui_element": "Apply Changes Button (#btn-quick-apply)",
                "tip": "Creates an immutable snapshot and seamlessly updates the production symlink.",
            },
        ],
        "deep_explanation": (
            "The Zipper Diff engine ensures zero-downtime declarative configuration updates. When a plan is applied, "
            "the platform commits an immutable versioned snapshot and atomically switches the active bundle pointer. "
            "Airflow schedules and dbt manifests reload instantly without requiring platform service restarts."
        ),
        "guardrails": [
            "Always inspect the Zipper Diff before clicking Apply Changes to verify intended scope.",
            "Do not apply changes while a critical production pipeline DAG run is in progress.",
        ],
    },
    {
        "domain": "workspace",
        "scenario_id": "rollback_failed_release",
        "title": "Rollback Failed Workspace Apply to Previous Stable State",
        "ui_tab": "history",
        "trigger_keywords": [
            "rollback",
            "quay lại phiên bản cũ",
            "quay lai phien ban cu",
            "khôi phục apply",
            "khoi phuc apply",
            "revert apply",
            "hủy thay đổi",
            "huy thay doi",
            "rollback failed release",
            "hoan tac",
            "hoàn tác",
        ],
        "summary": "Restore workspace bundle state to an earlier verified snapshot via immutable history ledger.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Navigate to the History tab in Workspace Studio top navigation.",
                "ui_element": "History Tab (#tab-history)",
                "tip": "Displays the chronological ledger of all past plan apply executions.",
            },
            {
                "step": 2,
                "action": "Locate the last known stable deployment run in the audit list.",
                "ui_element": "Apply History Run Item (#history-runs-list)",
                "tip": "Review the author, timestamp, and summary description.",
            },
            {
                "step": 3,
                "action": "Click 'Rollback to this state' on the target history item.",
                "ui_element": "Rollback Button (#btn-rollback-target)",
                "tip": "Opens the reverse diff preview modal for confirmation.",
            },
            {
                "step": 4,
                "action": "Confirm the rollback modal to atomically restore bundle files.",
                "ui_element": "Confirm Rollback Button (#btn-confirm-rollback)",
                "tip": "Generates a new forward-moving audit entry to preserve complete historical lineage.",
            },
        ],
        "deep_explanation": (
            "Because Data Platform stores declarative bundles immutably by apply ID, rollback is an O(1) atomic symlink "
            "operation. Rather than deleting history, the system creates a new forward apply referencing the rollback target, "
            "maintaining full audit compliance."
        ),
        "guardrails": [
            "Verify database schema migrations before rolling back model definitions.",
            "Rollbacks preserve all historical records and never delete past apply logs.",
        ],
    },
]


DLT_PLAYBOOK_SCENARIOS: list[dict[str, Any]] = [
    {
        "domain": "ingestion",
        "scenario_id": "dlt_composite_primary_key_recipe",
        "title": "Configure Composite Primary Key and Incremental Cursor in dlt Source",
        "ui_tab": "yaml",
        "trigger_keywords": [
            "composite primary key",
            "composite pk",
            "khoa chinh kep",
            "incremental cursor",
            "updated_at",
            "merge disposition",
            "dlt source pk",
            "deduplication",
            "multi-tenant pk",
        ],
        "summary": "Configure composite primary keys (e.g. 'id, _legal_entity') and timestamp incremental cursor in dlt source YAML specification.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Select the target database source on the DLT Studio left sidebar.",
                "ui_element": "DLT Sources Sidebar (#sidebar-dlt-sources)",
                "tip": "Locate the source requiring deduplication or incremental synchronization.",
            },
            {
                "step": 2,
                "action": "Switch to the YAML Specification tab.",
                "ui_element": "Source YAML Tab (#source-tab-yaml)",
                "tip": "View and edit the declarative source definition directly.",
            },
            {
                "step": 3,
                "action": "Set write_disposition to 'merge' and declare comma-separated primary_key.",
                "ui_element": "Monaco Editor (#source-spec-editor)",
                "tip": "Declare primary_key: 'id, _legal_entity' and incremental_key: 'updated_at'.",
            },
            {
                "step": 4,
                "action": "Save changes and execute a Smoke Test Run to verify deduplication.",
                "ui_element": "Run Smoke Test Button (#btn-run-source-test)",
                "tip": "Validates that dlt merges records into raw without duplicate key conflicts.",
            },
        ],
        "deep_explanation": (
            "In enterprise data platforms with multi-tenant data or regional legal entities, single-column IDs "
            "often collide across branches. dlt 1.30+ natively supports composite primary keys specified as comma-separated "
            "column names. When combined with write_disposition: 'merge', dlt creates internal staging tables and performs "
            "atomic upserts on PostgreSQL raw schema."
        ),
        "guardrails": [
            "Never declare write_disposition: 'merge' without defining a primary_key.",
            "Incremental cursor columns (e.g. updated_at) must have monotone increasing values or reliable timestamps.",
            "Always test new composite PKs using Smoke Test (100 rows) before running full sync.",
        ],
    },
    {
        "domain": "ingestion",
        "scenario_id": "dlt_smoke_test_isolation",
        "title": "Execute Isolated Smoke Test (100 Rows into raw_smoke)",
        "ui_tab": "execution",
        "trigger_keywords": [
            "smoke test",
            "raw_smoke",
            "test run",
            "100 dong",
            "chay thu nghiem",
            "test isolation",
            "kiem thu nguon",
            "dry run",
        ],
        "summary": "Execute an isolated 100-row smoke test into raw_smoke schema to validate connection and column mapping before production sync.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Select the database source on the DLT Studio sidebar.",
                "ui_element": "Source Card (#source-card-item)",
                "tip": "Review existing connection parameters and target table name.",
            },
            {
                "step": 2,
                "action": "Click 'Test Run (100 Rows)' on the header action bar.",
                "ui_element": "Test Run Button (#btn-run-source-test)",
                "tip": "Opens the SourceRunConfirmModal in test mode.",
            },
            {
                "step": 3,
                "action": "Verify the confirmation modal indicates target schema 'raw_smoke' and row limit 100.",
                "ui_element": "Run Confirm Modal (#source-run-confirm-modal)",
                "tip": "Confirms isolated execution with temporary pipelines_dir.",
            },
            {
                "step": 4,
                "action": "Confirm the run and inspect execution logs and sample preview.",
                "ui_element": "Execution Logs Tab (#source-tab-execution, #source-tab-preview)",
                "tip": "Inspect the generated schema and column types before promoting to production.",
            },
        ],
        "deep_explanation": (
            "Smoke test isolation creates an ephemeral dlt pipeline environment targeting the raw_smoke PostgreSQL schema. "
            "This completely shields the production raw schema from malformed schemas, type inference errors, or connection timeouts. "
            "After completion, temporary pipeline runtime files are cleaned up automatically."
        ),
        "guardrails": [
            "Production ELT DAGs never read from raw_smoke; staging models only read from verified raw tables.",
            "Rate-limiting cooldown timer prevents concurrent test runs on the same database source.",
        ],
    },
    {
        "domain": "ingestion",
        "scenario_id": "dlt_write_disposition_strategy",
        "title": "Choose Ingestion Write Disposition: Append vs Replace vs Merge",
        "ui_tab": "overview",
        "trigger_keywords": [
            "write disposition",
            "append vs replace",
            "merge strategy",
            "chien luoc ghi",
            "snapshot vs incremental",
            "disposition",
            "upsert vs append",
        ],
        "summary": "Architectural decision matrix for selecting write disposition in dlt sources (append-only log, full replace snapshot, or deduplicated merge).",
        "step_by_step": [
            {
                "step": 1,
                "action": "Navigate to the Overview tab of the selected source.",
                "ui_element": "Source Overview Tab (#source-tab-overview)",
                "tip": "Examines current write disposition and table row counts.",
            },
            {
                "step": 2,
                "action": "Determine source table volatility and change frequency.",
                "ui_element": "Source Details Card (#source-details-card)",
                "tip": "Use 'append' for immutable event logs, 'replace' for small dimension lookup tables (< 50k rows), and 'merge' for transactional facts.",
            },
            {
                "step": 3,
                "action": "Update write_disposition in Source Form or YAML editor.",
                "ui_element": "Edit Source Modal (#source-form-modal)",
                "tip": "If choosing 'merge', ensure primary_key is strictly defined.",
            },
            {
                "step": 4,
                "action": "Save declarative plan and apply configuration.",
                "ui_element": "Save Plan Button (#btn-save-plan)",
                "tip": "Applies disposition change cleanly without dropping historical raw data.",
            },
        ],
        "deep_explanation": (
            "Write disposition governs how dlt handles incoming loads: 'append' continuously inserts new records (ideal for events and telemetry); "
            "'replace' atomically swaps the entire table (suitable only for small, slowly changing catalogs); 'merge' performs key-based deduplication "
            "and update-in-place (crucial for order fulfillment and customer entity state)."
        ),
        "guardrails": [
            "Never use 'replace' on high-volume tables (> 100k rows) as it leads to table locks and spikes WAL consumption.",
            "Changing write disposition from 'append' to 'merge' requires existing raw table deduplication.",
        ],
    },
    {
        "domain": "ingestion",
        "scenario_id": "dlt_schema_evolution_disposition",
        "title": "Manage Upstream Schema Evolution and Column Drift",
        "ui_tab": "yaml",
        "trigger_keywords": [
            "schema evolution",
            "column drift",
            "them cot",
            "doi kieu du lieu",
            "type drift",
            "schema contract",
            "new upstream column",
        ],
        "summary": "Handle upstream column additions, type conversions, and nullable constraints gracefully in dlt pipelines.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Inspect newly detected columns in the Preview Data tab.",
                "ui_element": "Preview Data Tab (#source-tab-preview)",
                "tip": "New upstream columns appear with inferred types.",
            },
            {
                "step": 2,
                "action": "Check Schema Contract settings in the source YAML specification.",
                "ui_element": "Source YAML Tab (#source-tab-yaml)",
                "tip": "Configure schema_contract: 'evolve' (default) to add columns or 'freeze' to reject unexpected fields.",
            },
            {
                "step": 3,
                "action": "Update downstream dbt staging model to incorporate new columns.",
                "ui_element": "Transformation Studio Navigation (#nav-dbt-models)",
                "tip": "Add column casting and sanitization in staging/stg_<source>.sql.",
            },
            {
                "step": 4,
                "action": "Run pipeline end-to-end to propagate schema changes cleanly.",
                "ui_element": "Sync Source Button (#btn-run-source-sync)",
                "tip": "Monitors dlt pipeline execution and downstream dbt build.",
            },
        ],
        "deep_explanation": (
            "dlt automatically evolves PostgreSQL table schemas when upstream sources add new columns. Columns are appended "
            "as nullable with appropriate Postgres types (text, bigint, timestamp with time zone). Existing data is preserved, "
            "and schema versioning is tracked in dlt's internal package metadata."
        ),
        "guardrails": [
            "Upstream primary key column type changes must be manually validated to prevent merge lookup failures.",
            "Never drop existing columns in raw tables; deprecate them in downstream staging layer views instead.",
        ],
    },
    {
        "domain": "ingestion",
        "scenario_id": "dlt_file_format_strictness",
        "title": "Landing Zone File Format Strictness: CSV, Parquet, and JSONL Rules",
        "ui_tab": "files",
        "trigger_keywords": [
            "file format",
            "format strictness",
            "excel",
            "xlsx",
            "csv",
            "parquet",
            "jsonl",
            "disallowed file",
            "file upload",
        ],
        "summary": "Strictly enforce flat columnar/delimited formats (CSV, Parquet, JSONL) and disallow direct Excel (.xlsx) to prevent silent data type corruption.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Ensure source files are exported as standardized CSV, Parquet, or JSONL.",
                "ui_element": "Landing Files Upload Dropzone (#dropzone-landing-files)",
                "tip": "Direct .xlsx files are disallowed to prevent implicit type drift, float-cast dates, and unpredictable cell formulas.",
            },
            {
                "step": 2,
                "action": "Select character encoding UTF-8 with standard comma (,) or tab (\\t) delimiters.",
                "ui_element": "File Format Selector (#input-file-format)",
                "tip": "Parquet is strongly recommended for large datasets (>10MB) for columnar compression and schema typing.",
            },
            {
                "step": 3,
                "action": "Upload file to the landing zone and verify immediate schema parsing.",
                "ui_element": "Upload Button (#btn-upload-landing-file)",
                "tip": "Data Platform inspects file headers, column names, and row count instantly upon upload.",
            },
        ],
        "deep_explanation": (
            "Direct Excel (.xlsx) ingestion frequently causes severe data corruption in production data warehouses "
            "due to dynamic cell formatting, scientific notation auto-formatting for large IDs, and missing timezone information. "
            "Data Platform strictly mandates flat columnar or delimited formats (CSV, Parquet, JSONL) with explicit schema evolution."
        ),
        "guardrails": [
            "Never ingest raw spreadsheets with multiple mixed sheets or summary totals directly into RAW tables.",
            "Always validate column headers do not contain spaces, trailing whitespace, or special characters like $, %, #.",
        ],
    },
    {
        "domain": "ingestion",
        "scenario_id": "dlt_file_profiling_and_type_drift",
        "title": "Landing File Profiling, Delimiter Inference, and Ingestion Schema Diagnostics",
        "ui_tab": "preview",
        "trigger_keywords": [
            "profile file",
            "file profile",
            "delimiter",
            "type drift",
            "file schema",
            "sample rows",
            "inspect file",
            "infer types",
        ],
        "summary": "Inspect landing file metadata, delimiter autodetect, sample rows, and inferred column types with zero raw PII leakage.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Click on the landing file in the Files list to inspect its profile.",
                "ui_element": "Landing File Row (#row-file-item)",
                "tip": "Displays file size, format badge, and matching filesystem ingestion source if configured.",
            },
            {
                "step": 2,
                "action": "Switch to Data Preview tab to examine the first 50 sanitized sample rows.",
                "ui_element": "File Preview Tab (#file-tab-preview)",
                "tip": "Inspects inferred columns (string, number, boolean, timestamp) with zero raw PII leakage.",
            },
            {
                "step": 3,
                "action": "Check for delimiter mismatch (e.g. semicolon vs comma) if columns appear merged.",
                "ui_element": "Delimiter Notice (#file-delimiter-info)",
                "tip": "If columns look merged into a single field, re-export the CSV with standard comma delimiter.",
            },
        ],
        "deep_explanation": (
            "File profiling reads up to 50 sample rows into memory to autodetect headers, data types, and potential encoding errors. "
            "This pre-flight inspection guarantees that ingestion pipelines will not fail midway through large batch loads."
        ),
        "guardrails": [
            "Do not display or log sensitive customer PII; previews are sanitized and restricted to schema inspection.",
            "If column types conflict across daily files, configure schema_contract: 'evolve' in the source spec.",
        ],
    },
    {
        "domain": "ingestion",
        "scenario_id": "dlt_file_composite_key_and_glob",
        "title": "Configuring Filesystem Ingestion Source with Glob Patterns and Incremental Deduplication",
        "ui_tab": "files",
        "trigger_keywords": [
            "filesystem source",
            "file glob",
            "glob pattern",
            "landing source",
            "file deduplication",
            "batch files",
            "file ingestion source",
        ],
        "summary": "Configure declarative filesystem source specs with glob patterns (e.g. 'sales/*.csv') and merge deduplication keys.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Click '+ New Source' and select 'Filesystem' source type.",
                "ui_element": "Source Type Dropdown (#select-source-type)",
                "tip": "Connects dlt to the landing zone directory for automated batch ingestion.",
            },
            {
                "step": 2,
                "action": "Define the file glob pattern matching target files (e.g. 'sales/*.csv').",
                "ui_element": "File Glob Pattern Input (#input-file-glob)",
                "tip": "Allows matching wildcard date partitions without modifying pipeline code.",
            },
            {
                "step": 3,
                "action": "Set primary key and write disposition to 'merge' or 'append'.",
                "ui_element": "Primary Key & Write Disposition Inputs",
                "tip": "Use a natural business key or composite key to prevent duplicates when re-processing files.",
            },
            {
                "step": 4,
                "action": "Save source spec and run Plan/Apply to register the file ingestion pipeline.",
                "ui_element": "Save & Apply Source Spec (#btn-save-source)",
                "tip": "Creates declarative bundle entry in workspace/ingestion/<source>.yaml.",
            },
        ],
        "deep_explanation": (
            "Filesystem sources in dlt process landing files matching specified glob patterns. When configured with "
            "write disposition 'merge', records with identical primary keys are updated rather than duplicated, "
            "enabling idempotent ingestion of daily partitioned files."
        ),
        "guardrails": [
            "Ensure the glob pattern is specific enough to avoid matching temporary or hidden files (e.g. .DS_Store, .tmp).",
            "Always test new glob patterns with a sample file before processing production directories.",
        ],
    },
]


DBT_PLAYBOOK_SCENARIOS: list[dict[str, Any]] = [
    {
        "domain": "dbt",
        "scenario_id": "dbt_four_layer_architecture",
        "title": "Strict 4-Layer Transformation Architecture: raw -> staging -> dwh -> mart",
        "ui_tab": "sql",
        "trigger_keywords": [
            "four layer",
            "4 layer",
            "kien truc 4 layer",
            "intermediate",
            "cam intermediate",
            "staging dwh mart",
            "layer quy chuan",
            "transformation layers",
        ],
        "summary": "Data Platform enforces a strict 4-layer data transformation hierarchy (raw -> staging -> dwh -> mart) and strictly disallows intermediate layers.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Raw Layer: Ingest raw data via dlt directly into PostgreSQL raw schema (read-only for dbt).",
                "ui_element": "Raw Sources Tree (#sidebar-raw-sources)",
                "tip": "dbt models should never write to or modify the raw schema directly.",
            },
            {
                "step": 2,
                "action": "Staging Layer (views): 1-to-1 with raw tables, sanitize column names, cast types, zero joins.",
                "ui_element": "Staging Models Folder (#folder-staging-models)",
                "tip": "Keep staging models pure and light; perform renaming and type casting without business logic.",
            },
            {
                "step": 3,
                "action": "DWH Layer (tables/incremental): Normalized Kimball dimensional models (facts and dimensions).",
                "ui_element": "DWH Models Folder (#folder-dwh-models)",
                "tip": "Joins across multiple staging views belong in the DWH layer (e.g. fact_orders, dim_customers).",
            },
            {
                "step": 4,
                "action": "Mart Layer (views/tables): Denormalized business-ready reporting marts dedicated for BI consumption.",
                "ui_element": "Mart Models Folder (#folder-mart-models)",
                "tip": "Only models in the mart layer are accessible to reporting roles like bi_user.",
            },
        ],
        "deep_explanation": (
            "To prevent lineage sprawl and debugging nightmares, Data Platform strictly outlaws intermediate layers. "
            "Staging models must remain 1-1 with raw tables with light sanitization. Business logic, conformed dimensions, "
            "and facts belong exclusively in the DWH layer, while reporting aggregations belong in Marts."
        ),
        "guardrails": [
            "Never create an intermediate layer or models prefixed with 'int_'; consolidate logic into the DWH layer.",
            "Staging models must never perform joins across multiple raw sources.",
            "Only the mart layer is accessible to reporting roles (bi_user).",
        ],
    },
    {
        "domain": "dbt",
        "scenario_id": "dbt_incremental_strategy_and_indexes",
        "title": "Configuring Incremental Materialization and PostgreSQL Indexes in dbt Models",
        "ui_tab": "yaml",
        "trigger_keywords": [
            "incremental",
            "unique_key",
            "merge strategy",
            "indexes",
            "btree",
            "hash",
            "brin",
            "postgres index",
            "dbt index",
        ],
        "summary": "Configure incremental materialization with merge strategy, unique_key, and declared PostgreSQL indexes (btree, hash, brin) in ModelSpec.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Set materialized: 'incremental' in the model YAML specification.",
                "ui_element": "Materialized Dropdown (#select-materialized)",
                "tip": "Enables incremental data processing instead of full table re-creation.",
            },
            {
                "step": 2,
                "action": "Declare unique_key (e.g. 'order_id' or composite key) and incremental_strategy: 'merge'.",
                "ui_element": "Unique Key Input (#input-unique-key)",
                "tip": "Ensures that existing records are updated rather than duplicated on each pipeline run.",
            },
            {
                "step": 3,
                "action": "Add indexes block declaring index type ('btree', 'hash', 'brin') and column list in the YAML spec.",
                "ui_element": "Indexes Configuration Block (#model-indexes-config)",
                "tip": "PostgreSQL indexes speed up downstream BI joins and fact lookups significantly.",
            },
            {
                "step": 4,
                "action": "Run Plan/Apply and verify that dbt creates indices post-build.",
                "ui_element": "Save & Apply Model Spec (#btn-save-model)",
                "tip": "Data Platform executes CREATE INDEX IF NOT EXISTS automatically after the model builds.",
            },
        ],
        "deep_explanation": (
            "For high-volume transaction fact tables, incremental materialization avoids full table scans by only querying "
            "new or updated records since the previous run. Specifying PostgreSQL indexes in ModelSpec ensures that downstream "
            "queries and foreign key joins on facts remain sub-second."
        ),
        "guardrails": [
            "Incremental models must specify a reliable unique_key to prevent duplicate rows on upsert.",
            "Ensure timestamp columns used for incremental filtering (e.g. updated_at) are indexed with btree or brin.",
        ],
    },
    {
        "domain": "dbt",
        "scenario_id": "dbt_safe_model_preview_guardrail",
        "title": "Safe Model Preview: Using dbt show --limit 5 and Strictly Banning dbt --empty on Tables",
        "ui_tab": "preview",
        "trigger_keywords": [
            "preview model",
            "dbt show",
            "dbt --empty",
            "safe preview",
            "xem truoc model",
            "limit 5",
            "lam rong bang",
            "empty table danger",
        ],
        "summary": "Safely preview transformation results using 'dbt show --limit 5' and strictly ban 'dbt --empty' to prevent accidental truncation of production tables.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Switch to the Data Preview tab in Transformation Studio.",
                "ui_element": "Data Preview Tab (#tab-model-preview)",
                "tip": "View compiled SQL and preview row output before triggering full DAG runs.",
            },
            {
                "step": 2,
                "action": "Click 'Preview Model (Limit 5)' to compile and execute dbt show safely.",
                "ui_element": "Preview Button (#btn-preview-model-limit5)",
                "tip": "Executes 'dbt show --limit 5' in a read-only transaction.",
            },
            {
                "step": 3,
                "action": "Inspect the first 5 sanitized rows without altering the underlying PostgreSQL table.",
                "ui_element": "Data Preview Grid (#grid-data-preview)",
                "tip": "Examines transformed columns, nullability, and calculated metrics safely.",
            },
        ],
        "deep_explanation": (
            "Executing 'dbt --empty' on models configured with materialized: 'table' issues a 'CREATE OR REPLACE TABLE ... AS SELECT ... WHERE false' "
            "statement, instantly wiping all existing production data into an empty table. Data Platform enforces 'dbt show --limit 5' "
            "for non-destructive data preview."
        ),
        "guardrails": [
            "CRITICAL: NEVER run 'dbt --empty' on production tables or models materialized as table/incremental.",
            "Model previews are capped at 5 rows to prevent memory pressure on the scheduler container.",
            "Previews run under read-only transactions to guarantee zero mutation.",
        ],
    },
]


PIPELINES_PLAYBOOK_SCENARIOS: list[dict[str, Any]] = [
    {
        "domain": "pipelines",
        "scenario_id": "airflow_task_failure_triage",
        "title": "Airflow Task Failure Triage & Root Cause Diagnosis",
        "ui_tab": "runs",
        "trigger_keywords": [
            "task failure",
            "failed task",
            "dag error",
            "triage",
            "doc log loi",
            "chuan doan loi",
            "that bai",
            "airflow log",
            "task failed",
            "su co pipeline",
        ],
        "summary": "Step-by-step triage for failed Airflow tasks, inspecting logs, separating DLT ingestion errors from dbt compilation/test failures, and executing safe re-runs.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Select the affected pipeline DAG and switch to the Runs & Logs tab.",
                "ui_element": "Pipeline Runs Tab (#dag-tab-runs)",
                "tip": "Locate the latest failed DAG run marked in red.",
            },
            {
                "step": 2,
                "action": "Click on the failed task instance in the task tree or matrix.",
                "ui_element": "Task Instance Node (#task-instance-failed)",
                "tip": "Identifies whether failure occurred in 'dlt_source_*', 'dbt_build', or 'refresh_notify'.",
            },
            {
                "step": 3,
                "action": "Inspect the raw task logs for python tracebacks, database connection errors, or dbt compilation failures.",
                "ui_element": "Task Log Viewer (#btn-view-task-logs)",
                "tip": "Search for '[ERROR]' or 'Traceback' to identify the exact root cause.",
            },
            {
                "step": 4,
                "action": "Once root cause is remediated, clear the failed task instance to trigger a safe retry.",
                "ui_element": "Clear Task Action (#btn-clear-task-instance)",
                "tip": "Clearing downstream tasks ensures dependency integrity in the pipeline.",
            },
        ],
        "deep_explanation": (
            "In Airflow 3 with LocalExecutor, tasks execute directly within the scheduler container. When a task fails, "
            "it emits detailed logs containing execution contexts. Upstream failures in 'dlt_source_*' typically indicate "
            "source database unavailability or schema drift. Downstream failures in 'dbt_build' indicate SQL syntax errors or failed data tests."
        ),
        "guardrails": [
            "Always inspect task execution logs before re-running to avoid masking data corruption.",
            "Never mark failed tasks as 'success' manually without fixing the underlying root cause.",
            "Use task clearing instead of restarting the entire DAG to preserve successful upstream work.",
        ],
    },
    {
        "domain": "pipelines",
        "scenario_id": "airflow_schedule_catchup_blueprint",
        "title": "Airflow Schedule & Catchup Safe Configuration Blueprint",
        "ui_tab": "schedule",
        "trigger_keywords": [
            "catchup",
            "schedule",
            "cron",
            "start_date",
            "backfill",
            "lap lich",
            "don nen runs",
            "cau hinh lich",
            "cron expression",
        ],
        "summary": "Authoritative guide on configuring Airflow 3 DAG schedules with catchup: false to prevent runaway execution storms upon DAG activation.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Navigate to the Schedule & Triggers tab in Pipeline Orchestrator.",
                "ui_element": "Schedule Tab (#dag-tab-schedule)",
                "tip": "Inspect current cron expression, timezone, and catchup parameters.",
            },
            {
                "step": 2,
                "action": "Set a standard 5-field cron expression (e.g. '0 2 * * *' for daily 02:00 AM UTC).",
                "ui_element": "Schedule Cron Input (#input-dag-schedule)",
                "tip": "Data Platform uses UTC timestamps exclusively across scheduler and database engines.",
            },
            {
                "step": 3,
                "action": "Confirm that catchup is strictly set to false.",
                "ui_element": "Catchup Toggle Switch (#toggle-dag-catchup)",
                "tip": "Prevents scheduler from executing past DAG runs since start_date.",
            },
            {
                "step": 4,
                "action": "Save and deploy the declarative pipeline spec.",
                "ui_element": "Save Pipeline Spec Button (#btn-save-pipeline-spec)",
                "tip": "Generates a declarative plan diff before applying changes to Airflow.",
            },
        ],
        "deep_explanation": (
            "Enabling 'catchup: true' on an existing DAG with an old start_date causes Airflow to queue hundreds of DAG runs "
            "concurrently. In a LocalExecutor environment, this saturates CPU, exhausts PostgreSQL connection pools, and risks "
            "crashing the scheduler. Data Platform mandates 'catchup: false' for all production batch pipelines."
        ),
        "guardrails": [
            "MANDATORY: 'catchup' MUST be false for all standard batch ingestion and transformation pipelines.",
            "Always use fixed UTC timestamps for 'start_date'; never use dynamic datetime.now().",
            "Ensure extraction frequency aligns with source database maintenance windows.",
        ],
    },
    {
        "domain": "pipelines",
        "scenario_id": "airflow_dlt_dbt_chain_coordination",
        "title": "Airflow Pipeline Dependency Chain: [dlt] >> dbt >> refresh_notify",
        "ui_tab": "composition",
        "trigger_keywords": [
            "pipeline chain",
            "dlt >> dbt",
            "trigger rule",
            "all_done",
            "thu tu pipeline",
            "dependency order",
            "coordination",
            "batch pipeline",
        ],
        "summary": "Explains the standardized Data Platform batch pipeline DAG architecture: parallel dlt ingestion sources followed by unified dbt build and notification.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Open the Composition tab of the target pipeline DAG.",
                "ui_element": "Composition Tab (#dag-tab-composition)",
                "tip": "View interactive DAG graph topology rendering tasks in execution order.",
            },
            {
                "step": 2,
                "action": "Inspect parallel ingestion tasks: multiple dlt sources run concurrently.",
                "ui_element": "Ingestion Task Group (#task-group-dlt-sources)",
                "tip": "Loads transactional data into 'raw' schema in PostgreSQL.",
            },
            {
                "step": 3,
                "action": "Inspect transformation task: 'dbt_build' waits for all dlt sources to succeed.",
                "ui_element": "Transformation Task (#task-dbt-build)",
                "tip": "Executes 'dbt build' which builds staging -> dwh -> mart models and tests concurrently.",
            },
            {
                "step": 4,
                "action": "Inspect final task: 'refresh_notify' configured with trigger_rule='all_done'.",
                "ui_element": "Notification Task (#task-refresh-notify)",
                "tip": "Triggers cache refresh and status alerts regardless of upstream success or failure.",
            },
        ],
        "deep_explanation": (
            "Data Platform replaces legacy separate 'dbt run' and 'dbt test' tasks with a unified 'dbt build'. "
            "The pipeline architecture guarantees that transformation only begins after raw data ingestion completes, "
            "while the notification step always fires to maintain full operational observability."
        ),
        "guardrails": [
            "Never create standalone 'dbt_test' tasks; 'dbt build' runs tests alongside each model.",
            "The final notification task MUST use trigger_rule='all_done' to capture pipeline failures.",
            "Ad-hoc static DAGs ('adhoc_ingest', 'adhoc_build') are reserved for isolated testing and preview.",
        ],
    },
    {
        "domain": "pipelines",
        "scenario_id": "airflow_sla_and_notification_setup",
        "title": "Airflow Pipeline SLA & Execution Alerting Blueprint",
        "ui_tab": "composition",
        "trigger_keywords": [
            "sla",
            "alert",
            "thong bao loi",
            "timeout",
            "notification",
            "webhook",
            "sla miss",
            "thoi gian chay toi da",
        ],
        "summary": "Configuring execution timeouts, SLA misses, and automated notifications for mission-critical ELT pipelines.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Select the pipeline DAG and open the Spec YAML tab.",
                "ui_element": "Pipeline YAML Tab (#dag-tab-yaml)",
                "tip": "Inspect declarative configuration fields for SLA and execution timeout.",
            },
            {
                "step": 2,
                "action": "Specify 'execution_timeout' (e.g. 1800s / 30m) for ingestion tasks.",
                "ui_element": "Execution Timeout Config (#input-dag-timeout)",
                "tip": "Prevents stalled database queries from hanging the scheduler indefinitely.",
            },
            {
                "step": 3,
                "action": "Configure SLA threshold and notification alert callback.",
                "ui_element": "SLA Notification Config (#input-dag-sla)",
                "tip": "Alerts operations team if pipeline duration exceeds expected threshold.",
            },
            {
                "step": 4,
                "action": "Validate changes through Zipper Diff review before applying.",
                "ui_element": "Review Diff & Apply (#btn-review-diff-apply)",
                "tip": "Generates a structured plan and applies atomically via Data Platform Control Plane.",
            },
        ],
        "deep_explanation": (
            "Stalled tasks consume scheduler slots and prevent subsequent jobs from running in LocalExecutor. "
            "Configuring execution timeouts ensures unhandled network drops or locks are aborted cleanly."
        ),
        "guardrails": [
            "Always set execution timeouts on network-dependent tasks (DLT ingestion).",
            "Notifications must never log raw data payloads or plaintext credentials.",
            "SLA thresholds should account for peak data volume variability.",
        ],
    },
]


POSTGRES_PLAYBOOK_SCENARIOS: list[dict[str, Any]] = [
    {
        "domain": "postgres",
        "scenario_id": "postgres_schema_layer_topology",
        "title": "PostgreSQL 4-Layer Schema Architecture & Storage Map",
        "ui_tab": "overview",
        "trigger_keywords": [
            "schema",
            "layer",
            "raw",
            "staging",
            "dwh",
            "mart",
            "kien truc database",
            "phan tang",
            "topology",
            "database map",
            "layers",
        ],
        "summary": "Authoritative architectural guide for PostgreSQL database layers. Explains schema isolation: raw (DLT landing), staging (sanitized views), dwh (facts and dimensions), and mart (BI aggregates).",
        "step_by_step": [
            {
                "step": 1,
                "action": "Select schema layer on the left Schema Tree.",
                "ui_element": "Schema Tree (#schema-tree-node)",
                "tip": "Schemas are grouped into 4 core platform layers: raw, staging, dwh, and mart.",
            },
            {
                "step": 2,
                "action": "Inspect relation catalog and layer designation.",
                "ui_element": "Table Catalog List (#table-catalog-list)",
                "tip": "Check relation types (tables, views, materialized views, partitioned tables).",
            },
            {
                "step": 3,
                "action": "Verify layer-specific access permissions and role boundaries.",
                "ui_element": "Role Entitlements Matrix (#role-permissions-badge)",
                "tip": "Strict boundaries: dlt_user writes raw, dbt_user manages staging/dwh/mart, bi_user has read-only mart access.",
            },
            {
                "step": 4,
                "action": "Review table metrics (estimated row count, physical size).",
                "ui_element": "Table Overview Cards (#table-overview-metrics)",
                "tip": "Physical storage is monitored via PostgreSQL system catalogs without scanning raw tables.",
            },
        ],
        "deep_explanation": (
            "The 4-layer architecture guarantees single-direction data flow: raw -> staging -> dwh -> mart. "
            "Raw tables are ingested atomically by dlt; staging layer exposes clean views; dwh holds persistent star-schema tables; "
            "and mart layer provides fast BI views without exposing intermediate tables."
        ),
        "guardrails": [
            "Never create business models directly inside the 'raw' schema.",
            "BI tools and users must connect exclusively to the 'mart' schema.",
            "Cross-layer writes by unauthorized roles are strictly blocked by role privileges.",
        ],
    },
    {
        "domain": "postgres",
        "scenario_id": "postgres_table_bloat_vacuum_strategy",
        "title": "PostgreSQL Table Bloat Analysis & Safe VACUUM Strategy",
        "ui_tab": "overview",
        "trigger_keywords": [
            "bloat",
            "vacuum",
            "dead tuples",
            "analyze",
            "don dep database",
            "toi uu bang",
            "live tuples",
            "vacuum full",
            "autovacuum",
        ],
        "summary": "Guide for monitoring dead tuple ratios and scheduling non-blocking VACUUM ANALYZE operations without table locks.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Inspect dead tuples count and bloat ratio on the Table Overview tab.",
                "ui_element": "Dead Tuples Metric (#table-metric-dead-tuples)",
                "tip": "Tables with dead tuple ratio > 10% should be scheduled for routine maintenance.",
            },
            {
                "step": 2,
                "action": "Run slash command '/bloat' to scan all tables with high dead tuple ratios.",
                "ui_element": "Copilot Assistant Drawer (#drawer-copilot-input)",
                "tip": "Identifies tables accumulating dead tuples from frequent dlt merge/delete operations.",
            },
            {
                "step": 3,
                "action": "Execute recommended non-blocking maintenance: VACUUM (ANALYZE) schema.table.",
                "ui_element": "Recommended Action Card (#btn-recommend-vacuum)",
                "tip": "Standard VACUUM cleans dead tuples and updates table statistics without blocking SELECT/INSERT/UPDATE.",
            },
            {
                "step": 4,
                "action": "Never execute 'VACUUM FULL' on active production tables during daytime.",
                "ui_element": "Safety Guardrail Warning",
                "tip": "VACUUM FULL acquires an ACCESS EXCLUSIVE lock, completely blocking all concurrent queries.",
            },
        ],
        "deep_explanation": (
            "PostgreSQL MVCC keeps older row versions as dead tuples until vacuumed. High update/delete churn from "
            "frequent dlt pipelines can cause table bloat, slowing down index scans and sequential reads."
        ),
        "guardrails": [
            "Strictly prohibit VACUUM FULL during production hours due to exclusive locking.",
            "Always run ANALYZE alongside VACUUM to ensure query planner statistics remain accurate.",
            "Verify autovacuum worker settings for high-churn ingestion tables.",
        ],
    },
    {
        "domain": "postgres",
        "scenario_id": "postgres_connection_pool_tuning",
        "title": "PostgreSQL Connection Pool Management & Leak Prevention",
        "ui_tab": "overview",
        "trigger_keywords": [
            "connection",
            "pool",
            "idle in transaction",
            "max connections",
            "timeout",
            "ket noi",
            "leak connection",
            "pool size",
            "connection leak",
        ],
        "summary": "Managing PostgreSQL 18 connection limits, statement timeouts, and terminating hanging sessions.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Inspect current active and idle database connections.",
                "ui_element": "Connection Monitor (#connection-pool-stats)",
                "tip": "Monitors connection consumption across platform-api, airflow-scheduler, and metabase.",
            },
            {
                "step": 2,
                "action": "Identify sessions in 'idle in transaction' state holding locks.",
                "ui_element": "Active Sessions Tab (#tab-active-sessions)",
                "tip": "Idle in transaction queries hold lock state and prevent dead tuple cleanup.",
            },
            {
                "step": 3,
                "action": "Enforce strict statement_timeout on interactive connections.",
                "ui_element": "Statement Timeout Policy (10000ms)",
                "tip": "Prevents runaway queries from starving connection pools.",
            },
            {
                "step": 4,
                "action": "Terminate stalled sessions safely via pg_terminate_backend.",
                "ui_element": "Terminate Session Button (#btn-terminate-session)",
                "tip": "Gracefully sends SIGTERM to the backend process.",
            },
        ],
        "deep_explanation": (
            "Excessive idle connections consume backend memory and context-switch slots. Data Platform configures threaded "
            "connection pools with a default statement_timeout of 10s and pooled client connections."
        ),
        "guardrails": [
            "Never bypass statement_timeout for interactive browser sessions.",
            "Terminate idle in transaction sessions older than 5 minutes to release lock trees.",
            "Reserve superuser connection slots for administrative triage.",
        ],
    },
    {
        "domain": "postgres",
        "scenario_id": "postgres_ddl_migration_safeguards",
        "title": "Zero-Downtime PostgreSQL DDL Alteration Best Practices",
        "ui_tab": "ddl",
        "trigger_keywords": [
            "ddl",
            "create table",
            "alter table",
            "add column",
            "migration",
            "tao bang",
            "them cot",
            "sua schema",
            "ddl script",
            "table structure",
        ],
        "summary": "Safe patterns for creating and altering PostgreSQL tables without schema lock starvation.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Inspect current table DDL and active constraints in the DDL tab.",
                "ui_element": "Table DDL Tab (#table-tab-ddl)",
                "tip": "Displays authoritative CREATE TABLE definition reconstructed from system catalogs.",
            },
            {
                "step": 2,
                "action": "Add new columns with NULLABLE or safe defaults.",
                "ui_element": "Add Column Form (#btn-add-column)",
                "tip": "PostgreSQL 18 adds nullable columns instantly without full table rewrites.",
            },
            {
                "step": 3,
                "action": "Create indexes concurrently on large tables.",
                "ui_element": "Create Index Form (#btn-create-index)",
                "tip": "Use 'CREATE INDEX CONCURRENTLY' to allow concurrent INSERT/UPDATE during index build.",
            },
            {
                "step": 4,
                "action": "Use the Copilot Pre-fill Table Form proposal for declarative scaffold.",
                "ui_element": "Scaffold Action Card (#btn-prefill-table-form)",
                "tip": "Generates clean DDL adhering to platform naming conventions and primary keys.",
            },
        ],
        "deep_explanation": (
            "DDL operations like ALTER TABLE can acquire ACCESS EXCLUSIVE locks. Best practice dictates using "
            "non-locking additions (nullable columns, concurrent index builds) to preserve operational uptime."
        ),
        "guardrails": [
            "Never execute raw ALTER TABLE ... NOT NULL without first populating defaults.",
            "Always build indexes with CONCURRENTLY on tables exceeding 100k rows.",
            "Enforce lowercase snake_case naming for all schemas, tables, and columns.",
        ],
    },
]


VECTORS_PLAYBOOK_SCENARIOS: list[dict[str, Any]] = [
    {
        "domain": "vectors",
        "scenario_id": "vector_hnsw_index_optimization",
        "title": "HNSW Vector Index Configuration & Acceleration Best Practices",
        "ui_tab": "schema",
        "trigger_keywords": [
            "hnsw",
            "index",
            "chi muc",
            "vector index",
            "cosine ops",
            "m=16",
            "ef_construction",
            "tang toc vector",
            "acceleration",
            "seq scan",
        ],
        "summary": "Authoritative guide on configuring HNSW (Hierarchical Navigable Small World) indexes for sub-millisecond vector similarity search.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Select the target relation from the Master Tree Sidebar on the left.",
                "ui_element": "Vector Relation Sidebar (#sidebar-vector-relations)",
                "tip": "Relations with vector columns (e.g. ai.schema_metadata_embeddings) are automatically discovered.",
            },
            {
                "step": 2,
                "action": "Navigate to the Schema & Index tab.",
                "ui_element": "Schema & Index Tab (#vector-tab-schema)",
                "tip": "Inspect column dimensions, data type vector(1536), and current index definition.",
            },
            {
                "step": 3,
                "action": "Verify HNSW index syntax with cosine distance ops.",
                "ui_element": "Index Definition Panel (#panel-index-status)",
                "tip": "Syntax: CREATE INDEX idx_name ON table USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);",
            },
            {
                "step": 4,
                "action": "Audit sequential scan warnings vs index acceleration.",
                "ui_element": "Acceleration Status Badge (#badge-index-accelerated)",
                "tip": "Without HNSW or IVFFlat index, queries fall back to exact sequential scan which degrades on >10k vectors.",
            },
        ],
        "deep_explanation": (
            "pgvector 0.7+ HNSW indexes build a multi-layer graph structure providing logarithmic query complexity "
            "O(log N) for Approximate Nearest Neighbor (ANN) search. m=16 sets the number of bi-directional links per node, "
            "while ef_construction=64 controls the dynamic candidate list size during index build, balancing build time and recall."
        ),
        "guardrails": [
            "Never perform vector searches on production tables (>50k rows) without an active HNSW index.",
            "Always match operator class to query metric: vector_cosine_ops for <=>, vector_l2_ops for <->, vector_ip_ops for <#>.",
            "Maintain maintenance_work_mem >= 512MB when building HNSW indexes on large collections.",
        ],
    },
    {
        "domain": "vectors",
        "scenario_id": "vector_distance_metric_selection",
        "title": "Choosing the Optimal Vector Distance Metric (Cosine vs L2 vs Inner Product)",
        "ui_tab": "search",
        "trigger_keywords": [
            "metric",
            "distance",
            "cosine",
            "khoang cach",
            "l2",
            "inner product",
            "dot product",
            "similarity",
            "do tuong dong",
        ],
        "summary": "Selection criteria for pgvector distance metrics based on embedding model and application requirements.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Open the Search Playground tab.",
                "ui_element": "Search Playground Tab (#vector-tab-search)",
                "tip": "Enables interactive testing of semantic search queries against indexed vectors.",
            },
            {
                "step": 2,
                "action": "Select the Distance Metric from the dropdown menu.",
                "ui_element": "Metric Dropdown (#select-distance-metric)",
                "tip": "Choices: Cosine (1 - cos θ), L2 / Euclidean (straight-line), Inner Product (- x·y).",
            },
            {
                "step": 3,
                "action": "Input test natural language query and execute search.",
                "ui_element": "Query Input & Search (#input-vector-search-query, #btn-run-vector-search)",
                "tip": "Review top-K matches with score/distance and execution latency in milliseconds.",
            },
        ],
        "deep_explanation": (
            "Cosine similarity is optimal for natural language text embeddings (OpenAI, Voyage, Cohere) where direction "
            "matters more than vector magnitude. L2 is suited for unnormalized spatial or geometric embeddings. "
            "Inner Product offers fastest compute when embeddings are pre-normalized to unit length ||v|| = 1."
        ),
        "guardrails": [
            "Use Cosine distance (<=>) as standard default for text semantic search.",
            "Ensure the index operator class strictly matches the query distance operator.",
            "Never mix vectors from different embedding models or different dimension sizes.",
        ],
    },
    {
        "domain": "vectors",
        "scenario_id": "vector_profile_sync_lifecycle",
        "title": "Vector Profile Synchronization Lifecycle & Pipeline Automation",
        "ui_tab": "history",
        "trigger_keywords": [
            "sync",
            "dong bo",
            "lifecycle",
            "sync history",
            "profile sync",
            "embedding sync",
            "pipeline",
            "incremental sync",
            "lich dong bo",
        ],
        "summary": "Monitoring incremental vector embedding synchronization from warehouse relations into pgvector.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Navigate to the Sync History tab.",
                "ui_element": "Sync History Tab (#vector-tab-history)",
                "tip": "Lists past embedding generation batches, row counts, token usage, and status.",
            },
            {
                "step": 2,
                "action": "Check the Overview & Coverage tab for embedded vs pending records.",
                "ui_element": "Overview Tab (#vector-tab-overview)",
                "tip": "Displays total rows, embedded ratio percentage, and last synchronization timestamp.",
            },
            {
                "step": 3,
                "action": "Trigger on-demand sync or review automated Airflow DAG schedule.",
                "ui_element": "Sync Action Button (#btn-trigger-vector-sync)",
                "tip": "Incremental sync computes source_fingerprint SHA-256 to only embed new or mutated rows.",
            },
        ],
        "deep_explanation": (
            "Data Platform vector profiles track a source_fingerprint (MD5/SHA-256 hash of concatenated content columns). "
            "During scheduled Airflow pipeline runs, only rows with changed fingerprints are dispatched to the embedding "
            "service, minimizing LLM API token consumption and database write churn."
        ),
        "guardrails": [
            "Always maintain source_fingerprint to avoid re-embedding unchanged rows.",
            "Rate-limit embedding batches to adhere to provider quota limits.",
            "Log sync_run_id on each vector record for auditability and lineage tracking.",
        ],
    },
    {
        "domain": "vectors",
        "scenario_id": "vector_chunking_dimension_rules",
        "title": "Text Chunking Strategies & Embedding Dimension Integrity",
        "ui_tab": "yaml",
        "trigger_keywords": [
            "chunk",
            "chunking",
            "dimension",
            "kich thuoc vector",
            "do dai",
            "1536",
            "768",
            "3072",
            "text columns",
            "profile yaml",
        ],
        "summary": "Rules for text content chunking, column composition, and dimension consistency across the platform.",
        "step_by_step": [
            {
                "step": 1,
                "action": "Inspect declarative vector profile specification in the Profile YAML tab.",
                "ui_element": "Profile YAML Tab (#vector-tab-yaml)",
                "tip": "Defines relation, content_columns, embedding_column, model, and dimensions.",
            },
            {
                "step": 2,
                "action": "Review content_columns contributing to the semantic context.",
                "ui_element": "Content Columns Spec (content_columns: [name, description, category])",
                "tip": "Concatenate meaningful semantic fields; exclude IDs, raw timestamps, and high-noise tokens.",
            },
            {
                "step": 3,
                "action": "Ensure embedding_dimensions matches the table vector column constraint exactly.",
                "ui_element": "Dimensions Spec (dimensions: 1536)",
                "tip": "text-embedding-3-small uses 1536 dims; text-embedding-3-large supports 1536 or 3072.",
            },
        ],
        "deep_explanation": (
            "PostgreSQL vector columns enforce strict dimensionality: inserting a 768-dim vector into a vector(1536) "
            "column results in a fatal database error. The declarative vector profile guarantees that embedding dimensions, "
            "model selection, and table column constraints remain 100% synchronized."
        ),
        "guardrails": [
            "Never alter embedding_dimensions without recreating the vector column and re-indexing.",
            "Keep chunk size under 8191 tokens to prevent truncation by tokenizer.",
            "Store raw source text alongside embeddings for grounded RAG synthesis.",
        ],
    },
]
