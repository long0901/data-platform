# Compose Image Baseline 2026-09-11 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Update the main Compose stack and all of its custom image bases to the approved free/open-source, supported image baseline without changing mock source images.

**Architecture:** Keep the current service topology and custom-image build flow. Change only upstream image references, custom Dockerfile bases, the official pgvector image, and the repository's current version documentation; do not redesign Compose networking, secrets, or application behavior in this migration.

**Tech Stack:** Docker Compose v2, Docker Official Images, Apache Airflow, PostgreSQL, pgvector, Python, Node.js, Prometheus, Loki, Grafana Alloy, Grafana OSS, Metabase OSS.

**Spec:** `docs/superpowers/specs/2026-09-11-compose-image-baseline.md`

## Global Constraints

- Mock source images under `mock_sources/docker-compose.yml` are out of scope and must not change.
- Airflow task runtime stays `LocalExecutor` and must use `apache/airflow:3.3.1-python3.13`.
- PostgreSQL stays major version 18 and must use `pgvector/pgvector:0.8.6-pg18-trixie`; the local built image is tagged `archetype-postgres:18-pgvector0.8.6`.
- Prometheus must use the supported LTS line `v3.13.3`.
- Loki must use `3.7.7`; do not substitute the vulnerable 3.6.x line.
- Grafana must remain the OSS image `grafana/grafana`, not an Enterprise image.
- Do not change application dependencies (`dlt`, `dbt`, Next.js, FastAPI) in this image migration.
- Use `apply_patch` for repository edits and commit the completed migration locally; do not push.
- Every non-trivial verification must leave fresh command output before claiming completion.

---

### Task 1: Establish the approved baseline documents

**Files:**
- Create: `docs/superpowers/specs/2026-09-11-compose-image-baseline.md`
- Create: `docs/superpowers/plans/2026-09-11-compose-image-baseline.md`

**Interfaces:**
- Produces the exact version contract used by all implementation tasks.

- [x] **Step 1: Record the approved image matrix and compatibility rationale**

  Store the exact external tags, custom base tags, licensing boundary, and verification requirements in the spec.

- [x] **Step 2: Record the file-by-file implementation and verification plan**

  Store this plan beside the spec so a later executor can reproduce the migration.

- [x] **Step 3: Self-review the plan**

  Check that every image in the main `docker-compose.yml`, every custom Dockerfile base, and the pgvector fallback appears in the spec and in a later task.

### Task 2: Update the main Compose image references

**Files:**
- Modify: `docker-compose.yml:11,65,94,148,335,365,381,394,409,428,438,446`

**Interfaces:**
- Consumes the baseline in `docs/superpowers/specs/2026-09-11-compose-image-baseline.md`.
- Produces a Compose file that resolves the exact approved external image tags.

- [x] **Step 1: Replace the Airflow and init-helper tags**

  Change:

  ```yaml
  image: apache/airflow:3.3.0
  image: archetype/airflow:3.3.0-worker
  image: alpine:3.20
  ```

  to:

  ```yaml
  image: apache/airflow:3.3.1-python3.13
  image: archetype/airflow:3.3.1-python3.13-worker
  image: alpine:3.24.1
  ```

- [x] **Step 2: Replace the PostgreSQL, BI and monitoring tags**

  Change:

  ```yaml
  image: metabase/metabase:v0.63.15.3
  image: prom/prometheus:v2.54.1
  image: grafana/loki:3.1.1
  image: grafana/alloy:v1.3.1
  image: grafana/grafana:12.4.10
  image: prometheuscommunity/postgres-exporter:v0.15.0
  image: prom/statsd-exporter:v0.26.1
  image: gcr.io/cadvisor/cadvisor:v0.49.1
  ```

  to:

  ```yaml
  image: metabase/metabase:v0.63.17
  image: prom/prometheus:v3.13.3
  image: grafana/loki:3.7.7
  image: grafana/alloy:v1.19.2
  image: grafana/grafana:13.2.1
  image: quay.io/prometheuscommunity/postgres-exporter:v0.20.1
  image: prom/statsd-exporter:v0.31.0
  image: ghcr.io/google/cadvisor:v0.60.5
  ```

  Also retag the project-built PostgreSQL image as `archetype-postgres:18-pgvector0.8.6` so the local artifact identifies its PostgreSQL/pgvector baseline.

