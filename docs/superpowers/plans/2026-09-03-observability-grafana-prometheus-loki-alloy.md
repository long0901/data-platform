# Kế hoạch: Observability Stack cho Archetype

**Trạng thái:** Draft — chờ review trước khi triển khai  
**Ngày:** 2026-09-03  
**Phạm vi:** Docker Compose, metrics/logging của Platform API, Airflow, PostgreSQL và dashboard/alert Grafana.  
**Ngoài phạm vi baseline:** tracing Tempo và full distributed observability.

## 1. Quyết định kiến trúc

Triển khai baseline observability self-hosted theo mô hình:

```text
                         Grafana :3030
                    dashboards, Explore, alerting
                    /             |             \
                   /              |              \
      Prometheus                  Loki            Tempo (phase sau)
      metrics TSDB                logs                 traces
          ^                         ^                      ^
          | scrape                 | push                 | OTLP
          |                         |                      |
  ┌───────┴─────────────────────────┴──────────────────────┴───────┐
  │                      Grafana Alloy                              │
  │ Docker logs + airflow_logs + optional OTLP receiver             │
  └────────────────────────────────────────────────────────────────┘
          ^                  ^                       ^
          |                  |                       |
  FastAPI /metrics   postgres-exporter       Airflow StatsD exporter
                                                (hoặc OTLP ở phase 2)
          ^                  ^                       ^
          └──────────── Docker Compose services ──────┘
```

### 1.1 Thành phần được chọn

| Thành phần | Vai trò | Quyết định |
| --- | --- | --- |
| Grafana | Dashboard, Explore, datasource, alerting | Bắt buộc |
| Prometheus | Thu thập/lưu metrics local, rule evaluation | Bắt buộc |
| Loki | Thu thập/truy vấn logs | Bắt buộc |
| Grafana Alloy | Collector Docker logs, `airflow_logs`, và nền tảng OTLP | Bắt buộc |
| postgres-exporter | Metrics PostgreSQL qua monitoring role tối thiểu quyền | Bắt buộc |
| statsd-exporter | Chuyển Airflow StatsD metrics sang Prometheus | Bắt buộc ở baseline |
| cAdvisor | CPU/RAM/restart/container runtime metrics | Nên có |
| Alertmanager | Routing alert phức tạp | Chưa cần; dùng Grafana Alerting trước |
| Tempo | Distributed traces | Phase tùy chọn sau baseline |
| Promtail | Log collector cũ | **Không dùng**; đã EOL |
| Mimir/Thanos | Metrics distributed/long retention | Không dùng ở single-host Phase 1 |

Grafana Alloy thay Promtail: Promtail đã end-of-life ngày 2026-03-02. Alloy hỗ trợ Docker discovery/log source, Loki pipeline và OTLP nên không cần thêm agent/collector riêng trong baseline.

### 1.2 Ranh giới sản phẩm

- Grafana là **Observability Studio riêng**, mở qua `http://localhost:3030` (hoặc `GRAFANA_PUBLIC_URL`), không iframe vào Archetype.
- Archetype UI chỉ hiển thị health summary tối giản và liên kết `Open Grafana ↗`, tương tự vai trò Metabase Studio.
- Mọi service monitoring nằm trong profile Docker Compose `monitoring`; stack thường ngày không bị tăng tài nguyên.
- Chỉ Grafana được bind loopback. Prometheus, Loki, Alloy, exporters không mở host port.

## 2. Mục tiêu và non-goals

### Mục tiêu

1. Phát hiện sớm platform/API/database/container lỗi hoặc quá tải.
2. Chẩn đoán pipeline dlt/dbt/Airflow lỗi từ dashboard → log liên quan.
3. Theo dõi SLI vận hành và pipeline: request success/latency, DAG success/duration, ingest row/load metrics, dbt result, Postgres health.
4. Có provisioning tái lập được từ Git: datasource, dashboard, alert rule; không cấu hình tay qua UI là nguồn chuẩn duy nhất.
5. Giữ footprint phù hợp single-host Docker Compose và không làm chậm task runtime.

### Non-goals baseline

- Không thay Airflow UI bằng Grafana.
- Không thay Metabase cho business analytics.
- Không ingest PII/payload/bí mật vào labels hoặc log store.
- Không làm tracing phân tán/Tempo trước khi metrics và logs có SLI thực dùng.
- Không dùng Mimir/Thanos/Kafka/object storage cho một host đơn lẻ.

## 3. Deployment topology và security

### 3.1 Docker Compose profile

Thêm vào `docker-compose.yml` với `profiles: ["monitoring"]`:

