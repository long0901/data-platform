# Access Copilot Form Pre-fill & Metadata Governance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable the AI Assistant on the Access page to: (1) Answer metadata queries regarding database roles and layer privileges (list roles, check specific permissions across schemas without exposing raw data/PII); (2) Detect user creation intents, validate role collision & least-privilege, and propose structured `prefill_form` actions; (3) Provide an interactive "Điền vào biểu mẫu (Pre-fill Form)" Action Card in the chat drawer that opens the `CreateUserDialog` pre-filled for human review and final submission.

**Architecture:** 
1. **Backend Metadata Broker**: Enrich `ContextBroker.resolve_context("access")` to dynamically retrieve real database roles (`AccessGovernanceService.get_roles()`) and permissions matrix (`AccessGovernanceService.get_matrix()`). Enforce strict `metadata_only` bounds (zero table row reads).
2. **Contracts & Gateway Intent Extractor**: Extend `ProposedAction` with `prefill_form` type containing `form_id` and `form_payload`. IntentRouter identifies user creation intent, checks for name collisions, applies least-privilege guardrails (defaulting to `bi_user`), and constructs the `ProposedAction`.
3. **Frontend Event Bus & Pre-fill Handler**: Custom event `archetype:prefill-form` dispatched when user clicks the Action Card in `GlobalAssistantDrawer`. `UsersTab` / `CreateUserDialog` listens, opens the dialog, populates the fields with gentle highlight and a `✨ Pre-filled by AI` badge, keeping human-in-the-loop for the final "Create Database User" button click.

**Tech Stack:** FastAPI (Python 3.12), Pydantic v2, PostgreSQL 18, Next.js 16 (React 19), Tailwind CSS, Playwright.

## Global Constraints
- **Zero Raw Data Access**: AI can inspect role definitions, schema-level privileges, and login flags, but MUST NEVER read table rows or expose PII.
- **Human-in-the-loop**: The AI only pre-fills the form (`prefill_form`). The user MUST explicitly review and click "Create Database User" to execute the mutation.
- **Language**: Vietnamese for user-facing responses with English for technical symbols (`snake_case`, `#id`, roles `bi_user`, schemas `mart`).
- **MANDATORY GATE**: Full Playwright browser verification with visual screenshots before declaring completion.

---

### Task 1: Backend Contracts & Context Broker Enrichment

**Files:**
- Modify: `backend/platform/app/ai/contracts.py:65-76`
- Modify: `backend/platform/app/ai/context_broker.py:83-116`
- Test: `backend/platform/tests/test_access_copilot.py`

**Interfaces:**
- `ProposedAction.type`: Add `"prefill_form"` to `Literal["create_workspace_file", "update_workspace_file", "trigger_dag_run", "prefill_form", "no_op"]`.
- `ProposedAction.form_id`: Optional `str` (e.g. `"create_database_user"`).
- `ProposedAction.form_payload`: Optional `dict[str, Any]` (e.g. `{"username": str, "base_role": str, "has_expiry": bool, "valid_until": str | None, "rationale": str}`).
- `ContextBroker.resolve_context("access")`: Return metadata including `roles_list` (name, is_system, can_login, member_of) and `schema_matrix` (layer privileges for raw, staging, dwh, mart).

- [ ] **Step 1: Write unit test for access context enrichment**
  Verify that calling `ContextBroker.resolve_context("access")` returns active roles list and schema matrix without error.
- [ ] **Step 2: Update `ProposedAction` in `contracts.py`**
  Add `prefill_form` type, `form_id`, and `form_payload`.
- [ ] **Step 3: Enrich `ContextBroker.resolve_context` for `access` in `context_broker.py`**
  Fetch active database roles and permissions matrix, sanitize and attach to context metadata under `metadata_only` flag.
- [ ] **Step 4: Run test to ensure passing**
  Execute `pytest backend/platform/tests/test_access_copilot.py`.

---

### Task 2: Gateway Router Pre-fill Action Proposal & Query Answering

**Files:**
- Modify: `backend/platform/app/ai/gateway_router.py:350-520`
- Test: `backend/platform/tests/test_access_copilot.py`

**Interfaces:**
- Input: User query describing user creation (e.g., "tạo user marketing_analyst để xem báo cáo marketing").
- Output: `AIPlatformResponse` with natural language answer and `proposed_actions` containing `prefill_form`.

- [ ] **Step 1: Add unit test for prefill action extraction**
  Test with sample query "tạo user marketing_analyst chỉ đọc mart" -> verify `prefill_form` proposed action is generated with `username="marketing_analyst"`, `base_role="bi_user"`.
- [ ] **Step 2: Implement prefill proposal generator in `gateway_router.py`**
  When domain is `"access"` and user asks to create a database user:
  - Extract username, requested role/layer, and expiry timeframe.
  - Check against existing roles for name collisions; suggest alternate name if collision detected.
  - Apply least-privilege guardrail: enforce `bi_user` for reporting/analytics, reject raw/staging direct grants.
  - Populate `proposed_actions` with `ProposedAction(type="prefill_form", form_id="create_database_user", form_payload={...})`.
