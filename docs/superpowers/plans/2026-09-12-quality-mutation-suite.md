# Quality Mutation Suite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep a named mutation contract for every one of the 32 quality phases, proving static/host checks with injected defects and making Docker/runtime prerequisites explicit for integration execution.

**Architecture:** A single unittest mutation harness uses disposable fixtures for static/host phases and validates the exact pinned command wiring for Docker/runtime phases. Runtime-heavy phases are explicitly marked and are never silently mocked as scanner findings.

**Tech Stack:** Python 3.12 `unittest`, existing `.quality` inspectors, Docker scanners, npm/pip/dbt/Airflow tooling.

**Spec:** User request to create mutation tests for all 32 quality phases.

## Global Constraints

- Mutations are temporary and must be deleted in `finally`; never alter production/runtime files permanently.
- Do not add quality dependencies to runtime Docker requirements; developer-only dependencies live under `.quality/`.
- A mutation test passes only when the real phase returns a failure for the injected defect.
- Runtime-heavy phases require explicit opt-in environment variables and fail closed when prerequisites are unavailable.

---

### Task 1: Add the 32-phase mutation matrix and fixture utilities

**Files:**
- Create: `.quality/tests/test_mutation_all_phases.py`
- Modify: `.quality/tests/test_scanner_contract.py`

- [x] **Step 1: Write the failing matrix test**

Create a table containing every value in `gate.ALL_PHASES` and assert that each phase has exactly one mutation specification with a defect description, setup callback, and assertion callback. The test must initially fail because no matrix exists.

- [x] **Step 2: Run the matrix test and verify the expected failure**

Run: `python3 -m unittest .quality.tests.test_mutation_all_phases -v`

Expected: FAIL with a missing mutation matrix, not an import error.

- [x] **Step 3: Implement minimal fixture helpers and the complete 32-entry matrix**

Use `tempfile.TemporaryDirectory`, `shutil.copytree`, and existing `gate.run_source_controls`/`gate.run_candidate_checks`. Keep each mutation isolated and expose a clear `requires_integration` flag for runtime-heavy entries.

- [x] **Step 4: Verify matrix completeness**

Run: `python3 -m unittest .quality.tests.test_mutation_all_phases.TestMutationMatrix -v`

Expected: 32/32 matrix entries, with no missing or duplicate phase names.

- [x] **Step 5: Commit**

```bash
git add .quality/tests/test_mutation_all_phases.py .quality/tests/test_scanner_contract.py
git commit -m "test(quality): add complete phase mutation matrix"
```

### Task 2: Implement source/static phase mutations

**Files:**
- Modify: `.quality/tests/test_mutation_all_phases.py`

- [x] **Step 1: Add real mutations for context through configuration-quality**

Cover `context`, `code-style`, `type-check`, `sql-quality`, `data-quality`, `api-quality`, `docker-quality`, `supply-chain`, `performance-quality`, `observability-quality`, `error-handling`, `idempotency-quality`, `security-quality`, `schema-contract-quality`, `maintainability-quality`, `architecture-quality`, and `configuration-quality` with representative defects that trigger an error, not merely a warning.

- [x] **Step 2: Run these mutations and confirm each fails**

Run: `python3 -m unittest .quality.tests.test_mutation_all_phases.TestStaticPhaseMutations -v`

Expected: every test fails before the production phase is fixed and passes after the defect is present and detected.

- [x] **Step 3: Commit**

```bash
git add .quality/tests/test_mutation_all_phases.py
git commit -m "test(quality): mutation-cover static inspectors"
```

### Task 3: Implement scanner/dependency/build mutations

**Files:**
- Modify: `.quality/tests/test_mutation_all_phases.py`
- Modify: `.quality/README.md`

- [x] **Step 1: Add mutations/contracts for compose-config, gitleaks, semgrep, shellcheck, frontend-check, dbt-parse, airflow-import, backend-unit, trivy-fs, npm-audit, and pip-audit**

Use the pinned scanner images and real package/tool commands. Dependency mutations must use known vulnerable versions and restore the temporary lock/requirements files automatically.

- [x] **Step 2: Add explicit contract tests for build, unit, image-scan, and dataflow-integration**

These tests must fail with a clear prerequisite message unless `QUALITY_MUTATION_INTEGRATION=1` is set and the required runtime/image/database prerequisites exist. They must never report success by replacing the real command with a fake executor.

- [x] **Step 3: Run scanner command-contract mutations**

Run: `python3 -m unittest .quality.tests.test_mutation_all_phases.TestScannerPhaseMutations -v`

Expected: all non-runtime scanner mutations fail the real phase; runtime mutations are either executed and fail correctly or fail closed with the prerequisite message.

- [x] **Step 4: Commit**

```bash
git add .quality/tests/test_mutation_all_phases.py .quality/README.md
git commit -m "test(quality): mutation-cover scanners and dependency audits"
```

### Task 4: Full verification and evidence

**Files:**
- Modify: `.quality/README.md`

- [x] **Step 1: Run the complete mutation suite**

Run: `python3 -m unittest .quality.tests.test_mutation_all_phases -v`

- [x] **Step 2: Run existing quality contract tests and syntax checks**

Run: `python3 -m unittest discover -s .quality/tests -p 'test_*contract.py'` and `python3 -m py_compile .quality/gate.py .quality/tests/test_mutation_all_phases.py`.

- [x] **Step 3: Record any real blocker**

If a mutation exposes a real repository defect (for example an unrotated local credential), keep the phase failing and document the remediation; do not weaken the mutation or add an allowlist entry.

- [x] **Step 4: Commit**

```bash
git add .quality/README.md
git commit -m "docs(quality): document 32-phase mutation verification"
```
