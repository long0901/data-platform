# Implementation Plan: Pgvector Hybrid Control Plane

**Ngày:** 2026-08-27  
**Trạng thái:** Proposed — chờ phê duyệt trước khi triển khai  
**Phạm vi:** PostgreSQL Studio (`/postgres`), Vector Search (`/vectors`), FastAPI AI API, PostgreSQL `ai` schema và declarative bundle.

## 1. Quyết định kiến trúc

Triển khai mô hình **Hybrid** với một nguồn dữ liệu quản trị chung và hai trải nghiệm người dùng có trách nhiệm khác nhau:

| Khu vực | Trách nhiệm | Không làm |
| --- | --- | --- |
| `/postgres` | Catalog/DDL/preview native cho mọi relation PostgreSQL, bao gồm nhận diện kiểu và index vector | Sinh embedding, semantic search, benchmark hay đồng bộ dữ liệu AI |
| `/vectors` | Khai thác và vận hành các vector collection đã được đăng ký: semantic search, trạng thái đồng bộ và chỉ số vector index | Trở thành trình duyệt schema/DDL thứ hai |
| `/assistant` | Text-to-SQL/RAG hội thoại, tái sử dụng retrieval service và có deep-link tới `/vectors` | Chứa toàn bộ giao diện vận hành vector |

`/vectors` là một route riêng trong nhóm sidebar **AI & SERVING**, đặt ngay sau `/assistant`. Một kết quả ở `/vectors` phải liên kết về relation gốc ở `/postgres?schema=<schema>&table=<table>`; Assistant có thể mở lại truy vấn semantic search qua URL query parameters. Không tạo một Vector DB, queue hay service mới: PostgreSQL 18 + `pgvector` tiếp tục là nền tảng duy nhất.

## 2. Mục tiêu và ngoài phạm vi

### Mục tiêu MVP

1. Postgres Studio hiển thị an toàn cột `vector(n)` và index HNSW/IVFFlat.
2. Người dùng được phân quyền có thể chọn một collection đã đăng ký, nhập văn bản, nhận top-K kết quả cosine cùng nguồn dữ liệu có thể truy vết.
3. Người vận hành thấy khả năng truy vấn, dimension, số vector, index, thời điểm sync thành công gần nhất và lỗi gần nhất của từng collection.
4. Metadata của dbt models và dlt sources được sync idempotent vào `ai.schema_metadata_embeddings` qua backend; không có API key/provider secret trên browser.
5. Mọi query đọc dữ liệu nghiệp vụ vẫn dùng user context/RLS, timeout, limit và quyền PostgreSQL hiện có.

### Ngoài phạm vi MVP

- Cho phép người dùng tự tạo/xóa vector index từ UI.
- Benchmark HNSW/IVFFlat tự động hoặc thay đổi GUC toàn cục (`hnsw.ef_search`) từ browser.
- Sinh/cập nhật embedding đồng bộ trong request của semantic search.
- Tự động vector hóa mọi cột `vector` tìm thấy trong catalog.
- Multi-modal embedding, upload tài liệu, re-ranking LLM, hay thay thế Assistant hiện có.

## 3. Hiện trạng cần giữ tương thích

- PostgreSQL image đã cài `pgvector`; extension hiện được đặt tại schema `ai` và schema khởi tạo có `ai.schema_metadata_embeddings`, HNSW cosine index và `ai.query_history`.
- Backend đã có `AIService`, provider abstraction, guardrail Text-to-SQL và `/api/ai/query`, `/api/ai/sync-embeddings`, `/api/ai/history`.
- `sync_schema_embeddings` hiện xóa rồi chèn theo `resource_name`; cần nâng cấp thành upsert theo collection và resource identity, không làm mất bản ghi khi sync thất bại giữa chừng.
- `/postgres` đã có Schema/Preview/DDL tabs và catalog API; tận dụng API này, không dựng catalog PostgreSQL riêng.

## 4. Data contract và PostgreSQL migrations

### 4.1 Quy ước vector native

- Nhận diện cột vector bằng `data_type = 'USER-DEFINED'` cùng `udt_name = 'vector'`, và lấy dimension từ `format_type(a.atttypid, a.atttypmod)` (ví dụ `vector(1536)`). Không suy luận dimension từ giá trị row.
- Nhận diện index vector từ `pg_index`, `pg_class`, `pg_am`, `pg_opclass`, `pg_get_indexdef`; hiển thị chính xác access method (`hnsw`/`ivfflat`), opclass, tham số `WITH (...)`, trạng thái valid và kích thước qua `pg_relation_size`.
- Giá trị vector chỉ được trả về dạng summary trong table preview: `{ kind: "vector", dimensions: 1536, is_null: false }`. Endpoint inspect riêng chỉ trả về tối đa 32 phần tử đầu, `l2_norm`, `min`, `max`; tuyệt đối không gửi toàn vector mặc định.

