# Local Push Quality Gate

Pre-push quality gate for Archetype DP. Validates candidate commits in an isolated worktree before pushing to remote.

> **Dev/CI only:** `.quality/` is host-side developer tooling. It is never part of the runtime image or the production/UAT
> deployment. Production and UAT must start only the root `docker-compose.yml`; do not pass `.quality/compose.dataflow.yml`
> (or any scanner image) to the deployment command.

## Architecture

- **Zero remote dependencies:** Everything runs locally through Docker and standard library Python.
- **Shared PostgreSQL 18:** Uses the existing local PostgreSQL instance with safe, temporary databases (`quality_data_<sha>_<nonce>` and `quality_airflow_<sha>_<nonce>`).
- **Strict ACL Isolation:** Live databases (`postgres`, `dwh`, `airflow`, `metabase`) explicitly revoke `PUBLIC CONNECT`. Temporary quality credentials can never connect to live databases.
- **Evidence per Commit:** Manifests and scan reports are saved under `.quality/artifacts/<sha>/`.

## Setup

1. **Bootstrap developer-only quality tools:**
   ```bash
   make quality-bootstrap-tools
   ```
   This installs type-check stubs under `.quality/.venv`; these packages are not included in runtime Docker images.

2. **Bootstrap PostgreSQL ACLs:**
   ```bash
   make quality-bootstrap-postgres
   # Or directly:
   python3 .quality/gate.py bootstrap-postgres
   ```

3. **Install the Git Hook (optional/once implemented):**
   ```bash
   make quality-install-hook
   ```

## Daily Usage

Run on-demand against the current working tree (including uncommitted edits):
```bash
python3 .quality/gate.py run --commit HEAD --working-tree --phases context,compose-config
```

The pre-push hook intentionally checks the exact commit being pushed in an isolated detached worktree. Use `--commit`
without `--working-tree` when you explicitly want that commit-only behavior.

To run the same full 32-phase working-tree gate manually before pushing:

```bash
./quality.sh
```

This uses the same isolated Compose lifecycle as pre-push and always removes its
containers, network, and named volumes when the command exits.

### Automatic full pre-push runtime

After `make quality-install-hook`, `git push` runs all 32 phases automatically.
For each pushed SHA the gate starts only `postgres`, Airflow control-plane services,
and `platform-api` in a unique Compose project (`quality-gate-<sha>`), with host
ports disabled. The candidate images are built and all phases run against that
isolated project. A `finally` cleanup always executes:

```bash
docker compose -p quality-gate-<sha> down --volumes --remove-orphans
```

The hook requires Docker and a local `.env`; a failed startup rejects the push.
It never calls `down` on the normal `archetype-dp` project and never starts the
quality runtime in production/UAT commands.

The optional MySQL fixture is also opt-in and disposable. If it is ever started manually, the `quality` profile is required:

```bash
# Chỉ chạy khi một test/integration job thực sự cần MySQL fixture:
docker compose -f .quality/compose.dataflow.yml --profile quality up -d
# Chạy job/test cần fixture ở đây, rồi dọn ngay sau khi xong:
docker compose -f .quality/compose.dataflow.yml --profile quality down --volumes --remove-orphans
```

Running that file without `--profile quality` starts no services. It must not be combined with the runtime Compose file.

Available phases:
- `context`: detached worktree creation and resource ledger setup
- `gitleaks`: secrets scanning on commit range
- `semgrep`: local static code analysis with pinned rules
- `trivy-fs`: filesystem vulnerability and misconfiguration scan
- `shellcheck`: shell script linting
- `compose-config`: Docker Compose configuration validation
- `npm-audit`: frontend dependency audit, failing at `low` severity or higher and storing `npm-audit.json`
- `pip-audit`: strict backend dependency audit; the gate evaluates a narrow transitive allowlist and stores the unfiltered `pip-audit.json`
- `build`: candidate Docker images build
- `unit`: backend pytest unit tests
- `dbt-parse`: static dbt parse check
- `airflow-import`: Airflow DAG import error check
- `image-scan`: candidate container image vulnerability scan

## Mutation verification (developer-only)

The repository includes one disposable defect test for every one of the 32 phases:

```bash
backend/platform/.venv/bin/python -m unittest discover -s .quality/tests \
  -p 'test_mutation_all_phases.py' -v
```

The tests mutate temporary files only. Static inspectors plus host-side npm/pytest
checks run by default. Docker/database-dependent entries are marked
`requires_integration` in the matrix and their command wiring is checked without
starting production services; execute those scanner/runtime commands separately
only in an explicitly provisioned quality environment:

```bash
QUALITY_MUTATION_INTEGRATION=1 backend/platform/.venv/bin/python -m unittest discover \
  -s .quality/tests -p 'test_mutation_all_phases.py' -v
```

Do not point this at UAT/production. An unavailable integration prerequisite must
fail closed; it is never replaced by a fake executor or reported as a successful
mutation run.

## Recovery & Cleanup

If a run is aborted or fails, temporary resources are automatically dropped in `finally`.
If manual cleanup is required:
```bash
# Temporary databases and roles match pattern quality_(data|airflow|dlt|dbt|platform)_*
```
Evidence and artifacts are stored in `.quality/artifacts/` (git-ignored).
Temporary worktrees are stored in `.quality/worktrees/` (git-ignored).
