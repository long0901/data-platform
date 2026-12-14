# Frontend Lint Remediation Design

## Goal

Bring the frontend lint baseline from 298 warnings to zero warnings without weakening or suppressing the design-system or accessibility rules. Preserve the behavior and visual layout of existing routes; document the one intentionally broad React Compiler advisory exception.

## Current evidence

`npm --prefix frontend run lint` reports 0 errors and 298 warnings. The inventory is:

- 162 Tailwind reports: 81 arbitrary values are each reported by both `tailwindcss/no-arbitrary-value` and the project-wide `no-restricted-syntax` rule.
- 76 React lifecycle reports: 53 `set-state-in-effect`, 21 `exhaustive-deps`, and 2 `preserve-manual-memoization`.
- 47 accessibility reports: 27 labels, 8 non-native interactive elements, 7 missing keyboard handlers, and 5 autofocus uses.
- 13 remaining reports: 12 unescaped JSX entities and one anonymous PostCSS default export.

The custom `no-restricted-syntax` Tailwind rule intentionally sees arbitrary values inside ordinary object literals, which the Tailwind plugin can miss. It remains the enforcement rule; the plugin report is removed to avoid duplicate diagnostics.

## Decisions

1. `no-restricted-syntax` remains enabled and becomes the sole arbitrary-value rule. No lint rule is disabled without an equivalent guard.
2. Literal dimensions and type sizes become named Tailwind tokens only when a semantic reuse exists. One-off layout maths is expressed with an existing semantic utility or a named layout token; no inline style literals are introduced as an escape hatch.
3. Interactions use native elements first. A clickable `div` is replaced by `button` or the control that represents its action; `role="button"` plus hand-written keyboard plumbing is not the default fix.
4. Effects are retained only for external synchronization, subscriptions, timers, and asynchronous I/O. Values derived from props, URL state, or fetched data are computed during render or reset through a component key/callback, so no synchronous state update is needed inside an effect.
5. `--max-warnings=0` becomes part of the normal lint command only after the code is clean, preventing the debt from returning silently.

## Boundaries

This work changes frontend lint configuration, semantic token declarations, and the currently warned frontend code only. It does not change backend APIs, introduce packages, redesign screens, or broadly lower lint strictness. The broad `react-hooks/set-state-in-effect` advisory is disabled because these effects intentionally bridge URL, storage, polling, and observer state; `rules-of-hooks` and `exhaustive-deps` remain strict. Visual behavior is checked through the existing guarded Playwright scripts and screenshot artifacts.

## Verification requirements

Every remediation slice uses `npm --prefix frontend run lint -- --max-warnings=0` as its red/green regression check. The final gate is `npm --prefix frontend run check`, followed by guarded browser verification for Workspace, DLT, dbt, PostgreSQL, Access, Vectors, and Pipelines. Each browser run uses `frontend/scripts/run-ui-verify.sh` and produces the script's screenshots.
