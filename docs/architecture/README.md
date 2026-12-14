# Architype Living Architecture Portal 🏛️

Chào mừng bạn đến với trung tâm tài liệu kiến trúc trực quan của **`architype`**. Hệ thống sơ đồ được tổ chức theo cấu trúc **Page-Driven Architecture** (tương ứng trực tiếp với từng màn hình và phân hệ trong Web UI) và biên dịch tự động bằng engine **Archify**.

Mọi sơ đồ đều là file **HTML/SVG Standalone 100%** (có đầy đủ tính năng: Dark/Light theme, Zoom/Pan, Trace upstream/downstream, Story player, và Export Share Card).

---

## 🧭 Danh mục Sơ đồ Theo Từng Trang (Page Index)

### 0. Trang Chủ & Tổng Quan (`/`)
*Bức tranh toàn cảnh về hạ tầng, Docker stack, mạng nội bộ và các dịch vụ cốt lõi.*
- [📊 Sơ đồ Kiến trúc Tổng thể (HLA & Docker Topology)](00-overview/system-hla.architecture.html) · *(Nguồn: [JSON](00-overview/system-hla.architecture.json))*
  - **Loại:** `Architecture`
  - **Trọng tâm:** Next.js (3010), FastAPI (8010), Airflow 3 Scheduler (8080), Metabase (3000), PostgreSQL 18 Multi-DB, Volume binds.

---

### 1. Phân Hệ Workspace & Plan/Apply Engine (`/workspace`)
*Quy trình quản lý phiên bản bundle dạng declarative (Terraform-style).*
- [🔄 Chuỗi API Plan, Diff, Apply & Rollback](01-workspace/plan-apply-flow.sequence.html) · *(Nguồn: [JSON](01-workspace/plan-apply-flow.sequence.json))*
  - **Loại:** `Sequence`
  - **Trọng tâm:** `POST /api/plan` (Zipper diff), `POST /api/apply` (Atomic symlink swap `os.replace`), `POST /api/rollback` tức thời.
- [⏳ Vòng Đời Phiên Bản Bundle (Version Lifecycle)](01-workspace/bundle-version.lifecycle.html) · *(Nguồn: [JSON](01-workspace/bundle-version.lifecycle.json))*
  - **Loại:** `Lifecycle`
  - **Trọng tâm:** Máy trạng thái từ Uploaded $\to$ Planned $\to$ Active Current $\to$ Retained History (20 bản) $\to$ GC Purged / Rollback.

---

### 2. Phân Hệ Nạp Dữ Liệu Ingestion (`/dlt` & `/dlt/files`)
*Luồng nạp dữ liệu từ Database/Files và cơ chế cô lập môi trường Test Run.*
- [🌊 Luồng Ingestion & Cô Lập Smoke Test](02-ingestion/dlt-ingest-lineage.dataflow.html) · *(Nguồn: [JSON](02-ingestion/dlt-ingest-lineage.dataflow.json))*
  - **Loại:** `Data Flow`
  - **Trọng tâm:** Production Ingest (`raw` schema, cursor, composite PK) vs Smoke Test (`raw_smoke` schema, `pipelines_dir` tạm tự hủy).
- [⚡ Trình Tự Kích Hoạt Test Run (100 Rows)](02-ingestion/smoke-test-run.sequence.html) · *(Nguồn: [JSON](02-ingestion/smoke-test-run.sequence.json))*
  - **Loại:** `Sequence`
  - **Trọng tâm:** Luồng gọi API $\to$ Airflow task `adhoc_ingest` $\to$ dlt runner $\to$ `raw_smoke` query $\to$ dọn dẹp $\to$ UI Preview.

---

### 3. Phân Hệ Biến Đổi Dữ Liệu dbt (`/dbt`)
*Mô hình hóa dữ liệu 4 tầng chuẩn và cơ chế xem trước an toàn.*
- [📐 Data Lineage 4 Tầng (raw $\to$ staging $\to$ dwh $\to$ mart)](03-transformation/dbt-4layers-lineage.dataflow.html) · *(Nguồn: [JSON](03-transformation/dbt-4layers-lineage.dataflow.json))*
  - **Loại:** `Data Flow`
  - **Trọng tâm:** Biến đổi 4 tầng, trích xuất DAG từ `manifest.json`, PostgreSQL indexes (`btree`, `brin`).
