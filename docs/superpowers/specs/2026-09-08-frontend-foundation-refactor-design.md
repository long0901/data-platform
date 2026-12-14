# Frontend Foundation Refactor Design

## Goal

Establish a maintainable, enforceable frontend foundation for Archetype Data Platform before refactoring individual pages. The refactor must preserve current user-visible behavior while making feature boundaries, API contracts, shared UI primitives, query state, and release gates explicit.

## Context

The frontend is a Next.js 16 App Router application with React 19, TypeScript strict mode, Tailwind CSS, and TanStack Query. The current implementation already has useful shared tokens and components, but several responsibilities are mixed:

- Large route files own data fetching, URL state, mutation workflows, modal state, and rendering.
- `components/ui` contains both generic primitives and domain-specific forms/modals.
- `lib/api.ts` and `lib/pgApi.ts` mix transport, endpoint definitions, and response types.
- Query keys and invalidation rules are authored ad hoc in pages and components.
- The design-system rules are stricter than the current lint/build/test enforcement.

## Design decisions

### 1. Feature-first ownership

The codebase will use a pragmatic feature-first structure:

```text
src/
  app/                         # route composition and Next boundaries
  features/
    ingestion/
    transformations/
    pipelines/
    database/
    vectors/
    workspace/
  shared/
    api/                        # transport and normalized errors
    config/                     # query client, runtime config, routes
    lib/                        # pure utilities and keyboard/persistence hooks
    ui/                         # domain-agnostic primitives only
  styles/
```

Existing imports may be migrated incrementally. A feature may import from `shared`; `shared` must not import from a feature. Route files may compose feature entry components but must not contain endpoint-specific transport code.

### 2. One transport client, feature-owned endpoints

`shared/api/client.ts` owns request execution, JSON/form-data handling, abort signals, HTTP error normalization, and response content-type handling. Each feature owns its endpoint functions and DTOs under `features/<feature>/api.ts`.

The transport layer must not contain UI wording or feature-specific error decisions. It exposes a stable `ApiError` with `status`, `code`, `message`, and optional `details`.

### 3. Typed server state

TanStack Query remains the server-state solution. Every feature owns query-key factories and query hooks. Pages consume hooks and derived view models; they do not assemble arbitrary query-key arrays or manually invalidate unrelated namespaces.

The first phase will preserve existing response interfaces. Runtime schema validation and generated OpenAPI types are a follow-up migration, because changing every API response contract at once would increase risk.

### 4. Shared UI has no domain dependency

`shared/ui` contains only reusable primitives such as `Button`, `Input`, `Dialog`, `Drawer`, `Tabs`, `DataTable`, `AsyncState`, `EmptyState`, `StatusBadge`, and `Toast`.

Shared primitives receive domain behavior through props/render functions. For example, a generic data table may receive a cell renderer; it must not import `VectorCell` or know PostgreSQL/vector terminology.

Domain-specific dialogs and panels move into their owning feature folders.

### 5. Explicit state categories

Each new or migrated component must classify state as one of:

- server state: TanStack Query;
- URL state: typed search-parameter helpers;
- form draft: feature form state and validation;
- ephemeral UI state: local component state;
- persisted preference: one shared persistence hook;
- cross-cutting shortcut/toast/dialog state: shared provider or hook.

Derived values must not be duplicated in state or synchronized through unnecessary effects.

### 6. Design-system contract

The existing primitive-to-semantic token model remains the visual source of truth. Component code uses semantic tokens only. Invalid Tailwind classes and arbitrary values must be removed or represented by named tokens. Shared motion must respect `prefers-reduced-motion`.

The frontend will use one primary UI font, one optional utility/monospace face for identifiers and code, the existing spacing/radius/z-index scales, and semantic status colors. Visual distinctiveness will come from the product's lineage/layer vocabulary rather than adding decorative gradients or unrelated visual styles.

### 7. Release gates

The frontend must expose a single local/CI command that runs typecheck, lint, and automated tests. Docker production builds must run this command before `next build`.

The first phase adds the test harness and core utility tests. Page-specific E2E and accessibility suites are migrated with each feature, not postponed indefinitely.

## Target interfaces

### API client

```ts
export interface ApiErrorData {
  code?: string;
  message?: string;
  details?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;
}

export const apiClient: {
  get<T>(path: string, options?: RequestOptions): Promise<T>;
  post<TBody, TResponse>(path: string, body: TBody, options?: RequestOptions): Promise<TResponse>;
  patch<TBody, TResponse>(path: string, body: TBody, options?: RequestOptions): Promise<TResponse>;
  delete<T>(path: string, options?: RequestOptions): Promise<T>;
  upload<T>(path: string, formData: FormData, options?: RequestOptions): Promise<T>;
};
```

### Query keys

```ts
export const ingestionKeys = {
  all: ["ingestion"] as const,
  status: () => [...ingestionKeys.all, "status"] as const,
  source: (name: string) => [...ingestionKeys.all, "source", name] as const,
};
```

Equivalent factories are required for transformations, pipelines, database, vectors, and workspace.

### Async state

```ts
type AsyncStateProps =
  | { status: "loading"; children?: ReactNode }
  | { status: "error"; error: unknown; onRetry?: () => void }
  | { status: "empty"; title: string; description?: string; action?: ReactNode }
  | { status: "success"; children: ReactNode };
```

The component must distinguish an empty result from a failed request.

## Migration boundaries

Phase 0 covers foundation only:

- shared transport and normalized errors;
- query key factories and query client configuration;
- shared async/dialog/drawer primitives;
- domain component relocation with compatibility re-exports where useful;
- keyboard/persistence utilities;
- quality scripts and core tests;
- architecture documentation and import conventions.

Phase 0 does not redesign individual page layouts, change backend contracts, add authentication, or rewrite all existing page state. Those follow as separate feature migrations.

## Verification requirements

Every foundation slice follows red-green-refactor:

1. Add a focused failing unit test.
2. Run the test and verify the expected failure.
3. Implement the smallest change.
4. Run the focused test and the full frontend check.
5. Run the production build when shared runtime/build files change.
6. Commit the slice locally with a focused message.

Before Phase 0 is declared complete:

- TypeScript exits with code 0.
- ESLint exits with code 0.
- Core unit tests pass.
- Production build exits with code 0.
- No changed feature imports from a domain-specific module through `shared/ui`.
- Existing page smoke scripts remain runnable.

## Non-goals

- No page-specific visual redesign in this phase.
- No broad backend/API behavior change.
- No migration of every `any` in the repository before the new boundaries exist.
- No adoption of a large state-management library beyond TanStack Query and focused hooks.
- No automatic deletion of existing user changes or unrelated cleanup.
