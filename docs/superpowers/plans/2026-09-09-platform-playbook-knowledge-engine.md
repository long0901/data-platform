# Platform Playbook Knowledge Engine & Access Page Full Blueprint Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a modular, database-backed **Platform Playbook Knowledge Engine** in PostgreSQL 18, and create the comprehensive golden blueprint for the **Database Access (`/postgres/access`)** page with 5 full production-grade operational scenarios so the AI Assistant understands every tab, button, step-by-step recipe, and technical security guardrail with zero semantic drift and zero token overflow.

**Architecture:**
A dedicated table `dwh.platform_page_playbooks` in PostgreSQL 18 stores curated, structured operational runbooks partitioned by `domain` (`access`, `ingestion`, `dbt`, `pipelines`, etc.). A lightweight `PlaybookResolver` in `backend/platform/app/ai/playbooks.py` matches user questions using domain-scoped keyword triggers (< 1ms, zero embedding model needed). The matched playbook scenario is injected via `ContextBroker` into the Groq prompt (~400-600 tokens), enabling the Assistant to guide users through exact UI click sequences and platform security guardrails.

**Tech Stack:** PostgreSQL 18, Python 3.11/3.12, FastAPI, Pydantic, Next.js 16, Playwright.

**Spec:** Platform Playbook Blueprint Specification with 5 comprehensive scenarios for the Database Access page.

## Global Constraints
- All Assistant UI labels, starter suggestions, and AI responses MUST be 100% professional technical English.
- Strictly adhere to Metadata-Only & Zero Raw Data Access rules.
- Total injected prompt per request MUST stay safely below 5,000 tokens (Groq 8,000 TPM limit).
- Commit locally after each major milestone (NO git push).
- UI changes MUST be verified with Browser Automation (Playwright) and visual screenshots before concluding.

---

## Access Page Blueprint: 5 Complete Operational Scenarios

The 5 scenarios defined below serve as the reference standard (golden blueprint / khuôn mẫu) for all pages:

1. **`access_overview` (Page Layout, Navigation & Security Architecture)**:
   - UI Tab: `users`
   - Trigger Keywords: `overview`, `what can i do`, `layout`, `guide`, `tab`, `how does this page work`, `access page`, `architecture`
   - Summary: Comprehensive architecture map of the Database Access Governance module in PostgreSQL 18 DWH. Explains the 3 functional tabs (`Users & Roles`, `Permissions Matrix`, `RLS Entity Access`), live posture metrics banner, header actions, and the 4-tier security isolation model.
   - Step-by-step:
     - Step 1: Inspect the "Access Governance Posture" banner at the top of the page for live metrics on Active Roles, Custom Roles, Live Sessions, Expiring Credentials, and Security Findings.
     - Step 2: Navigate to Tab 1: "Users & Roles (`users`)" to view all database roles, connection counts, login capabilities, and user creation controls.
     - Step 3: Navigate to Tab 2: "Permissions Matrix (`matrix`)" to inspect PostgreSQL schema grants across the 4 architecture layers (`raw`, `staging`, `dwh`, `mart`).
     - Step 4: Navigate to Tab 3: "RLS Entity Access (`rls`)" to configure multi-tenant Row-Level Security policies and map user accounts to legal entities.
     - Step 5: Use Header Actions ("Create Database User" or "Audit Access Posture") to trigger administrative operations or run on-demand compliance evaluations.
   - Deep Explanation: PostgreSQL 18 DWH enforces strict role separation. The database layer isolates data so that ELT service accounts (`dlt_user`, `dbt_user`, `airflow_user`) cannot be accessed by external reporting tools, while BI users are strictly constrained to reporting marts.
   - Guardrails:
     - Never grant `SUPERUSER` or `CREATE ROLE` to reporting users.
     - Protected roles (`postgres`, `platform_user`, `airflow_user`, `dlt_user`, `dbt_user`, `bi_user`) cannot be dropped or altered via the UI.
     - Only metadata is displayed; no raw database rows are queried.