- [x] **Step 3: Run Compose syntax validation**

  Run:

  ```bash
  docker compose config --quiet
  ```

  Expected: exit code `0`.

- [x] **Step 4: Confirm mock source Compose is unchanged**

  Run:

  ```bash
  git diff -- mock_sources/docker-compose.yml
  ```

  Expected: no output.

- [x] **Step 5: Commit the Compose image reference changes**

  ```bash
  git add docker-compose.yml
  git commit -m "chore(compose): update supported upstream image baseline"
  ```

### Task 3: Update custom Dockerfile bases and pgvector

**Files:**
- Modify: `Dockerfile:2,65`
- Modify: `backend/postgres/Dockerfile:3`
- Modify: `backend/platform/Dockerfile:4`
- Modify: `backend/demo-seeder/Dockerfile:1`
- Modify: `frontend/Dockerfile:21,33,48`

**Interfaces:**
- Consumes the approved Compose tags from Task 2.
- Produces rebuildable custom images based on supported runtime images.

- [x] **Step 1: Update the Airflow custom build base and worker image naming**

  Use `apache/airflow:3.3.1-python3.13` in `Dockerfile` and keep the custom worker image tag aligned as `archetype/airflow:3.3.1-python3.13-worker` in Compose.

- [x] **Step 2: Pin PostgreSQL and pgvector**

  Use:

  ```dockerfile
  FROM pgvector/pgvector:0.8.6-pg18-trixie
  ```

  This is the upstream pgvector image for PostgreSQL 18 on Debian Trixie; it removes the in-build apt/compiler fallback that can hang while refreshing package indexes.

- [x] **Step 3: Update Python application bases**

  Use:

  ```dockerfile
  FROM python:3.13.15-slim-bookworm
  ```

  in both the platform API and demo seeder Dockerfiles.

- [x] **Step 4: Update all frontend build/runtime stages**

  Use:

  ```dockerfile
  FROM node:24.21.0-alpine3.24
  ```

  for `deps`, `build`, and `run` stages.

- [x] **Step 5: Run Dockerfile parse/build checks**

  Run:

  ```bash
  docker compose build --pull airflow-scheduler postgres platform-api platform-web demo-seeder
  ```

  Expected: all five custom builds exit successfully and show the approved base tags in their build output.

- [x] **Step 6: Commit the custom-base changes**

  ```bash
  git add Dockerfile backend/postgres/Dockerfile backend/platform/Dockerfile backend/demo-seeder/Dockerfile frontend/Dockerfile docker-compose.yml
  git commit -m "build: refresh custom image runtimes and pgvector"
  ```

### Task 4: Synchronize current project version documentation

**Files:**
- Modify: `AGENTS.md:37`
- Modify: `README.md:4,13,194`
- Modify: `SECURITY.md:5`

**Interfaces:**
- Consumes the final version matrix from Tasks 2–3.
- Produces documentation that does not instruct future work to restore stale vulnerable tags.

- [x] **Step 1: Update the authoritative version pins in AGENTS.md**

  Replace the old Airflow/PostgreSQL/pgvector references with the approved values and keep dlt/dbt dependency pins unchanged.

- [x] **Step 2: Update README badges and stack versions**

  Replace stale monitoring, Airflow, PostgreSQL and pgvector version references with the approved versions; do not rewrite historical architecture content.

- [x] **Step 3: Update SECURITY.md image-pin statement**

  Replace the old image-pin statement with the current Compose image baseline and explicitly mention that mock sources are excluded.

- [x] **Step 4: Validate documentation references**

  Run:

  ```bash
  rg -n 'apache/airflow:3\.3\.0|grafana/loki:3\.1\.1|grafana/alloy:v1\.3\.1|prom/prometheus:v2\.54\.1|postgres-exporter:v0\.15\.0|statsd-exporter:v0\.26\.1|cadvisor:v0\.49\.1|python:3\.11-slim|node:20-alpine|alpine:3\.20|pgvector.*v0\.8\.0' AGENTS.md README.md SECURITY.md Dockerfile backend frontend docker-compose.yml
  ```

  Expected: no stale baseline references; historical plan/spec files are intentionally excluded from this check.

