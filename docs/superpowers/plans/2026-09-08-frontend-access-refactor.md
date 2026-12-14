# Frontend Access Refactor — Implementation Plan

> **Execution note:** Khi thực thi plan này, dùng TDD cho từng task: viết test fail trước, chạy test để xác nhận fail, implement nhỏ nhất, chạy lại test và review diff trước khi sang task kế tiếp.

## Mục tiêu

Refactor `/postgres/access` thành page production-safe theo design spec `docs/superpowers/specs/2026-09-08-frontend-access-refactor-design.md`: data contract rõ, feature ownership rõ, tab-scoped fetching, state/error đầy đủ, không hardcode policy trong FE, mutation an toàn, responsive/a11y và browser evidence.

## Nguyên tắc thực thi

- Giữ nguyên các file dirty không thuộc Access; không dùng reset/checkout.
- Mỗi milestone quan trọng commit local riêng, không push.
- Không đổi behavior permission mặc định nếu backend contract chưa xác nhận.
- Mọi thay đổi trong `frontend/` phải chạy typecheck/build và browser automation với screenshot theo `AGENTS.md`.
- Nếu backend chưa hỗ trợ overview hoặc one-time credential contract, tạo adapter/feature flag an toàn và ghi rõ blocker; không giả lập finding bằng allowlist trong React.

## Task 1 — Chốt API contract và test fixtures

**Files:**

- Modify: `frontend/src/lib/accessGovernanceApi.ts`
- Create: `frontend/src/features/access/model/accessTypes.ts`
- Create: `frontend/src/features/access/api/accessKeys.ts`
- Create: `frontend/src/features/access/api/accessApi.ts`
- Create: `frontend/tests/features/access/accessApi.test.ts`
- Create/modify backend contract tests only if the existing endpoint cannot satisfy the contract.

**Steps:**

1. Viết test cho `AccessOverview`, `AccessPolicyFinding`, typed mutation errors and one-time credential response.
2. Viết test query-key factory: overview, identities, privileges, entity scope and mutation invalidation targets.
3. Inspect current backend responses and map existing roles/matrix/entities/RLS types into feature model without duplicating policy decisions.
4. Add `fetchAccessOverview`, typed API functions and a normalized `AccessApiError` boundary. Preserve current endpoints during migration.
5. For unsupported backend fields, mark the contract as unavailable and make UI render `Unable to verify`; do not default to healthy/empty.
6. Run only the new tests and `npm run typecheck`.

**Checkpoint:** API types compile, query keys are stable, and malformed/error responses have a tested path.

## Task 2 — Create feature query hooks and tab URL model

**Files:**

- Create: `frontend/src/features/access/hooks/useAccessOverview.ts`
- Create: `frontend/src/features/access/hooks/useAccessIdentities.ts`
- Create: `frontend/src/features/access/hooks/useAccessPrivileges.ts`
- Create: `frontend/src/features/access/hooks/useAccessEntityScope.ts`
- Create: `frontend/src/features/access/model/accessFormatters.ts`
- Create: `frontend/tests/features/access/accessHooks.test.ts`
- Modify: `frontend/src/app/postgres/access/page.tsx`

**Steps:**

1. Write hook tests for loading, error, retry, enabled-by-active-tab and stale data during revalidation.
2. Define one canonical tab type and parser/serializer for `users`, `matrix`, `rls`; preserve existing URLs while allowing the new product labels.
3. Implement query hooks with `accessKeys` and `AbortSignal`; overview loads on page entry, panel queries load only when active.
4. Replace page-level `Promise.all`/raw query keys with route orchestration only: parse URL, render shell, select panel, call refresh.
5. Ensure invalid URL tab falls back to users and normalizes URL without introducing local state drift.
6. Run focused tests and typecheck.

**Checkpoint:** Opening the page no longer fetches hidden panel data; back/forward/direct-link keeps tab state.

## Task 3 — Implement shared Access posture and state primitives

**Files:**

- Create: `frontend/src/features/access/components/AccessPosture.tsx`
- Create: `frontend/src/features/access/components/AccessState.tsx`
- Create: `frontend/tests/features/access/accessPosture.test.tsx`
- Create: `frontend/tests/features/access/accessState.test.tsx`
- Modify: shared feedback/loading primitives only if existing primitives cannot meet semantics.

**Steps:**

1. Write tests for healthy, warning, critical, unavailable, loading and empty states.
2. Implement posture strip with server `generated_at`, counts, finding priority and `Unable to verify` state.
3. Implement panel state wrapper with skeleton, error + Retry, empty guidance and success slots.
4. Use shared date/number formatting utilities; do not call `toLocaleDateString` directly in the panel components.
5. Verify keyboard and screen-reader names for refresh/retry/status content.
6. Run focused tests and typecheck.

**Checkpoint:** No panel can show a spinner forever or label missing/error data as Healthy.

## Task 4 — Refactor Identities surface and create-user flow

**Files:**

- Create: `frontend/src/features/access/components/IdentitiesPanel.tsx`
- Move/refactor: `frontend/src/components/postgres/access/UsersTab.tsx`
- Move/refactor: `frontend/src/components/postgres/access/CreateUserDialog.tsx`
- Create: `frontend/src/features/access/components/OneTimeCredential.tsx`
- Create: `frontend/tests/features/access/identities.test.tsx`
- Create: `frontend/tests/features/access/createUserDialog.test.tsx`

**Steps:**

