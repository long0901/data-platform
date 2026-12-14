# Workspace Control Plane Design

**Date:** 2026-09-08  
**Audience:** Architype engineering team  
**Status:** Approved for implementation

## Goal

Make Workspace production-safe without expanding its control-plane architecture: a reviewer must see every runtime-relevant change before Apply, supported Python sources must resolve from the active bundle, and rollback must obey the same runtime safety policy as Apply.

## Scope

- Keep the existing declarative `Plan -> Review -> Apply -> immutable version` model.
- Add a bundle-file diff alongside the existing resource diff for runtime-relevant non-resource files.
- Make Python-source code files resolve from `current/bundle` and validate their presence at Plan time.
- Apply the active-DAG-run guard to rollback and make required database migrations fail the Apply instead of being silently ignored.
- Split the Workspace page into feature-owned hooks/components, preserve existing UX, add unsaved-editor protection, lazy history loading, and URL-backed tab/file state.
- Add focused backend and frontend tests; fix test harness drift that prevents a reliable production gate.

## Explicit exclusions

- No new IAM, approval workflow, event store, state manager, or background job system.
- No general file browser or arbitrary executable-file policy beyond the existing declarative bundle contract.
- No redesign of Workspace visual language or its two existing tabs.

## Backend design

`plan_diff` remains the canonical semantic diff for `ResourceDoc`s. A second deterministic `file_changes` collection compares selected bundle entries by path and SHA-256. Initially it covers `tests/*.sql` and Python `code_file` entries referenced by a `dlt_source`; SQL and seed sidecars remain represented by their hydrated resource specifications.

The plan response gains `file_changes` and a file summary. UI confirmation uses the combined change count. Apply continues to use the exact plan archive, now with a review response that represents all executable inputs.

For `source_type: python`, the validator verifies that `code_file` is a safe, present UTF-8 `.py` bundle entry. Generated runtime code loads it from `Path(workspace_dir) / "current" / "bundle" / code_file`, which follows the atomic active-version symlink.

Rollback invokes the existing active-run guard and returns the same `blocked` state as Apply. Database work required by a declared vector profile is executed before activation; a failure returns `invalid_bundle` and leaves the prior current version active. Best-effort metadata embedding sync remains non-blocking.

## Frontend design

The `/workspace` route becomes a thin shell. Feature-local code owns query keys/API types, workspace queries, file-tree filtering, editor state, Plan/Apply controls, and History/Rollback.

`tab` and `file` are represented in search params. A dirty editor prompts before switching files, returning to overview, or selecting another tab. History is enabled only on its tab. No additional client state library is introduced.

## Verification

- Backend tests prove an unreviewed singular dbt test is reported in `file_changes`; Python code-file presence and active-bundle resolution; rollback blocking; required migration failure preserving active version.
- Frontend tests cover URL state, dirty navigation, lazy history query, and file-change Plan rendering where the existing test setup supports it.
- Run targeted Python tests, frontend lint/type/build tests, then browser interaction and screenshot against `/workspace` because UI code changes.

## Release criteria

1. Every runtime-relevant Workspace input appears in Plan review.
2. A supported Python source can be planned and resolved from the active version.
3. Rollback cannot swap code during an active DAG run by default.
4. Required declared migration failure does not leave an incompatible active bundle.
5. Workspace automated checks are green and browser QA covers tree, editor, Plan, Apply confirmation, History, and rollback-blocked feedback.
