# Enterprise AI Platform Agent Architecture (Zero Raw Data Leakage & Explainable Control Plane)

**Trạng thái:** Chốt hạ Kiến trúc Production (Architecture Hardened)  
**Ngày:** 2026-09-09  
**Mục tiêu:** Xây dựng nền tảng Trợ lý AI Hợp nhất (Unified AI Platform Agent) cho Archetype Data Platform Control Plane, tuân thủ nghiêm ngặt nguyên tắc **Metadata-Only Tuyệt Đối**, không bao giờ đọc dữ liệu thô (raw row data), và mọi hành động thay đổi đều phải đi qua **Declarative Plan/Apply Engine**.

---

## 1. Quyết định Kiến trúc Bắt buộc (Mandatory Architecture Decisions)

### 1.1 Policy "Metadata-Only Tuyệt Đối" (Zero Raw Data Access Policy)
* **Tuyệt đối không gửi raw data rows cho LLM:** Dù chỉ là 1 dòng hay 20 dòng mẫu. Raw data tiềm ẩn nguy cơ lộ lọt PII (Email, SĐT, CCCD, địa chỉ, thẻ), bí mật hệ thống hoặc dữ liệu tài chính.
* **Platform-side Deterministic Profiling:** Việc đọc dữ liệu để tính toán thống kê (Unique ratio, Null ratio, DataType, regex PII) được thực thi **100% cục bộ trên server** bởi Python/Postgres native.
* **Chỉ truyền Metadata Summary cho LLM:** LLM chỉ nhận cấu trúc thống kê tóm tắt:
  ```json
  {
    "columns": [
      { "name": "order_id", "inferred_type": "integer", "null_ratio": 0.0, "distinct_ratio": 1.0, "is_candidate_key": true },
      { "name": "customer_email", "inferred_type": "text", "null_ratio": 0.05, "distinct_ratio": 0.85, "pii_flag": "email" }
    ],
    "total_rows_estimated": 150000,
    "sample_available": false
  }
  ```

### 1.2 Cấm tuyệt đối Direct File Access & Arbitrary Catalog Queries
* Không cho phép truyền `file_path` qua public AI API để tránh lỗ hổng **Path Traversal** (`../../etc/passwd`) và bypass tenant boundaries.
* AI không được cấp raw database connection (`get_connection()`). Mọi thông tin schema/catalog phải đi qua **Approved Context Broker** có phân quyền và lọc bảo mật.

### 1.3 Human-in-the-loop & Declarative Action Planner
* AI **KHÔNG BAO GIỜ** được tự ý thực thi câu lệnh DDL/DML (`UPDATE`, `INSERT`, `ALTER`, `DROP`) hay tự ý ghi file vào workspace.
* Mọi đề xuất thay đổi của AI đều ở dạng **Declarative Action Proposal**:
  * AI sinh bundle diff $\to$ Hệ thống tạo Plan $\to$ Người dùng xem Zipper Diff trên UI $\to$ Người dùng bấm Apply thì thay đổi mới có hiệu lực.

### 1.4 Không Fallback âm thầm (No Silent Mock Fallback)
* Nếu LLM Provider gặp sự cố (timeout, hết quota, mất mạng), hệ thống **KHÔNG ĐƯỢC** âm thầm trả về Mock Data và giả vờ thành công.
* Hệ thống phải trả về trạng thái minh bạch:
  `{ "status": "degraded", "provider": "mock", "confidence": 0, "requires_user_review": true }`.

---

## 2. Kiến trúc Tổng thể (Target Architecture)

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                             PLATFORM UI                                     │
│  Global Assistant Drawer · /assistant · Context Actions across all Pages    │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
┌──────────────────────────────────────▼──────────────────────────────────────┐
│                             AI GATEWAY                                      │
│  Auth (Token/RBAC) · Rate Limiting · Request Correlation ID · Audit Trail   │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
┌──────────────────────────────────────▼──────────────────────────────────────┐
│                         AGENT ORCHESTRATOR                                  │
│  Intent Resolver · Prompt Registry · Explainability & Evidence Contract     │
└──────────────────┬───────────────────────────────────────────┬──────────────┘
                   │                                           │
┌──────────────────▼──────────────────┐     ┌──────────────────▼──────────────┐
│       APPROVED CONTEXT BROKER       │     │         APPROVED TOOLS          │
│  • Metadata-only context provider   │     │  • get_workspace_metadata       │
│  • Redaction engine (strip secrets) │     │  • get_ingestion_metadata       │
│  • Tenant & Permission filtering    │     │  • get_run_diagnostic          │
│                                     │     │  • propose_workspace_change     │
└──────────────────┬──────────────────┘     └──────────────────┬──────────────┘
                   │                                           │