2. **`provision_bi_user` (Step-by-Step Provisioning of Reporting Users)**:
   - UI Tab: `users`
   - Trigger Keywords: `create user`, `provision`, `add user`, `new user`, `bi user`, `analyst`, `password`, `credential`, `create database user`, `grant user`
   - Summary: Complete recipe for provisioning a secure database user for BI analysts or dashboard tools (e.g. Metabase, Superset, Tableau) with inherited read-only mart privileges.
   - Step-by-step:
     - Step 1: Click the "Create Database User" button in the top-right header or inside the "Users & Roles" tab toolbar.
     - Step 2: In the "Database Role / Username" field, enter a valid identifier (e.g. `bi_analyst_corp`). Rules: 3-63 characters, alphanumeric and underscores, must start with a letter.
     - Step 3: In the "Inherited Base Role" dropdown, select `bi_user (Read-only mart access)`. This automatically grants `USAGE` on schema `mart` and `SELECT` on all current and future views/tables in `mart`.
     - Step 4: (Optional) Toggle "Set Expiry Date" and pick an expiration date for contract analysts or temporary access.
     - Step 5: Click "Create Database User". The backend executes `CREATE ROLE ... WITH LOGIN PASSWORD ... IN ROLE bi_user`.
     - Step 6: View and copy the cryptographic one-time password modal. Note: this password is shown only once and cannot be retrieved again.
   - Deep Explanation: Archetype's principle of least privilege ensures BI users only see validated data products in the `mart` schema. Granting `bi_user` membership prevents direct access to staging or raw ELT tables where unmasked PII or schema volatility exists.
   - Guardrails:
     - Usernames cannot conflict with reserved Postgres keywords or system accounts.
     - Passwords must never be transmitted in chat prompts or logs.
     - The only allowed base role from the UI is `bi_user`.

3. **`audit_privileges_matrix` (Schema Isolation & Privilege Verification)**:
   - UI Tab: `matrix`
   - Trigger Keywords: `matrix`, `permission`, `schema`, `audit`, `privilege`, `raw`, `staging`, `dwh`, `mart`, `leak`, `inspect`, `rights`
   - Summary: How to audit and verify that role privileges conform to the 4-tier layer isolation model, ensuring zero cross-layer privilege creep.
   - Step-by-step:
     - Step 1: Click on the "Permissions Matrix" tab in the access navigation bar.
     - Step 2: Review the schema-by-role cross-tabulation table. The columns correspond to the 4 architectural layers: `raw`, `staging`, `dwh`, and `mart`.
     - Step 3: Verify `dlt_user`: Must have `USAGE`, `CREATE` on schema `raw` (and `raw_staging`, `raw_smoke`), but NO access to `staging`, `dwh`, or `mart`.
     - Step 4: Verify `dbt_user`: Must have `SELECT` on `raw`, and full build rights (`USAGE`, `CREATE`) on `staging`, `dwh`, and `mart`.
     - Step 5: Verify `bi_user`: Must ONLY have `USAGE` on schema `mart` and `SELECT` on `mart.*`. Zero rights on `raw`, `staging`, and `dwh`.
     - Step 6: Check the "Audit Access Posture" summary card above the matrix: any privilege leak (e.g. `bi_user` granted access to `raw`) triggers a High Severity finding badge.
   - Deep Explanation: Archetype implements a defense-in-depth model where schema-level permissions reflect data pipeline ownership: Ingestion (`dlt`) owns `raw`, Transformation (`dbt`) owns `staging`/`dwh`/`mart`, and Consumers (`bi`) only access `mart`.
   - Guardrails:
     - If unexpected grants appear, do not run arbitrary SQL. Review `docker-compose.yml` and init scripts to apply declarative posture.
     - Custom users inherit from `bi_user`; their matrix row must mirror `bi_user`.

4. **`configure_rls_entity_mapping` (Multi-Tenant Row-Level Security)**:
   - UI Tab: `rls`
   - Trigger Keywords: `rls`, `row level security`, `entity`, `branch`, `tenant`, `dim_user_entity_access`, `mapping`, `scope`, `filter`, `legal entity`, `grant entity`
   - Summary: How to restrict database users to specific business branches or legal entities using PostgreSQL Row-Level Security (RLS) policies and the `dim_user_entity_access` mapping table.
   - Step-by-step:
     - Step 1: Click on the "RLS Entity Access" tab in the tab bar.
     - Step 2: Review the active mappings table showing `Username`, `Entity Code`, `Entity Name`, `Access Role`, and `Status`.
     - Step 3: Click the "Grant Entity Access" button.
     - Step 4: In the dialog, choose the target database user from the "Database User / Identity" dropdown.
     - Step 5: Select the legal entity from the "Legal Entity" dropdown (e.g. `ENT-VN-01: Ho Chi Minh City Branch`).
     - Step 6: Select the Access Role (`viewer`: read-only reporting, `analyst`: query drilldowns, `manager`: entity administration).
     - Step 7: (Optional) Enter audit notes in "Reason / Ticket ID".
     - Step 8: Click "Grant Entity Access". The system inserts or updates the record in `dwh.dim_user_entity_access`.
   - Deep Explanation: Archetype uses session-variable-driven or table-joined RLS policies in PostgreSQL. Tables in `mart` containing `_legal_entity` automatically filter rows based on `current_user` joining against `dwh.dim_user_entity_access`. Users without an entity grant see 0 rows.
   - Guardrails:
     - Superusers bypass RLS. Ensure analysts connect using their dedicated role, not `postgres`.
     - System pipeline roles (`dbt_user`, `airflow_user`) must not have entity restrictions so aggregation pipelines can compute cross-entity totals.

