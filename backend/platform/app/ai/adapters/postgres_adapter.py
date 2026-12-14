"""PostgreSQL Operations & Database Explorer Domain Adapter for Data Platform AI.

Enforces:
1. Strict 4-layer database topology: raw (landing) -> staging (views) -> dwh (tables) -> mart (BI views).
2. Safe VACUUM Guardrails: Recommends non-blocking VACUUM (ANALYZE) and strictly prohibits VACUUM FULL during production.
3. Metadata-only reasoning over system catalogs (pg_class, pg_namespace, pg_stat_user_tables) with Zero Raw Business Data Access.
4. Risk classification: MUTATE for vacuum recommendation/execution, DRAFT for table scaffolding, VIEW for relation spotlight.
"""

from __future__ import annotations

from typing import Any

from app.ai.contracts import ProposedAction


class PostgresAssistantAdapter:
    """Domain adapter for PostgreSQL Database Explorer Studio (/postgres)."""

    domain: str = "postgres"

    def resolve_context(
        self,
        entity_id: str | None = None,
        question: str = "",
        matched_scenario_id: str | None = None,
    ) -> dict[str, Any]:
        """Delegates to ContextBroker for database catalog, schema tree, and operational playbooks."""
        from app.ai.context_broker import ContextBroker

        return ContextBroker.resolve_context(
            domain="postgres",
            entity_id=entity_id,
            question=question,
            matched_scenario_id=matched_scenario_id,
        )

    def resolve_command(
        self,
        clean_question: str,
        context: dict[str, Any],
        lang: str = "vi",
        history: list[Any] | None = None,
    ) -> str | None:
        """Executes postgres slash commands (/list, /info, /bloat, /vacuum, /create)."""
        q_trimmed = (clean_question or "").strip()
        meta = context.get("metadata", {})
        schemas = meta.get("schemas", [])
        tables = meta.get("tables", [])

        # 1. Slash command /list
        if q_trimmed.startswith("/list"):
            parts = q_trimmed.split(maxsplit=1)
            target_schema = parts[1].strip().lower() if len(parts) > 1 else ""

            if target_schema:
                # Filter relations in target schema
                matched_tables = [t for t in tables if t.get("schema", "").lower() == target_schema]
                if lang == "vi" or q_trimmed.startswith("/"):
                    lines = [f"### **Danh Sách Quan Hệ Trong Schema: `{target_schema}` (/list)**\n"]
                    if not matched_tables:
                        lines.append(
                            f"Không tìm thấy bảng/view nào trong schema `{target_schema}` (hoặc schema trống)."
                        )
                    else:
                        lines.append(f"Tổng cộng **{len(matched_tables)}** bảng/views:\n")
                        for t in matched_tables[:15]:
                            t_name = t.get("name")
                            t_type = t.get("type", "table")
                            rows = t.get("row_estimate", 0)
                            lines.append(f"• **`{target_schema}.{t_name}`** (`{t_type}`, ~{rows:,} rows)")
                        if len(matched_tables) > 15:
                            lines.append(f"\n*...và {len(matched_tables) - 15} quan hệ khác.*")
                    lines.append("\n💡 *Gợi ý: Dùng `/info <schema.table>` để xem chi tiết kích thước và DDL.*")
                    return "\n".join(lines)
                else:
                    lines = [f"### **Relations in Schema `{target_schema}` ({len(matched_tables)} items)**\n"]
                    for t in matched_tables:
                        lines.append(f"• `{t.get('schema')}.{t.get('name')}` ({t.get('type')})")
                    return "\n".join(lines)

            # No specific schema provided: List 4 core layers
            if lang == "vi" or q_trimmed.startswith("/"):
                lines = ["### **Danh Mục Phân Tầng Schemas PostgreSQL (/list)**\n"]
                lines.append(
                    f"Cơ sở dữ liệu DWH hiện quản trị **{len(schemas)}** schemas theo chuẩn kiến trúc 4-layer:\n"
                )
                core_layers = ["raw", "staging", "dwh", "mart"]
                for s in schemas:
                    s_name = s.get("name", "")
                    s_owner = s.get("owner", "postgres")
                    is_core = s_name in core_layers
                    tag = "Core Layer" if is_core else "Extension/Utility"
                    lines.append(f"• **`{s_name}`** (Owner: `{s_owner}`, Phân loại: `{tag}`)")

                lines.append(
                    "\n💡 *Gợi ý: Dùng `/list <schema>` (ví dụ `/list raw`) để xem danh sách bảng của schema đó.*"
                )
                return "\n".join(lines)
            else:
                lines = [f"### **PostgreSQL Schemas ({len(schemas)} schemas)**\n"]
                for s in schemas:
                    lines.append(f"• `{s.get('name')}` (owner: `{s.get('owner')}`)")
                return "\n".join(lines)

        # 2. Slash command /info
        if q_trimmed.startswith("/info"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip() if len(parts) > 1 else ""

            schema_part = "raw"
            table_part = target
            if "." in target:
                schema_part, table_part = target.split(".", maxsplit=1)
            elif not target and tables:
                first_t = tables[0]
                schema_part = first_t.get("schema", "raw")
                table_part = first_t.get("name", "")

            matched = next(
                (
                    t
                    for t in tables
                    if t.get("name", "").lower() == table_part.lower()
                    and (not schema_part or t.get("schema", "").lower() == schema_part.lower())
                ),
                None,
            )

            if not matched and tables:
                # Try finding just by name
                matched = next((t for t in tables if t.get("name", "").lower() == target.lower()), None)

            if not matched:
                if lang == "vi":
                    return f"⚠️ Không tìm thấy bảng/view `{target}` trong PostgreSQL catalog. Dùng `/list` để kiểm tra danh sách bảng hợp lệ."
                return f"⚠️ Relation `{target}` not found in database catalog. Use `/list` to view available tables."

            s_name = matched.get("schema", schema_part)
            t_name = matched.get("name", table_part)
            rel_type = matched.get("type", "table")
            owner = matched.get("owner", "postgres")
            row_est = matched.get("row_estimate", 0)
            size_bytes = matched.get("total_size_bytes", 0)
            size_mb = f"{size_bytes / (1024 * 1024):.2f} MB" if size_bytes else "0 MB"

            if lang == "vi":
                res = [
                    f"### **Chi Tiết Quan Hệ Database: `{s_name}.{t_name}` (/info)**\n",
                    f"• **Schema Layer:** `{s_name}`",
                    f"• **Tên bảng/view:** `{t_name}`",
                    f"• **Loại quan hệ (Relkind):** `{rel_type}`",
                    f"• **Chủ sở hữu (Owner):** `{owner}`",
                    f"• **Ước tính số dòng:** ~`{row_est:,}` rows",
                    f"• **Kích thước vật lý:** `{size_mb}`",
                    "\n💡 *Mẹo: Nhấn nút **'Focus Table / View'** trên Thẻ hành động bên dưới để soi cấu trúc cột và DDL.*",
                ]
                return "\n".join(res)
            else:
                return (
                    f"### **Relation Details: `{s_name}.{t_name}` (/info)**\n\n"
                    f"• **Schema:** `{s_name}`\n"
                    f"• **Type:** `{rel_type}`\n"
                    f"• **Size:** `{size_mb}` (~{row_est:,} rows)\n"
                )

        # 3. Slash command /bloat
        if q_trimmed.startswith("/bloat"):
            bloat_candidates = [t for t in tables if t.get("dead_tuples", 0) > 0]
            bloat_candidates.sort(key=lambda x: x.get("dead_tuples", 0), reverse=True)

            if lang == "vi":
                lines = [
                    "### **Kiểm Tra Dead Tuples & Độ Phình Bảng (Table Bloat) (/bloat)**\n",
                    "Cơ chế MVCC của PostgreSQL lưu trữ các bản ghi cũ dưới dạng dead tuples sau các thao tác UPDATE/DELETE:\n",
                ]
                if not bloat_candidates:
                    lines.append(
                        "✅ **Trạng thái xuất sắc:** Không phát hiện bảng nào có lượng dead tuples đáng kể. Database đang hoạt động tối ưu!"
                    )
                else:
                    lines.append(
                        f"⚠️ Phát hiện **{len(bloat_candidates[:5])}** bảng cần được giám sát bảo trì định kỳ:\n"
                    )
                    for t in bloat_candidates[:5]:
                        s = t.get("schema")
                        name = t.get("name")
                        dead = t.get("dead_tuples", 0)
                        live = t.get("live_tuples", 0)
                        pct = t.get("dead_tuple_pct", 0.0)
                        lines.append(f"• **`{s}.{name}`**: {dead:,} dead tuples ({pct}% bloat / {live:,} live rows)")

                    lines.append(
                        "\n💡 *Khuyến nghị an toàn: Chạy lệnh `VACUUM (ANALYZE)` để dọn dẹp dead tuples mà không gây lock bảng.*"
                    )
                return "\n".join(lines)
            else:
                return f"PostgreSQL Dead Tuples Bloat Audit: {len(bloat_candidates)} candidate tables detected."

        # 4. Slash command /vacuum
        if q_trimmed.startswith("/vacuum"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip() if len(parts) > 1 else ""

            schema_part = "raw"
            table_part = target
            if "." in target:
                schema_part, table_part = target.split(".", maxsplit=1)
            elif not target and tables:
                schema_part = tables[0].get("schema", "raw")
                table_part = tables[0].get("name", "customers")

            full_name = f"{schema_part}.{table_part}"

            if lang == "vi":
                return (
                    f"### **Kế Hoạch Bảo Trì Tối Ưu Bảng: `{full_name}` (/vacuum)**\n\n"
                    "🛡️ **QUY TẮC AN TOÀN VẬN HÀNH DATABASE (POSTGRESQL 18):**\n\n"
                    f"1. **Lệnh đề xuất (Non-blocking):**\n"
                    f"   ```sql\n   VACUUM (ANALYZE) {full_name};\n   ```\n"
                    "   *Lệnh này giải phóng dead tuples và cập nhật planner statistics mà KHÔNG khóa quyền đọc/ghi concurrent.* \n\n"
                    "2. **CẢNH BÁO CẤM KỴ (ZERO DOWNTIME MANDATE):**\n"
                    f"   ⚠️ **TUYỆT ĐỐI KHÔNG** chạy `VACUUM FULL {full_name};` trong giờ vận hành vì lệnh này sẽ giữ khóa độc quyền `ACCESS EXCLUSIVE`, làm treo toàn bộ ứng dụng và dlt pipelines!\n\n"
                    f"💡 *Nhấn nút **'Review VACUUM SQL'** trên Thẻ hành động bên dưới để xác nhận thực thi.*"
                )
            else:
                return (
                    f"### **VACUUM Strategy for `{full_name}` (/vacuum)**\n\n"
                    f"Run `VACUUM (ANALYZE) {full_name};` non-blocking. Prohibit VACUUM FULL during production."
                )

        # 5. Slash command /create
        if q_trimmed.startswith("/create"):
            parts = q_trimmed.split(maxsplit=2)
            target_schema = parts[1].strip() if len(parts) > 1 else "raw"
            target_table = parts[2].strip() if len(parts) > 2 else "new_table"

            if lang == "vi":
                return (
                    f"### **Khởi Tạo Bảng Mới Trong Schema `{target_schema}` (/create)**\n\n"
                    f"• **Schema đích:** `{target_schema}`\n"
                    f"• **Tên bảng đề xuất:** `{target_table}`\n"
                    "• **Nguyên tắc phân tầng:** Đảm bảo kiểu dữ liệu chuẩn Postgres 18 và có khóa chính định danh (`id` hoặc composite PK).\n\n"
                    "💡 *Tôi đã tạo sẵn đề xuất cấu hình trong **Thẻ hành động bên dưới**. Nhấn **'Pre-fill Table Form'** để mở hộp thoại tạo.*"
                )
            else:
                return f"Scaffold new table `{target_schema}.{target_table}`."

        return None

    def validate_action(self, action: ProposedAction) -> ProposedAction:
        """Validates action parameters and normalizes target_tab for Postgres Explorer."""
        act_dict = action.model_dump()
        valid_tabs = ("overview", "schema", "preview", "ddl")

        target_tab = act_dict.get("target_tab")
        if target_tab and target_tab not in valid_tabs:
            act_dict["target_tab"] = "overview"

        if action.type == "spotlight_pg_relation":
            if not act_dict.get("target_tab"):
                act_dict["target_tab"] = "overview"
            act_dict["requires_approval"] = False

        elif action.type == "inspect_pg_bloat":
            act_dict["target_tab"] = "overview"
            act_dict["requires_approval"] = False

        elif action.type == "recommend_pg_vacuum":
            act_dict["target_tab"] = "overview"
            act_dict["requires_approval"] = True

        elif action.type == "prefill_pg_table_form":
            act_dict["target_tab"] = "schema"
            act_dict["requires_approval"] = True

        return ProposedAction.model_validate(act_dict)

    def get_queried_tables(self, context: dict[str, Any]) -> list[str]:
        """PostgreSQL adapter queries strictly system catalogs, zero raw business data."""
        return ["pg_class", "pg_namespace", "pg_stat_user_tables", "information_schema.tables"]
