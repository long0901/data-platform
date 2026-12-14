# Local Push Quality Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Build a local-only pre-push quality gate that validates the exact candidate SHA, executes DLT plus dbt build safely on the existing PostgreSQL server through disposable databases, and leaves actionable evidence.

**Architecture:** A Python-standard-library orchestrator owns candidate selection, command execution, resource ledger, evidence and cleanup. Docker runs scanners and candidate builds; short-lived Compose projects exercise browser/API and dataflow fixtures. The hook calls the same orchestrator. No GitLab pipeline is introduced.

**Tech Stack:** Python 3 standard library and unittest, Bash Git hook, Docker/Compose/BuildKit, PostgreSQL 18, MySQL fixture, Apache Airflow 3.3.1, dlt 1.30.0, dbt 1.11.12, Next.js 16, Playwright, Gitleaks, Semgrep, Trivy, ShellCheck, pip-audit, npm audit.

**Spec:** docs/superpowers/specs/2026-09-11-local-push-quality-gate-design.md

## Global Constraints

- Local-first only: do not add GitLab CI, GitHub Actions, remote quality service, SonarQube, or a second PostgreSQL container.
- Keep the existing PostgreSQL 18 image/version pin. Use its postgres service; never start, stop, reset, read, or write live dwh data.
- Candidate containers receive generated quality credentials only, never .env, platform-connections.env, or existing application-role passwords.
- Use a detached worktree from each pushed SHA; never test the caller's uncommitted tree.
- Scanner image references must be content-digest locked. Ignore runtime caches, artifacts, worktrees and state; commit rules, SQL, fixtures, image lock and runner code.
- Mandatory controls fail closed. No unconditional ignore, no global perpetual allowlist, no swallowed nonzero exit.
- Cleanup only targets resources in the current persisted run ledger and only after strict generated-name validation.
- Preserve the existing UI watchdog requirement by invoking frontend/scripts/run-ui-verify.sh for browser verification.
- Add no Python dependency. Commit after every completed task; never push.

---

## File structure

| Path | Responsibility |
|---|---|
| .githooks/pre-push | Thin hook forwarding stdin and arguments. |
| .quality/gate.py | Candidate/ref parsing, phase runner, resource ledger, evidence, redaction, cleanup and CLI. |
| .quality/tests/test_gate.py | Fast unittest safety tests; no Docker required. |
| .quality/sql/harden_shared_postgres.sql | Idempotent protected database CONNECT/TEMPORARY ACL policy. |
| .quality/sql/bootstrap_quality_data.sql | Schema/default grants/load metrics for one quality_data database. |
| .quality/sql/bootstrap_quality_airflow.sql | Airflow quality metadata grants. |
| .quality/images.lock | Digest-pinned scanner and fixture image references. |
| .quality/semgrep/rules.yml | Versioned project security rules. |
| .quality/fixtures/mysql_seed.sql | Deterministic MySQL source rows. |
| .quality/compose.dataflow.yml | Candidate API/Airflow/worker plus temporary MySQL; attaches to the existing external network only to reach postgres. |
| .quality/README.md | Setup, daily use, evidence and recovery guidance. |
| Makefile | Thin targets that delegate to gate.py. |
| backend/postgres/init/006_database_connect_acl.sql | Fresh-cluster version of ACL policy. |
| scripts/run-workspace-e2e.sh | Retains default production snapshot guard, adds explicit quality-only mode. |
| docs/research/quality-gate | Corrected research report and rendered HLA. |

### Task 1: Establish protected PostgreSQL access before adding the hook

**Files:**
- Create: .quality/sql/harden_shared_postgres.sql
- Create: backend/postgres/init/006_database_connect_acl.sql
- Create: .quality/tests/test_postgres_acl_contract.py
- Create: .quality/gate.py, initial bootstrap-postgres CLI
- Create: Makefile
- Modify: .gitignore