5. **`manage_active_sessions_and_leaks` (Live Connections & Session Kill)**:
   - UI Tab: `users`
   - Trigger Keywords: `session`, `active connection`, `kill`, `terminate`, `leak`, `pid`, `idle in transaction`, `block`, `hang`, `stuck`
   - Summary: How to monitor live database client connections, identify long-running or idle-in-transaction queries, and safely terminate orphan sessions.
   - Step-by-step:
     - Step 1: Navigate to the "Users & Roles" tab.
     - Step 2: Locate the "Active Database Connections" section or click the connection count badge on any user row.
     - Step 3: Inspect the session table: columns show `PID`, `Username`, `Client IP`, `Application Name`, `Duration`, and `Current State` (`active`, `idle`, `idle in transaction`).
     - Step 4: Look for warning flags: queries running longer than 300 seconds or sessions stuck in `idle in transaction`.
     - Step 5: To terminate a problematic session, click the "Terminate Session" (red plug / stop icon) next to the target `PID`.
     - Step 6: Confirm the prompt: the backend executes `SELECT pg_terminate_backend(:pid)` with permission validation.
   - Deep Explanation: Orphaned connections or uncommitted transactions lock table rows and exhaust connection limits in PostgreSQL. Archetype provides non-destructive PID termination without requiring direct SSH or psql console access.
   - Guardrails:
     - Never terminate connections belonging to `platform_api` or `airflow_scheduler` while a pipeline run is in progress.
     - Always check `Application Name` before terminating to verify it is an ad-hoc BI client.

---

### Task 1: Database Schema & Playbook Model (`dwh.platform_page_playbooks`)

**Files:**
- Create: `backend/platform/app/ai/playbooks.py`
- Create: `backend/platform/app/ai/playbooks_seed.py`
- Test: `backend/platform/tests/test_ai_playbooks.py`

**Interfaces:**
- Consumes: PostgreSQL connection from `app.access_governance`
- Produces: `PlaybookScenario` Pydantic model, `init_playbooks_schema()`, `seed_access_playbooks()`, `PlaybookResolver.match_scenario()`

- [ ] **Step 1: Write unit tests in `backend/platform/tests/test_ai_playbooks.py`**

```python
import pytest
from app.ai.playbooks import PlaybookResolver, PlaybookScenario

def test_playbook_resolver_matches_provision_user_scenario():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="How do I create a new BI user step by step?",
    )
    assert scenario is not None
    assert scenario.scenario_id == "provision_bi_user"
    assert "read_only_mart" in scenario.deep_explanation or "bi_user" in scenario.deep_explanation
    assert len(scenario.step_by_step) >= 4
    assert any("Create Database User" in s["action"] for s in scenario.step_by_step)


def test_playbook_resolver_matches_rls_scenario():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="How do I configure row level security for a branch entity?",
    )
    assert scenario is not None
    assert scenario.scenario_id == "configure_rls_entity_mapping"
    assert scenario.ui_tab == "rls"
    assert "dim_user_entity_access" in scenario.deep_explanation


def test_playbook_resolver_fallback_to_overview():
    scenario = PlaybookResolver.match_scenario(
        domain="access",
        question="What can I do on this page?",
    )
    assert scenario is not None
    assert scenario.scenario_id == "access_overview"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_playbooks.py -v`
Expected: FAIL (ModuleNotFoundError: No module named 'app.ai.playbooks')

- [ ] **Step 3: Implement `PlaybookScenario`, DB Table, and `PlaybookResolver` in `playbooks.py`**

Define `PlaybookStep`, `PlaybookScenario`, table creation SQL, and `PlaybookResolver` with score-based keyword matching and fallback.

- [ ] **Step 4: Seed the 5 comprehensive Access scenarios in `playbooks_seed.py`**

Define `ACCESS_PLAYBOOK_SCENARIOS` with full step-by-step, UI actions, technical rationale, and guardrails.

- [ ] **Step 5: Run unit tests to verify they pass**

Run: `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_playbooks.py -v`
Expected: PASS (All 3 tests pass)

- [ ] **Step 6: Local Commit**

```bash
git add backend/platform/app/ai/playbooks.py backend/platform/app/ai/playbooks_seed.py backend/platform/tests/test_ai_playbooks.py
git commit -m "feat(ai): create platform playbook schema and seed 5 access page blueprints"
```

---

### Task 2: Connect ContextBroker & AI Gateway Prompt with Playbook Scenarios