- `grafana`
- `prometheus`
- `loki`
- `alloy`
- `postgres-exporter`
- `statsd-exporter`
- `cadvisor`

Khởi động:

```bash
docker compose --profile monitoring up -d
docker compose --profile monitoring ps
```

Tắt riêng monitoring không ảnh hưởng data platform:

```bash
docker compose --profile monitoring stop grafana prometheus loki alloy postgres-exporter statsd-exporter cadvisor
```

### 3.2 Network, ports và access

| Service | Host port | Chính sách |
| --- | --- | --- |
| Grafana | `127.0.0.1:${GRAFANA_PORT:-3030}:3000` | Chỉ loopback; login bắt buộc |
| Prometheus | Không expose | Chỉ Grafana/network nội bộ query |
| Loki | Không expose | Chỉ Grafana/Alloy network nội bộ query/write |
| Alloy | Không expose | Chỉ collector nội bộ |
| Exporters/cAdvisor | Không expose | Prometheus scrape nội bộ |

- Tất cả service tham gia `airflow-net` hiện có.
- `GRAFANA_ADMIN_PASSWORD` bắt buộc từ `.env`; không có default credential trong compose/file provisioning.
- Không hard-code datasource passwords, Slack/webhook token hoặc database credentials trong Git.
- Grafana datasource provisioning dùng env expansion/secret file; các config checked-in chỉ chứa placeholder.
- Alloy Docker socket là quyền nhạy cảm. Chỉ mount read-only cho local single-host; document rõ quyền này. Với production nhiều host, chạy collector do hạ tầng quản lý thay vì container app-level có socket.
- Không gắn label có cardinality cao: request ID, user ID, DAG run ID, load ID, table row ID, stack trace, SQL hoặc query text không được là Loki/Prometheus label.

### 3.3 Persistent storage, retention và limits

Tạo volumes độc lập:

- `prometheus_data`
- `loki_data`
- `grafana_data`
- `alloy_positions`

Baseline local:

| Store | Retention | Ghi chú |
| --- | --- | --- |
| Prometheus | 15 ngày | local TSDB, review theo disk thực tế |
| Loki | 7 ngày | filesystem, compactor/retention bật rõ ràng |
| Grafana | persistent | user preferences, alert state; provisioning vẫn là nguồn chuẩn |
| Alloy position | persistent | restart không đọc lặp log Docker/file |

Mỗi service có `mem_limit`, CPU quota hợp lý và logging rotation. Không expose Prometheus/Loki làm public service. Nếu log rate/disk tăng, giảm retention hoặc chuyển remote managed backend; không tự động mở rộng distributed Loki.

### 3.4 Quản trị tài nguyên hai tầng (Two-Tier Resource Governance)

Mỗi máy/server có cấu hình RAM/CPU khác nhau. Để tránh việc phải sửa code hoặc cấu trúc `docker-compose.yml`, kiến trúc phân tách rõ hai tầng cấu hình:

```text
1. Docker service limits
   → Áp dụng theo từng máy/server, thông qua biến môi trường (.env file).
   → Cấu trúc compose dùng fallback mặc định an toàn.

2. WSL2 VM ceiling
   → Chỉ áp dụng cho máy Windows/WSL2, thông qua %UserProfile%\.wslconfig.
   → Là trần tổng cho toàn bộ VM Linux, không áp dụng cho Linux server thật.
```

Trong `docker-compose.yml`, toàn bộ quotas tài nguyên của monitoring stack sử dụng biến môi trường có giá trị mặc định:

```yaml
prometheus:
  profiles: ["monitoring"]
  mem_limit: ${PROMETHEUS_MEM_LIMIT:-512m}
  cpus: ${PROMETHEUS_CPUS:-0.50}

loki:
  profiles: ["monitoring"]
  mem_limit: ${LOKI_MEM_LIMIT:-384m}
  cpus: ${LOKI_CPUS:-0.35}

grafana:
  profiles: ["monitoring"]
  mem_limit: ${GRAFANA_MEM_LIMIT:-256m}

alloy:
  profiles: ["monitoring"]
  mem_limit: ${ALLOY_MEM_LIMIT:-128m}
```

File mẫu `monitoring.env.example` được lưu trong repository để lập trình viên copy thành `.env.monitoring` local:

```dotenv
PROMETHEUS_MEM_LIMIT=512m
PROMETHEUS_CPUS=0.50
LOKI_MEM_LIMIT=384m
LOKI_CPUS=0.35
GRAFANA_MEM_LIMIT=256m
ALLOY_MEM_LIMIT=128m
```