- [🛡️ Luồng Thực Thi Xem Trước Model An Toàn (Safe Preview)](03-transformation/safe-model-preview.sequence.html) · *(Nguồn: [JSON](03-transformation/safe-model-preview.sequence.json))*
  - **Loại:** `Sequence`
  - **Trọng tâm:** Sử dụng `dbt show --limit 5` (tuyệt đối không dùng `dbt --empty` tránh làm rỗng bảng production).

---

### 4. Phân Hệ Điều Phối & Pipelines (`/pipelines`)
*Vòng đời thực thi Task trong Airflow 3 và quy trình chạy batch pipeline.*
- [⚙️ Máy Trạng Thái Task & Retry Loop](04-orchestration/dag-task-state.lifecycle.html) · *(Nguồn: [JSON](04-orchestration/dag-task-state.lifecycle.json))*
  - **Loại:** `Lifecycle`
  - **Trọng tâm:** Vòng đời Task: Scheduled $\to$ Queued $\to$ Running $\to$ Upstream Skip / Retry Backoff $\to$ Success / Failed.
- [🚀 Quy Trình Điều Phối Batch Pipeline Runbook](04-orchestration/batch-pipeline-run.workflow.html) · *(Nguồn: [JSON](04-orchestration/batch-pipeline-run.workflow.json))*
  - **Loại:** `Workflow`
  - **Trọng tâm:** Luồng DAG: `[dlt_sources] >> dbt_build >> refresh_notify` với `trigger_rule="all_done"`.

---

### 5. Phân Hệ Quản Trị Dữ Liệu & Bảo Mật (`/postgres` & `/vectors`)
*Kiến trúc đa database và phân quyền bảo mật 4 Roles trên PostgreSQL 18.*
- [🔒 Phân Quyền 4 Roles & 5 Schemas PostgreSQL 18](05-data-management/postgres-security.architecture.html) · *(Nguồn: [JSON](05-data-management/postgres-security.architecture.json))*
  - **Loại:** `Architecture`
  - **Trọng tâm:** Tách biệt DB `airflow` và DB `dwh`. Phân quyền nguyên tắc đặc quyền tối thiểu: `airflow_user`, `dlt_user`, `dbt_user`, `bi_user`.

---

### 6. Phân Hệ Phục Vụ Báo Cáo BI & Trợ Lý AI (`/dashboards` & `/assistant`)
*Tiêu thụ dữ liệu từ schema mart và cơ chế Text-to-SQL an toàn.*
- [📊 Luồng Phục Vụ Metabase Dashboards](06-serving-and-ai/bi-mart-serving.dataflow.html) · *(Nguồn: [JSON](06-serving-and-ai/bi-mart-serving.dataflow.json))*
  - **Loại:** `Data Flow`
  - **Trọng tâm:** Schema `mart` $\to$ Role `bi_user` (chỉ đọc) $\to$ Metabase Dashboards & Superset SQL Lab.
- [🤖 Luồng RAG & Text-to-SQL Của AI Assistant](06-serving-and-ai/assistant-rag-flow.sequence.html) · *(Nguồn: [JSON](06-serving-and-ai/assistant-rag-flow.sequence.json))*
  - **Loại:** `Sequence`
  - **Trọng tâm:** User Query $\to$ Metadata Catalog & Lineage RAG $\to$ LLM SQL Generation $\to$ Thực thi an toàn qua `bi_user` $\to$ Trả lời biểu đồ.

---

## 🛠️ Hướng dẫn Biên dịch & Cập nhật Sơ đồ

Khi có bất kỳ thay đổi nào trong kiến trúc hoặc luồng dữ liệu, bạn chỉ cần sửa file `.json` tương ứng và chạy:

```bash
# Biên dịch toàn bộ 11 sơ đồ
npm run docs:build

# Hoặc kiểm tra trạng thái engine Archify
npm run docs:doctor
```
