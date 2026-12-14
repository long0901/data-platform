# Groq Hot Model Switching & 10-Turn Conversation Memory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the `name 'payload' is not defined` bug in AI Gateway, enable zero-secret hot model switching on the chat drawer without re-entering the API key, and implement a 10-turn conversation memory with strict token budgeting respecting Groq's 8,000 TPM limit on free-tier models.

**Architecture:** 
The backend AI Gateway (`gateway_router.py`) receives a sliding window of up to 10 conversational turns (20 messages: user/assistant pairs) with token budgeting and smart truncation. It persists the Groq API key in server workspace (`ai_model_config.json`), allowing model switching via `POST /api/ai/gateway/model-config` without re-supplying the API key. The frontend (`GlobalAssistantDrawer.tsx`) provides an instant model dropdown selector and a clear chat action, passing the conversation history with each query.

**Tech Stack:** FastAPI, Python 3.12, Pydantic, Next.js 16, React 19, TypeScript, Tailwind CSS, Playwright.

**Spec:** User request and Groq API Free Tier rate limit specification (8,000 TPM for Qwen 3.8 & GPT-OSS models, 70,000 TPM for Groq Compound, 1,500 max output tokens reservation).

## Global Constraints
- All DE Platform Assistant UI labels, starter suggestions, error messages, and AI responses MUST be 100% English.
- Strictly adhere to Metadata-Only & Zero Raw Data Access rules.
- Maintain Zero-Secret Client: Never return raw API keys to the browser, only masked strings.
- Commit locally after each major task (NO git push).
- UI changes MUST be verified with Browser Automation (Playwright/CDP) with visual screenshots before concluding.

---

### Task 1: Fix `name 'payload' is not defined` & Implement Token-Budgeted Groq Chat Completion

**Files:**
- Modify: `backend/platform/app/ai/gateway_router.py:40-70,240-360`
- Test: `backend/platform/tests/test_ai_gateway_api.py`

**Interfaces:**
- Consumes: `GatewayQueryRequest.history: list[ChatMessage]`
- Produces: Correctly assembled `payload` sent to Groq `/chat/completions` with `max_tokens: 1500` and pruned history within 3,500 token budget.

- [ ] **Step 1: Write the failing tests in `tests/test_ai_gateway_api.py`**

Add tests for:
1. Query with multi-turn history succeeds and formats Groq messages correctly.
2. Truncation / budgeting logic prunes history exceeding 3,500 tokens.
3. Groq query payload includes `max_tokens: 1500`.

```python
def test_gateway_query_with_history_and_token_budgeting(client):
    history = [
        {"role": "user", "content": f"Question {i}"} if i % 2 == 0 else {"role": "assistant", "content": f"Answer {i}"}
        for i in range(20)
    ]
    response = client.post(
        "/api/ai/gateway/query",
        headers={"X-API-Token": "test-token"},
        json={
            "question": "What is the primary key?",
            "domain": "ingestion",
            "history": history,
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "success"
    assert "answer" in data
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend/platform && PYTHONPATH=. .venv/bin/python -m pytest tests/test_ai_gateway_api.py::test_gateway_query_with_history_and_token_budgeting -v`
Expected: FAIL (ValidationError or unexpected payload)

- [ ] **Step 3: Implement `ChatMessage`, history in `GatewayQueryRequest`, and fix payload in `gateway_router.py`**

In `backend/platform/app/ai/gateway_router.py`:
1. Add `ChatMessage` model and update `GatewayQueryRequest`:
```python
class ChatMessage(BaseModel):
    role: str = Field(..., description="'user' or 'assistant'")
    content: str = Field(..., max_length=10000, description="Message text")

class GatewayQueryRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000, description="Natural language question or instruction")
    domain: str = Field("workspace", description="Platform domain: workspace, ingestion, dbt, pipelines, access, vectors")
    entity_id: str | None = Field(None, description="Optional entity identifier (model name, source name, dag id)")
    session_id: str | None = Field(None, description="Client session identifier")
    history: list[ChatMessage] = Field(default_factory=list, description="Recent conversation history (up to 10 turns = 20 messages)")
```
2. Implement history pruning helper:
```python
def prepare_groq_messages(system_prompt: str, history: list[ChatMessage], current_question: str) -> list[dict[str, str]]:
    """Assembles chat messages with strict token budgeting to stay well below 8,000 TPM limit."""
    messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
    
    # Take at most the last 20 messages (10 Q&A pairs)
    recent_history = history[-20:] if len(history) > 20 else history
    
    # Prune older messages if total character count exceeds ~14,000 (~3,500 tokens)
    budget_chars = 14000
    accumulated_chars = sum(len(m.content) for m in recent_history)
    
    while recent_history and accumulated_chars > budget_chars:
        # Drop oldest pair
        dropped = recent_history.pop(0)
        accumulated_chars -= len(dropped.content)
    
    for msg in recent_history:
        messages.append({"role": msg.role, "content": msg.content})
        
    messages.append({"role": "user", "content": current_question})
    return messages
```
3. Fix the `payload` initialization in `query_platform_assistant` before calling `curl` / `urllib`:
```python
messages = prepare_groq_messages(system_prompt, req.history, clean_question)
payload = {
    "model": provider.model,
    "messages": messages,
    "max_tokens": 1500,
    "temperature": 0.2,
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend/platform && PYTHONPATH=. .venv/bin/python -m pytest tests/test_ai_gateway_api.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/ai/gateway_router.py backend/platform/tests/test_ai_gateway_api.py
git commit -m "fix(ai): resolve payload NameError and add token-budgeted conversation memory"
```

