# Access Production Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Execute this plan inline, task-by-task, with a test checkpoint after each task.

**Goal:** Harden `/postgres/access` enough for production while keeping the existing three-tab UX and avoiding an over-engineered IAM system.

**Architecture:** Keep the current Next.js → FastAPI → PostgreSQL flow. Add a small backend policy boundary: only safe database roles can be granted, mutations emit a minimal append-only audit event, and the Access overview reports only checks actually performed. Preserve the existing RLS session-context contract for compatibility, but make its trusted-connection requirement explicit and tested.

**Tech Stack:** FastAPI, Pydantic, psycopg2, PostgreSQL migrations, Next.js 16, React Query, Vitest, pytest.

**Spec:** `docs/superpowers/specs/2026-09-08-frontend-access-refactor-design.md`

## Global Constraints

- Keep exactly three Access tabs: Users & Roles, Permissions Matrix, RLS Entity Access.
- Do not add OIDC, approval workflow, external IAM, event bus, or a new design system.
- Backend remains the source of truth for role allowlists, findings, and mutation results.
- Do not log or persist generated passwords.
- Every frontend change requires typecheck, build, and browser smoke with desktop/mobile screenshots.

### Task 1: Define backend invariants with failing tests

**Files:**
- Modify: `backend/platform/tests/test_access_governance.py`
- Modify: `backend/platform/tests/test_api_access_governance.py`
- Test: `backend/platform/tests/test_access_governance.py`

- [ ] Add tests that `base_role` accepts `bi_user` and rejects `platform_user`, `dbt_user`, and unknown roles before any SQL is executed.
- [ ] Add a test that RLS notes are returned from the persisted mapping after a grant/list round-trip.
- [ ] Add a test that access overview exposes an explicit evaluated-check list and does not imply all policy domains were checked.
- [ ] Run the focused tests and confirm they fail for the missing invariants.

### Task 2: Implement minimal backend hardening

**Files:**
- Modify: `backend/platform/app/access_governance.py`
- Modify: `backend/platform/app/api.py`
- Create: `backend/postgres/init/005_access_audit.sql`
- Modify: `backend/postgres/init/003_rls_init.sql`
- Modify: `backend/platform/app/compiler/dbt_compiler.py`

- [ ] Add `ALLOWED_BASE_ROLES = {"bi_user"}` and validate it before `CREATE ROLE`.
- [ ] Persist RLS `notes` in `dim_user_entity_access`; return it from list and grant operations.
- [ ] Add a small `dwh.access_audit_events` table containing event id, action, actor, target, metadata, result, and created timestamp; never store passwords.
- [ ] Record audit events for provision/update/delete role and grant/revoke RLS operations using the existing platform service connection.
- [ ] Add `evaluated_checks` to the overview response and report credential checks explicitly; keep posture truthful.
- [ ] Change RLS function execution grants from `PUBLIC` to the intended serving role(s), while preserving ETL operation.
- [ ] Add `FORCE ROW LEVEL SECURITY` to generated RLS model hooks only where the generated table owner must also be subject to RLS; preserve existing ETL bypass roles.
- [ ] Map service errors to safe client messages for Access routes; do not return raw database exception strings.
- [ ] Run backend focused tests and the existing RLS/compiler tests.

### Task 3: Align the Access frontend contract

**Files:**
- Modify: `frontend/src/features/access/model/accessTypes.ts`
- Modify: `frontend/src/features/access/components/AccessPosture.tsx`
- Modify: `frontend/src/features/access/model/accessFormatters.ts`
- Modify: `frontend/src/features/access/api/accessKeys.ts`
- Modify: relevant Access tests under `frontend/tests/features/access/`

- [ ] Add the `evaluated_checks` contract and render “Checks evaluated” rather than claiming a global healthy state.
- [ ] Keep the three tabs, URL state, tab-scoped queries, and existing visual direction unchanged.
- [ ] Ensure mutation/query invalidation still refreshes overview and the active panel.
- [ ] Add focused tests for truthful posture copy and malformed/partial overview data.
- [ ] Run frontend tests, typecheck, lint, and production build.

### Task 4: Production verification and handoff

**Files:**
- No new production files unless verification exposes a regression.

- [ ] Run backend Access, RLS, compiler, and API test suites.
- [ ] Run frontend test suite, typecheck, lint, and build.
- [ ] Rebuild relevant Docker services if required by the environment.
- [ ] Run browser smoke against `/postgres/access`: all three tabs, refresh, retry/error state, responsive desktop/mobile.
- [ ] Save desktop/mobile screenshots under `docs/e2e-evidence/`.
- [ ] Commit each meaningful task separately; do not push.

