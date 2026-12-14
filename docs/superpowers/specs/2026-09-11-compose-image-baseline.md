# Docker Compose Image Baseline — 2026-09-11

## Goal

Set a free/open-source, on-premise image baseline for the main Docker Compose stack that remains supported and compatible with the current Archetype platform and future feature work.

Mock source images under `mock_sources/docker-compose.yml` are explicitly out of scope.

## Approved baseline

| Area | Image/version |
| --- | --- |
| Airflow control/task runtime | `apache/airflow:3.3.1-python3.13` |
| PostgreSQL + pgvector | `pgvector/pgvector:0.8.6-pg18-trixie` |
| Init helper | `alpine:3.24.1` |
| Platform API and demo seeder base | `python:3.13.15-slim-bookworm` |
| Frontend build/runtime base | `node:24.21.0-alpine3.24` |
| Metabase | `metabase/metabase:v0.63.17` |
| Prometheus | `prom/prometheus:v3.13.3` (LTS) |
| Loki | `grafana/loki:3.7.7` |
| Alloy | `grafana/alloy:v1.19.2` |
| Grafana OSS | `grafana/grafana:13.2.1` |
| PostgreSQL exporter | `quay.io/prometheuscommunity/postgres-exporter:v0.20.1` |
| StatsD exporter | `prom/statsd-exporter:v0.31.0` |
| cAdvisor | `ghcr.io/google/cadvisor:v0.60.5` |

## Compatibility decisions

- Airflow remains on Python 3.13 because the current Airflow/dlt/dbt stack is validated there; Python 3.14 remains outside this migration.
- PostgreSQL remains major version 18 with the explicit Trixie pgvector image; the custom local image is tagged `archetype-postgres:18-pgvector0.8.6`.
- Prometheus uses the supported LTS line instead of the newest short-lived minor line.
- Loki uses 3.7.x because CVE-2026-21729 is fixed from 3.7.0; 3.6.x is not sufficient for this baseline.
- Grafana uses the current OSS 13.2 line for current feature support; the image must remain `grafana/grafana`, not an Enterprise image.
- StatsD exporter 0.31.0 is safe for the current stack because no legacy mapping configuration is mounted.
- cAdvisor moves from the legacy GCR path to the upstream GHCR path.
- Python 3.13 and Node 24 are the application runtime baselines; Node 20 is EOL.

## License boundary

The upstream images are free/open-source projects: Apache Airflow, PostgreSQL, pgvector, Alpine, Python, Node.js, Prometheus, Alloy, exporters and cAdvisor. Grafana, Loki and Metabase use AGPL-licensed OSS editions and remain free for on-premise use. The custom `archetype/*` images are project-built images whose effective license is governed by this repository and their bundled dependencies. Platform application tags `archetype/platform-api:0.2.0` and `archetype/platform-web:0.2.0` are local release labels, not upstream licensing claims.

## Verification requirements

- `docker compose config --quiet` must pass.
- Every approved external tag must resolve in its registry.
- Custom images must rebuild from the approved base tags.
- The current Alloy, Prometheus and Grafana provisioning configs must remain syntactically valid.
- No mock source image is changed by this work.
