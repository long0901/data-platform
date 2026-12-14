# Enterprise AI Platform Agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng nền tảng Enterprise AI Platform Agent cho toàn bộ Archetype Control Plane với nguyên tắc bảo mật **Metadata-Only Tuyệt Đối** (Zero Raw Data Access), AI Gateway trung tâm, Context Broker lọc quyền, và cơ chế đề xuất thay đổi qua Declarative Plan/Apply Engine.

**Architecture:** Nền tảng chia thành 4 lớp rõ ràng: (1) AI Gateway nhận diện session/audit/rate-limit; (2) Approved Context Broker chỉ trích xuất thông tin metadata và redaction secrets; (3) Agent Orchestrator sinh phản hồi kèm Evidence Contract; (4) Action Planner xuất đề xuất dạng Declarative Plan để người dùng duyệt Zipper Diff trước khi apply.

**Tech Stack:** Python 3.11, FastAPI, Pydantic v2, PostgreSQL 18, Next.js 16 (v16.3.4), TypeScript, Tailwind CSS, Playwright.

**Spec:** [docs/superpowers/specs/2026-09-09-enterprise-ai-platform-agent-architecture.md](file:///home/cthuy/archetype/architype/docs/superpowers/specs/2026-09-09-enterprise-ai-platform-agent-architecture.md)

## Global Constraints
- **Zero Raw Data Leakage:** AI không bao giờ nhận raw row data từ database hay file. Mọi profiling thực thi 100% cục bộ và chỉ gửi metadata thống kê.
- **No Path Traversal:** Cấm truyền raw `file_path` qua public AI API.
- **No Silent Mock Fallback:** Lỗi provider phải trả về trạng thái degraded minh bạch.
- **No Direct Mutation:** AI không tự sửa file hoặc DB; mọi thay đổi phải qua Plan/Apply Zipper Diff.
- **All tests must pass:** Pytest và Next.js typecheck/unit tests phải pass 100% sau mỗi task.

---

### Task 1: AI Platform Safety Contract & Response Schema (Plan A)

**Files:**
- Create: `backend/platform/app/ai/contracts.py`
- Modify: `backend/platform/app/ai/providers.py`
- Test: `backend/platform/tests/test_ai_safety_contracts.py`

**Interfaces:**
- Produces: `AIPlatformResponse`, `MetadataProfile`, `EvidenceItem`, `ProposedAction`, `DataAccessSummary`
- Implements: `RedactionFilter.sanitize(text: str) -> str` (strips passwords, bearer tokens, connection strings)

- [ ] **Step 1: Write the failing security contract test**
```python
def test_redaction_strips_passwords_and_tokens():
    raw_log = "Error connecting to postgresql://user:my_secret_pass@db:5432 with token bearer_12345"
    sanitized = RedactionFilter.sanitize(raw_log)
    assert "my_secret_pass" not in sanitized
    assert "bearer_12345" not in sanitized
    assert "***" in sanitized

def test_response_contract_enforces_metadata_only():
    resp = AIPlatformResponse(
        request_id="req-123",
        status="success",
        answer="Analysis complete",
        explanation={
            "summary": "OK",
            "evidence": [],
            "assumptions": [],
            "limitations": ["Metadata-only inspection"],
            "confidence": 0.95
        },
        proposed_actions=[],
        data_access={
            "mode": "metadata_only",
            "raw_rows_read": False,
            "tables_queried": ["raw.orders"],
            "redactions_applied": True
        }
    )
    assert resp.data_access.raw_rows_read is False
    assert resp.data_access.mode == "metadata_only"
```

- [ ] **Step 2: Run test to verify it fails**
`docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_safety_contracts.py -v`

- [ ] **Step 3: Implement contracts and RedactionFilter**
Tạo `app/ai/contracts.py` định nghĩa đầy đủ Pydantic models và `RedactionFilter`.
Cập nhật `app/ai/providers.py` để không fallback âm thầm mà trả về status `"degraded"`.

- [ ] **Step 4: Run test to verify it passes**
`docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_safety_contracts.py -v`

- [ ] **Step 5: Commit local**
`git add backend/platform/app/ai/contracts.py backend/platform/app/ai/providers.py backend/platform/tests/test_ai_safety_contracts.py && git commit -m "feat(ai): define platform safety contracts, response schema and redaction filter"`

---

### Task 2: Platform Data Profiler & Approved Context Broker (Plan B)

**Files:**
- Create: `backend/platform/app/ai/profiler.py`
- Create: `backend/platform/app/ai/context_broker.py`
- Test: `backend/platform/tests/test_ai_context_broker.py`

**Interfaces:**
- Produces: `PlatformDataProfiler.compute_metadata_profile(table_name: str, schema_name: str) -> MetadataProfile`
- Produces: `ContextBroker.resolve_context(page_domain: str, entity_id: str | None) -> dict`
- Strictly rejects file path input from external requests (only internal safe IDs allowed).

- [ ] **Step 1: Write test for deterministic platform profiler and context broker**
```python
def test_profiler_computes_metadata_without_exposing_raw_rows():
    # Profiler runs locally on mock or pg table, returns column statistics, zero row text
    profile = PlatformDataProfiler.profile_from_column_stats(
        columns=[
            {"name": "order_id", "data_type": "integer", "non_null_count": 100, "distinct_count": 100},
            {"name": "user_email", "data_type": "text", "non_null_count": 95, "distinct_count": 80}
        ],
        total_rows=100
    )
    assert profile.columns[0].is_candidate_key is True
    assert profile.columns[1].pii_flag == "email"
    # Ensure no row dictionary is returned in profile
    assert not hasattr(profile, "rows")
```

- [ ] **Step 2: Run test to verify it fails**
`docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_context_broker.py -v`

- [ ] **Step 3: Implement PlatformDataProfiler and ContextBroker**
Xây dựng logic tính toán thống kê cột và cơ chế ContextBroker lấy metadata theo domain (`workspace`, `ingestion`, `dbt`, `pipelines`, `access`).

- [ ] **Step 4: Run test to verify it passes**
`docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_context_broker.py -v`

- [ ] **Step 5: Commit local**
`git add backend/platform/app/ai/profiler.py backend/platform/app/ai/context_broker.py backend/platform/tests/test_ai_context_broker.py && git commit -m "feat(ai): add platform deterministic profiler and approved context broker"`

---

### Task 3: Unified AI Gateway & Orchestrator API (Plan B Continued)

**Files:**
- Create: `backend/platform/app/ai/gateway_router.py`
- Modify: `backend/platform/app/main.py`
- Test: `backend/platform/tests/test_ai_gateway_api.py`

**Interfaces:**
- Exposes: `POST /api/ai/gateway/query` (takes `{ question: str, domain: str, entity_id?: str, session_id?: str }`)
- Exposes: `POST /api/ai/gateway/diagnose` (takes `{ log_text: str, domain: str }`)
- Middleware: Gắn `X-Request-ID`, ghi nhận `audit_log`, từ chối query trực tiếp không qua auth.

- [ ] **Step 1: Write failing API test**
```python
def test_gateway_query_returns_standard_contract():
    res = client.post(
        "/api/ai/gateway/query",
        json={"question": "Explain this model", "domain": "dbt", "entity_id": "stg_customers"},
        headers={"X-API-Token": "admin"}
    )
    assert res.status_code == 200
    body = res.json()
    assert body["data_access"]["mode"] == "metadata_only"
    assert "explanation" in body
    assert "evidence" in body["explanation"]
```

- [ ] **Step 2: Run test to verify it fails**
`docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_gateway_api.py -v`

- [ ] **Step 3: Implement gateway_router and mount in main.py**
Tạo `gateway_router.py` với middleware audit và schema validation. Thay thế router ad-hoc cũ.

- [ ] **Step 4: Run test to verify it passes**
`docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_gateway_api.py -v`

- [ ] **Step 5: Commit local**
`git add backend/platform/app/ai/gateway_router.py backend/platform/app/main.py backend/platform/tests/test_ai_gateway_api.py && git commit -m "feat(ai): implement unified AI Gateway and orchestrator API"`

---

### Task 4: Global AI Assistant Drawer & Evidence UI (Plan C)

**Files:**
- Create: `frontend/src/components/ai/GlobalAssistantDrawer.tsx`
- Create: `frontend/src/components/ai/EvidencePanel.tsx`
- Modify: `frontend/src/components/layout/AppShell.tsx`
- Modify: `frontend/src/lib/api.ts`
- Test: `frontend/tests/features/ai/assistantDrawer.test.ts`

**Interfaces:**
- `useGlobalAssistant()`: Hook mở Drawer từ bất kỳ page nào với ngữ cảnh hiện tại.
- Drawer hiển thị: Message stream, Evidence breakdown (nguồn metadata, giả định, giới hạn), và nút "Review Proposed Plan Diff".

- [ ] **Step 1: Write failing frontend unit test for EvidencePanel**
```typescript
test("EvidencePanel renders metadata-only badge and assumptions", () => {
  render(<EvidencePanel dataAccess={{ mode: "metadata_only", raw_rows_read: false }} assumptions={["Batch pipeline"]} limitations={[]} evidence={[]} />);
  expect(screen.getByText(/metadata-only/i)).toBeInTheDocument();
  expect(screen.getByText(/Batch pipeline/i)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run test to verify it fails**
`cd frontend && npm run test:unit`

- [ ] **Step 3: Implement EvidencePanel and GlobalAssistantDrawer**
Tạo các component với giao diện chuẩn Enterprise, phím tắt `Ctrl+K` trên thanh TopBar.

- [ ] **Step 4: Run test to verify it passes**
`cd frontend && npm run test:unit && npm run typecheck`

- [ ] **Step 5: Commit local**
`git add frontend/src/components/ai/ frontend/src/components/layout/AppShell.tsx frontend/src/lib/api.ts && git commit -m "feat(ui): add GlobalAssistantDrawer and EvidencePanel"`

---

### Task 5: Refactor Ingestion Copilot into Platform Adapter (Plan D)

**Files:**
- Modify: `backend/platform/app/ai/ingestion_copilot.py`
- Modify: `frontend/src/components/dlt/SmartProfileCard.tsx`
- Modify: `frontend/src/components/dlt/LogDiagnosticianBox.tsx`
- Delete: `backend/platform/app/ai/ingestion_router.py` (sáp nhập hoàn toàn vào unified gateway)
- Test: `backend/platform/tests/test_ai_ingestion_adapter.py`

**Interfaces:**
- Refactor `SmartProfileCard`: Không truyền `file_path` hay `sampleRows` ra ngoài; gọi profiler deterministic nội bộ và chỉ gửi metadata stats.
- Refactor `LogDiagnosticianBox`: Sử dụng Unified AI Gateway với auto-redaction.

- [ ] **Step 1: Write test ensuring no raw rows and no file_path allowed in ingestion adapter**
```python
def test_ingestion_adapter_rejects_file_path_and_raw_rows():
    res = client.post(
        "/api/ai/gateway/query",
        json={"question": "Profile this", "domain": "ingestion", "file_path": "/etc/passwd"},
        headers={"X-API-Token": "admin"}
    )
    # Gateway ignores or strips raw file_path
    assert "passwd" not in res.text
```

- [ ] **Step 2: Implement refactoring of Ingestion Copilot**
Loại bỏ hoàn toàn filesystem access trong AI endpoints. Kết nối UI components vào Unified AI Gateway.

- [ ] **Step 3: Run backend and frontend verification**
`docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest -v tests/test_ai_ingestion_adapter.py`
`cd frontend && npm run typecheck && npm run test:unit`

- [ ] **Step 4: Commit local**
`git add -A && git commit -m "refactor(ai): align Ingestion Copilot with unified metadata-only gateway"`

---

### Task 6: Comprehensive Security Penetration & E2E CDP Verification (Plan E)

**Files:**
- Create: `backend/platform/tests/test_ai_security_pentest.py`
- Create: `frontend/scripts/verify_global_assistant_e2e.mjs`

- [ ] **Step 1: Security tests**
Kiểm thử chống Path Traversal, Prompt Injection, và rà soát memory dump để chứng minh không có raw rows.

- [ ] **Step 2: Browser CDP verification**
Chạy headless browser mở `/dlt/files`, `/dlt`, mở Global Assistant Drawer, chụp ảnh màn hình bằng chứng trực quan (`assistant_drawer_evidence.png`).

- [ ] **Step 3: Commit local**
`git add backend/platform/tests/test_ai_security_pentest.py frontend/scripts/verify_global_assistant_e2e.mjs && git commit -m "test(security): add AI penetration tests and browser visual verification"`
