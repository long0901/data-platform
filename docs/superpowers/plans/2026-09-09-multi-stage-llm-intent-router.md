# Multi-Stage LLM Pipeline: Intent Classifier & Query Rewriter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng hệ thống Multi-Stage LLM Compound Pipeline gồm 2 lớp (Pass 1: Fast Intent Classifier & Query Rewriter, Pass 2: Deep Synthesizer & Operational Recipe Engine) giúp AI Assistant hiểu chính xác câu hỏi bằng tiếng Việt hoặc tiếng Anh, giải quyết ngữ cảnh câu hỏi tiếp nối (anaphora resolution) và bốc chuẩn 100% Playbook Scenario.

**Architecture:** 
- **Pass 1 (IntentRouter)**: LLM call siêu nhẹ (`max_tokens: 120`, temperature 0.0, latency ~200-300ms) phân tích câu hỏi người dùng (Vi/En) cùng 2-3 turn hội thoại gần nhất và danh mục kịch bản hiện có của page/domain. Trả về JSON có cấu trúc gồm `{ rewritten_query_en, matched_scenario_id, keywords, is_follow_up }`. Có circuit breaker tự động fallback về local keyword matching nếu mạng lỗi hoặc gặp HTTP 429.
- **Retrieval Layer**: `PlaybookResolver.get_scenario_by_id` bốc chính xác kịch bản từ PostgreSQL `dwh.platform_page_playbooks` hoặc local cache.
- **Pass 2 (Synthesizer)**: LLM chính kết hợp Playbook recipe + live posture metadata để sinh câu trả lời step-by-step UI actions kèm safety guardrails và evidence contract.

**Tech Stack:** FastAPI, Python 3.11, Pydantic v2, PostgreSQL 18, Groq API (Qwen 3.8 27B / GPT-OSS 120B), Next.js 16 UI.

**Spec:** Đề xuất Phương án 1 (2-Stage Compound Pipeline) đã được phê duyệt qua Brainstorming.

## Global Constraints

- **Ngôn ngữ**: Trả lời bằng tiếng Việt cho người dùng. AI Assistant UI và output reasoning giữ tiếng Anh kỹ thuật chuẩn mực.
- **Zero-Bypass Security**: Redact bí mật và token trước khi gửi vào LLM prompt. Không bao giờ gửi mật khẩu hay raw database rows.
- **Graceful Fallback**: Nếu Groq API trả về HTTP 429, timeout (> 3.5s) hoặc format lỗi ở Pass 1, hệ thống tự động fallback tức thì sang local heuristic/keyword matching, tuyệt đối không làm đứt gãy request của người dùng.
- **Commit local**: Commit sau mỗi task hoàn thành. Không push remote.
- **MANDATORY GATE**: Chạy Playwright browser automation tương tác thực tế và chụp ảnh màn hình kết quả sau khi hoàn thành.

---

### Task 1: Direct Scenario Lookup & Multilingual Keyword Seed Support

**Files:**
- Modify: `backend/platform/app/ai/playbooks.py:129-225`
- Modify: `backend/platform/app/ai/playbooks_seed.py:1-120`
- Test: `backend/platform/tests/test_ai_playbooks.py`

**Interfaces:**
- Consumes: `domain: str`, `scenario_id: str`
- Produces: `PlaybookResolver.get_scenario_by_id(domain: str, scenario_id: str) -> PlaybookScenario | None`

- [ ] **Step 1: Write the failing test**

Thêm test case kiểm tra `get_scenario_by_id` và test case cho từ khóa tiếng Việt trong `backend/platform/tests/test_ai_playbooks.py`:
```python
def test_playbook_resolver_get_scenario_by_id():
    scenario = PlaybookResolver.get_scenario_by_id("access", "provision_bi_user")
    assert scenario is not None
    assert scenario.scenario_id == "provision_bi_user"
    assert scenario.ui_tab == "users"

def test_playbook_resolver_matches_vietnamese_keywords_fallback():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="Làm thế nào để tạo người dùng BI mới và cấp quyền?",
    )
    assert scenario is not None
    assert scenario.scenario_id == "provision_bi_user"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_ai_playbooks.py -k "test_playbook_resolver_get_scenario_by_id or test_playbook_resolver_matches_vietnamese_keywords_fallback" -v`