### 4.2 Registry collection

Tạo bảng `ai.vector_collections`. Đây là allow-list duy nhất cho `/vectors`; collection không đăng ký vẫn được Postgres Studio quan sát nhưng không thể semantic-search từ UI.

| Cột | Kiểu | Ý nghĩa |
| --- | --- | --- |
| `id` | `uuid` | Khóa collection |
| `slug` | `text unique` | Định danh URL/API ổn định, ví dụ `schema-metadata` |
| `display_name`, `description` | `text` | Nhãn và mô tả UI |
| `relation_schema`, `relation_name`, `embedding_column` | `name` | Relation/cột embedding đã kiểm tra tồn tại |
| `id_column` | `name` | Khóa định danh kết quả |
| `content_column` | `name nullable` | Nội dung preview an toàn; metadata-only collection có thể dùng `content` |
| `metadata_columns` | `jsonb` | Danh sách cột cho card kết quả, không chứa SQL thô |
| `embedding_provider`, `embedding_model`, `dimensions` | `text`, `text`, `integer` | Contract embedding, dimension là bắt buộc |
| `distance_metric` | enum/check | MVP chỉ `cosine`; thiết kế mở cho `l2`, `inner_product` |
| `index_name` | `name nullable` | Index dự kiến để health check, không là nguồn query SQL |
| `rls_mode` | enum/check | `inherit_relation` hoặc `metadata_admin_only` |
| `is_enabled` | `boolean` | Công tắc phục vụ |
| audit fields | timestamps + actor | Truy vết thay đổi |

Khai báo registry là một document mới trong `workspace/` (ví dụ kind `vector_collection`) và đi qua `POST /api/plan` → review zipper diff → `POST /api/apply`. Apply engine mới là nơi materialize/upsert registry; UI vận hành không ghi trực tiếp registry production.

### 4.3 Metadata embedding lifecycle

- Bổ sung `collection_slug`, `source_fingerprint`, `embedding_model`, `embedding_dimensions`, `sync_run_id`, `last_embedded_at` vào `ai.schema_metadata_embeddings`.
- Thay unique identity bằng `UNIQUE (collection_slug, resource_type, resource_name)`. Dùng `INSERT ... ON CONFLICT ... DO UPDATE` trong một transaction; chỉ update embedding khi `source_fingerprint` hoặc model/dimension đổi.
- Lưu run-level telemetry tại `ai.embedding_sync_runs`: collection, trạng thái, started/finished, scanned/upserted/skipped/failed, lỗi đã sanitize. Các hàng vector không hợp lệ phải khiến run fail rõ ràng và giữ lần sync thành công trước đó.
- Provider trả vector có dimension khác registry phải bị từ chối trước khi ghi database. Đổi model/dimension là thay đổi contract: yêu cầu migration/re-embed toàn collection, không update từng phần.

### 4.4 Index và quyền

- Migration tạo `CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA ai`; xác nhận image PostgreSQL 18 có extension trước khi apply.
- `ai.vector_collections` và telemetry không được mở quyền ghi cho `bi_user`. Backend service identity là writer; `bi_user` chỉ đọc các collection/kết quả được cấp phép.
- Không xây dynamic SQL bằng chuỗi người dùng. Backend resolve `slug` từ registry, quote identifier bằng `psycopg2.sql.Identifier`, bind embedding/top-K bằng parameter.
- Không expose `ai` schema như một ngoại lệ RLS. Với `inherit_relation`, query dùng transaction `SET LOCAL app.user_id` và role/connection policy hiện có; với metadata-only collection, authorization được backend kiểm tra trước query.

## 5. API contract

Tất cả endpoint có `check_token`, audit log và response error chuẩn. `user_id` không được tin từ payload khi authentication đã cung cấp identity; chỉ cho impersonation trong môi trường dev/test bằng feature flag admin rõ ràng.