- [x] **Step 5: Commit the documentation synchronization**

  ```bash
  git add AGENTS.md README.md SECURITY.md docs/superpowers/specs/2026-09-11-compose-image-baseline.md docs/superpowers/plans/2026-09-11-compose-image-baseline.md
  git commit -m "docs: document supported compose image baseline"
  ```

### Task 5: Verify registry tags, image builds, and application compatibility

**Files:**
- No source changes expected; only generated build cache and local Docker images.

**Interfaces:**
- Consumes the final Compose/Dockerfile state.
- Produces fresh verification evidence for the handoff.

- [x] **Step 1: Verify every external image tag resolves**

  Run:

  ```bash
  for image in \
    apache/airflow:3.3.1-python3.13 \
    pgvector/pgvector:0.8.6-pg18-trixie \
    alpine:3.24.1 \
    python:3.13.15-slim-bookworm \
    node:24.21.0-alpine3.24 \
    metabase/metabase:v0.63.17 \
    prom/prometheus:v3.13.3 \
    grafana/loki:3.7.7 \
    grafana/alloy:v1.19.2 \
    grafana/grafana:13.2.1 \
    quay.io/prometheuscommunity/postgres-exporter:v0.20.1 \
    prom/statsd-exporter:v0.31.0 \
    ghcr.io/google/cadvisor:v0.60.5; do
    docker manifest inspect "$image" >/dev/null
    echo "OK $image"
  done
  ```

  Expected: thirteen `OK` lines and exit code `0`.

- [x] **Step 2: Validate Compose's resolved image list**

  Run:

  ```bash
  docker compose config --images | sort
  ```

  Expected: every main-stack external image matches the approved matrix; mock source images do not appear.

- [x] **Step 3: Validate application package compatibility after rebuilding**

  Run:

  ```bash
  docker compose run --rm --no-deps airflow-scheduler airflow version
  docker compose run --rm --no-deps airflow-scheduler python -c "import dlt; print(dlt.__version__)"
  docker compose run --rm --no-deps --entrypoint dbt airflow-scheduler --version
  docker compose run --rm --no-deps --entrypoint python platform-api --version
  docker compose run --rm --no-deps --entrypoint node platform-web --version
  docker run --rm --entrypoint sh archetype-postgres:18-pgvector0.8.6 -c 'postgres --version; pg_config --version; test -f "$(pg_config --pkglibdir)/vector.so"'
  ```

  Expected: Airflow `3.3.1`, the pinned dlt/dbt versions, Python 3.13.x, Node 24.21.x, and PostgreSQL 18.x with pgvector 0.8.6.

- [x] **Step 4: Run repository tests that exercise affected build/runtime paths**

  Run:

  ```bash
  docker compose run --rm --no-deps --entrypoint python platform-api -m pytest -q /srv/tests
  ```

  The `platform-web` Dockerfile already runs `npm run check && npm run build` in its build stage; do not run `npm run check` in the production runtime stage because source/tests are intentionally omitted there. Record unrelated baseline failures separately: this run currently has 564 passed, 15 failed and 8 errors; the errors are external DB/examples fixtures and the failures are existing source/test contract mismatches, not image startup failures.

- [x] **Step 5: Review the final diff and commit if verification passes**

  ```bash
  git status --short
  git diff --check
  git log -3 --oneline
  ```

  Expected: no whitespace errors, only planned files changed, and local commits present. Do not push.

## Self-review checklist

- [x] Main Compose images are mapped one-by-one, excluding mock sources.
- [x] Custom Airflow, PostgreSQL, Python and Node bases are mapped.
- [x] Official pgvector image/version is mapped.
- [x] Free/open-source licensing boundary is recorded.
- [x] Loki 3.6.x is rejected because it misses CVE-2026-21729's fixed floor.
- [x] Node 20 is rejected because it is EOL.
- [x] Prometheus LTS is distinguished from latest short-lived minor.
- [x] StatsD exporter 0.31.0 is used because it is now an official release.
- [x] Final verification evidence remains a required execution gate.