**Interfaces:**
- Produces command: python3 .quality/gate.py bootstrap-postgres.
- Produces functions: apply_protected_acl(admin_psql) and verify_protected_acl(query) returning a list of failures.
- Consumes roles from backend/postgres/init/001_roles.sh: airflow_user, dlt_user, dbt_user, bi_user, platform_user, monitoring_user.

- [x] **Step 1: Write the failing ACL contract test**

~~~python
def test_protected_database_policy_denies_public_and_quality_roles():
    sql = load_sql("harden_shared_postgres.sql")
    assert "REVOKE CONNECT, TEMPORARY ON DATABASE dwh FROM PUBLIC;" in sql
    assert "GRANT CONNECT, TEMPORARY ON DATABASE dwh TO dlt_user, dbt_user" in sql

def test_bootstrap_refuses_when_acl_verification_has_any_failure():
    assert verify_protected_acl(lambda _sql: "dwh|PUBLIC|CONNECT\n") == [
        "dwh: PUBLIC still has CONNECT"
    ]
~~~

- [x] **Step 2: Run the test and confirm it fails**

Run: python3 -m unittest .quality.tests.test_postgres_acl_contract -v
Expected: FAIL because policy SQL and verifier are absent.

- [x] **Step 3: Implement the reviewed, idempotent policy**

Create identical SQL in both policy files:

~~~sql
REVOKE CONNECT, TEMPORARY ON DATABASE postgres FROM PUBLIC;
REVOKE CONNECT, TEMPORARY ON DATABASE dwh FROM PUBLIC;
REVOKE CONNECT, TEMPORARY ON DATABASE airflow FROM PUBLIC;
REVOKE CONNECT, TEMPORARY ON DATABASE metabase FROM PUBLIC;

GRANT CONNECT, TEMPORARY ON DATABASE dwh
  TO dlt_user, dbt_user, bi_user, platform_user, monitoring_user;
GRANT CONNECT, TEMPORARY ON DATABASE airflow TO airflow_user;
~~~

The command must require a running postgres service, print before/after ACL evidence, execute psql with ON_ERROR_STOP, then query has_database_privilege for each application role and a synthetic quality_probe role. It returns nonzero if quality_probe can connect to a protected database.

- [x] **Step 4: Run test and real matrix**

Run: python3 -m unittest .quality.tests.test_postgres_acl_contract -v
Expected: PASS.

Run: make quality-bootstrap-postgres
Expected: Existing roles retain required access; quality_probe has no CONNECT to postgres, dwh, airflow, or metabase.

- [x] **Step 5: Commit**

~~~bash
git add .quality/sql/harden_shared_postgres.sql backend/postgres/init/006_database_connect_acl.sql .quality/gate.py .quality/tests/test_postgres_acl_contract.py Makefile .gitignore
git commit -m "feat(quality): harden shared postgres access boundary"
~~~

### Task 2: Build and test the safe gate core

**Files:**
- Modify: .quality/gate.py
- Create: .quality/__init__.py
- Create: .quality/tests/__init__.py
- Create: .quality/tests/test_gate.py

**Interfaces:**
- Produces Candidate(sha, worktree), RunResources(run_id, data_db, airflow_db, roles), parse_pre_push(stdin), create_run_resources(sha, nonce), and safe_cleanup(resources, executor).
- Produces CLI commands: python3 .quality/gate.py run --commit SHA and python3 .quality/gate.py pre-push remote-name remote-url.
- Protected database set is exactly postgres, dwh, airflow, metabase, template0, template1.

- [x] **Step 1: Write failing safety tests**

~~~python
def test_pre_push_ignores_deletion_and_deduplicates_sha():
    rows = "refs/heads/dev " + "a" * 40 + " refs/heads/dev " + "b" * 40 + "\n"
    rows += "refs/tags/x " + "0" * 40 + " refs/tags/x " + "c" * 40 + "\n"
    rows += "refs/heads/x " + "a" * 40 + " refs/heads/x " + "0" * 40 + "\n"
    assert parse_pre_push(rows) == ["a" * 40]