Expected: FAIL (AttributeError: `get_scenario_by_id` does not exist; Vietnamese keyword fails to match).

- [ ] **Step 3: Write minimal implementation**

Trong `backend/platform/app/ai/playbooks.py`:
1. Thêm hàm `get_scenario_by_id(cls, domain: str, scenario_id: str) -> PlaybookScenario | None`.
2. Bổ sung từ khóa tiếng Việt thông dụng vào `ACCESS_PLAYBOOK_SCENARIOS` trong `backend/platform/app/ai/playbooks_seed.py`:
   - `provision_bi_user`: `"tạo user", "tạo người dùng", "phân quyền", "cấp quyền", "bi user"`
   - `configure_rls_entity_mapping`: `"cấu hình rls", "phân quyền dòng", "chi nhánh", "entity mapping"`
   - `audit_privileges_matrix`: `"kiểm tra quyền", "ma trận phân quyền", "audit quyền", "matrix"`
   - `manage_active_sessions_and_leaks`: `"ngắt kết nối", "kill connection", "treo kết nối", "phiên làm việc"`

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_ai_playbooks.py -v`
Expected: PASS (tất cả 8/8 tests pass).

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/ai/playbooks.py backend/platform/app/ai/playbooks_seed.py backend/platform/tests/test_ai_playbooks.py
git commit -m "feat(ai): add get_scenario_by_id and multilingual trigger keywords"
```

---

### Task 2: Fast LLM Pass 1 Classifier & Query Rewriter with Circuit Breaker

**Files:**
- Create: `backend/platform/app/ai/intent_router.py`
- Create: `backend/platform/tests/test_ai_intent_router.py`

**Interfaces:**
- Consumes: `question: str`, `domain: str`, `history: list[ChatMessage]`
- Produces: `IntentResolutionResult(rewritten_query_en: str, matched_scenario_id: str | None, keywords: list[str], is_follow_up: bool)`
- Function: `IntentRouter.classify_and_rewrite(question: str, domain: str, history: list[ChatMessage], provider: Any) -> IntentResolutionResult`

- [ ] **Step 1: Write the failing test**

Tạo file `backend/platform/tests/test_ai_intent_router.py`:
```python
import pytest
from app.ai.intent_router import IntentRouter, IntentResolutionResult
from app.ai.gateway_router import ChatMessage

def test_intent_router_offline_heuristic_fallback():
    # Khi không có live provider hoặc provider mock, IntentRouter trả về heuristic fallback
    res = IntentRouter.classify_and_rewrite(
        question="Làm sao để tạo user BI mới?",
        domain="access",
        history=[],
        provider=None,
    )
    assert isinstance(res, IntentResolutionResult)
    assert res.matched_scenario_id == "provision_bi_user"
    assert "user" in res.rewritten_query_en.lower() or "bi" in res.rewritten_query_en.lower()

def test_intent_router_parses_llm_json_response():
    sample_json = '{"rewritten_query_en": "How to provision a BI user step by step?", "matched_scenario_id": "provision_bi_user", "keywords": ["provision", "bi user"], "is_follow_up": false}'
    res = IntentRouter._parse_llm_result(sample_json, "access", "Làm sao tạo user BI?")
    assert res.matched_scenario_id == "provision_bi_user"
    assert res.rewritten_query_en == "How to provision a BI user step by step?"
    assert res.is_follow_up is False

def test_intent_router_handles_malformed_llm_gracefully():
    sample_broken = "I think you should create a user using the button."
    res = IntentRouter._parse_llm_result(sample_broken, "access", "Làm sao tạo user BI?")
    assert res.matched_scenario_id == "provision_bi_user"
    assert res.rewritten_query_en == "Làm sao tạo user BI?"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_ai_intent_router.py -v`