| Endpoint | Mục đích | Quy tắc chính |
| --- | --- | --- |
| `GET /api/vectors/collections` | Danh sách collection mà caller được xem | Không trả config/secret nội bộ |
| `GET /api/vectors/collections/{slug}` | Chi tiết và health snapshot | `404` nếu disabled hoặc không được cấp quyền |
| `POST /api/vectors/search` | Semantic search | `{collection_slug, query, top_k: 1..50}`; backend sinh embedding, validate dimension, query bound parameter; trả `score`, `distance`, `record_id`, `preview`, `source_relation` |
| `GET /api/vectors/collections/{slug}/sync-runs` | Lịch sử sync monitor | Pagination, 30 run mặc định |
| `POST /api/ai/sync-embeddings` | Kích hoạt sync metadata | Chuyển thành explicit collection/scope, idempotency key; không chạy đồng thời cùng collection |
| `GET /api/postgres/relations/.../vector-summary` | Inspect native vector từ Studio | Chỉ metadata/value summary, không trả mảng full |

Search response phải bao gồm `embedding_model`, `dimensions`, `metric`, `execution_time_ms`, `index_used` chỉ khi có `EXPLAIN` an toàn/được phép. Không khẳng định index được dùng chỉ vì index tồn tại. MVP không chạy `EXPLAIN ANALYZE` trên request người dùng.

## 6. Backend implementation

1. Tách `VectorCollectionRepository`, `EmbeddingSyncService`, `VectorSearchService` khỏi `AIService`; Assistant gọi cùng `VectorSearchService` để tránh hai cách cosine retrieval khác nhau.
2. Cập nhật provider interface để trả `EmbeddingResult(values, model, dimensions)` thay vì `list[float]`; `MockProvider` phải deterministic và đúng dimension test.
3. Thay xóa/chèn trong `sync_schema_embeddings` bằng transaction upsert và fingerprint. Sinh nội dung metadata từ manifest/catalog có thứ tự ổn định để tránh re-embed giả.
4. Search chạy trong read-only transaction; `SET LOCAL statement_timeout = '5s'`, giới hạn `top_k`, chỉ select các cột allow-list. Công thức score cosine: `1 - (embedding <=> :query_embedding)`; trả score clamp vào `[0, 1]` và ghi rõ đây là cosine similarity, không phải xác suất.
5. Khi search lỗi provider/database, trả lỗi phân biệt `provider_unavailable`, `dimension_mismatch`, `collection_unavailable`, `query_timeout`; không fallback sang schema hints như Text-to-SQL vì sẽ làm sai trải nghiệm tool chuyên dụng.
6. Bổ sung rate limit theo user/collection và structured logs không chứa prompt/embedding thô; audit lưu hash prompt hoặc prompt theo retention policy đã duyệt.

## 7. Frontend implementation

### 7.1 Postgres Studio

- Mở rộng type catalog column/index, `SchemaTab`, `DdlTab`, `PreviewTab` và `DataTablePreview` với `VectorCell`/`VectorIndexBadge` dùng chung.
- `VectorCell` hiển thị `[vector: N dims]`, null state và nút **Inspect vector**; modal/drawer trả summary qua endpoint riêng. Không serialize full vector vào React state.
- Index card hiển thị `HNSW` hoặc `IVFFlat`, opclass (`vector_cosine_ops`), tham số index và kích thước; dùng tooltip cho thuật ngữ kỹ thuật.
- Link **Open in Vector Search** chỉ hiện khi relation/cột tương ứng có collection registry enabled.

### 7.2 Vector Search (`/vectors`)

Trang gồm bốn vùng, desktop-first và responsive:

1. Header: title, provider availability (không lộ tên secret), refresh health.
2. Collection selector: description, relation, metric, model, dimension, tổng vector, last successful sync; deep-link có `?collection=<slug>&q=<encoded-query>`.
3. Playground: textarea, top-K select, Search; loading/cancel/error state đầy đủ. Kết quả card hiển thị score %, metadata allow-list, preview đã truncate và liên kết relation nguồn.
4. Operations panel: sync status/runs, index health/size; nếu caller chỉ analyst thì đọc-only, hành động sync chỉ hiện với role được phép.

Không làm scatter plot vector trong MVP: projection 2D dễ bị hiểu nhầm về metric và không tạo quyết định vận hành hữu ích. Khi có workload thật, có thể thêm histogram score cho chính lần query, với nhãn rõ ràng.

### 7.3 Assistant integration

- Assistant tiếp tục là giao diện Text-to-SQL. Khi RAG hiển thị resource match, thêm link **Inspect in Vector Search**.
- Không chuyển semantic-search result thành SQL hay dbt model tự động. Chỉ người dùng chủ động đi qua Plan/Apply khi tạo model.

## 8. Thứ tự triển khai

### Phase A — Foundations

1. Viết migration + bundle schema/compiler/validator cho `vector_collection`.
2. Harden `ai` tables, unique keys, sync-run telemetry, grants và tests migration.
3. Implement repository/provider contract/fingerprint/upsert, rồi API collection + search.