def test_protected_name_cannot_enter_cleanup():
    executor = RecordingExecutor()
    safe_cleanup(RunResources("r", "dwh", "quality_airflow_x", ()), executor)
    assert executor.commands == []
~~~

- [x] **Step 2: Run test and confirm failure**

Run: python3 -m unittest .quality.tests.test_gate -v
Expected: FAIL with missing imports/functions.

- [x] **Step 3: Implement only safe primitives**

Use argparse, dataclasses, pathlib, subprocess, json, secrets, re, tempfile and contextlib.ExitStack. CommandExecutor takes an argument list and never uses shell=True. Name validation accepts only quality_data_12hex_nonce and quality_airflow_12hex_nonce, rejects protected names before every create/drop. Use git worktree add --detach with the recorded SHA/path and remove only that recorded path.

- [x] **Step 4: Run test and context-only command**

Run: python3 -m unittest .quality.tests.test_gate -v
Expected: PASS.

Run: python3 .quality/gate.py run --commit HEAD --phases context --artifacts .quality/artifacts/manual
Expected: Manifest records HEAD and no recorded worktree remains after exit.

- [x] **Step 5: Commit**

~~~bash
git add .quality/gate.py .quality/__init__.py .quality/tests/__init__.py .quality/tests/test_gate.py
git commit -m "feat(quality): add safe local gate runner core"
~~~

### Task 3: Add reproducible scanners and candidate image checks

**Files:**
- Create: .quality/images.lock
- Create: .quality/semgrep/rules.yml
- Create: .quality/tests/test_scanner_contract.py
- Create: .quality/tests/test_candidate_checks.py
- Modify: .quality/gate.py
- Create: .quality/README.md

**Interfaces:**
- Produces load_images_lock(path), run_source_controls(candidate), build_candidate_images(candidate), and run_candidate_checks(images, candidate).
- Phase names are gitleaks, semgrep, trivy-fs, shellcheck, compose-config, npm-audit, pip-audit, build, unit, dbt-parse, airflow-import and image-scan.

- [x] **Step 1: Write failing scanner/build contracts**

~~~python
def test_images_lock_requires_digest_for_every_tool():
    images = load_images_lock(Path(".quality/images.lock"))
    assert {"gitleaks", "semgrep", "trivy", "shellcheck", "pip_audit"} <= images.keys()
    assert all("@sha256:" in value for value in images.values())

def test_source_controls_continue_after_first_failure():
    results = run_source_controls(fake_candidate, executor=FailingOnly("gitleaks"))
    assert result_by_name(results, "gitleaks").status == "failed"
    assert result_by_name(results, "semgrep").status in {"passed", "failed"}

def test_airflow_worker_build_uses_existing_target():
    command = build_commands_for("a" * 40)["airflow_worker"]
    assert "--target" in command and "worker" in command
~~~

- [x] **Step 2: Run tests and confirm failure**

Run: python3 -m unittest .quality.tests.test_scanner_contract .quality.tests.test_candidate_checks -v
Expected: FAIL because policy/build commands do not exist.

- [x] **Step 3: Implement scan, build and static runtime phases**

Implement lock-images to pull approved official images and persist only repository@sha256 references from docker image inspect. Scanner containers mount candidate source read-only and report to artifacts. The commands are:

~~~text
gitleaks detect --source /candidate --log-opts candidate-range --report-format sarif
semgrep scan --config /candidate/.quality/semgrep/rules.yml --error --sarif
trivy fs --scanners vuln,secret,misconfig --format json
shellcheck -x tracked-shell-files
docker compose -f candidate/docker-compose.yml config -q
npm audit --json
pip-audit --format json
~~~

Build candidate API, frontend, Airflow control and worker from the detached worktree using existing Dockerfiles. The frontend Dockerfile executes npm run check/build. Mount platform and DLT tests read-only into their candidate image. Run dbt parse with no partial parse. Provision quality_airflow before Airflow list-import-errors. Trivy-scan each candidate image and record image ID/digest.