Khi chạy trên máy có RAM khác nhau:
- **Profile 8 GB WSL2 / Laptop dev:** Monitoring giữ mức tối thiểu tổng ~1 GB.
- **Profile 32 GB Linux Server:** Tăng RAM Prometheus/Loki để tăng buffer và retention.
Áp dụng quota nhanh chóng khi recreate:
```bash
docker compose --env-file .env.monitoring --profile monitoring up -d --force-recreate
```

## 4. Signals cần thu thập

### 4.1 Platform API metrics

**Hiện trạng:** Platform API chưa có endpoint `/metrics`; cần thêm instrument Prometheus trước khi Prometheus scrape được meaningful data.

Expose `/metrics` nội bộ, tránh auth token nếu chỉ network nội bộ; endpoint không public host port. Tối thiểu:

- `http_server_requests_total{route,method,status_class}`
- `http_server_request_duration_seconds` histogram theo route template, không theo raw URL/query string.
- `http_server_in_flight_requests`
- `platform_plan_total{outcome}`
- `platform_apply_total{outcome}` và `platform_apply_duration_seconds`
- `vector_sync_total{profile,outcome}` và duration/count (chỉ profile slug, giới hạn cardinality)
- dependency health/latency cho Postgres, Airflow REST, Metabase ở mức aggregate.

Không ghi API token, user input, SQL, raw exception message hoặc URL query vào labels.

### 4.2 PostgreSQL metrics

`postgres-exporter` dùng role `monitoring_user` riêng:

- chỉ `CONNECT`, `pg_monitor`/quyền tối thiểu cần thiết;
- không dùng `postgres`, `platform_user`, `dbt_user`, `dlt_user`, hoặc `bi_user`;
- credential chỉ từ `.env`/secret management.

Metrics/cảnh báo tối thiểu:

- availability, connection usage, transaction rate;
- locks/deadlocks, long-running transaction;
- cache hit, checkpoints, WAL/disk pressure;
- database/schema/table size ở aggregate;
- replication chỉ khi kiến trúc có replica.

### 4.3 Airflow và pipeline metrics

Baseline dùng `statsd-exporter`:

```text
Airflow 3.3 → StatsD :8125/UDP → statsd-exporter /metrics → Prometheus
```

Airflow image phải có extra/package StatsD cần thiết và cấu hình metrics phù hợp. Chỉ allow-list metric prefixes liên quan scheduler, dagrun, task instance, executor, pool để tránh cardinality vô ích.

Dashboard pipeline kết hợp:

- Airflow task/DAG success, failed, retry, queue time, duration;
- dlt rows/bytes/load duration/error từ `raw._dlt_load_metrics`;
- dbt build/test outcome và duration từ Airflow task/event có sẵn;
- freshness/source-specific metrics chỉ khi có query/exporter controlled, không scrape database per-table tùy ý.

Khi cần tracing sau này, Airflow 3.3 hỗ trợ OpenTelemetry; dùng Alloy OTLP receiver thay vì dựng collector thứ hai.

### 4.4 Container runtime metrics

`cAdvisor` export:

- container CPU/memory/network/filesystem;
- restart/OOM signal khi có;
- đặc biệt theo dõi `airflow-scheduler` vì LocalExecutor chạy dlt/dbt task trực tiếp trong scheduler container.

### 4.5 Logs

Alloy có hai nguồn bắt buộc:

1. `loki.source.docker` + Docker discovery cho stdout/stderr container.
2. `loki.source.file` mount read-only `airflow_logs` để giữ task logs file-based, gồm dlt/dbt detail không đảm bảo đi ra container stdout.

Standard labels tối thiểu:

- `service`
- `compose_project`
- `container`
- `environment`
- `level` chỉ khi parse được ổn định.

Pipeline logs:

- parse JSON/logfmt nếu hợp lệ;
- redaction trước gửi Loki cho password, bearer token, API key, connection URI;
- multiline traceback hợp nhất để dễ đọc;
- không label `dag_id`, `run_id`, `task_id` nếu có thể tạo cardinality lớn; giữ chúng trong body/structured fields.

## 5. Datasource, dashboards và alerts

### 5.1 Grafana provisioning

Trong `monitoring/grafana/provisioning/` provision:

- Prometheus datasource mặc định;
- Loki datasource;
- dashboards từ JSON checked-in;
- folders: `Platform`, `Pipelines`, `PostgreSQL`, `Logs`;
- Grafana Alerting contact point/routing chỉ qua env/secret reference.

Dashboard JSON lưu Git; chỉnh sửa dashboard qua Grafana phải export/cập nhật lại file trong cùng change set.

### 5.2 Dashboard baseline