┌──────────────────▼───────────────────────────────────────────▼──────────────┐
│                      EXISTING PLATFORM SERVICES                             │
│  Workspace Store · Live Catalog · dlt · dbt · Airflow · Plan/Apply Engine    │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Bản Hợp đồng Phản hồi Chuẩn (Standard AI Response Contract)

Mọi phản hồi từ AI Agent phải tuân thủ JSON Schema chuẩn sau:

```typescript
export interface AIPlatformResponse {
  request_id: string;
  status: "success" | "degraded" | "error";
  answer: string;
  explanation: {
    summary: string;
    evidence: Array<{
      source: string; // e.g. "workspace_metadata", "execution_logs"
      reference: string; // e.g. "ingestion/orders.yaml", "task_id:dlt_ingest"
      fact: string;
    }>;
    assumptions: string[];
    limitations: string[];
    confidence: number; // 0.0 to 1.0
  };
  proposed_actions: Array<{
    type: "create_workspace_file" | "update_workspace_file" | "trigger_dag_run";
    path?: string;
    preview_diff?: string;
    requires_approval: true; // Bắt buộc luôn là true
    plan_id?: string;
  }>;
  data_access: {
    mode: "metadata_only"; // Luôn là metadata_only
    raw_rows_read: false; // Luôn là false
    tables_queried: string[];
    redactions_applied: boolean;
  };
}
```

---

## 4. Năm Phân hệ Triển khai (Modular Sub-Projects)

### Sub-Plan A — AI Safety & Platform Contract
1. Định nghĩa chuẩn Pydantic Schema cho `AIPlatformResponse`, `MetadataProfile`, `DiagnosticEvent`.
2. Redaction Service: Tự động loại bỏ password, secret, connection strings, auth tokens khỏi mọi log trước khi xử lý.
3. Provider Lifecycle Hardening: Phân biệt rõ `success` vs `degraded`, không fallback âm thầm.
4. Security Contract Tests: Bộ kiểm thử độc lập chứng minh AI không gọi file I/O hay SQL raw.

### Sub-Plan B — AI Gateway & Context Broker
1. Tạo router trung tâm `POST /api/ai/agent/query` và `POST /api/ai/agent/diagnose`.
2. Middleware gắn `X-Request-ID` và ghi nhận Audit Log (`ai_audit_log`).
3. Context Broker: Tự động tổng hợp metadata phù hợp với ngữ cảnh trang (`dlt`, `dbt`, `pipelines`, `workspace`, `postgres`, `vectors`).
4. Tool Registry có kiểm soát: Chỉ cho phép các tool đã đăng ký và kiểm định.

### Sub-Plan C — Explainable Assistant UX
1. Component `GlobalAssistantDrawer`: Floating drawer mở bằng phím tắt `Ctrl+K` / `Cmd+K` hoặc nút trên Header TopBar.
2. Context-aware actions:
   * Tại `/dlt` & `/dlt/files`: "Chẩn đoán lỗi run", "Phân tích metadata file".
   * Tại `/dbt`: "Giải thích model lineage", "Tìm hiểu lỗi build".
   * Tại `/pipelines`: "Tại sao DAG bị chậm hoặc fail?".
   * Tại `/workspace`: "Giải thích zipper diff".
3. Evidence Panel: Hiển thị minh bạch bằng chứng, giả định và khẳng định "No raw rows read".

### Sub-Plan D — Ingestion Copilot Adapter (Refactor)
1. Xóa bỏ endpoint nhận `file_path` và raw `sample_rows`.
2. Tích hợp `PlatformDataProfiler`: Chạy cục bộ bằng Python/pyarrow, tính toán cardinality/PII flags nội bộ, chỉ gửi profile metadata.
3. Nút `✨ AI Gợi ý Cấu hình` gọi qua Unified AI Gateway.
4. Gợi ý dbt model thông qua `propose_workspace_change` tạo Declarative Plan để user duyệt diff.

### Sub-Plan E — Evaluation & Security Verification
1. Path traversal penetration tests.
2. Prompt injection guardrail tests.
3. Zero raw data leakage verification tests.
4. End-to-end browser automation với Playwright/CDP và chụp ảnh màn hình bằng chứng trực quan.