- [x] **Step 4: Run tests and a real subset**

Run: python3 -m unittest .quality.tests.test_scanner_contract .quality.tests.test_candidate_checks -v
Expected: PASS.

Run: python3 .quality/gate.py run --commit HEAD --phases gitleaks,semgrep,compose-config,build,unit,dbt-parse
Expected: Every phase has a result/artifact; source controls all run even when one fails.

- [x] **Step 5: Commit**

~~~bash
git add .quality/images.lock .quality/semgrep/rules.yml .quality/tests/test_scanner_contract.py .quality/tests/test_candidate_checks.py .quality/gate.py .quality/README.md
git commit -m "feat(quality): add reproducible local candidate checks"
~~~

### Task 4: Execute DLT and dbt build through the shared Postgres server

**Files:**
- Create: .quality/sql/bootstrap_quality_data.sql
- Create: .quality/sql/bootstrap_quality_airflow.sql
- Create: .quality/fixtures/mysql_seed.sql
- Create: .quality/compose.dataflow.yml
- Create: .quality/tests/test_quality_database_contract.py
- Create: .quality/tests/test_dataflow_assertions.py
- Modify: .quality/gate.py

**Interfaces:**
- Produces provision_quality_databases(resources) returning quality-only connection info and run_dataflow_integration(resources, images).
- Data database has raw, raw_staging, raw_smoke, raw_smoke_staging, staging, dwh and mart schemas.
- Airflow metadata uses quality_airflow, never the application airflow database.

- [x] **Step 1: Write failing bootstrap/assertion tests**

~~~python
def test_quality_bootstrap_uses_identifiers_and_no_live_dwh_connection():
    sql = load_sql("bootstrap_quality_data.sql")
    assert ':"quality_data_db"' in sql
    assert r"\connect dwh" not in sql
    assert 'CREATE SCHEMA raw AUTHORIZATION :"quality_dlt_role"' in sql

def test_fixture_requires_expected_raw_and_mart_values():
    assert assert_fixture_dataflow(20, 8, 20, "1040.00") == []
    assert "mart revenue" in assert_fixture_dataflow(20, 8, 20, "0.00")[0]
~~~

- [x] **Step 2: Run tests and confirm failure**

Run: python3 -m unittest .quality.tests.test_quality_database_contract .quality.tests.test_dataflow_assertions -v
Expected: FAIL because bootstrap/provision/assertion code is absent.

- [x] **Step 3: Implement strict temporary roles/databases and compose dataflow**

From postgres only, create the generated roles and persist the resource ledger, then create quality_data and quality_airflow with ALLOW_CONNECTIONS false. While still connected to postgres, revoke PUBLIC CONNECT/TEMPORARY and grant CONNECT only to recorded quality roles; only then enable connections and bootstrap schemas via psql identifiers. Roles use token_urlsafe(32) passwords and NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS:

~~~sql
CREATE SCHEMA raw AUTHORIZATION :"quality_dlt_role";
CREATE SCHEMA raw_staging AUTHORIZATION :"quality_dlt_role";
CREATE SCHEMA raw_smoke AUTHORIZATION :"quality_dlt_role";
CREATE SCHEMA raw_smoke_staging AUTHORIZATION :"quality_dlt_role";
CREATE SCHEMA staging AUTHORIZATION :"quality_dbt_role";
CREATE SCHEMA dwh AUTHORIZATION :"quality_dbt_role";
CREATE SCHEMA mart AUTHORIZATION :"quality_dbt_role";
GRANT USAGE ON SCHEMA raw TO :"quality_dbt_role";
ALTER DEFAULT PRIVILEGES FOR ROLE :"quality_dlt_role" IN SCHEMA raw GRANT SELECT ON TABLES TO :"quality_dbt_role";
~~~