**Files:**
- Modify: `backend/platform/app/ai/context_broker.py:77-83`
- Modify: `backend/platform/app/ai/gateway_router.py:300-350`
- Test: `backend/platform/tests/test_ai_gateway_api.py`

**Interfaces:**
- Consumes: `PlaybookResolver.match_scenario(domain, question)`
- Produces: Enriched AI prompt containing live metadata + matched step-by-step playbook scenario + evidence citation.

- [ ] **Step 1: Update `ContextBroker.resolve_context` in `context_broker.py`**

Add `question: str = ""` parameter.
When `safe_domain == "access"`:
- Call `PlaybookResolver.match_scenario("access", question)`.
- Query `AccessGovernanceService().get_overview()` for real counts & findings.
- Add `playbook` and live `posture` to `metadata`.

- [ ] **Step 2: Update `query_platform_assistant` in `gateway_router.py`**

1. Pass `req.question` to `ContextBroker.resolve_context(req.domain, req.entity_id, clean_question)`.
2. Format the playbook scenario in `system_prompt`.
3. Add an evidence item for the matched playbook.

- [ ] **Step 3: Run pytest suite**

Run: `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/test_ai_gateway_api.py -v`
Expected: PASS

- [ ] **Step 4: Local Commit**

```bash
git add backend/platform/app/ai/context_broker.py backend/platform/app/ai/gateway_router.py
git commit -m "feat(ai): integrate playbook operational recipes into context broker and AI prompt"
```

---

### Task 3: Frontend Route Auto-Detection Fix & Access Starter Prompts

**Files:**
- Modify: `frontend/src/components/ai/GlobalAssistantDrawer.tsx:65-80,25-58`
- Test: `frontend/src/components/ai/__tests__/` or `npm run typecheck`

**Interfaces:**
- Consumes: `pathname`
- Produces: Correct `currentDomain = "access"` for `/postgres/access`, tailored starter prompts for Access page.

- [ ] **Step 1: Fix `currentDomain` routing in `GlobalAssistantDrawer.tsx`**

```typescript
  const currentDomain = useMemo(() => {
    if (initialDomain) return initialDomain;
    if (!pathname) return "workspace";
    if (pathname.startsWith("/postgres/access")) return "access";
    if (pathname.startsWith("/postgres")) return "workspace";
    if (pathname.startsWith("/dlt")) return "ingestion";
    if (pathname.startsWith("/dbt")) return "dbt";
    if (pathname.startsWith("/pipelines")) return "pipelines";
    if (pathname.startsWith("/workspace")) return "workspace";
    if (pathname.startsWith("/vectors")) return "vectors";
    return "workspace";
  }, [pathname, initialDomain]);
```

- [ ] **Step 2: Update `DOMAIN_PROMPTS.access` in `GlobalAssistantDrawer.tsx`**

Align starter prompts with the 5 Access Playbook scenarios:
```typescript
  access: [
    "Step-by-step guide: How to provision a new BI reporting user",
    "Audit schema privileges: Verify bi_user is restricted to mart schema",
    "How to configure Row-Level Security (RLS) for branch entities",
    "How to monitor active database connections and terminate leaks",
  ],
```

- [ ] **Step 3: Run Frontend Check**

Run: `cd frontend && npm run check`
Expected: PASS

- [ ] **Step 4: Local Commit**

```bash
git add frontend/src/components/ai/GlobalAssistantDrawer.tsx
git commit -m "fix(frontend): correctly resolve /postgres/access domain and update starter prompts"
```

---

### Task 4: Rebuild Platform Containers & Playwright Visual Verification

**Files:**
- Create/Run: `scratch/verify_access_playbook_ai.mjs`
- Update: `walkthrough.md`

- [ ] **Step 1: Rebuild and restart containers**

```bash
docker compose build platform-web
docker compose up -d platform-api platform-web
```

- [ ] **Step 2: Execute Playwright Verification Script**

Script `scratch/verify_access_playbook_ai.mjs`:
1. Navigates directly to `http://localhost:3010/postgres/access`.
2. Opens Assistant Drawer $\to$ confirms badge says `ACCESS` and context is `access`.
3. Verifies starter prompts match Access Playbook.
4. Clicks prompt: *"Step-by-step guide: How to provision a new BI reporting user"*.
5. Verifies live Groq response gives exact step-by-step UI actions (click `Users`, click `Provision User`, select `read_only_mart`).
6. Asks follow-up: *"What if this BI user only needs access to entity ENT-001? Guide me on the RLS tab."*
7. Verifies AI guides user to the `Row-Level Security` tab and explains entity mapping.
8. Captures screenshots and updates `walkthrough.md`.

- [ ] **Step 3: Update `walkthrough.md` & Local Commit**

Record visual evidence and commit.