1. **Platform Overview**: API availability/p95/5xx, Postgres health, container CPU/RAM/restarts, Metabase/Airflow dependency health.
2. **Airflow & Pipelines**: DAG/task success/failure/retry/duration, active queue/pool, dlt/dbt runtime, load metrics.
3. **PostgreSQL**: connections, locks, transaction/cache, disk/database size, slow/long transaction.
4. **Logs Explorer**: saved queries theo service; links dashboard panel → Loki query với time range/context.
5. **Vector Operations**: profile sync outcome/duration/coverage/error nếu metrics đã được instrumented.

### 5.3 Alert baseline

Alert qua Grafana Alerting, ban đầu gửi UI/in-app contact point hoặc webhook do user cấu hình:

| Alert | Điều kiện khởi đầu | Mức |
| --- | --- | --- |
| Platform API unavailable | target down > 2 phút | critical |
| Postgres unavailable | exporter/DB down > 1 phút | critical |
| Airflow task/DAG failures | có failure mới trong 15 phút | warning/critical theo pipeline |
| Pipeline backlog | queue/active task vượt threshold đã chốt | warning |
| API 5xx | error ratio vượt baseline trong 10 phút | warning |
| API latency | p95 vượt SLO trong 10 phút | warning |
| DB saturation | connections/disk/locks vượt threshold | warning |
| Container pressure | OOM/restart hoặc memory > 90% sustained | warning |
| Log error surge | rate error tăng bất thường theo service | warning |

Threshold là initial guardrail, phải review sau dữ liệu vận hành thật; không coi là SLO chính thức ngay từ ngày đầu.

## 6. Phase triển khai

### Phase A — Foundation Compose và provisioning

1. Tạo `monitoring/`:
   - `prometheus/prometheus.yml`, `rules/*.yml`;
   - `loki/config.yml`;
   - `alloy/config.alloy`;
   - `grafana/provisioning/datasources`, `dashboards`, `alerting`;
   - dashboard JSON source-controlled.
2. Thêm monitoring profile và persistent volumes vào compose.
3. Pin image versions sau khi kiểm CVE/changelog ở thời điểm triển khai; không copy các pin cũ trong brainstorm một cách mù quáng.
4. Add healthcheck, resource limit, logging rotation, no host exposure ngoại trừ Grafana loopback.
5. Verify `docker compose up -d` không khởi động monitoring và `--profile monitoring` khởi động full stack idempotently.

**Acceptance:** Grafana login được; Prometheus/Loki datasource healthy; restart không mất datasource/dashboard/position.

**Commit:** `feat(observability): add monitoring compose profile and provisioning`

### Phase B — Metrics instrumentation và scrape targets

1. Thêm FastAPI `/metrics` đúng naming/cardinality policy.
2. Tạo `monitoring_user` + postgres-exporter config/secret handling.
3. Cấu hình Airflow StatsD và statsd-exporter; kiểm tra dependency/package trong Airflow image trước khi bật.
4. Thêm cAdvisor scrape; xác nhận target health trong Prometheus.
5. Chỉ scrape service targets qua Docker network aliases, không thêm host port để scrape.

**Acceptance:** Prometheus có metrics API, Postgres, Airflow và container runtime; không lộ secret/PII trong metric label.

**Commit:** `feat(observability): instrument platform and pipeline metrics`

### Phase C — Logs với Alloy và correlation

1. Alloy collect Docker stdout/stderr và `airflow_logs` file volume.
2. Parse/redact/multiline test với Platform API exception, Airflow task failure, dlt/dbt output.
3. Provision Loki datasource + Explore saved queries/dashboard links.
4. Kiểm tra Alloy restart không duplicate log do positions volume.

**Acceptance:** bắt được một dlt/dbt/Airflow failure từ Grafana Explore và lọc được theo service/time range không có sensitive data.

**Commit:** `feat(observability): collect platform and task logs with alloy`

### Phase D — Dashboard, alert và runbook

1. Tạo năm dashboard baseline.
2. Tạo Grafana alert rules/contact point test non-production.
3. Viết `docs/` runbook cho từng alert: signal, impact, query/log link, triage và safe remediation.
4. Add một health summary + external `Open Grafana ↗` tại Archetype UI; không iframe Grafana.

**Acceptance:** mô phỏng API error, failed Airflow task, DB connection issue và chứng minh dashboard + alert + log triage hoạt động.

**Commit:** `feat(observability): add dashboards alerts and operational runbooks`

### Phase E — Dynamic Resource Quotas, `.env.monitoring` & Sizing Guide

Quản trị linh hoạt tài nguyên theo từng máy/server mà không sửa đổi cấu trúc mã nguồn:

