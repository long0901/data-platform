# Enterprise AI Platform Hybrid Standardization & P0 Remediation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Standardize the Data Platform AI Copilot into a robust, type-safe "Shared AI Kernel + Typed Domain Adapters" architecture, fix all 7 blocking P0 integrity and security flaws across Access & Workspace, eliminate test drift, and deliver a production-ready system.

**Architecture:** A unified hybrid model consisting of:
1. **Core Kernel (100% Shared)**: Common gateway (`/api/ai/query`), strict metadata-only policy, complete history/context redaction, honest explainability (no synthetic mock fallback), and a unified frontend event bus (`platformCopilotBus.ts`) with a universal action card component (`PlatformActionCard.tsx`).
2. **Domain Adapters (Pluggable)**: Static Python protocols on the backend (`DomainAssistantAdapter`) and static TypeScript registries on the frontend (`AssistantDomainAdapter`) for `access`, `workspace`, and future domains (`pipelines`, `dbt`, `ingestion`).

**Tech Stack:** Python 3.11, FastAPI, Pydantic v2, PostgreSQL 18 (`dwh.platform_page_playbooks`), Next.js 16 (App Router), React 19, TypeScript 5, Playwright CDP.

**Spec:** Synthesized from enterprise production audit findings:
- Fix P0 wrong-user RLS grant vulnerability
- Support dynamic `base_role` in `CreateUserUnifiedModal`
- Eliminate non-existent matrix tab navigation & align DOM selectors
- Remove silent fake fallback in `ContextBroker`
- Sanitize conversation history and populate actual `tables_queried`
- Remove arbitrary `time.sleep(0.35)`
- Unify frontend event bridges into `platformCopilotBus.ts`
- Fix 8 failing backend tests and update 2-tab access unit tests

## Global Constraints

- Never expose raw business data rows (metadata-only policy strictly enforced).
- Redact all credentials, tokens, and connection URIs from both questions and history.
- Never output synthetic mock data without an explicit `status: "degraded"` flag.
- Zero breaking changes to existing REST endpoints (`/api/plan`, `/api/apply`, `/api/pg/*`).
- Strictly adhere to `AGENTS.md`: commit local after each completed task; DO NOT push to remote.

---

### Task 1: Fix Access P0 Correctness Flaws (Wrong-User RLS & Dynamic Base Role & Tab Matrix)

**Files:**
- Modify: `frontend/src/app/postgres/access/page.tsx:135-185, 450-480, 510-535`
- Modify: `frontend/src/features/access/components/CreateUserUnifiedModal.tsx:20-40, 150-170, 270-320`
- Modify: `backend/platform/app/ai/gateway_router.py:530-560, 1345-1380`
- Test: `frontend/tests/features/access/accessActionCorrectness.test.ts`

**Interfaces:**
- Consumes: AI action payload with `username`, `base_role`, `valid_until`, `entity_code`, `access_role`.
- Produces: Type-safe RLS grant bound strictly to target username (or rejected if user not found), dynamic `base_role` selection in creation modal, and removal of dead `matrix` tab target.

- [ ] **Step 1: Write failing frontend unit test for Access action handling**
Create `frontend/tests/features/access/accessActionCorrectness.test.ts` testing:
1. RLS prefill rejects unselected/non-existent user without opening form for previous user.
2. `CreateUserUnifiedModal` accepts `initialBaseRole` and submits requested role instead of hardcoded `bi_user`.

- [ ] **Step 2: Run test to verify it fails**
Run: `cd frontend && npx vitest run tests/features/access/accessActionCorrectness.test.ts`
Expected: FAIL due to missing `initialBaseRole` and unbound RLS prefill.

- [ ] **Step 3: Implement fix in `CreateUserUnifiedModal.tsx`**
Accept `initialBaseRole?: string` in props, initialize state `baseRole`, and use it in `provisionUserFull({ username, base_role: baseRole, ... })`.

- [ ] **Step 4: Implement fix in `frontend/src/app/postgres/access/page.tsx`**
1. In `onAIRlsPrefill`: Verify `payload.username` exists in `users`. If not found, abort and do NOT open dialog with stale `selectedUsername`.
2. In `onSpotlightRole`: Map to current 2-pane topology: select role in sidebar and switch to `rls` or live session inspection (remove dead `matrix` tab navigation).
3. In `onAIUserPrefill`: Pass `payload.base_role` to `CreateUserUnifiedModal`.

