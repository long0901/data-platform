"""Airflow Pipelines Orchestrator Domain Adapter for Data Platform AI.

Enforces:
1. Standard batch pipeline architecture: [dlt_sources] >> dbt_build >> refresh_notify (trigger_rule="all_done").
2. Safe Catchup Guardrail: Mandates catchup: false to prevent runaway execution storms on LocalExecutor.
3. Metadata-only reasoning over Airflow DAG runs, task instances, and declarative specs.
4. Risk classification: MUTATE for trigger_dag_run (requires explicit approval), VIEW for spotlight and diagnostics.
"""

from __future__ import annotations

from typing import Any

from app.ai.contracts import ProposedAction


class PipelinesAssistantAdapter:
    """Domain adapter for Airflow Pipeline Orchestrator Studio."""

    domain: str = "pipelines"

    def resolve_context(
        self,
        entity_id: str | None = None,
        question: str = "",
        matched_scenario_id: str | None = None,
    ) -> dict[str, Any]:
        """Delegates to ContextBroker for pipeline DAGs and playbook context."""
        from app.ai.context_broker import ContextBroker

        return ContextBroker.resolve_context(
            domain="pipelines",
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
        """Executes pipelines slash commands (/list, /info, /trigger, /diagnose, /create)."""
        q_trimmed = (clean_question or "").strip()
        meta = context.get("metadata", {})
        dags = meta.get("dags", [])

        # 1. Slash command /list
        if q_trimmed.startswith("/list"):
            if lang == "vi" or q_trimmed.startswith("/"):
                lines = ["### **Danh Mục Pipeline Điều Phối Airflow (/list)**\n"]
                lines.append(
                    f"⏱️ Tổng cộng **{len(dags)}** batch pipeline DAGs được quản trị trên Airflow 3 (LocalExecutor):\n"
                )
                for d in dags:
                    d_name = d.get("name")
                    sched = d.get("schedule") or "Tự kích hoạt / Manual"
                    srcs = d.get("dlt_sources", [])
                    models = d.get("dbt_models", [])
                    lines.append(f"• **`{d_name}`** (Lịch: `{sched}`)")
                    if srcs:
                        lines.append(f"  - Ingestion: {len(srcs)} sources ({', '.join([f'`{s}`' for s in srcs[:3]])})")
                    if models:
                        lines.append(
                            f"  - Transformation: {len(models)} models ({', '.join([f'`{m}`' for m in models[:3]])})"
                        )

                lines.append(
                    "\n💡 *Gợi ý: Dùng `/info <tên_dag>` để soi chi tiết hoặc `/diagnose <tên_dag>` để chẩn đoán sự cố.*"
                )
                return "\n".join(lines)
            else:
                lines = [f"### **Airflow Pipelines Catalog ({len(dags)} DAGs)**\n"]
                for d in dags:
                    lines.append(f"• `{d.get('name')}` (schedule: `{d.get('schedule', 'manual')}`)")
                return "\n".join(lines)

        # 2. Slash command /info
        if q_trimmed.startswith("/info"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip() if len(parts) > 1 else ""
            if not target and dags:
                target = dags[0].get("name", "")

            target_lower = target.lower()
            matched = next((d for d in dags if d.get("name", "").lower() == target_lower), None)
            if not matched:
                if lang == "vi":
                    return f"⚠️ Không tìm thấy pipeline DAG `{target}` trong manifest/bundle. Dùng `/list` để xem danh sách hợp lệ."
                return f"⚠️ Pipeline DAG `{target}` not found. Use `/list` to view available DAGs."

            name = matched.get("name")
            sched = matched.get("schedule") or "Tự kích hoạt / Manual"
            path = matched.get("path") or f"pipelines/{name}.yaml"
            srcs = matched.get("dlt_sources", [])
            models = matched.get("dbt_models", [])

            if lang == "vi":
                res = [
                    f"### **Chi Tiết Pipeline DAG: `{name}` (/info)**\n",
                    f"• **Tên định danh DAG:** `{name}`",
                    f"• **Lịch biểu (Schedule):** `{sched}` (UTC)",
                    f"• **File Spec Path:** `{path}`",
                    f"• **Chuỗi thực thi chuẩn:** `[{len(srcs)} dlt sources] >> dbt_build ({len(models)} models) >> refresh_notify (all_done)`",
                    "• **Chính sách Catchup:** `catchup: false` (Chống bão tải trên LocalExecutor)",
                    "\n💡 *Mẹo: Bạn có thể nhấn thẻ **Inspect DAG** để mở sơ đồ cấu trúc hoặc thẻ **Trigger Run** để kích hoạt chạy.*",
                ]
                return "\n".join(res)
            else:
                return (
                    f"### **Pipeline DAG Details: `{name}` (/info)**\n\n"
                    f"• **Name:** `{name}`\n"
                    f"• **Schedule:** `{sched}`\n"
                    f"• **Path:** `{path}`\n"
                )

        # 3. Slash command /trigger
        if q_trimmed.startswith("/trigger"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip() if len(parts) > 1 else ""
            if not target and dags:
                target = dags[0].get("name", "")

            matched = next((d for d in dags if d.get("name", "").lower() == target.lower()), None)
            name = matched.get("name") if matched else target

            if lang == "vi":
                return (
                    f"### **Kích Hoạt Chạy Pipeline: `{name}` (/trigger)**\n\n"
                    "⚠️ **CẢNH BÁO AN TOÀN (MUTATE RISK):**\n"
                    "Thao tác kích hoạt chạy pipeline sẽ đưa các tasks vào hàng đợi của Airflow scheduler và ghi dữ liệu mới vào PostgreSQL DWH.\n\n"
                    "1. **Cơ chế kiểm soát:** Thao tác này bắt buộc phải qua xác nhận người dùng (`requires_approval = True`).\n"
                    "2. **Thứ tự thực thi:** Toàn bộ nguồn nạp sẽ chạy trước, tiếp theo là biên dịch dbt models, và cuối cùng gửi thông báo.\n\n"
                    f"💡 *Nhấn nút **'Review Run Execution'** trên Thẻ hành động bên dưới để mở hộp thoại xác nhận an toàn.*"
                )
            else:
                return (
                    f"### **Trigger Pipeline Execution: `{name}` (/trigger)**\n\n"
                    "Requires approval before execution. Review and confirm in the Action Card below."
                )

        # 4. Slash command /diagnose
        if q_trimmed.startswith("/diagnose"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip() if len(parts) > 1 else ""
            if not target and dags:
                target = dags[0].get("name", "")

            matched = next((d for d in dags if d.get("name", "").lower() == target.lower()), None)
            name = matched.get("name") if matched else target

            if lang == "vi":
                return (
                    f"### **Chẩn Đoán Sự Cố Pipeline: `{name}` (/diagnose)**\n\n"
                    "Quy trình khoanh vùng lỗi theo tiêu chuẩn vận hành Airflow 3:\n\n"
                    "1. **Kiểm tra tầng nạp (dlt_sources):** Nếu task nạp thất bại, kiểm tra kết nối tới database nguồn hoặc schema drift.\n"
                    "2. **Kiểm tra tầng biến đổi (dbt_build):** Nếu `dbt_build` fail, kiểm tra cú pháp SQL hoặc các data tests (unique, not_null).\n"
                    "3. **Cách khắc phục an toàn:** Sau khi sửa lỗi cấu hình/dữ liệu, dùng hành động **Clear Task Instance** thay vì mark success thủ công.\n\n"
                    f"💡 *Nhấn nút **'View Error Logs'** trên Thẻ hành động bên dưới để soi log chi tiết của lần chạy gần nhất.*"
                )
            else:
                return f"Diagnose task failures and inspect logs for pipeline `{name}`."

        # 5. Slash command /create
        if q_trimmed.startswith("/create"):
            parts = q_trimmed.split(maxsplit=2)
            target_name = parts[1].strip() if len(parts) > 1 else "new_pipeline"
            target_sched = parts[2].strip() if len(parts) > 2 else "0 2 * * *"

            if lang == "vi":
                return (
                    f"### **Khởi Tạo Pipeline DAG Mới: `{target_name}` (/create)**\n\n"
                    f"• **Tên Pipeline:** `{target_name}`\n"
                    f"• **Lịch biểu đề xuất:** `{target_sched}` (UTC)\n"
                    "• **Cấu trúc chuẩn:** Khai báo liên kết các `dlt_sources` và `dbt_models` với `catchup: false`.\n\n"
                    "💡 *Tôi đã chuẩn bị sẵn mẫu cấu hình trong **Thẻ hành động bên dưới**. Bạn nhấn **'Pre-fill DAG Spec'** để mở form tạo.*"
                )
            else:
                return f"Scaffold new pipeline DAG `{target_name}` with schedule `{target_sched}`."

        return None

    def validate_action(self, action: ProposedAction) -> ProposedAction:
        """Validates action parameters and normalizes target_tab for Pipelines Studio."""
        act_dict = action.model_dump()
        valid_tabs = ("composition", "schedule", "yaml", "runs")

        target_tab = act_dict.get("target_tab")
        if target_tab and target_tab not in valid_tabs:
            act_dict["target_tab"] = "composition"

        if action.type == "spotlight_pipeline_dag":
            if not act_dict.get("target_tab"):
                act_dict["target_tab"] = "composition"

        elif action.type == "diagnose_pipeline_run":
            act_dict["target_tab"] = "runs"

        elif action.type == "trigger_dag_run":
            act_dict["requires_approval"] = True

        elif action.type == "prefill_pipeline_form":
            act_dict["requires_approval"] = True

        return ProposedAction.model_validate(act_dict)

    def get_queried_tables(self, context: dict[str, Any]) -> list[str]:
        """Pipeline metadata reasons strictly over declarative specs and DAG states."""
        return []