---

### Task 2: Backend Zero-Secret Hot Model Switching

**Files:**
- Modify: `backend/platform/app/ai/gateway_router.py:42-53,204-237`
- Test: `backend/platform/tests/test_ai_gateway_api.py`

**Interfaces:**
- Consumes: `ModelConfigRequest.api_key: str | None = None`
- Produces: Updated model configuration in `ai_model_config.json` and environment variables without requiring the client to re-supply the secret API key.

- [ ] **Step 1: Write the failing test for switching model without API key**

```python
def test_gateway_model_switch_without_reentering_key(client):
    # 1. Initial configuration with key
    r1 = client.post(
        "/api/ai/gateway/model-config",
        headers={"X-API-Token": "test-token"},
        json={
            "provider": "groq",
            "api_key": "<test-key-from-environment>",
            "model": "qwen/qwen3.8-27b",
        },
    )
    assert r1.status_code == 200
    assert r1.json()["model"] == "qwen/qwen3.8-27b"

    # 2. Switch model without passing api_key
    r2 = client.post(
        "/api/ai/gateway/model-config",
        headers={"X-API-Token": "test-token"},
        json={
            "provider": "groq",
            "model": "openai/gpt-oss-120b",
        },
    )
    assert r2.status_code == 200
    assert r2.json()["model"] == "openai/gpt-oss-120b"
    assert r2.json()["is_connected"] is True
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend/platform && PYTHONPATH=. .venv/bin/python -m pytest tests/test_ai_gateway_api.py::test_gateway_model_switch_without_reentering_key -v`
Expected: FAIL with 422 Unprocessable Entity (api_key field required)

- [ ] **Step 3: Update `ModelConfigRequest` and `update_model_config` logic**

In `backend/platform/app/ai/gateway_router.py`:
1. Make `api_key` optional:
```python
class ModelConfigRequest(BaseModel):
    provider: str = Field("groq", description="Provider name: groq")
    api_key: str | None = Field(None, description="Optional API Key. If omitted, uses existing stored key.")
    model: str = Field("qwen/qwen3.8-27b", description="Target model identifier")
```
2. In `update_model_config`:
- If `req.api_key` is provided and non-empty: validate with `validate_groq_api_key` and save.
- If `req.api_key` is omitted: look up existing key from `workspace/ai_model_config.json` or `os.environ.get("GROQ_API_KEY")`.
- If no existing key exists, raise `HTTPException(400, "API key is required for initial setup.")`.
- Update model in JSON file and `os.environ["AI_MODEL"] = req.model`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend/platform && PYTHONPATH=. .venv/bin/python -m pytest tests/test_ai_gateway_api.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/ai/gateway_router.py backend/platform/tests/test_ai_gateway_api.py
git commit -m "feat(ai): support hot model switching without re-entering API key"
```

---

### Task 3: Frontend API Client & Type Definitions Update

**Files:**
- Modify: `frontend/src/lib/api.ts:1081-1116`
- Test: `frontend/src/components/ai/__tests__/` (or `npm run typecheck`)

**Interfaces:**
- Consumes: Updated backend endpoints
- Produces: Type-safe `apiGatewayQuery` with `history` and `apiUpdateModelConfig` with optional `api_key`.

- [ ] **Step 1: Update `api.ts` signatures**

In `frontend/src/lib/api.ts`:
```typescript
export interface ChatMessagePayload {
  role: "user" | "assistant";
  content: string;
}

export const apiGatewayQuery = (payload: {
  question: string;
  domain?: string;
  entity_id?: string;
  session_id?: string;
  history?: ChatMessagePayload[];
}) => apiPost<AIPlatformResponse>("/api/ai/gateway/query", payload);

export const apiUpdateModelConfig = (payload: {
  provider: string;
  api_key?: string | null;
  model: string;
}) => apiPost<ModelConfigResponse>("/api/ai/gateway/model-config", payload);
```

- [ ] **Step 2: Run typecheck to verify no regression**

Run: `cd frontend && npm run typecheck`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add frontend/src/lib/api.ts
git commit -m "feat(ai): update frontend API signatures for chat history and hot model switching"
```