- [ ] **Step 5: Run tests to verify they pass**
Run: `cd frontend && npx vitest run tests/features/access/accessActionCorrectness.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**
Run: `git add frontend/src/app/postgres/access/page.tsx frontend/src/features/access/components/CreateUserUnifiedModal.tsx frontend/tests/features/access/accessActionCorrectness.test.ts && git commit -m "fix(access): resolve P0 wrong-user RLS grant, dynamic base_role, and remove dead matrix tab target"`

---

### Task 2: Eliminate Silent Mock Fallback, Enforce Full History Redaction & Provenance

**Files:**
- Modify: `backend/platform/app/ai/context_broker.py:20-50, 140-165`
- Modify: `backend/platform/app/ai/gateway_router.py:1200-1290`
- Modify: `backend/platform/app/ai/contracts.py:55-65, 115-125`
- Test: `backend/platform/tests/test_ai_safety_contracts.py`
- Test: `backend/platform/tests/test_ai_context_broker.py`

**Interfaces:**
- Consumes: Raw incoming request with question and conversation history.
- Produces: Fully sanitized history (redacted), transparent `status: "degraded"` when live PostgreSQL metadata fails (zero synthetic mock data in evidence), and populated `tables_queried`.

- [ ] **Step 1: Write failing test for history redaction and silent mock elimination**
In `backend/platform/tests/test_ai_safety_contracts.py`, add tests verifying:
1. `RedactionFilter.sanitize_history(history)` redacts Bearer tokens and DB passwords in past turns.
2. When `AccessGovernanceService` raises an exception, `ContextBroker.resolve_context("access")` returns `data_access_mode="degraded"`, empty synthetic roles, and explicit error message.

- [ ] **Step 2: Run test to verify it fails**
Run: `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_safety_contracts.py tests/test_ai_context_broker.py`
Expected: FAIL.

- [ ] **Step 3: Update `contracts.py` & `context_broker.py`**
1. Add `RedactionFilter.sanitize_history(history: list[dict[str, str]]) -> list[dict[str, str]]`.
2. In `ContextBroker.resolve_context("access")`: When database query fails, set `metadata["context_status"] = "unavailable"`, `data_access_mode = "degraded"`, and do NOT inject hardcoded fake roles or permissions.
3. Track actual tables queried in `DataAccessSummary.tables_queried` (e.g. `["pg_roles", "pg_stat_activity", "pg_class", "dwh.dim_user_entity_access"]`).
4. In `gateway_router.py`: Remove `time.sleep(0.35)` and sanitize `req.history` before passing to providers.

- [ ] **Step 4: Run tests to verify they pass**
Run: `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_safety_contracts.py tests/test_ai_context_broker.py`
Expected: PASS.

- [ ] **Step 5: Commit**
Run: `git add backend/platform/app/ai/contracts.py backend/platform/app/ai/context_broker.py backend/platform/app/ai/gateway_router.py backend/platform/tests/test_ai_safety_contracts.py backend/platform/tests/test_ai_context_broker.py && git commit -m "fix(ai-safety): eliminate silent mock fallback, sanitize history, populate queried tables"`

---

### Task 3: Fix AI Backend Test Drift & Isolate Provider Environment

**Files:**
- Modify: `backend/platform/tests/test_access_copilot.py:190-235`
- Modify: `backend/platform/tests/test_workspace_copilot.py:50-100`
- Modify: `backend/platform/tests/test_ai_providers.py:25-45`
- Modify: `backend/platform/tests/test_role_playbook.py:10-25`
- Modify: `backend/platform/tests/test_workspace_e2e_harness.py:1-15`

**Interfaces:**
- Consumes: Current bundle structure (`pipelines/`, `transformation/`) and isolated environment variables.
- Produces: 100% green test suite across all 69 backend test files.

- [ ] **Step 1: Inspect failing assertions in test files**
Verify target paths:
- Pipelines: `pipelines/*.yaml` (not `dags/*.yaml`)
- Models: `transformation/<layer>/*.yaml` (not `models/<layer>/*.sql`)

- [ ] **Step 2: Update `test_access_copilot.py` and `test_workspace_copilot.py`**
Update assertions to match declarative bundle paths (`pipelines/crm_sync.yaml`, `transformation/staging/stg_leads.yaml`).

- [ ] **Step 3: Fix `test_ai_providers.py` environment isolation**
Use `monkeypatch.delenv("GROQ_API_KEY", raising=False)` and `monkeypatch.delenv("OPENAI_API_KEY", raising=False)` to guarantee `get_ai_provider()` returns `MockProvider` by default.

- [ ] **Step 4: Fix `test_role_playbook.py` and `test_workspace_e2e_harness.py`**
1. In `test_role_playbook.py`: Align checked UI selector with `#new-user-btn` and `#select-base-role`.
2. In `test_workspace_e2e_harness.py`: Fix path indexing `Path(__file__).resolve().parents[...].`

- [ ] **Step 5: Run full AI backend test suite**
Run: `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_access_copilot.py tests/test_ai_*.py tests/test_role_playbook.py tests/test_workspace_copilot.py`
Expected: 85 passed, 0 failed.

- [ ] **Step 6: Commit**
Run: `git add backend/platform/tests/ && git commit -m "test(ai): align test suite with declarative bundle paths and isolate provider env"`

---

### Task 4: Unified Platform Copilot Bus & Universal Action Card

**Files:**
- Create: `frontend/src/lib/platformCopilotBus.ts`
- Create: `frontend/src/components/ai/PlatformActionCard.tsx`
- Modify: `frontend/src/components/ai/GlobalAssistantDrawer.tsx:880-1130`
- Modify: `frontend/src/app/postgres/access/page.tsx:135-185`
- Modify: `frontend/src/app/workspace/page.tsx:370-420`
- Delete: `frontend/src/features/access/lib/accessGovernanceCopilotEvents.ts`
- Delete: `frontend/src/features/workspace/lib/workspaceCopilotEvents.ts`
- Test: `frontend/tests/shared/platformCopilotBus.test.ts`

**Interfaces:**
- Produces: `emitPlatformAction`, `onPlatformAction`, discriminated union `PlatformActionPayload`.
- Consumes: Action proposals from `AIPlatformResponse.proposed_actions`.

- [ ] **Step 1: Write failing test for `platformCopilotBus`**
Create `frontend/tests/shared/platformCopilotBus.test.ts` verifying:
1. `emitPlatformAction` correctly dispatches typed events across domains (`access`, `workspace`, `pipelines`).
2. Listeners unregister cleanly without memory leaks.

- [ ] **Step 2: Run test to verify it fails**
Run: `cd frontend && npx vitest run tests/shared/platformCopilotBus.test.ts`
Expected: FAIL due to missing bus module.

- [ ] **Step 3: Implement `platformCopilotBus.ts`**
Create unified event bus supporting:
- `PREFILL_FORM`: targets `create_user`, `grant_rls`, `create_resource`
- `SPOTLIGHT`: targets `role`, `file`, `dag`, `model`
- `NAVIGATE_TAB`: targets page tab identifiers
- `DIRTY_CHECK`: centralized dirty state registry

- [ ] **Step 4: Implement `PlatformActionCard.tsx`**
Create reusable action card renderer handling title, risk badge (`draft` / `mutate` / `view`), metadata preview, and action dispatch.

- [ ] **Step 5: Refactor `GlobalAssistantDrawer.tsx` to use `PlatformActionCard`**
Replace 300+ lines of duplicate JSX in `GlobalAssistantDrawer.tsx` with `<PlatformActionCard action={action} onExecute={emitPlatformAction} />`.

- [ ] **Step 6: Update `access/page.tsx` and `workspace/page.tsx` to listen to `onPlatformAction`**
Replace deprecated domain event listeners with `onPlatformAction(domain, handler)`. Remove old event files.

- [ ] **Step 7: Run frontend tests**
Run: `cd frontend && npm run check`
Expected: 0 errors, all test suites pass.

- [ ] **Step 8: Commit**
Run: `git add frontend/src/ && git commit -m "refactor(ai-copilot): unify frontend event bus and consolidate action cards"`

---

### Task 5: Backend & Frontend Domain Adapter Contract

**Files:**
- Create: `backend/platform/app/ai/adapters/base.py`
- Create: `backend/platform/app/ai/adapters/access_adapter.py`
- Create: `backend/platform/app/ai/adapters/workspace_adapter.py`
- Create: `frontend/src/lib/aiDomainRegistry.ts`
- Modify: `backend/platform/app/ai/gateway_router.py`
- Modify: `frontend/src/components/ai/GlobalAssistantDrawer.tsx`
- Test: `backend/platform/tests/test_ai_domain_adapters.py`

**Interfaces:**
- Backend: `class DomainAssistantAdapter(Protocol)`: `resolve_context(ref)`, `resolve_command(req)`, `validate_action(action)`.
- Frontend: `interface AssistantDomainAdapter`: `routes`, `starterPrompts`, `commands`, `getContextRef()`.

- [ ] **Step 1: Write failing test for `DomainAssistantAdapter`**
Create `backend/platform/tests/test_ai_domain_adapters.py` testing adapter registry lookup, context resolution, and action validation.

- [ ] **Step 2: Run test to verify it fails**
Run: `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_domain_adapters.py`
Expected: FAIL.

- [ ] **Step 3: Implement Python adapter protocol & concrete adapters**
1. Define `DomainAssistantAdapter` protocol in `adapters/base.py`.
2. Move access-specific posture and queries to `adapters/access_adapter.py`.
3. Move workspace file tree and bundle resolution to `adapters/workspace_adapter.py`.
4. Register adapters in `get_domain_adapter(domain: str)`.

- [ ] **Step 4: Implement TypeScript `aiDomainRegistry.ts`**
Register domain definitions, slash commands, and starter prompts. Connect to `GlobalAssistantDrawer.tsx`.

- [ ] **Step 5: Run tests to verify they pass**
Run: `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_domain_adapters.py`
Expected: PASS.

- [ ] **Step 6: Commit**
Run: `git add backend/platform/app/ai/adapters/ frontend/src/lib/aiDomainRegistry.ts && git commit -m "feat(ai-gateway): implement typed domain adapter contract for backend and frontend"`

---

### Task 6: Seed Workspace Operational Playbooks & Align DOM Selectors

**Files:**
- Modify: `backend/platform/app/ai/playbooks_seed.py`
- Modify: `backend/platform/app/ai/playbooks.py`
- Test: `backend/platform/tests/test_ai_playbooks.py`

**Interfaces:**
- Produces: Seed scenarios for domain `workspace`: `scaffold_declarative_pipeline`, `review_zipper_diff_and_apply`, `rollback_failed_release`.

- [ ] **Step 1: Write failing test for workspace playbooks**
In `tests/test_ai_playbooks.py`, add `test_workspace_playbooks_seeded_and_searchable`.

- [ ] **Step 2: Run test to verify it fails**
Run: `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_playbooks.py`
Expected: FAIL (no workspace playbooks registered).

- [ ] **Step 3: Add workspace operational blueprints to `playbooks_seed.py`**
Add 3 production blueprints for `workspace`:
1. `scaffold_declarative_pipeline`: Step-by-step guidance for adding a pipeline YAML with `#btn-add-resource-pipelines` and `#input-resource-name`.
2. `review_zipper_diff_and_apply`: Guidance on `#btn-save-plan`, `#workspace-quick-plan-banner`, `#btn-quick-apply`.
3. `rollback_failed_release`: Guidance on `#tab-history`, `#btn-rollback-target`.
Audit and ensure all 16 referenced DOM IDs exist on active pages.

- [ ] **Step 4: Run test to verify it passes**
Run: `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_playbooks.py`
Expected: PASS.

- [ ] **Step 5: Restart backend container to upsert seed**
Run: `docker restart archetype-dp-platform-api-1`

- [ ] **Step 6: Commit**
Run: `git add backend/platform/app/ai/playbooks_seed.py backend/platform/tests/test_ai_playbooks.py && git commit -m "feat(ai-playbooks): add workspace declarative operational blueprints and audit DOM selectors"`

---

### Task 7: End-to-End Playwright Action-to-DOM Integration Verification

**Files:**
- Create: `frontend/scripts/verify_ai_hybrid_contract_flow.mjs`
- Test: Playwright E2E with OS Watchdog Runner

- [ ] **Step 1: Write end-to-end integration test script**
Create `frontend/scripts/verify_ai_hybrid_contract_flow.mjs`:
1. Open Access Studio, ask AI to provision a BI user $\to$ verify action card $\to$ click Pre-fill $\to$ confirm dialog opens with dynamic base role and target user.
2. Trigger RLS proposal for non-existent user $\to$ verify AI handles gracefully without misapplying to current user.
3. Open Workspace Studio, ask AI to scaffold a new pipeline $\to$ click Open & Create $\to$ verify template loaded into Monaco Editor.
4. Verify zero selector timeouts and zero runtime errors.

- [ ] **Step 2: Run verification script via OS Watchdog**
Run: `bash frontend/scripts/run-ui-verify.sh frontend/scripts/verify_ai_hybrid_contract_flow.mjs`
Expected: Exit code 0, visual screenshots saved.

- [ ] **Step 3: Commit and update walkthrough**
Run: `git add frontend/scripts/verify_ai_hybrid_contract_flow.mjs && git commit -m "test(e2e): verify end-to-end AI hybrid action contract and DOM synchronization"`