1. **Chuẩn hóa biến quota trong `docker-compose.yml`**:
   - Sử dụng cú pháp `${VAR:-default}` cho `mem_limit` và `cpus` của tất cả monitoring services (`prometheus`, `loki`, `grafana`, `alloy`, `cadvisor`, `postgres-exporter`, `statsd-exporter`).
2. **Tạo file mẫu `monitoring.env.example`**:
   - Khai báo các cấu hình tài nguyên gợi ý cho máy phát triển (baseline 1 GB tổng).
   - Thêm `.env.monitoring` vào `.gitignore`.
3. **Tài liệu hướng dẫn tinh chỉnh (Sizing Guide)**:
   - **Tầng 1 (Docker Limits):** Hướng dẫn copy `cp monitoring.env.example .env.monitoring` và điều chỉnh tăng/giảm theo dung lượng RAM máy vật lý; lệnh khởi chạy với `--env-file .env.monitoring`.
   - **Tầng 2 (WSL2 VM Ceiling):** Hướng dẫn cấu hình `C:\Users\<user>\.wslconfig` (ví dụ `memory=8GB`, `processors=4`) làm trần tài nguyên tổng cho toàn bộ VM Linux trên Windows. Phân định rõ `.wslconfig` chỉ dành cho máy Windows, không áp dụng cho server Linux thật.
4. **Kiểm tra xác thực quota**:
   - Chạy lệnh `docker stats` và `docker inspect` kiểm tra `MemoryLimit` thực tế của container khớp với giá trị trong `.env.monitoring`.

**Acceptance:** `docker stats` hiển thị đúng `mem_limit` được nạp từ `.env.monitoring`; khởi động lại với `--force-recreate` áp dụng quota chuẩn xác.

**Commit:** `feat(observability): add dynamic resource quotas and monitoring env configuration`

### Phase F — Optional tracing với Tempo

Chỉ bắt đầu khi Phase A–E đã có user/use case thực tế.

1. Add Tempo và Alloy OTLP receiver, không collector riêng.
2. Instrument Platform API request/span cho Postgres, Airflow REST, Plan/Apply; propagate trace ID vào structured logs.
3. Nếu Airflow image đã có extra `otel`, cấu hình OTLP theo Airflow 3.3; nếu không, giữ StatsD metrics baseline.
4. Grafana links metrics → trace → log.

**Acceptance:** trace một request Platform API qua dependency calls, thấy trace ID trong log tương ứng; overhead nằm trong budget đã chốt.

**Commit:** `feat(observability): add optional distributed tracing`

## 7. Kiểm thử và visual evidence

1. Validate config trước runtime: Prometheus config check, Loki/Alloy config check, Grafana provisioning parse.
2. Compose smoke test cho default stack và monitoring profile.
3. Integration tests:
   - target scrape health;
   - FastAPI metric increments;
   - Airflow StatsD metric xuất hiện;
   - Postgres exporter restricted role hoạt động;
   - Docker + `airflow_logs` log xuất hiện ở Loki;
   - redaction không leak secret.
4. Browser E2E theo `AGENTS.md` sau thay đổi UI:
   - Open Grafana external link;
   - Grafana dashboard load;
   - Explore query xem log task failed;
   - capture screenshot vào `docs/e2e-evidence/`.
5. Kết quả test, screenshots và dashboard JSON phải nằm trong cùng change set; commit local sau mỗi phase, không push.

## 8. Điểm review bắt buộc trước khi code

1. Retention/disk/RAM budget cho host WSL hiện tại.
2. Kênh alert và ownership/on-call (nếu chưa có, chỉ enable visual alert trong Grafana).
3. Có chấp nhận Alloy read-only Docker socket ở local không; production topology khác sẽ cần collector host-level.
4. Danh sách SLI/SLO pipeline thật sự quan trọng, nhất là threshold Airflow, Postgres và API.
5. Có cần Tempo không; default là **không** cho đến sau baseline.

## 9. Definition of done

1. `docker compose up -d` giữ nguyên footprint không monitoring; profile bật/tắt idempotently.
2. Grafana có datasource/dashboard được provision tự động, không cần setup tay.
3. Prometheus nhận metrics meaningful từ FastAPI, Airflow, Postgres và containers.
4. Loki có Docker logs và Airflow task logs, redaction hoạt động.
5. Alert quan trọng có rule + runbook + thử nghiệm triage.
6. Không host-expose collector/database, không hard-code credentials, không ingest high-cardinality/sensitive labels.
7. Có integration evidence và browser screenshot evidence trước khi hoàn thành.
