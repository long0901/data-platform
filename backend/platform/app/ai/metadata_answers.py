"""Deterministic metadata-only answer generators for Access & Workspace copilots."""

from __future__ import annotations

from typing import Any

from app.ai.action_extractors import (
    extract_access_grant_action,
    extract_access_prefill_action,
    extract_workspace_prefill_action,
)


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

