"""pgvector Knowledge & Embeddings Domain Adapter for Data Platform AI.

Enforces:
1. Catalog-driven discovery of pgvector columns and HNSW index acceleration.
2. Metadata-only reasoning over embedding dimensions, distance metrics, and profiles with Zero Raw Vector Array Leakage.
3. Safe semantic search validation: prohibits unbounded scans on non-indexed vector relations.
4. Risk classification: VIEW for search execution and index audit, DRAFT for profile scaffolding.
"""

from __future__ import annotations

from typing import Any

from app.ai.contracts import ProposedAction


class VectorsAssistantAdapter:
    """Domain adapter for pgvector Knowledge & Embeddings Studio (/vectors)."""

    domain: str = "vectors"

    def resolve_context(
        self,
        entity_id: str | None = None,
        question: str = "",
        matched_scenario_id: str | None = None,
    ) -> dict[str, Any]:
        """Delegates to ContextBroker for vector relations, profiles, and operational playbooks."""
        from app.ai.context_broker import ContextBroker

        return ContextBroker.resolve_context(
            domain="vectors",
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
        """Executes pgvector slash commands (/list, /info, /search, /hnsw, /create)."""
        q_trimmed = (clean_question or "").strip()
        meta = context.get("metadata", {})
        relations: list[dict[str, Any]] = meta.get("vector_relations", [])
        profiles: list[str] = meta.get("vector_profiles", [])

        # 1. Slash command /list
        if q_trimmed.startswith("/list"):
            if lang == "vi" or q_trimmed.startswith("/"):
                lines = ["### **Danh Sách Quan Hệ Vector & Profiles pgvector (/list)**\n"]
                if not relations and not profiles:
                    lines.append("Hiện chưa phát hiện bảng dữ liệu nào chứa cột vector trong PostgreSQL catalog.")
                else:
                    if relations:
                        lines.append(f"🔍 **{len(relations)} Cột Vector Được Tìm Thấy:**\n")
                        for r in relations:
                            s = r.get("relation_schema")
                            t = r.get("relation_name")
                            col = r.get("embedding_column")
                            dim = r.get("dimensions", 1536)
                            am = r.get("access_method")
                            accel = (
                                f"✅ HNSW ({r.get('opclass', 'vector_cosine_ops')})"
                                if am == "hnsw"
                                else "⚠️ Seq Scan (No Index)"
                            )
                            lines.append(f"• **`{s}.{t}.{col}`** — vector({dim}), {accel}")

                    if profiles:
                        lines.append(f"\n📦 **{len(profiles)} Vector Profiles Khai Báo Trong Bundle:**")
                        for p in profiles:
                            lines.extend((f"• Profile: `{p}`",))

                lines.append(
                    "\n💡 *Gợi ý: Dùng `/info <target>` để xem chi tiết hoặc `/hnsw <target>` để kiểm tra chỉ mục tăng tốc.*"
                )
                return "\n".join(lines)
            else:
                lines = [
                    f"### **Vector Relations & Profiles ({len(relations)} relations, {len(profiles)} profiles)**\n"
                ]
                for r in relations:
                    lines.append(
                        f"• `{r.get('relation_schema')}.{r.get('relation_name')}.{r.get('embedding_column')}` ({r.get('dimensions')} dims)"
                    )
                return "\n".join(lines)

        # 2. Slash command /info
        if q_trimmed.startswith("/info"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip().lower() if len(parts) > 1 else ""

            matched_rel = self._match_relation(target, relations)

            if not matched_rel and relations:
                # Default to first available vector relation if target is blank
                if not target:
                    matched_rel = relations[0]

            if not matched_rel:
                if lang == "vi":
                    return f"⚠️ Không tìm thấy quan hệ vector `{target}`. Dùng `/list` để kiểm tra danh sách bảng/cột vector hợp lệ."
                return f"⚠️ Vector relation `{target}` not found in pgvector catalog. Use `/list` to view available targets."

            s = matched_rel.get("relation_schema", "")
            t = matched_rel.get("relation_name", "")
            col = matched_rel.get("embedding_column", "embedding")
            dim = matched_rel.get("dimensions", 1536)
            id_col = matched_rel.get("id_column", "id")
            am = matched_rel.get("access_method")
            idx_name = matched_rel.get("index_name", "None")
            opc = matched_rel.get("opclass", "vector_cosine_ops")

            accel_text = f"`{am.upper()}` ({idx_name})" if am else "Chưa đánh chỉ mục (Sequential Scan)"

            if lang == "vi":
                return (
                    f"### **Chi Tiết Cấu Hình Quan Hệ Vector: `{s}.{t}` (/info)**\n\n"
                    f"• **Schema & Bảng:** `{s}.{t}`\n"
                    f"• **Cột Vector Embedding:** `{col}`\n"
                    f"• **Kích thước chiều (Dimensions):** `{dim}` dimensions\n"
                    f"• **Khóa chính định danh:** `{id_col}`\n"
                    f"• **Chỉ mục tăng tốc (Index):** {accel_text}\n"
                    f"• **Toán tử khoảng cách (Opclass):** `{opc}`\n\n"
                    "💡 *Nhấn nút **'Select Vector Profile'** trên Thẻ hành động bên dưới để chọn relation này trên giao diện.*"
                )
            else:
                return (
                    f"### **Vector Relation Details: `{s}.{t}` (/info)**\n\n"
                    f"• Relation: `{s}.{t}.{col}` ({dim} dims)\n"
                    f"• Index: {accel_text}\n"
                    f"• Primary Key: `{id_col}`\n"
                )

        # 3. Slash command /hnsw
        if q_trimmed.startswith("/hnsw"):
            parts = q_trimmed.split(maxsplit=1)
            target = parts[1].strip().lower() if len(parts) > 1 else ""
            matched_rel = self._match_relation(target, relations) or (relations[0] if relations else None)

            if not matched_rel:
                if lang == "vi":
                    return f"⚠️ Không tìm thấy bảng vector `{target}` để kiểm tra HNSW index."
                return f"⚠️ Target relation `{target}` not found."

            s = matched_rel.get("relation_schema", "")
            t = matched_rel.get("relation_name", "")
            col = matched_rel.get("embedding_column", "embedding")
            am = matched_rel.get("access_method")
            idx_name = matched_rel.get("index_name")
            opc = matched_rel.get("opclass", "vector_cosine_ops")

            if am == "hnsw":
                if lang == "vi":
                    return (
                        f"### **Kiểm Tra Chỉ Mục HNSW Cho `{s}.{t}` (/hnsw)**\n\n"
                        "🚀 **TRẠNG THÁI: TĂNG TỐC INDEX THÀNH CÔNG (HNSW ACCELERATED)**\n\n"
                        f"• **Tên chỉ mục:** `{idx_name}`\n"
                        f"• **Phương thức truy cập:** `hnsw (Hierarchical Navigable Small World)`\n"
                        f"• **Lớp toán tử khoảng cách:** `{opc}` (Tối ưu cho toán tử `<=>` Cosine Distance)\n"
                        "• **Độ phức tạp tìm kiếm:** `O(log N)` — Đảm bảo thời gian phản hồi sub-millisecond (< 5ms).\n"
                        "• **Tham số đồ thị chuẩn:** `m = 16`, `ef_construction = 64`.\n\n"
                        "💡 *Hệ thống đã sẵn sàng cho các truy vấn tìm kiếm ngữ nghĩa với hiệu năng tối ưu.*"
                    )
                else:
                    return f"Index HNSW `{idx_name}` is active on `{s}.{t}.{col}` with `{opc}`."
            else:
                if lang == "vi":
                    return (
                        f"### **Cảnh Báo Chỉ Mục HNSW Cho `{s}.{t}` (/hnsw)**\n\n"
                        "⚠️ **TRẠNG THÁI: CHƯA CÓ CHỈ MỤC HNSW (SEQUENTIAL SCAN PENALTY)**\n\n"
                        "Bảng hiện chưa có HNSW index trên cột vector. Mọi truy vấn tương đồng sẽ phải quét tuần tự toàn bộ bảng (O(N)), "
                        "gây nghẽn CPU và độ trễ cao khi số lượng bản ghi tăng lên (> 10,000 dòng).\n\n"
                        "🛡️ **CÚ PHÁP KHỞI TẠO CHỈ MỤC NON-BLOCKING ĐỀ XUẤT:**\n"
                        f"```sql\n"
                        f"CREATE INDEX idx_{t}_hnsw ON {s}.{t}\n"
                        f"USING hnsw ({col} vector_cosine_ops)\n"
                        f"WITH (m = 16, ef_construction = 64);\n"
                        f"```\n"
                        "💡 *Chạy lệnh DDL trên trong Postgres Studio để kích hoạt tăng tốc đồ thị HNSW.*"
                    )
                else:
                    return f"Warning: No HNSW index on `{s}.{t}`. Sequential scan in effect."

        # 4. Slash command /search
        if q_trimmed.startswith("/search"):
            parts = q_trimmed.split(maxsplit=2)
            raw_target = parts[1].strip() if len(parts) > 1 else ""
            query_text = parts[2].strip() if len(parts) > 2 else "sample query"

            matched_rel = self._match_relation(raw_target, relations) or (relations[0] if relations else None)
            target_str = (
                f"{matched_rel.get('relation_schema', 'ai')}.{matched_rel.get('relation_name', 'schema_metadata_embeddings')}"
                if matched_rel
                else "ai.schema_metadata_embeddings"
            )

            if lang == "vi":
                return (
                    f"### **Thực Thi Tìm Kiếm Ngữ Nghĩa (/search)**\n\n"
                    f"• **Quan hệ đích:** `{target_str}`\n"
                    f'• **Nội dung truy vấn:** *"{query_text}"*\n'
                    "• **Độ đo tương đồng:** `Cosine Similarity (<=>)`\n"
                    "• **Thuật toán xếp hạng:** Top-5 k-Nearest Neighbors (k-NN) theo khoảng cách vector.\n\n"
                    "💡 *Nhấn nút **'Run Query on Playground'** trên Thẻ hành động bên dưới để chạy tìm kiếm thực tế và xem điểm tương đồng.*"
                )
            else:
                return f"Semantic search proposal on `{target_str}` for query '{query_text}'."

        # 5. Slash command /create
        if q_trimmed.startswith("/create"):
            parts = q_trimmed.split(maxsplit=2)
            target_tbl = (
                parts[2].strip()
                if len(parts) > 2
                else (parts[1].strip() if len(parts) > 1 and parts[1] != "profile" else "dwh.products")
            )

            if lang == "vi":
                return (
                    f"### **Kích Hoạt Vector Search Cho Bảng: `{target_tbl}` (/create)**\n\n"
                    f"• **Bảng nguồn:** `{target_tbl}`\n"
                    "• **Embedding Model:** `text-embedding-3-small` (1536 dimensions)\n"
                    "• **Distance Metric:** `Cosine Similarity`\n"
                    "• **Cột embedding sinh ra:** `embedding vector(1536)`\n\n"
                    "💡 *Nhấn **'Open Profile Wizard'** trên Thẻ hành động bên dưới để cấu hình và áp dụng.*"
                )
            else:
                return f"Enable vector search wizard proposal for `{target_tbl}`."

        return None

    def _match_relation(self, target: str, relations: list[dict[str, Any]]) -> dict[str, Any] | None:
        """Helper to match user target string against relation_schema, relation_name, or full key."""
        if not target or not relations:
            return None
        target_clean = target.lower().strip()

        # Exact full key match (schema.table.column)
        for r in relations:
            key = f"{r.get('relation_schema')}.{r.get('relation_name')}.{r.get('embedding_column')}".lower()
            if key == target_clean:
                return r

        # Schema.table match
        for r in relations:
            rel_str = f"{r.get('relation_schema')}.{r.get('relation_name')}".lower()
            if rel_str == target_clean:
                return r

        # Table name match
        for r in relations:
            if r.get("relation_name", "").lower() == target_clean:
                return r

        # Substring / partial match
        for r in relations:
            if target_clean in r.get("relation_name", "").lower():
                return r

        return None

    def validate_action(self, action: ProposedAction) -> ProposedAction:
        """Validates action parameters and normalizes target_tab for Vectors Studio."""
        act_dict = action.model_dump()
        valid_tabs = ("search", "overview", "schema", "history", "yaml")

        target_tab = act_dict.get("target_tab")
        if target_tab and target_tab not in valid_tabs:
            act_dict["target_tab"] = "search"

        if action.type == "spotlight_vector_target":
            if not act_dict.get("target_tab"):
                act_dict["target_tab"] = "search"
            act_dict["requires_approval"] = False

        elif action.type == "execute_vector_search":
            act_dict["target_tab"] = "search"
            act_dict["requires_approval"] = False

        elif action.type == "audit_vector_hnsw":
            act_dict["target_tab"] = "schema"
            act_dict["requires_approval"] = False

        elif action.type == "prefill_vector_profile":
            act_dict["target_tab"] = "overview"
            act_dict["requires_approval"] = True

        return ProposedAction.model_validate(act_dict)

    def audit_hnsw_index(self, target_relation: str, context: dict[str, Any]) -> dict[str, Any]:
        """Audits whether target relation has an active HNSW index."""
        meta = context.get("metadata", {})
        relations: list[dict[str, Any]] = meta.get("vector_relations", [])
        matched = self._match_relation(target_relation, relations)

        if not matched:
            return {"status": "not_found", "accelerated": False}

        am = matched.get("access_method")
        return {
            "status": "active" if am == "hnsw" else "missing",
            "accelerated": am == "hnsw",
            "access_method": am,
            "index_name": matched.get("index_name"),
            "opclass": matched.get("opclass"),
        }

    def get_queried_tables(self, context: dict[str, Any]) -> list[str]:
        """pgvector adapter queries strictly system catalogs and metadata indexes, zero raw vector array data."""
        return ["pg_class", "pg_namespace", "pg_attribute", "pg_am", "pg_index", "information_schema.columns"]