Expected: FAIL (ModuleNotFoundError: `app.ai.intent_router` does not exist).

- [ ] **Step 3: Write minimal implementation**

Tạo `backend/platform/app/ai/intent_router.py`:
1. `IntentResolutionResult(BaseModel)` với các trường:
   - `rewritten_query_en: str`
   - `matched_scenario_id: str | None`
   - `keywords: list[str]`
   - `is_follow_up: bool`
   - `resolution_mode: str` ("llm_classified" hoặc "heuristic_fallback")
2. `IntentRouter.build_classification_prompt(domain: str, question: str, history: list[ChatMessage]) -> str`
   - Liệt kê gọn danh sách scenario_id + title của domain (`PlaybookResolver.list_scenarios_for_domain(domain)`).
   - Tóm lược 2-3 turn gần nhất nếu có lịch sử.
   - Yêu cầu xuất ra JSON chuẩn 100%.
3. `IntentRouter.classify_and_rewrite(...)`:
   - Nếu không có provider hoặc không có api_key: fallback ngay sang heuristic (`PlaybookResolver.match_scenario`).
   - Nếu có provider: gọi Groq API với `max_tokens: 120`, `temperature: 0.0`, `timeout: 3.5s`.
   - Nếu có lỗi HTTP, 429 hoặc timeout: bắt `Exception`, log warning, và trả về heuristic fallback an toàn.

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_ai_intent_router.py -v`
Expected: PASS (tất cả 3/3 tests pass).

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/ai/intent_router.py backend/platform/tests/test_ai_intent_router.py
git commit -m "feat(ai): implement fast intent classifier and query rewriter with circuit breaker"
```

---

### Task 3: Integration into AI Gateway Router & ContextBroker

**Files:**
- Modify: `backend/platform/app/ai/context_broker.py:77-106`
- Modify: `backend/platform/app/ai/gateway_router.py:300-380`
- Test: `backend/platform/tests/test_ai_gateway_api.py`

**Interfaces:**
- `ContextBroker.resolve_context(domain: str, entity_id: str | None, question: str, matched_scenario_id: str | None = None) -> dict[str, Any]`
- `gateway_router.query_platform_assistant`:
  1. Pass 1: Gọi `IntentRouter.classify_and_rewrite` để trích xuất `intent_res`.
  2. Bốc scenario dựa trên `intent_res.matched_scenario_id`.
  3. Đính kèm `EvidenceItem(source="intent_router", fact=f"Intent resolved: {intent_res.matched_scenario_id} ({intent_res.resolution_mode})")`.
  4. Pass 2: Gửi `rewritten_query_en` + Playbook Recipe vào Live LLM.

- [ ] **Step 1: Write the failing test**

Thêm test case vào `backend/platform/tests/test_ai_gateway_api.py`:
```python
def test_gateway_query_with_vietnamese_intent_resolution():
    res = client.post(
        "/api/ai/gateway/query",
        json={
            "question": "Làm thế nào để tạo người dùng BI mới và cấp quyền truy cập?",
            "domain": "access",
            "history": []
        },
        headers=AUTH_HEADERS,
    )
    assert res.status_code == 200
    body = res.json()
    evidence_sources = [e["source"] for e in body["explanation"]["evidence"]]
    assert "intent_router" in evidence_sources
    assert "platform_playbook" in evidence_sources
    facts = " ".join([e["fact"] for e in body["explanation"]["evidence"]])
    assert "provision_bi_user" in facts
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_ai_gateway_api.py -k "test_gateway_query_with_vietnamese_intent_resolution" -v`
Expected: FAIL (không có evidence `intent_router` hoặc fact không chứa `provision_bi_user`).

- [ ] **Step 3: Write minimal implementation**