- [ ] **Step 3: Update LLM system prompt for role queries**
  Instruct LLM to use `roles_list` and `schema_matrix` in context to answer questions like "User nào có quyền xem bảng mart?" or "dlt_user có được truy cập staging không?".
- [ ] **Step 4: Run test to verify passes**
  `pytest backend/platform/tests/test_access_copilot.py`.

---

### Task 3: Frontend Event Bus & CreateUserDialog Pre-fill Support

**Files:**
- Create: `frontend/src/features/access/lib/accessCopilotEvents.ts`
- Modify: `frontend/src/components/postgres/access/CreateUserDialog.tsx`
- Modify: `frontend/src/components/postgres/access/UsersTab.tsx`
- Test: `frontend/tests/features/access/accessCopilotPreFill.test.ts`

**Interfaces:**
- `AIUserPrefillPayload`: `{ username: string; base_role: string; has_expiry?: boolean; valid_until?: string | null; rationale?: string; }`
- `emitAIUserPrefill(payload: AIUserPrefillPayload)`: Dispatches `archetype:prefill-user-form` window CustomEvent.
- `CreateUserDialog`: Accepts optional `initialValues` or listens to event; sets state, shows `✨ Pre-filled by AI` badge and subtle blue glow.

- [ ] **Step 1: Create `accessCopilotEvents.ts`**
  Export type `AIUserPrefillPayload` and helper functions `emitAIUserPrefill` & `onAIUserPrefill`.
- [ ] **Step 2: Update `CreateUserDialog.tsx`**
  Add support for pre-filled values, reset flag, and render `✨ Pre-filled by AI` indicator on populated fields.
- [ ] **Step 3: Update `UsersTab.tsx`**
  Subscribe to prefill events; when received, open `CreateUserDialog` with the pre-filled data.
- [ ] **Step 4: Run frontend unit tests**
  `npm run test:unit` in `frontend/`.

---

### Task 4: Frontend GlobalAssistantDrawer Interactive Action Card

**Files:**
- Modify: `frontend/src/components/ai/GlobalAssistantDrawer.tsx:410-440`
- Test: `frontend/tests/components/ActionCard.test.tsx`

**Interfaces:**
- Render `ActionCard` component inside assistant message when `msg.responsePayload.proposed_actions` contains `type === "prefill_form"`.
- Card contains:
  - Header with Sparkles icon and title "Đề xuất cấu hình Database User".
  - Details list: Username, Base Role badge (`bi_user`), Expiry info, Rationale.
  - Primary button: `[ ✨ Điền vào Biểu Mẫu (Pre-fill Form) ]`.
- On click: calls `emitAIUserPrefill(action.form_payload)` and provides visual feedback.

- [ ] **Step 1: Write component test for Action Card rendering**
  Verify Action Card renders when `proposed_actions` has `prefill_form`, and dispatches event on button click.
- [ ] **Step 2: Implement Action Card in `GlobalAssistantDrawer.tsx`**
  Style with Tailwind: `rounded-lg border border-primary/30 bg-primary/5 p-3`.
- [ ] **Step 3: Verify TypeScript and lint**
  Run `npm run typecheck && npm run lint`.

---

### Task 5: Automated Verification with Visual Evidence (Playwright)

**Files:**
- Create: `frontend/scripts/verify_access_copilot_prefill.mjs`
- Test run: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/verify_access_copilot_prefill.mjs`

- [ ] **Step 1: Rebuild & restart `platform-api` and `platform-web`**
  `docker compose build platform-api platform-web && docker compose up -d platform-api platform-web`.
- [ ] **Step 2: Write end-to-end verification script**
  1. Navigate to `/postgres/access`.
  2. Open AI Assistant Drawer.
  3. Ask question to list/check roles: "User bi_user có những quyền hạn gì trên các schema?".
     - Capture `01_ai_answers_role_privileges.png`.
  4. Ask creation question: "Tạo giúp tôi 1 user tên là mkt_reporter để xem báo cáo mart".
     - Wait for AI response containing the Interactive Action Card.
     - Capture `02_ai_action_card_prefill_proposal.png`.
  5. Click `[ ✨ Điền vào Biểu Mẫu ]`.
     - Verify `Create Database User` modal opens automatically.
     - Verify fields `Username` = `mkt_reporter` and `Inherited Base Role` = `bi_user` are pre-filled with AI badge.
     - Capture `03_modal_opened_with_prefilled_data.png`.
  6. Verify user can edit or manually submit.
- [ ] **Step 3: Execute via OS Watchdog runner**
  Run and ensure exit code 0 with all 3 screenshots captured.
- [ ] **Step 4: Update `walkthrough.md` and commit local changes**
  Commit local backup (KHÔNG push remote).
