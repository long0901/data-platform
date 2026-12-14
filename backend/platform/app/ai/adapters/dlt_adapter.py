"""DLT Ingestion Domain Adapter for Data Platform AI.

Handles:
1. Declarative DLT sources metadata (database connections, primary keys, write disposition).
2. DLT slash command resolution (/list, /info, /test, /create).
3. Ingestion action validation (normalizing target_tab and source paths).
4. Metadata-only audit (zero SQL catalog tables queried).
"""

from __future__ import annotations

from typing import Any

from app.ai.contracts import ProposedAction


class DltAssistantAdapter:
    """Domain adapter for dlt Database and File Ingestion Studio."""

    domain: str = "ingestion"

    def resolve_context(
        self,
        entity_id: str | None = None,
        question: str = "",
        matched_scenario_id: str | None = None,
    ) -> dict[str, Any]:
        """Delegates to ContextBroker for ingestion sources snapshot."""
        from app.ai.context_broker import ContextBroker

        return ContextBroker.resolve_context(
            domain="ingestion",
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
        """Executes ingestion slash commands (/list, /info, /test, /create)."""
        q_trimmed = (clean_question or "").strip()
        meta = context.get("metadata", {})
        sources = meta.get("sources", [])
        landing_files = meta.get("landing_files", [])

        # 1. Slash command /list
        if q_trimmed.startswith("/list"):
            if lang == "vi" or q_trimmed.startswith("/"):
                lines = ["### **Danh Sách Nguồn Dữ Liệu & Landing Files Ingestion (/list)**\n"]
                lines.append(f"📦 **{len(sources)}** nguồn ingestion đã cấu hình trong declarative bundle:\n")
                if not sources:
                    lines.append("*Chưa có nguồn dữ liệu nào được đăng ký.*")
                else:
                    for s in sources:
                        name = s.get("name", "")
                        stype = s.get("source_type", "unknown")
                        tbl = s.get("table", "raw")
                        disp = s.get("write_disposition", "append")
                        pk = s.get("primary_key") or "Không có (append-only)"
                        lines.append(
                            f"• **`{name}`** ({stype.upper()}): Đích `{tbl}` | Chế độ `{disp}` | Khóa chính: `{pk}`"
                        )

                if landing_files:
                    lines.append(f"\n📁 **{len(landing_files)}** tệp trong Landing Zone (`landing/`):\n")
                    for lf in landing_files[:5]:
                        fname = lf.get("filename", "")
                        fmt = lf.get("format", "Unknown")
                        sz = lf.get("size_formatted", "")
                        msrc = lf.get("matched_source") or "Chưa map source"
                        lines.append(f"• **`{fname}`** ({fmt}, {sz}) ➔ Source: `{msrc}`")
                    if len(landing_files) > 5:
                        lines.append(f"*...và {len(landing_files) - 5} tệp khác. Dùng `/files` để xem toàn bộ.*")

                lines.append(
                    "\n💡 *Gợi ý: Dùng `/info <tên_source_hoặc_file>` để soi chi tiết hoặc `/test <source>` để chuẩn bị chạy Smoke Test.*"
                )
                return "\n".join(lines)
            else:
                lines = ["### **Ingestion Sources & Landing Files Manifest (/list)**\n"]
                lines.append(f"📦 Total **{len(sources)}** configured ingestion sources:\n")
                for s in sources:
                    lines.append(
                        f"• **`{s.get('name')}`** ({s.get('source_type')}): Table `{s.get('table')}` | Mode `{s.get('write_disposition')}`"
                    )
                if landing_files:
                    lines.append(f"\n📁 Total **{len(landing_files)}** landing files in `landing/`:\n")
                    for lf in landing_files[:5]:
                        lines.append(f"• **`{lf.get('filename')}`** ({lf.get('format')}, {lf.get('size_formatted')})")
                lines.append("\n💡 *Tip: Use `/info <name_or_file>` or `/files`.*")
                return "\n".join(lines)

        # 2. Slash command /files
        if q_trimmed.startswith("/files"):
            if lang == "vi" or q_trimmed.startswith("/"):
                lines = ["### **Danh Sách Tệp Trong Landing Zone (/files)**\n"]
                if not landing_files:
                    lines.append("📁 Hiện tại chưa có tệp nào trong thư mục Landing Zone (`landing/`).")
                    lines.append(
                        "\n💡 *Bạn có thể kéo thả tệp CSV, Parquet hoặc JSONL vào khu vực File Dropzone để bắt đầu nạp.*"
                    )
                else:
                    lines.append(f"📁 Tìm thấy **{len(landing_files)}** tệp sẵn sàng nạp:\n")
                    for lf in landing_files:
                        fname = lf.get("filename", "")
                        fmt = lf.get("format", "Unknown")
                        sz = lf.get("size_formatted", "")
                        msrc = lf.get("matched_source") or "Chưa liên kết source"
                        lines.append(f"• **`{fname}`** | Định dạng: `{fmt}` | Dung lượng: `{sz}` | Source: `{msrc}`")
                    lines.append(
                        "\n💡 *Mẹo: Dùng `/info <tên_file>` hoặc `/profile <tên_file>` để kiểm tra chi tiết cấu trúc cột.*"
                    )
                return "\n".join(lines)
            else:
                lines = ["### **Landing Zone Files Catalog (/files)**\n"]
                lines.append(f"Total files: {len(landing_files)}")
                for lf in landing_files:
                    lines.append(f"• `{lf.get('filename')}` ({lf.get('format')}, {lf.get('size_formatted')})")
                return "\n".join(lines)

        # 3. Slash command /info
        if q_trimmed.startswith("/info"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip() if len(parts) > 1 else ""

            # Check if target matches a landing file first
            matched_file = None
            if target:
                target_lower = target.lower()
                matched_file = next(
                    (
                        f
                        for f in landing_files
                        if f.get("filename", "").lower() == target_lower
                        or f.get("filename", "").lower().startswith(target_lower)
                    ),
                    None,
                )
                if not matched_file and any(
                    target_lower.endswith(ext) for ext in (".csv", ".parquet", ".jsonl", ".xlsx", ".json")
                ):
                    matched_file = {"filename": target, "format": "File", "size_formatted": "Unknown"}

            if matched_file:
                fname = matched_file.get("filename", target)
                fmt = matched_file.get("format", "Unknown")
                sz = matched_file.get("size_formatted", "Unknown")
                msrc = matched_file.get("matched_source") or "Chưa có Filesystem Source liên kết"

                is_xlsx = fname.lower().endswith(".xlsx")
                if lang == "vi":
                    res = [
                        f"### **Chi Tiết Landing File: `{fname}` (/info)**\n",
                        f"• **Tên tệp:** `{fname}`",
                        f"• **Định dạng:** `{fmt}`",
                        f"• **Kích thước:** `{sz}`",
                        f"• **Nguồn Ingestion liên kết:** `{msrc}`",
                    ]
                    if is_xlsx:
                        res.append("\n⚠️ **CẢNH BÁO QUY CHUẨN ĐỊNH DẠNG (Format Strictness):**")
                        res.append(
                            "Hệ thống **không cho phép nạp trực tiếp file Excel (.xlsx)** vào Data Warehouse để phòng ngừa trôi kiểu dữ liệu ngầm định (type drift), lỗi tràn bộ nhớ trên sheets lớn, và tự động ép kiểu sai cho ID/Ngày tháng."
                        )
                        res.append(
                            "👉 **Khuyến nghị:** Vui lòng chuyển đổi sang định dạng **CSV (UTF-8)** hoặc **Parquet** trước khi đưa vào Landing Zone."
                        )
                    else:
                        res.append(
                            "\n💡 *Mẹo: Bạn có thể nhấn thẻ **Spotlight Landing File** hoặc **Inspect File Profile** để xem trước 50 dòng mẫu dữ liệu an toàn (Zero PII).*"
                        )
                    return "\n".join(res)
                else:
                    return (
                        f"### **Landing File Details: `{fname}` (/info)**\n\n"
                        f"• **File:** `{fname}`\n"
                        f"• **Format:** `{fmt}`\n"
                        f"• **Size:** `{sz}`\n"
                        f"• **Matched Source:** `{msrc}`\n"
                    )

            if not target and sources:
                target = sources[0].get("name", "")

            target_lower = target.lower()
            matched = next((s for s in sources if s.get("name", "").lower() == target_lower), None)
            if not matched:
                if lang == "vi":
                    return f"⚠️ Không tìm thấy nguồn dữ liệu hoặc tệp `{target}` trong bundle/landing zone. Dùng `/list` hoặc `/files` để xem các mục hợp lệ."
                return f"⚠️ Source or file `{target}` not found. Use `/list` or `/files` to view available items."

            name = matched.get("name")
            stype = matched.get("source_type", "database")
            tbl = matched.get("table", f"raw.{name}")
            disp = matched.get("write_disposition", "append")
            pk = matched.get("primary_key") or "Không có (append-only)"
            path = matched.get("path") or f"sources/{name}.yaml"

            if lang == "vi":
                return (
                    f"### **Chi Tiết Cấu Hình Nguồn Ingestion: `{name}` (/info)**\n\n"
                    f"• **Loại nguồn:** `{stype}`\n"
                    f"• **Bảng đích (Schema raw):** `{tbl}`\n"
                    f"• **Chiến lược ghi (Write Disposition):** `{disp}`\n"
                    f"• **Khóa chính (Primary Key):** `{pk}`\n"
                    f"• **Declarative Spec Path:** `{path}`\n\n"
                    "💡 *Mẹo an toàn: Với các bảng lớn, nên dùng `merge` kèm composite primary key và cursor `updated_at` để nạp incremental hiệu quả.*"
                )
            else:
                return (
                    f"### **Ingestion Source Configuration: `{name}` (/info)**\n\n"
                    f"• **Source Type:** `{stype}`\n"
                    f"• **Destination Table:** `{tbl}`\n"
                    f"• **Write Disposition:** `{disp}`\n"
                    f"• **Primary Key:** `{pk}`\n"
                    f"• **Spec Path:** `{path}`\n"
                )

        # 4. Slash command /profile
        if q_trimmed.startswith("/profile"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip() if len(parts) > 1 else ""
            if not target and landing_files:
                target = landing_files[0].get("filename", "")

            matched_file = (
                next((f for f in landing_files if f.get("filename", "").lower() == target.lower()), None)
                if target
                else None
            )

            fname = matched_file.get("filename", target) if matched_file else target
            fmt = matched_file.get("format", "CSV") if matched_file else "CSV"
            sz = matched_file.get("size_formatted", "Unknown") if matched_file else "Unknown"

            if lang == "vi":
                return (
                    f"### **Hồ Sơ Cấu Trúc Tệp Landing: `{fname}` (/profile)**\n\n"
                    f"• **Tên tệp:** `{fname}`\n"
                    f"• **Định dạng nhận diện:** `{fmt}`\n"
                    f"• **Dung lượng:** `{sz}`\n"
                    f"• **Phân tách cột (Delimiter):** Tự động suy luận (comma `,`, semicolon `;` hoặc tab `\\t`)\n"
                    f"• **Trạng thái giải mã:** UTF-8 an toàn (Zero PII metadata inspection)\n\n"
                    "💡 *Bạn có thể nhấn vào thẻ hành động **Inspect File Profile** để mở Data Preview 50 dòng mẫu trực tiếp trong giao diện.*"
                )
            else:
                return (
                    f"### **Landing File Structural Profile: `{fname}` (/profile)**\n\n"
                    f"• **Filename:** `{fname}`\n"
                    f"• **Format:** `{fmt}`\n"
                    f"• **Size:** `{sz}`\n"
                )

        # 5. Slash command /test
        if q_trimmed.startswith("/test"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip() if len(parts) > 1 else ""
            if not target and sources:
                target = sources[0].get("name", "")

            if lang == "vi":
                return (
                    f"### **Quy Trình Smoke Test Cách Ly Cho Source `{target}` (/test)**\n\n"
                    "Trong Data Platform, để đảm bảo an toàn tuyệt đối cho tầng dữ liệu production:\n\n"
                    f"1. **Chế độ kiểm thử (Smoke Test):** Hệ thống chỉ trích xuất **100** dòng mẫu đầu tiên.\n"
                    "2. **Schema đích cô lập:** Dữ liệu được nạp vào schema **`raw_smoke`**, hoàn toàn tách biệt khỏi schema `raw` chính thức.\n"
                    "3. **Thư mục pipeline tạm thời:** Sử dụng `pipelines_dir` tạm riêng và tự dọn dẹp sau khi chạy để tránh ô nhiễm pending package.\n"
                    "4. **Xác thực cấu trúc:** Kiểm tra kiểu dữ liệu và nullability trước khi deploy pipeline định kỳ.\n\n"
                    f"💡 *Bạn có thể nhấn nút **Review Test Run (100 Rows)** trên Action Card để mở modal xác nhận chạy thử nghiệm.*"
                )
            else:
                return (
                    f"### **Smoke Test Isolation Protocol for `{target}` (/test)**\n\n"
                    "1. Extracts exactly **100** sample rows.\n"
                    "2. Loads strictly into isolated schema **`raw_smoke`**.\n"
                    "3. Uses temporary pipeline directory with deterministic cleanup.\n"
                )

        return None

    def validate_action(self, action: ProposedAction) -> ProposedAction:
        """Validates action target_tab and parameters for DLT Studio (Database & Files)."""
        act_dict = action.model_dump()
        valid_tabs = ("overview", "preview", "yaml", "execution", "packages", "files")

        target_tab = act_dict.get("target_tab")
        if target_tab and target_tab not in valid_tabs:
            act_dict["target_tab"] = "overview"

        if action.type == "trigger_source_test":
            payload = dict(action.form_payload or {})
            payload["is_test"] = True
            payload["limit"] = 100
            payload["target_schema"] = "raw_smoke"
            act_dict["form_payload"] = payload

        elif action.type == "spotlight_landing_file":
            act_dict["target_tab"] = "files"

        elif action.type == "inspect_file_profile":
            act_dict["target_tab"] = "preview"

        elif action.type == "prefill_file_source":
            act_dict["target_tab"] = "files"
            payload = dict(action.form_payload or {})
            payload.setdefault("source_type", "filesystem")
            act_dict["form_payload"] = payload

        return ProposedAction.model_validate(act_dict)

    def get_queried_tables(self, context: dict[str, Any]) -> list[str]:
        """Ingestion metadata reasons strictly over declarative bundle, landing files, and pipeline status."""
        return []
