# Design Spec: Page-Driven Architecture Documentation Using Archify

- **Date:** 2026-08-31
- **Status:** Proposed
- **Author:** Antigravity & User

---

## 1. Executive Summary

Dự án `architype` là một Data Platform phức tạp (FastAPI Control Plane, Airflow 3 Task SDK, dlt 1.30, dbt 1.11, PostgreSQL 18, Next.js 16 Web UI). Để giúp kỹ sư và người vận hành dễ dàng tra cứu và hiểu sâu cơ chế hoạt động của từng màn hình, hệ thống tài liệu kiến trúc được quy hoạch theo mô hình **Page-Driven Architecture Documentation** kết hợp với engine **Archify** (Agent Skill).

Tài liệu được phân bổ tương ứng 1:1 với các trang/chức năng chính của Web UI và khai thác đầy đủ **5 loại sơ đồ** của Archify:
- **Architecture**: HLA, Topology, Phân quyền DB/Schemas
- **Workflow**: Quy trình vận hành & CI/CD Pipeline
- **Sequence**: Chuỗi API request/response và tương tác thời gian thực
- **Data Flow**: Luồng dữ liệu, Pipeline Lineage & Ranh giới cô lập
- **Lifecycle**: Máy trạng thái (State machine) của Task, Bundle, và Artifacts

---

## 2. Archify Engine & Tooling

1. **Vị trí cài đặt**: `.agents/skills/archify/` (Agent Skill tự động nhận diện trong workspace).
2. **Cơ chế biên dịch**:
   - Nguồn dữ liệu sơ đồ là file **Typed JSON IR** đặt trong `docs/architecture/<page>/sources/` (hoặc cùng thư mục `*.json`).
   - Lệnh biên dịch chuẩn Showcase:
     ```bash
     node .agents/skills/archify/bin/archify.mjs deliver <type> <input.json> <output.html> --quality showcase
     ```
   - Kết quả xuất ra là các file `.html` **standalone 100%**, có đầy đủ tính năng tương tác (Dark/Light mode, Zoom, Trace Reach upstream/downstream, Path inspection, Story chapter player, Export PNG 1200x630 share card).
3. **NPM Helper Script** trong `package.json`:
   - Bổ sung script `npm run docs:build` để biên dịch toàn bộ các sơ đồ ra file `.html`.

---

## 3. Cấu trúc Thư mục & Phân bổ Sơ đồ Theo Từng Trang

```
docs/architecture/
├── README.md                                  # Cổng điều hướng chính (Architecture Portal & Page Index)
│
├── 00-overview/                               # [Trang: / - Dashboard & System Overview]
│   ├── system-hla.architecture.json
│   └── system-hla.architecture.html           # (Architecture) Toàn cảnh Docker, Ports, Services & Network
│
├── 01-workspace/                              # [Trang: /workspace - Plan & Apply Engine]
│   ├── plan-apply-flow.sequence.json
│   ├── plan-apply-flow.sequence.html          # (Sequence) Chuỗi API: Upload Bundle -> Plan Diff -> Apply -> Rollback
│   ├── bundle-version.lifecycle.json
│   └── bundle-version.lifecycle.html          # (Lifecycle) State machine: Uploaded -> Planned -> Active (Symlink) -> Retained
│
├── 02-ingestion/                              # [Trang: /dlt & /dlt/files - Database & File Sources]
│   ├── dlt-ingest-lineage.dataflow.json
│   ├── dlt-ingest-lineage.dataflow.html       # (Data Flow) Luồng Ingestion dlt -> schema raw vs raw_smoke
│   ├── smoke-test-run.sequence.json
│   └── smoke-test-run.sequence.html           # (Sequence) Test Run 100 dòng, thư mục tạm tự dọn dẹp
│
├── 03-transformation/                         # [Trang: /dbt - dbt Models & Lineage]
│   ├── dbt-4layers-lineage.dataflow.json
│   ├── dbt-4layers-lineage.dataflow.html      # (Data Flow) Biến đổi 4 tầng: raw -> staging -> dwh -> mart
│   ├── safe-model-preview.sequence.json
│   └── safe-model-preview.sequence.html       # (Sequence) Luồng Preview an toàn qua 'dbt show --limit 5'
│
├── 04-orchestration/                          # [Trang: /pipelines - Pipelines & Tasks]
│   ├── dag-task-state.lifecycle.json
│   ├── dag-task-state.lifecycle.html          # (Lifecycle) Task state: Queued -> Running -> Retry -> Terminal
│   ├── batch-pipeline-run.workflow.json
│   └── batch-pipeline-run.workflow.html       # (Workflow) Quy trình Batch: [dlt] >> dbt_build >> refresh_notify (all_done)
│
├── 05-data-management/                       # [Trang: /postgres & /vectors - Postgres & Vectors]
│   ├── postgres-security.architecture.json
│   └── postgres-security.architecture.html    # (Architecture) Phân quyền 4 Roles & 5 Schemas trong Postgres 18
│
└── 06-serving-and-ai/                         # [Trang: /dashboards & /assistant - BI & AI]
    ├── bi-mart-serving.dataflow.json
    ├── bi-mart-serving.dataflow.html          # (Data Flow) Mart schema -> Metabase Dashboard (bi_user read-only)
    ├── assistant-rag-flow.sequence.json
    └── assistant-rag-flow.sequence.html       # (Sequence) AI Chat -> Metadata Catalog RAG & SQL Query
```