Add raw._dlt_load_metrics, its index and only required grants. Compose project quality-run-id uses candidate images, a temporary no-host-port MySQL fixture, and external archetype-dp_airflow-net solely to reach postgres. Seed committed fixture data, apply the demo bundle through candidate API, trigger the fixture DAG, and query only quality_data.

Assert raw customers equals 8, raw orders equals 20, mart total orders equals 20, revenue equals 1040.00, dbt singular test has no rows, and the quality DLT role has no CONNECT to dwh. Save Compose, dbt, DLT, Airflow and SQL artifacts. Cleanup drops only ledger-recorded database names using DROP DATABASE WITH FORCE, then drops only ledger-recorded roles and verifies absence.

- [x] **Step 4: Run test and real dataflow**

Run: python3 -m unittest .quality.tests.test_quality_database_contract .quality.tests.test_dataflow_assertions -v
Expected: PASS.

Run: python3 .quality/gate.py run --commit HEAD --phases dataflow-integration
Expected: DLT and dbt build pass in quality_data; manifest shows every run resource dropped.

- [x] **Step 5: Commit**

~~~bash
git add .quality/sql .quality/fixtures .quality/compose.dataflow.yml .quality/gate.py .quality/tests/test_quality_database_contract.py .quality/tests/test_dataflow_assertions.py
git commit -m "feat(quality): run dlt and dbt in disposable postgres databases"
~~~

### Task 5: Integrate browser E2E, hook and evidence

**Files:**
- Modify: scripts/run-workspace-e2e.sh
- Create: .quality/tests/test_workspace_e2e_runner_contract.py
- Create: .quality/tests/test_hook_and_evidence.py
- Create: .githooks/pre-push
- Modify: .quality/gate.py
- Modify: Makefile
- Modify: .quality/README.md
- Modify: .gitignore

**Interfaces:**
- Produces run_workspace_e2e(candidate, artifacts, quality_mode).
- Produces Make targets quality-install-hook, quality, quality-bootstrap-postgres and quality-clean-stale.
- Produces artifacts/SHA/run-id/manifest.json with phases, images, resources, cleanup and redaction version.

- [x] **Step 1: Write failing UI/hook/evidence tests**

~~~python
def test_quality_mode_is_explicit_and_keeps_isolated_ports():
    script = Path("scripts/run-workspace-e2e.sh").read_text()
    assert 'WORKSPACE_E2E_QUALITY_MODE:-0' in script
    assert 'e2e_api_url="http://127.0.0.1:8110"' in script
    assert 'e2e_web_url="http://127.0.0.1:3110"' in script

def test_hook_delegates_without_build_logic():
    hook = Path(".githooks/pre-push").read_text()
    assert 'exec python3 "$repo_root/.quality/gate.py" pre-push "$@"' in hook
    assert "docker build" not in hook

def test_manifest_redacts_secret_and_failing_dependency_skip_is_nonzero():
    assert "super-secret" not in json.dumps(make_manifest(password="super-secret"))
    assert summarize([PhaseResult("build", "failed"), PhaseResult("unit", "skipped")]).exit_code == 1
~~~

- [x] **Step 2: Run tests and confirm failure**

Run: python3 -m unittest .quality.tests.test_workspace_e2e_runner_contract .quality.tests.test_hook_and_evidence -v
Expected: FAIL because quality mode, hook and evidence behavior are absent.

- [x] **Step 3: Implement the minimum E2E/hook/evidence surface**

Keep default E2E production snapshot guard unchanged. Add only WORKSPACE_E2E_QUALITY_MODE=1 as explicit quality opt-out; keep port 8110/3110 refusal, unique Compose project and trap cleanup. Gate invokes the E2E script through frontend/scripts/run-ui-verify.sh with artifacts inside the current run folder.

The hook is only:

~~~bash
#!/usr/bin/env bash
set -euo pipefail
repo_root="$(git rev-parse --show-toplevel)"
exec python3 "$repo_root/.quality/gate.py" pre-push "$@"
~~~