1. Cập nhật `ContextBroker.resolve_context` để nhận tham số tùy chọn `matched_scenario_id: str | None = None`. Nếu có `matched_scenario_id`, ưu tiên gọi `PlaybookResolver.get_scenario_by_id`.
2. Trong `gateway_router.py`:
   - Khởi tạo Pass 1: `intent_res = IntentRouter.classify_and_rewrite(clean_question, req.domain, req.history, provider)`.
   - Truyền `matched_scenario_id=intent_res.matched_scenario_id` vào `ContextBroker.resolve_context`.
   - Thêm `EvidenceItem` cho `intent_router` ghi nhận `rewritten_query_en` và `matched_scenario_id`.
   - Truyền câu hỏi đã viết lại (hoặc câu hỏi gốc nếu giữ nguyên) vào Pass 2 prompt để LLM chính trả lời rành mạch, đúng trọng tâm nhất.

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_ai_gateway_api.py backend/platform/tests/test_ai_intent_router.py backend/platform/tests/test_ai_playbooks.py -v`
Expected: PASS (toàn bộ 18+ tests pass).

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/ai/context_broker.py backend/platform/app/ai/gateway_router.py backend/platform/tests/test_ai_gateway_api.py
git commit -m "feat(ai): integrate multi-stage intent router into gateway query lifecycle"
```

---

### Task 4: Mandatory E2E Verification & Browser Automation (Playwright)

**Files:**
- Create: `scratch/verify_multi_stage_ai.mjs`
- Evidence Output:
  - `01_multistage_vietnamese_input.png`
  - `02_multistage_playbook_recipe_response.png`
  - `03_multistage_evidence_intent_router.png`
  - `04_multistage_followup_anaphora_response.png`
- Documentation: Update `walkthrough.md`

- [ ] **Step 1: Write Playwright E2E script**

Tạo `scratch/verify_multi_stage_ai.mjs`:
- Điều hướng tới `http://localhost:3010/postgres/access`.
- Mở `GlobalAssistantDrawer`.
- Nhập câu hỏi tiếng Việt: `"Làm sao để tạo user BI mới và phân quyền?"`.
- Chờ phản hồi từ AI Assistant (Pass 1 classify -> bốc `provision_bi_user` -> Pass 2 sinh lời giải).
- Chụp ảnh màn hình phản hồi và mở Accordion Evidence để chứng minh `intent_router` đã nhận diện chính xác `provision_bi_user`.
- Nhập tiếp câu hỏi follow-up: `"Nếu user này nghỉ việc thì thu hồi quyền thế nào?"`.
- Chụp ảnh màn hình phản hồi câu hỏi tiếp nối.

- [ ] **Step 2: Run Playwright test and capture visual evidence**

Run: `node scratch/verify_multi_stage_ai.mjs`
Expected: Thoát code 0, tạo đầy đủ 4 ảnh screenshot trong artifacts directory.

- [ ] **Step 3: Update walkthrough artifact and commit**

```bash
git add scratch/verify_multi_stage_ai.mjs
git commit -m "test(ai): add e2e playwright verification for multi-stage intent router"
```

---

## Plan Review Checklist

1. **Spec coverage**:
   - Lớp 1 (Query Rewriter & Intent Classifier Vi/En) -> Task 2 & Task 3.
   - Giải quyết câu hỏi tiếp nối & tóm tắt ngữ cảnh (Anaphora Resolution) -> Task 2.
   - Lớp Playbook Retrieval (bốc đúng `scenario_id`) -> Task 1 & Task 3.
   - Lớp Final Synthesis -> Task 3.
   - Circuit Breaker & Fallback an toàn -> Task 2 & Task 3.
   - Kiểm thử tự động & Trình duyệt Playwright -> Task 4.
2. **Placeholder scan**: Không có TODO hay TBD. Mã nguồn và payload cụ thể được nêu rõ.
3. **Type consistency**: Các interface `IntentResolutionResult`, `PlaybookScenario`, `EvidenceItem` nhất quán giữa các files.