**Điểm dừng:** unit/integration tests chứng minh dimension mismatch bị chặn, upsert idempotent, không có dynamic SQL injection và RLS không leak dữ liệu.

### Phase B — Postgres Studio native awareness

1. Mở rộng catalog endpoint/types để trả vector column/index metadata.
2. Implement safe preview cell và inspect summary.
3. Thêm deep-link theo registry.

**Điểm dừng:** catalog nhận diện đúng `vector(1536)`, HNSW và IVFFlat; table preview không tải vector full.

### Phase C — Vector Search MVP

1. Tạo route/sidebar, API client và bốn vùng UI.
2. Cài states loading/empty/error/permission denied; deep-link URL.
3. Tích hợp metadata collection `schema-metadata`, sau đó một domain collection có RLS thật.

**Điểm dừng:** user tìm kiếm được top-K, score/relation đúng; collection domain bị RLS lọc đúng theo user context.

### Phase D — Operational hardening

1. Sync trigger permission, idempotency/concurrency lock, telemetry và history view.
2. Index health/statistics bằng read-only catalog queries; cảnh báo thiếu index hoặc dimension/model drift.
3. Rate limits, audit retention, dashboards/alerts phù hợp môi trường production.

## 9. Kế hoạch kiểm thử và acceptance criteria

### Backend

- Unit: format PostgreSQL vector type, index parser, identifier quoting, score calculation, provider dimension/model validation, fingerprint determinism.
- Unit: SQL safety — `slug`, column và metadata field không thể tiêm SQL; chỉ registry cho phép select.
- Integration: HNSW cosine search trả thứ tự đúng; no-index collection hiển thị health warning nhưng query vẫn theo policy đã chấp nhận.
- Integration security: Alice/Bob/unauthenticated theo scenario RLS hiện hữu; caller không authorized không biết collection tồn tại.
- Sync: chạy hai lần không tạo duplicate; provider fail không xóa embedding cũ; thay dimension buộc full re-embed.
- Regression: toàn bộ tests `backend/platform/tests/test_ai_*` và Postgres catalog tests hiện có pass.

### Frontend và visual gate

Sau mọi sửa đổi trong `frontend/`, bắt buộc chạy typecheck/build phù hợp, Playwright/CDP theo hành vi người dùng thật (hover, click, nhập với delay tự nhiên) và lưu screenshot:

1. `/postgres`: mở relation có vector, thấy badge `[vector: 1536 dims]`, click inspect; thấy HNSW index metadata; không có dãy float dài trong bảng.
2. `/vectors`: chọn collection, gõ query, submit, thấy top-K score, metadata và deep-link nguồn.
3. Permission/error: semantic search bị từ chối hoặc provider lỗi có thông điệp hữu ích, không lộ secret/stack trace.
4. Assistant: link sang `/vectors` bảo toàn collection/query.

Acceptance MVP: tất cả test nêu trên pass, screenshots được đính kèm báo cáo triển khai, các endpoint không trả embedding raw mặc định, và kiểm thử RLS chứng minh không leakage cross-entity.

## 10. Rollout, migration và rollback

1. Deploy migration trước, registry chưa enabled và feature flag `vector_search_enabled=false`.
2. Apply declarative `schema-metadata` collection, chạy sync có kiểm soát, kiểm tra count/dimension/index health.
3. Bật API rồi UI cho admin/internal users; thêm domain collection sau khi RLS integration test pass.
4. Rollback UI/API bằng feature flag; không drop extension, index hay embeddings khi rollback. Rollback registry qua `POST /api/rollback/{apply_id}` chỉ disable/revert configuration; database data cần retention job được phê duyệt riêng.

## 11. Rủi ro và quyết định cần chốt trước khi code

| Rủi ro | Kiểm soát |
| --- | --- |
| Provider đổi dimension/model | Dimension là contract registry; chặn write/search mismatch và re-embed có chủ đích |
| RLS bị bypass bởi connection role | Search dùng transaction context + integration test bằng users thực; không tin `user_id` từ client |
| Metadata sync làm tăng chi phí API | Fingerprint + batch + explicit run; theo dõi token/count/error |
| HNSW tốn RAM/không phù hợp collection nhỏ | Health chỉ cảnh báo; index strategy được benchmark sau MVP, không tự động tạo |
| Vector chứa dữ liệu nhạy cảm | Không expose raw embeddings; metadata allow-list, audit, retention và access policy |

Trước Phase A cần người sở hữu sản phẩm xác nhận: embedding provider/model production, auth identity source thay cho `user_id` client-supplied, danh sách role được quyền sync, retention cho prompt/audit và collection domain đầu tiên sau `schema-metadata`.