---

## 4. Chi tiết Kỹ thuật của Từng Sơ đồ

### 00-overview / `system-hla.architecture`
- **Thành phần**: Next.js 16 Web UI (port 3010), FastAPI Control Plane (port 8010), Airflow 3 Scheduler & Task SDK (port 8080), Metabase BI (port 3000), PostgreSQL 18 Multi-DB (`dwh` và `airflow`), Local bind mounts (`workspace/`, `mock_sources/`).
- **Preserve**: Trực quan hóa ranh giới mạng nội bộ `dwh-net` và các cổng truy cập ngoại vi.

### 01-workspace / `plan-apply-flow.sequence` & `bundle-version.lifecycle`
- **Sequence**: Mô tả request multipart `POST /api/plan` (lưu plan artifact, diff `manifest.json`), `POST /api/apply` (kiểm tra lock/stale, compile sang `build/`, `os.replace` symlink `current`), và `POST /api/rollback/{apply_id}`.
- **Lifecycle**: Trạng thái version từ `Draft` $\to$ `Planned` $\to$ `Applying` $\to$ `Active (current)` $\to$ `Historical (tối đa 20 bản)` $\to$ `Purged by GC`.

### 02-ingestion / `dlt-ingest-lineage.dataflow` & `smoke-test-run.sequence`
- **Data Flow**: Thể hiện 2 luồng: Production Ingestion nạp vào `raw` (hỗ trợ composite PK, incremental cursor) và Smoke Test nạp vào `raw_smoke` với isolation folder `pipelines_dir` tạm.
- **Sequence**: Chi tiết flow `POST /api/test-run` $\to$ Static DAG `adhoc_ingest` $\to$ dlt runner $\to$ `raw_smoke` query $\to$ cleanup $\to$ trả kết quả về UI.

### 03-transformation / `dbt-4layers-lineage.dataflow` & `safe-model-preview.sequence`
- **Data Flow**: 4 tầng `raw` $\to$ `staging` $\to$ `dwh` $\to$ `mart`. Đọc quan hệ downstream từ `manifest.json`, thể hiện các chỉ mục `btree`, `brin` trên PostgreSQL.
- **Sequence**: Flow an toàn `POST /api/dbt/preview` $\to$ Thực thi `dbt show --limit 5` $\to$ Render bảng dữ liệu xem trước mà không làm trống table production.

### 04-orchestration / `dag-task-state.lifecycle` & `batch-pipeline-run.workflow`
- **Lifecycle**: Máy trạng thái Airflow 3 Task: `None` $\to$ `Scheduled` $\to$ `Queued` $\to$ `Running` $\to$ `Upstream_Failed` hoặc `Retry (exponential backoff)` $\to$ `Success / Failed`.
- **Workflow**: Runbook điều phối batch: Ingest song song nhiều nguồn dlt $\to$ Chạy `dbt build` (bao gồm model + test) $\to$ `refresh_notify` với `trigger_rule="all_done"`.

### 05-data-management / `postgres-security.architecture`
- **Architecture**: Mô tả cơ chế phân quyền bảo mật PostgreSQL 18:
  - `airflow_user`: Quản lý metadata DB `airflow`.
  - `dlt_user`: Ghi vào schema `raw` và `raw_smoke`.
  - `dbt_user`: Đọc schema `raw`, ghi schema `staging`, `dwh`, `mart`.
  - `bi_user`: Chỉ đọc (SELECT only) trên schema `mart`.

### 06-serving-and-ai / `bi-mart-serving.dataflow` & `assistant-rag-flow.sequence`
- **Data Flow**: Tiêu thụ dữ liệu phân tích từ schema `mart` qua Metabase Dashboards.
- **Sequence**: Tương tác AI Assistant: Nhận câu hỏi tự nhiên $\to$ Tìm kiếm Catalog Schema/Lineage $\to$ Sinh SQL an toàn $\to$ Trả lời người dùng.

---

## 5. Tiêu chuẩn Kiểm thử & Hoàn thiện (Verification Gate)

1. **Schema & Layout Validation**: Tất cả 11 file `.json` phải vượt qua kiểm tra nghiêm ngặt `archify validate <type> <json> --quality showcase --json` không có lỗi layout collision hoặc đè nhãn.
2. **Atomic Deliver**: Tất cả 11 file `.html` được build ra thành công và có thể mở độc lập trên trình duyệt.
3. **Portal README.md**: Tạo trang mục lục `docs/architecture/README.md` với link trực tiếp, mô tả ngắn gọn và hướng dẫn chi tiết cho từng sơ đồ.
4. **Visual Evidence**: Tương tác kiểm tra trực quan các sơ đồ đã render trong trình duyệt.
