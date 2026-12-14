"""dbt Transformation Domain Adapter for Data Platform AI.

Enforces:
1. Strict 4-layer architecture: raw -> staging -> dwh -> mart (banning intermediate layer).
2. Safe Model Preview: dbt show --limit 5 (strictly banning dbt --empty on tables).
3. Metadata-only reasoning over compiled manifest.json and declarative model specs.
4. Action proposal validation for spotlight_model, preview_model, and prefill_dbt_model.
"""

from __future__ import annotations

from typing import Any

from app.ai.contracts import ProposedAction


class DbtAssistantAdapter:
    """Domain adapter for dbt Transformation Studio."""

    domain: str = "dbt"

    def resolve_context(
        self,
        entity_id: str | None = None,
        question: str = "",
        matched_scenario_id: str | None = None,
    ) -> dict[str, Any]:
        """Delegates to ContextBroker for dbt models and playbook context."""
        from app.ai.context_broker import ContextBroker

        return ContextBroker.resolve_context(
            domain="dbt",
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
        """Executes dbt transformation slash commands (/list, /info, /preview, /create)."""
        q_trimmed = (clean_question or "").strip()
        meta = context.get("metadata", {})
        models = meta.get("models", [])

        # 1. Slash command /list
        if q_trimmed.startswith("/list"):
            stg_models = [m for m in models if m.get("layer") == "staging" or m.get("name", "").startswith("stg_")]
            dwh_models = [
                m for m in models if m.get("layer") == "dwh" or m.get("name", "").startswith(("fct_", "dim_", "fact_"))
            ]
            mart_models = [m for m in models if m.get("layer") == "mart" or m.get("name", "").startswith("mart_")]
            other_models = [m for m in models if m not in stg_models and m not in dwh_models and m not in mart_models]

            if lang == "vi" or q_trimmed.startswith("/"):
                lines = ["### **Danh Mục Mô Hình Biến Đổi dbt (/list)**\n"]
                lines.append(f"📦 Tổng cộng **{len(models)}** mô hình dbt được quản trị theo kiến trúc 4-layer:\n")

                if stg_models:
                    lines.append(f"🔹 **Staging Layer ({len(stg_models)} models - View 1:1 với raw):**")
                    for m in stg_models:
                        lines.extend((f"  • `{m.get('name')}` (mat: `{m.get('materialized', 'view')}`)",))

                if dwh_models:
                    lines.append(f"\n🔸 **DWH Layer ({len(dwh_models)} models - Kimball Facts & Dims):**")
                    for m in dwh_models:
                        uk = m.get("unique_key") or "Không có"
                        lines.append(
                            f"  • `{m.get('name')}` (mat: `{m.get('materialized', 'table')}`, unique_key: `{uk}`)"
                        )

                if mart_models:
                    lines.append(f"\n📊 **Mart Layer ({len(mart_models)} models - BI & Reporting):**")
                    for m in mart_models:
                        lines.extend((f"  • `{m.get('name')}` (mat: `{m.get('materialized', 'view')}`)",))

                if other_models:
                    lines.append(f"\n⚙️ **Other Models ({len(other_models)}):**")
                    for m in other_models:
                        lines.extend((f"  • `{m.get('name')}`",))

                lines.append(
                    "\n💡 *Gợi ý: Dùng `/info <tên_model>` để xem chi tiết hoặc `/preview <tên_model>` để chạy preview 5 dòng an toàn.*"
                )
                return "\n".join(lines)
            else:
                lines = [f"### **dbt Models Catalog ({len(models)} models)**\n"]
                for m in models:
                    lines.append(f"• `{m.get('name')}` ({m.get('layer', 'dwh')} | {m.get('materialized', 'view')})")
                return "\n".join(lines)

        # 2. Slash command /info
        if q_trimmed.startswith("/info"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip() if len(parts) > 1 else ""
            if not target and models:
                target = models[0].get("name", "")

            target_lower = target.lower()
            matched = next((m for m in models if m.get("name", "").lower() == target_lower), None)
            if not matched:
                if lang == "vi":
                    return f"⚠️ Không tìm thấy model `{target}` trong manifest/bundle. Dùng `/list` để xem các models hợp lệ."
                return f"⚠️ Model `{target}` not found. Use `/list` to view available models."

            name = matched.get("name")
            layer = matched.get("layer", "dwh")
            mat = matched.get("materialized", "view")
            uk = matched.get("unique_key") or "Chưa cấu hình"
            path = matched.get("path") or f"models/{layer}/{name}.sql"

            if lang == "vi":
                res = [
                    f"### **Chi Tiết Mô Hình dbt: `{name}` (/info)**\n",
                    f"• **Tầng kiến trúc (Layer):** `{layer.upper()}` (Thuộc chuẩn 4-layer: raw -> staging -> dwh -> mart)",
                    f"• **Hình thức lưu trữ (Materialization):** `{mat}`",
                    f"• **Khóa duy nhất (Unique Key):** `{uk}`",
                    f"• **File SQL Spec Path:** `{path}`",
                ]
                if mat == "incremental":
                    res.append("• **Chiến lược Incremental:** `merge` (Atomic upsert trên PostgreSQL)")
                res.append(
                    "\n💡 *Mẹo: Bạn có thể nhấn thẻ **Spotlight Model** để mở mã nguồn SQL hoặc thẻ **Preview 5 Rows** để xem dữ liệu kết quả an toàn.*"
                )
                return "\n".join(res)
            else:
                return (
                    f"### **dbt Model Details: `{name}` (/info)**\n\n"
                    f"• **Layer:** `{layer}`\n"
                    f"• **Materialization:** `{mat}`\n"
                    f"• **Unique Key:** `{uk}`\n"
                    f"• **Path:** `{path}`\n"
                )

        # 3. Slash command /preview
        if q_trimmed.startswith("/preview"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip() if len(parts) > 1 else ""
            if not target and models:
                target = models[0].get("name", "")

            matched = next((m for m in models if m.get("name", "").lower() == target.lower()), None)
            name = matched.get("name") if matched else target

            if lang == "vi":
                return (
                    f"### **Quy Trình Xem Trước Dữ Liệu An Toàn: `{name}` (/preview)**\n\n"
                    "Để đảm bảo an toàn tuyệt đối cho hệ thống dữ liệu Data Warehouse:\n\n"
                    "1. **Cơ chế thực thi an toàn:** Data Platform sử dụng lệnh **`dbt show --limit 5`** để biên dịch SQL và chỉ lấy 5 dòng kết quả mẫu.\n"
                    "2. **CẢNH BÁO CẤM KỴ (CRITICAL GUARD):** TUYỆT ĐỐI KHÔNG DÙNG lệnh `dbt --empty` trên các bảng có `materialized: table` vì dbt sẽ chạy lệnh `CREATE OR REPLACE TABLE ... AS SELECT ... WHERE false`, làm **XOÁ TRẮNG TOÀN BỘ DỮ LIỆU BẢNG PRODUCTION**!\n"
                    "3. **Giao dịch chỉ đọc (Read-only):** Mọi truy vấn preview được bọc trong read-only transaction, không làm thay đổi bảng đích.\n\n"
                    f"💡 *Nhấn nút **'Preview 5 Rows (Safe)'** trên Thẻ hành động bên dưới để mở ngay kết quả xem trước.*"
                )
            else:
                return (
                    f"### **Safe Model Preview: `{name}` (/preview)**\n\n"
                    "Uses 'dbt show --limit 5' under read-only transaction. Strictly bans 'dbt --empty' to prevent data truncation."
                )

        # 4. Slash command /create
        if q_trimmed.startswith("/create"):
            parts = q_trimmed.split(maxsplit=2)
            target_name = parts[1].strip() if len(parts) > 1 else "new_model"
            target_layer = parts[2].strip().lower() if len(parts) > 2 else "staging"
            if target_layer not in ("staging", "dwh", "mart"):
                target_layer = "staging"

            if lang == "vi":
                return (
                    f"### **Khởi Tạo Mô Hình dbt Mới: `{target_name}` (/create)**\n\n"
                    f"• **Tên mô hình:** `{target_name}`\n"
                    f"• **Tầng kiến trúc chỉ định:** `{target_layer.upper()}`\n"
                    "• **Quy chuẩn kiến trúc:** Phải tuân thủ chuẩn 4-layer (raw -> staging -> dwh -> mart). Tuyệt đối không tạo intermediate.\n\n"
                    "💡 *Tôi đã chuẩn bị sẵn mẫu template trong **Thẻ hành động bên dưới**. Bạn nhấn **'Pre-fill Model Form'** để mở form tạo nhanh.*"
                )
            else:
                return f"Scaffold new dbt model `{target_name}` in layer `{target_layer}`."

        return None

    def validate_action(self, action: ProposedAction) -> ProposedAction:
        """Validates action parameters and normalizes target_tab for dbt Studio."""
        act_dict = action.model_dump()
        valid_tabs = ("preview", "sql", "yaml", "tests", "logs")

        target_tab = act_dict.get("target_tab")
        if target_tab and target_tab not in valid_tabs:
            act_dict["target_tab"] = "preview"

        if action.type == "spotlight_model":
            if not act_dict.get("target_tab"):
                act_dict["target_tab"] = "sql"

        elif action.type == "preview_model":
            act_dict["target_tab"] = "preview"

        elif action.type == "prefill_dbt_model":
            payload = dict(action.form_payload or {})
            layer = str(payload.get("layer") or "staging").lower()
            if layer not in ("staging", "dwh", "mart"):
                layer = "staging"
            payload["layer"] = layer
            act_dict["form_payload"] = payload

        return ProposedAction.model_validate(act_dict)

    def get_queried_tables(self, context: dict[str, Any]) -> list[str]:
        """dbt metadata reasons strictly over compiled manifest and declarative specs."""
        return []