1. Write tests for role grouping, action accessible names, mutation pending/error/retry and protected/system role visibility.
2. Write failing test proving client-side `Math.random()` credential generation is not used; define the server one-time credential behavior.
3. Implement posture-oriented identity grouping and row-level pending states.
4. Refactor column definitions so handlers/props cannot be stale closures from `useMemo([])`.
5. Replace local password generation with server-generated one-time credential or server reset flow. Do not put secret into query cache, URL, logs or analytics.
6. Add copy action, explicit one-time warning and safe close behavior; preserve the secret only in local dialog state until close.
7. Add field labels, validation/error association and dialog focus/close semantics.
8. Run focused tests and typecheck.

**Checkpoint:** Create user and role actions are explicit, accessible, non-duplicable and do not generate secrets with `Math.random()`.

## Task 5 — Refactor privileges matrix for truthful policy and mobile

**Files:**

- Create: `frontend/src/features/access/components/PrivilegesPanel.tsx`
- Move/refactor: `frontend/src/components/postgres/access/MatrixTab.tsx`
- Create: `frontend/tests/features/access/privileges.test.tsx`

**Steps:**

1. Write tests for matrix loading/error/empty, backend finding rendering, permission legend and no client policy allowlist.
2. Remove `hasSecurityViolation` role/schema allowlist logic from the component.
3. Render permissions from typed backend response and findings from overview; keep system/protected metadata supplied by API.
4. Implement desktop sticky identity column/header, readable permission legend and bounded table layout.
5. Implement mobile role card/layer selector or accordion, with an explicit overflow affordance only when needed.
6. Add accessible table headers/labels and verify tab order.
7. Run focused tests, typecheck and a local viewport smoke check.

**Checkpoint:** Matrix never invents security findings and remains usable at mobile width.

## Task 6 — Refactor RLS/entity scope and destructive flows

**Files:**

- Create: `frontend/src/features/access/components/EntityScopePanel.tsx`
- Move/refactor: `frontend/src/components/postgres/access/RlsTab.tsx`
- Move/refactor: `frontend/src/components/postgres/access/GrantEntityDialog.tsx`
- Create: `frontend/src/features/access/components/RevokeAccessDialog.tsx`
- Create: `frontend/tests/features/access/entityScope.test.tsx`
- Create: `frontend/tests/features/access/grantEntityDialog.test.tsx`
- Create: `frontend/tests/features/access/revokeAccessDialog.test.tsx`

**Steps:**

1. Write tests for effective access preview, allowed role options, required justification, tuple confirmation and mutation invalidation.
2. Render principal/entity/access role/granted metadata/effective status consistently.
3. Restrict grant choices to backend-provided allowed roles; do not expose system roles merely because they exist in the roles array.
4. Add preview text showing the effective entity scope before submit.
5. Make revoke confirmation identify `principal + entity + access role`; use a stable resource identifier and preserve exact server error.
6. Add pending state per mapping and invalidate entity scope + overview after success.
7. Normalize timestamps and notes, including null/empty states.
8. Run focused tests and typecheck.

**Checkpoint:** Grant/revoke flows are auditable from the dialog copy and cannot accidentally target an ambiguous username-only record.

## Task 7 — Compose page shell and remove legacy ownership

**Files:**

- Modify: `frontend/src/app/postgres/access/page.tsx`
- Modify/remove after migration: `frontend/src/components/postgres/access/UsersTab.tsx`
- Modify/remove after migration: `frontend/src/components/postgres/access/MatrixTab.tsx`
- Modify/remove after migration: `frontend/src/components/postgres/access/RlsTab.tsx`
- Modify: `frontend/tests/architecture/import-boundaries.test.ts` if feature boundary needs an explicit rule.

**Steps:**

1. Write/update architecture test that route owns composition only and feature owns access API/business logic.
2. Compose header, posture, tabs and active panel from `features/access`.
3. Keep refresh behavior scoped: overview plus active panel; no blanket invalidation of unrelated keys.
4. Remove duplicated legacy components/imports only after all tests pass.
5. Run full frontend unit suite and typecheck.

**Checkpoint:** Route is thin, feature boundaries are enforced, and no dead legacy component remains reachable.

## Task 8 — Browser verification, visual evidence and production build

**Files/scripts:**

- Modify: `frontend/scripts/verify_database_access_page.mjs` or create a dedicated access refactor verifier.
- Create evidence under `docs/e2e-evidence/access-refactor-*.png`.
- No committed screenshot binaries unless repository convention requires them.

**Steps:**

1. Run `npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm run build`.
2. Start production-like frontend from the freshly built artifact and confirm the served version contains the new feature code; rebuild Docker image if that is the runtime under test.
3. Use Playwright with realistic mouse/keyboard/text interactions to verify desktop: initial load, posture, tab URL, retry, create user, copy credential, grant and revoke.
4. Verify mobile: identities dialog viewport, privileges interaction, entity scope, no clipped action/header and usable focus order.
5. Capture desktop and mobile screenshots for success and at least one error state.
6. Inspect console/network for errors, stale port/artifact drift and secret leakage.
7. Run the complete `frontend/npm run check` plus browser verifier again after any UI fix.

**Checkpoint:** Evidence exists for the exact build under test and all release gates pass with zero new lint/type/test errors.

## Commit sequence

1. `test/access: define access contract and query keys`
2. `refactor(access): scope queries to active tab`
3. `feat(access): add posture and truthful panel states`
4. `refactor(access): harden identities and credentials`
5. `refactor(access): make privileges matrix responsive and policy-driven`
6. `refactor(access): harden entity scope grant and revoke flows`
7. `refactor(access): compose feature-owned page shell`
8. `test(access): verify production browser flows and evidence`

Do not amend commits and do not push. If a task exposes a backend contract blocker, stop at that checkpoint, document the exact endpoint/response mismatch, and resolve the contract before continuing with UI assumptions.