The installer sets local core.hooksPath to .githooks and marks hook executable. Runner writes manifest.json and summary.md, redacting generated passwords, loaded secret values, credential URLs and token-shaped values. Independent phases continue; dependent phases are skipped; any failure, mandatory skip or cleanup error returns nonzero. quality-clean-stale reads only versioned ledgers under .quality/state and never drops names discovered by globbing.

- [x] **Step 4: Run tests and a hook simulation**

Run: python3 -m unittest discover -s .quality/tests -v
Expected: PASS.

Run: printf 'refs/heads/test %s refs/heads/test %s\n' "$(git rev-parse HEAD)" "$(git rev-parse HEAD^)" | .githooks/pre-push origin git@example.invalid:quality.git
Expected: Same full runner contract is invoked and only a fully passing mandatory run exits 0.

- [x] **Step 5: Commit**

~~~bash
git add .githooks/pre-push .quality Makefile .gitignore scripts/run-workspace-e2e.sh
git commit -m "feat(quality): enforce full local gate before push"
~~~

### Task 6: Verify failure boundaries, documentation and HLA

**Files:**
- Modify: docs/research/quality-gate/report-source.md
- Modify: docs/research/quality-gate/quality-gate-hla.architecture.json
- Modify: docs/research/quality-gate/quality-gate-hla.html
- Modify: docs/superpowers/specs/2026-09-11-local-push-quality-gate-design.md
- Modify: .quality/README.md

**Interfaces:**
- Consumes final manifest and HLA JSON.
- Produces local-first report/HLA matching the implemented authority, database and credential boundaries.

- [x] **Step 1: Run explicit negative-path acceptance checks**

Run on an unpushed temporary branch:
1. Add a known Gitleaks fixture: gate must fail, retain SARIF and clean resources.
2. Alter a saved test ledger to name dwh: cleanup must refuse without issuing DROP.
3. Stop postgres: gate must report prerequisite failure and must not start/reset the main stack.
4. Make dbt singular test return a row: dataflow must fail and identify run_results/assertion evidence.
5. Use a throwaway no-verify push: README/report must state the hook bypass boundary exactly.

- [x] **Step 2: Render and validate HLA**

Run: node .agents/skills/archify/bin/archify.mjs validate architecture docs/research/quality-gate/quality-gate-hla.architecture.json --quality showcase --json
Expected: Structural/layout validation passes.

Run: node .agents/skills/archify/bin/archify.mjs deliver architecture docs/research/quality-gate/quality-gate-hla.architecture.json docs/research/quality-gate/quality-gate-hla.html --quality showcase
Expected: HLA depicts one shared Postgres instance plus disposable data/Airflow databases and quality-only roles.

- [x] **Step 3: Run the normal full gate**

Run: make quality
Expected: Every mandatory phase has evidence; resource cleanup succeeds; no live dwh write occurs.

- [x] **Step 4: Commit documentation/evidence**

~~~bash
git add docs/research/quality-gate docs/superpowers/specs/2026-09-11-local-push-quality-gate-design.md .quality/README.md
git commit -m "docs: document local pre-push quality gate"
~~~

## Plan self-review

- **Spec coverage:** Tasks 1 and 4 implement database/role isolation; Tasks 2 and 5 implement exact-SHA hook, evidence, cleanup and triage; Task 3 implements static/security/candidate checks; Tasks 4 and 5 implement DLT/dbt/Airflow and browser coverage.
- **Scope:** No CI, remote service, second Postgres container, scanner global installation or unrelated application refactor is introduced.
- **Safety:** Every destructive database action requires a generated-resource ledger, strict validation and protected-name rejection. Positive and negative tests are mandatory.
- **Consistency:** quality_data is exclusively DLT/dbt data; quality_airflow is exclusively Airflow metadata; the same gate.py is called by Make targets and the hook.