---

### Task 4: Frontend Chat Drawer Hot Model Switcher & 10-Turn Memory

**Files:**
- Modify: `frontend/src/components/ai/GlobalAssistantDrawer.tsx`
- Modify: `frontend/src/components/ai/ModelConfigDialog.tsx`

**Interfaces:**
- Consumes: `apiGatewayQuery`, `apiUpdateModelConfig`, `GROQ_MODELS`
- Produces: Instant model switcher dropdown in drawer subheader, clear chat button, passing 10 Q&A history pairs to gateway.

- [ ] **Step 1: Update `GlobalAssistantDrawer.tsx`**

1. Add quick model selection dropdown in the subheader:
```tsx
<select
  value={modelConfig?.model || "qwen/qwen3.8-27b"}
  onChange={async (e) => {
    const newModel = e.target.value;
    try {
      const updated = await apiUpdateModelConfig({
        provider: "groq",
        model: newModel,
      });
      setModelConfig(updated);
    } catch (err) {
      console.error("Failed to switch model:", err);
    }
  }}
  className="bg-surface border border-border rounded px-2 py-0.5 text-3xs font-mono text-text-primary focus:outline-none focus:ring-1 focus:ring-primary/50 cursor-pointer"
>
  <option value="qwen/qwen3.8-27b">Qwen 3.8 27B</option>
  <option value="openai/gpt-oss-120b">GPT-OSS 120B</option>
  <option value="openai/gpt-oss-20b">GPT-OSS 20B</option>
  <option value="groq/compound">Groq Compound</option>
  <option value="llama-3.3-70b-versatile">Llama 3.3 70B</option>
</select>
```
2. Add a "Clear Chat" button next to Settings icon:
```tsx
<button
  type="button"
  onClick={() => setMessages([])}
  className="size-7 rounded-md flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-hover transition-colors cursor-pointer"
  title="Clear conversation history"
  aria-label="Clear Chat"
>
  <RotateCcw size={13} />
</button>
```
3. In `handleSend`, prepare history array of the last 10 turns (up to 20 user/assistant messages) and pass to `apiGatewayQuery`:
```tsx
const historyPayload = messages
  .filter((m) => !m.id.startsWith("err-"))
  .slice(-20)
  .map((m) => ({ role: m.role, content: m.content }));

const res = await apiGatewayQuery({
  question: text,
  domain: currentDomain,
  history: historyPayload,
});
```

- [ ] **Step 2: Update `ModelConfigDialog.tsx`**

Make API Key optional when `currentConfig?.is_connected` is true:
- Show placeholder "Leave blank to keep existing configured API key" when connected.
- If left blank, send `api_key: null` or omit `api_key` in `apiUpdateModelConfig`.

- [ ] **Step 3: Run frontend typecheck and unit tests**

Run: `cd frontend && npm run check`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/ai/GlobalAssistantDrawer.tsx frontend/src/components/ai/ModelConfigDialog.tsx
git commit -m "feat(ai): add instant model switcher dropdown and 10-turn conversation memory"
```

---

### Task 5: End-to-End Verification & Browser Visual Evidence

**Files:**
- Create/Run: `scratch/verify_memory_and_model_switching.mjs`
- Update: `walkthrough.md`

- [ ] **Step 1: Run comprehensive backend & frontend test suites**

Run:
```bash
cd backend/platform && PYTHONPATH=. .venv/bin/python -m pytest tests/test_ai_gateway_api.py -v
cd ../../frontend && npm run check
```
Expected: All backend and frontend tests PASS.

- [ ] **Step 2: Run Browser Automation Playwright script**

Write a script in `scratch/verify_memory_and_model_switching.mjs`:
1. Navigate to `http://localhost:3010/workspace`.
2. Open Assistant Drawer.
3. Verify model dropdown shows current model (`qwen/qwen3.8-27b`).
4. Send Question 1: "What are the active dlt sources in the workspace?"
5. Wait for live AI response and evidence panel.
6. Send Question 2 (testing memory): "Which primary keys do they use based on your previous answer?"
7. Verify that Assistant recalls context from Question 1.
8. Switch model via dropdown to `openai/gpt-oss-120b` without re-entering key.
9. Send Question 3 to verify live query with the newly switched model.
10. Capture screenshots and save to artifacts.

- [ ] **Step 3: Update `walkthrough.md` with visual evidence**

Record screenshots of:
- Model switcher dropdown in action.
- Multi-turn conversation demonstrating memory retention.
- Evidence contracts intact and 100% English.

- [ ] **Step 4: Local Commit**

```bash
git add scratch/verify_memory_and_model_switching.mjs
git commit -m "test(ai): verify hot model switching and multi-turn memory via browser automation"
```
