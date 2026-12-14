# Chốt kiến trúc Local Push Quality Gate

Ngày nghiên cứu: 2026-09-11
Phạm vi: Chất lượng cục bộ trước khi git push cho checkout Archetype DP hiện tại. Không dùng GitLab CI làm authority, không thay thế kiểm thử production hay pentest.

## Executive answer

Phương án chốt là full local candidate gate: pre-push hook lấy đúng SHA sắp đẩy, dựng detached worktree, chạy scan/build/test/integration thật, lưu evidence ở local và chặn normal push khi bất kỳ control bắt buộc nào fail.

PostgreSQL không được nhân bản thành service quality riêng. Gate dùng chính postgres container đang chạy, tạo quality_data_SHA_nonce cho DLT và dbt build, cộng quality_airflow_SHA_nonce chỉ cho Airflow metadata/import. Cả hai bị xóa sau run. Đây là cách gọn hơn phương án Postgres riêng nhưng chỉ an toàn khi quality dùng role/password tạm và protected database đã revoke CONNECT/TEMPORARY từ PUBLIC.

Không có tập scanner/test nào chứng minh code không có lỗi hay vulnerability 100%. Green chỉ có nghĩa các control đã định nghĩa pass với candidate SHA, rules, tool image/advisory data và fixture được ghi trong manifest.

## Bằng chứng trong codebase

| Fact kiểm tra | Hệ quả |
|---|---|
| docker-compose.yml cấu hình DLT và dbt bằng biến DESTINATION__POSTGRES__CREDENTIALS__DATABASE và DBT_PG_DATABASE, hiện mặc định dwh. | Candidate worker có thể trỏ sang quality_data mà không sửa production runtime contract. |
| PostgreSQL init tạo dwh và airflow, nhưng schema init hard-code kết nối dwh. | Quality cần bootstrap SQL generic riêng; không rerun 002_schemas.sql nguyên xi. |
| platform_user có CREATEROLE nhưng init không cấp CREATEDB cho app roles. | Chỉ admin runner trong postgres container tạo/xóa database; candidate không có quyền database administration. |
| scripts/e2e_real.sh có DROP TABLE raw/staging/mart trong dwh và dùng source-mysql. | Không dùng script này cho gate. Gate có MySQL fixture và quality database riêng. |
| scripts/run-workspace-e2e.sh đã có Compose project riêng, ports 8110/3110 và cleanup trap, nhưng mặc định đọc snapshot API main stack port 3010. | Reuse isolation/cleanup; thêm quality-mode rõ ràng để gate không đòi main stack đang chạy. |
| Backend API Dockerfile không copy tests; frontend Dockerfile đã chạy npm run check và build; root Dockerfile có Airflow control/worker targets. | Build candidate images từ SHA, mount tests read-only cho API/DLT, không test container ứng dụng đang chạy. |

## HLA

[Mở HLA tương tác](quality-gate-hla.html) · [Nguồn JSON](quality-gate-hla.architecture.json) · [Kiểm tra trực quan 1440×900](quality-gate-hla.visual-check.1440x900.light.png)

~~~text
pre-push SHA
  -> detached worktree
  -> source scans + candidate builds + unit/parse/import
  -> one existing PostgreSQL process
       protected: postgres, dwh, airflow, metabase
       temporary: quality_data_run and quality_airflow_run
  -> temporary MySQL fixture + isolated API/Web E2E
  -> redacted local evidence and verified cleanup
~~~

## Ranh giới an toàn chính xác

### Database and credential

PostgreSQL requires CREATEDB or superuser to create a database. The gate uses the postgres administrative boundary only for resource lifecycle, then provides candidate containers four generated non-superuser roles restricted to run databases. [PostgreSQL CREATE DATABASE](https://www.postgresql.org/docs/current/sql-createdatabase.html)

By default PostgreSQL grants CONNECT and TEMPORARY on databases to PUBLIC. Therefore simply using a different database name is not enough for a strict claim that candidate quality credentials cannot touch dwh: protected databases must revoke PUBLIC and re-grant expected application roles explicitly. [PostgreSQL privileges](https://www.postgresql.org/docs/current/ddl-priv.html)

The runner creates each quality database with ALLOW_CONNECTIONS false, revokes PUBLIC and grants only its generated quality roles from the postgres database, then enables connections for bootstrap. DROP DATABASE is irreversible, cannot run while connected to the target, and FORCE only terminates connections to that target. The runner must save a ledger first, validate an exact generated name, protect postgres/dwh/airflow/metabase/template databases, then drop only ledger-owned resources from the postgres database. [PostgreSQL CREATE DATABASE](https://www.postgresql.org/docs/current/sql-createdatabase.html), [PostgreSQL DROP DATABASE](https://www.postgresql.org/docs/current/sql-dropdatabase.html)

This prevents quality-role data access to protected databases after bootstrap. It does not prevent transient resource contention because one PostgreSQL process still shares CPU/RAM/I/O. The gate must fail if postgres is unavailable; it must not start/reset the main Compose stack.

### Candidate integrity

A hook receives local and remote refs through standard pre-push stdin. It deduplicates non-deletion local SHA values, creates detached worktrees and executes every command there. This means the evidence is for the candidate commit rather than uncommitted editor state.

Git documents that --no-verify bypasses the pre-push hook. A local-only gate prevents normal pushes from that configured checkout; it does not prevent an intentional bypass. [git push](https://git-scm.com/docs/git-push)

Docker bind mounts are read-write unless explicitly read-only. Scanner and test source mounts must therefore carry a read-only flag; logs/artifacts use a separate writable directory. [Docker run mount reference](https://docs.docker.com/reference/cli/docker/container/run/)

## Mandatory controls and evidence

| Phase | Command/evidence | Blocks | Explicit limit |
|---|---|---|---|
| Secret scan | Gitleaks SARIF over pushed candidate range | New valid finding, scanner failure | Unknown patterns, secret outside Git, hook bypass |
| Source SAST | Semgrep local YAML, --error, SARIF | Finding/rule error | No whole-program proof; CE cross-file limits |
| Filesystem scan | Trivy FS with vuln,secret,misconfig explicitly enabled | Finding/tool failure | Only enabled rules/advisories |
| Shell/config | ShellCheck and docker compose config -q | Syntax/config failure | Runtime behavior outside config |
| Dependency SCA | npm audit, pip-audit, Trivy candidate image reports | Blocking known advisory | Zero-day/exploitability unknown |
| Candidate build/unit | API/DLT tests, frontend check/build, image digest | Build/test failure | Untested behavior |
| dbt | dbt parse --no-partial-parse then dbt build run results | Parse/build/test failure | Fixture does not equal production data |
| DLT/dataflow | Seeded MySQL -> generated DLT -> raw -> dbt mart SQL assertions | Load/schema/result failure | Live source data and outage behavior |
| Airflow | list-import-errors plus selected quality fixture run | Import/run failure | All schedules/production side effects |
| Browser | Existing isolated Playwright suite via UI watchdog, artifacts | Journey failure | Untested UX/browser/accessibility |
| Cleanup | Manifest ledger + absence verification | Any resource left or unsafe name | Cannot repair failure automatically |

Semgrep scan is the local CLI flow and --error is required because ordinary scan can return zero despite findings. [Semgrep CLI](https://docs.semgrep.dev/getting-started/cli) Trivy filesystem defaults do not include misconfiguration scanning, so the phase enables it explicitly. [Trivy filesystem scanning](https://trivy.dev/docs/latest/target/filesystem/) dbt parse validates project parsing without a warehouse connection, while dbt build is the actual adapter/data check. [dbt parse](https://docs.getdbt.com/reference/commands/parse) Airflow documents list-import-errors as a suitable pre-commit-style automation check. [Airflow CLI](https://airflow.apache.org/docs/apache-airflow/stable/howto/usage-cli.html)

## Failure behavior and triage

Independent source controls run even if another source control fails, so one push yields the full actionable set. Dependent phases are reported as skipped, never passed. The terminal summary orders: secret/security first, build/import next, dataflow/E2E then cleanup. Every entry includes phase, exit code, artifact path, candidate SHA, and first actionable location. A cleanup failure is high severity and makes the gate fail.

The artifact manifest contains SHA, run id, tool image references, rule/advisory metadata, phase timings, candidate image IDs, resource ledger and cleanup result. It redacts generated credentials, loaded secret values and credential URLs. Artifact, cache, worktree and recovery state are ignored by Git.

## Scope deliberately excluded

- GitLab pipeline, merge protection and remote enforcement.
- A second Postgres quality service, database template clone, long-lived scanner service, SonarQube dashboard or new project dependency.
- Real Navision/MySQL production credential/source probing during every push.
- Claiming compliance certification, complete vulnerability detection, zero data defect or a hard 10–20 minute upper bound.

## Recommendation

Implement exactly the plan at [2026-09-11-local-push-quality-gate.md](../../superpowers/plans/2026-09-11-local-push-quality-gate.md). First deploy and verify the explicit PostgreSQL ACL bootstrap, then runner safety/cleanup tests, then scans/builds, then real dataflow and browser integration, and lastly install the hook. Each task is independently testable and locally committed.
