# Implementation Plan: Dynamic Vector Table Lifecycle

**Ngày:** 2026-08-28  
**Trạng thái:** Proposed — thay thế hướng allow-list/hard-code bằng cấu hình do người dùng khai báo  
**Phạm vi:** Postgres Studio, Vector Search, embedding lifecycle, dbt/dlt integration, RLS và observability.

## 1. Kết luận thiết kế

PostgreSQL hỗ trợ comment riêng cho table và column:

```sql
COMMENT ON TABLE mart.product_documents IS 'Một dòng là một tài liệu sản phẩm có thể tìm kiếm ngữ nghĩa';
COMMENT ON COLUMN mart.product_documents.content IS 'Nội dung tiếng Việt dùng để tạo embedding';
COMMENT ON COLUMN mart.product_documents.embedding IS 'Embedding text-embedding-3-small, 1536 dimensions, cosine';
```

`COMMENT` là metadata catalog chuẩn của PostgreSQL (`obj_description` / `col_description`), không phải text giả lập trong UI. Tuy nhiên comment **không tự biến thành vector và không tự làm search chính xác hơn**. Search chỉ đúng khi các giá trị trong cột embedding được sinh từ content đã chọn, cùng embedding model/dimension với query.

Quyết định: hệ thống phải discovery mọi `vector(n)` từ PostgreSQL catalog, nhưng chỉ relation có **Vector Profile** được bật mới trở thành collection vận hành chính thức. Profile là cấu hình dữ liệu do user tạo qua UI → Plan → Apply, không phải code hard-code. Điều này giữ được dynamic hoàn toàn mà vẫn biết chính xác: cột nào tạo embedding, model nào, metric/index nào, RLS/filter nào và cách đồng bộ khi row thay đổi.

## 2. Hai cách biến data thường thành vector search

### A. Inline embedding column — mặc định cho một semantic representation

Phù hợp khi mỗi row có đúng một nội dung cần search.

```sql
ALTER TABLE mart.product_documents ADD COLUMN embedding ai.vector(1536);
COMMENT ON COLUMN mart.product_documents.embedding IS
  'Embedding of title + description; model=text-embedding-3-small; metric=cosine';
```

Profile chỉ rõ `id`, `content_columns` (ví dụ `title`, `description`), `embedding_column`, model và metric. Worker backfill/update ghi trực tiếp `embedding` vào row đó.

### B. Sidecar embeddings table — bắt buộc khi một entity có nhiều model/chunk/modalities

Phù hợp tài liệu dài (chunking), nhiều model trong giai đoạn migration, hoặc embedding image/text.

```sql
CREATE TABLE ai.document_embeddings (
  embedding_id bigint generated always as identity primary key,
  document_id uuid not null references mart.documents(id),
  chunk_no integer not null default 0,
  content_hash text not null,
  embedding_model text not null,
  embedding ai.vector(1536) not null,
  metadata jsonb not null default '{}'::jsonb,
  embedded_at timestamptz not null default now(),
  unique (document_id, chunk_no, embedding_model)
);
```

Không tạo sidecar table tự động chỉ vì bảng có nhiều cột: wizard phải cho user chọn Inline hoặc Sidecar, giải thích trade-off và preview DDL. Sidecar cần RLS tương đương/được join an toàn với relation gốc.

## 3. User journeys bắt buộc

### 3.1 Create Vector Table

Trong **Create Table**:

1. User nhập table name và table description bắt buộc nếu có cột vector.
2. Mỗi row column có field **Column description** nhìn thấy rõ, không nằm trong grid dễ bị khuất; cột `vector` hiển thị riêng dimension 1–2000 và mô tả model/ý nghĩa embedding.
3. Sau Create, không tự chạy embedding. UI hiển thị CTA **Configure Vector Search** để tạo profile, bởi vì hệ thống chưa biết content columns/model/provider.
4. Schema tab hiển thị comment table và comment từng cột; user có action **Edit description**.

### 3.2 Enable Vector Search cho table có sẵn data

Từ Schema tab hoặc Vector Search → **Enable vector search**:

1. Chọn relation được user có quyền thấy.
2. Chọn **Inline** hoặc **Sidecar**.
3. Với Inline nếu chưa có vector column: wizard thêm `embedding vector(n)` nullable qua Plan/Apply. Với table lớn, không có `DEFAULT`, tránh table rewrite không cần thiết.
4. Chọn primary/business key; chọn các text/json fields dùng để xây `content_template`; preview 3 content strings sau normalize/truncate.
5. Chọn embedding provider/model; UI lấy dimension từ provider capability, không cho gõ dimension tùy ý. Provider/model/dimension được ghi immutable vào profile version.
6. Chọn metric: cosine mặc định; L2/IP chỉ cho khi hiểu rõ use case. UI tự chọn opclass tương ứng (`vector_cosine_ops`, `vector_l2_ops`, `vector_ip_ops`).
7. Khai báo optional security filters (`entity_id`, `tenant_id`, `is_active`) và RLS strategy; không nhận raw WHERE SQL từ UI.
8. Review Plan: DDL, comments, profile bundle, quyền, index strategy và ước lượng row/backfill. User Apply mới materialize.
9. Start **Backfill** explicit. Nút Search disabled có giải thích cho đến khi profile có một sync thành công.

### 3.3 Operate/search

- Vector Search chỉ hiện profile enabled và catalog-discovered relation; relation chưa profile hiện badge **Unconfigured** cùng CTA Configure, không chạy production search vô danh.
- User chọn profile, gõ query, top-K, filters được profile cho phép. Backend sinh embedding cùng model đã profile chốt và query đúng `schema.table.embedding_column`.
- Result phải trả record key, preview fields allow-list, distance, cosine score chỉ với cosine, profile/model/dimension, source relation và link Studio.
- UI không nói “HNSW” khi index là IVFFlat hoặc chưa có index; index used chỉ hiển thị khi query plan an toàn xác nhận.

## 4. Declarative Vector Profile

### 4.1 Bundle document

Thêm `workspace/vectors/<slug>.yaml`, kind `vector_profile`; validate như source/model và đi qua Plan/Apply/Rollback.

```yaml
kind: vector_profile
metadata:
  name: product-document-search
  description: Semantic search over product documents
spec:
  mode: inline # inline | sidecar
  relation: mart.product_documents
  primary_key: id
  embedding_column: embedding
  content_columns: [title, description]
  result_columns: [title, product_code, category, updated_at]
  provider: openai_compatible
  embedding_model: text-embedding-3-small
  dimensions: 1536
  distance_metric: cosine
  index:
    method: hnsw # hnsw | ivfflat | none
    name: idx_product_documents_embedding_hnsw
    options: {m: 16, ef_construction: 64}
  sync:
    strategy: incremental # manual | incremental | full
    cursor_column: updated_at
    content_hash_column: embedding_content_hash
    batch_size: 100
  access:
    rls_mode: inherit_relation
    filter_columns: [entity_id, is_active]
```

`ai.vector_collections` có thể là projection/runtime registry của documents này, không còn là source of truth có default `schema-metadata` hard-code. Dùng `slug` immutable; rename chỉ đổi display metadata. Validate trước Apply: relation/columns tồn tại, PK unique, embedding type/dimension khớp, result/filter columns hợp lệ, provider capability khớp.

### 4.2 Profile state và telemetry

Tạo các runtime table riêng:

- `ai.vector_profile_runs`: plan/apply/backfill/sync run status, requested_by, counts, timestamps, sanitized error.
- `ai.vector_embedding_state`: `profile_slug`, record key, `content_hash`, model version, `embedded_at`, status/error. Với inline có thể dùng side state table để không buộc thêm operational columns vào business table.
- `ai.vector_profiles_runtime`: profile resolved từ bundle, enabled/state/version; không cho frontend ghi trực tiếp.

Không dùng `ai.schema_metadata_embeddings` cho dữ liệu nghiệp vụ. Table này chỉ là profile `schema-metadata` riêng.

## 5. Embedding lifecycle

### 5.1 Content canonicalization

Worker tạo text theo thứ tự `content_columns` đã khai báo, thêm label mô tả field khi cần; null/HTML/whitespace được normalize quyết định; text lớn chunk theo profile. Tính SHA-256 trên canonical content + provider/model/version.

Chỉ enqueue/re-embed khi hash hoặc model profile đổi. Không đưa raw content/embedding vào logs. Data quyền hạn chế phải được provider policy kiểm tra trước khi gửi cloud provider.

### 5.2 Backfill và ongoing sync

1. Scan theo PK/cursor, ổn định batch, checkpoint sau batch thành công.
2. Generate embeddings theo concurrency/rate-limit provider; validate mỗi vector đúng `dimensions` trước write.
3. Upsert atomic vector + state row; retries chỉ cho lỗi transient, có dead-letter/error view.
4. Với `incremental`, Airflow task được generated từ profile hoặc hook sau `dbt build`; không poll trong frontend/request search.
5. Delete/soft-delete source phải clear/vector state theo retention policy.

Thay model/dimension là migration: tạo profile version mới/cột mới (hoặc sidecar model version), full backfill, shadow-evaluate, switch profile, rồi mới xóa vector cũ. Không ghi mixed-dimension vectors vào cùng indexed collection.

## 6. Index, metric và query correctness

- `vector(n)` được ưu tiên vì fixed dimension hợp index; pgvector hỗ trợ vector index tới 2,000 dimensions. Nếu dùng `vector` mixed dimensions, bắt buộc model filter + partial/expression index, nên không là default UI.
- Mỗi index chỉ phục vụ opclass/metric tương ứng: cosine `<=>` ↔ `vector_cosine_ops`; L2 `<->` ↔ `vector_l2_ops`; inner product `<#>` ↔ `vector_ip_ops`. `<#>` trả negative inner product, không được hiển thị như phần trăm similarity.
- HNSW mặc định cho serving: trade-off recall/latency tốt nhưng build chậm/tốn memory; IVFFlat cho dataset lớn cần build nhanh/ít memory hơn và chỉ build sau đã có training data. Wizard đưa recommendation theo profile size nhưng user xác nhận.
- Production build index dùng `CREATE INDEX CONCURRENTLY` ngoài transaction Plan/Apply thông thường; theo dõi progress/index valid. HNSW có thể tạo trước data nhưng production default là backfill trước, index sau để kiểm soát tài nguyên.
- Query chạy read-only transaction: `SET LOCAL statement_timeout`, `SET LOCAL hnsw.ef_search` (chỉ bounded profile setting), RLS user context trước select. Khi có filter/RLS, approximate indexes filter sau scan; support iterative scan/profile tuning và index B-tree cho filter columns.
- Cần `EXPLAIN (FORMAT JSON)` read-only sampled/explicit diagnostics, không chạy `EXPLAIN ANALYZE` trong user search path.

## 7. UI/API work breakdown

### Phase 0 — Correctness fixes hiện hữu

1. Sửa Create Table layout: column description hiển thị thành field có label trong từng card; giữ description sau validation error.
2. Bổ sung description vào Add Column/Edit Column, API và catalog `COMMENT ON COLUMN`; thêm Edit Table Description (`COMMENT ON TABLE`).
3. Schema tab thêm Description column/side panel; DDL tab hiển thị comments; catalog trả `obj_description` và `col_description`.
4. Sửa dynamic search hiện tại: transacted `SET LOCAL`, RLS identity từ authenticated principal (không `user_id` request), source URL không suy luận từ metadata, score only cosine.

### Phase 1 — Profile wizard + plan/apply

1. Pydantic bundle schema, validator/compiler/apply/rollback cho `vector_profile`.
2. API catalog discovery `GET /api/vectors/discovered` và profile CRUD qua workspace plan endpoints.
3. Frontend wizard Enable Vector Search, DDL/impact review và Profile detail page.
4. Migrate current `schema-metadata` thành profile bundle đầu tiên.

### Phase 2 — Embedding jobs

1. Provider capability API (`model`, dimensions, max input, modality) and secrets validation.
2. Backfill worker/Airflow generated task, cursor checkpoint, idempotency hash, telemetry, cancel/resume.
3. Incremental hook sau dlt/dbt run với downstream dependency rõ ràng; dead-letter/retry policy.

### Phase 3 — Search and observability

1. `/vectors` đổi từ raw relation selector thành Profile selector; discovered-but-unconfigured list là onboarding, không search trực tiếp.
2. Filters/preview/results from profile allow-list; RLS integration; index health/size/build progress/recall warning.
3. Assistant dùng profile retrieval service chung, deep-link sang profile/query cụ thể.

## 8. Security, governance và permissions

- Chỉ role có `vector_profile:manage` được Plan/Apply, backfill, build index hoặc đổi model. Analyst có `vector_profile:search` trên từng profile.
- Mọi profile query kế thừa RLS relation hoặc security join đã được validate; test Alice/Bob/unauthenticated. Do not trust user ID from client body.
- Provider credentials chỉ server-side; prompt/content logging theo retention/classification. Profile có data classification (`public`, `internal`, `restricted`) và cloud-provider allow policy.
- Cấm free-form SQL/template expressions. Content/filter/result columns đều identifier allow-list được compiler validate/quote.

## 9. Acceptance tests

1. Create vector table: table + each column comment tồn tại qua `obj_description`/`col_description`; Schema tab và Edit dialog hiển thị đúng.
2. Existing populated table: wizard tạo nullable vector column, profile, backfill; row count/vector count/hash skip đúng; rerun idempotent.
3. Dimension/model mismatch không ghi partial data; migration model mới không trộn vectors.
4. Query contract: cosine/L2/IP dùng đúng operator/opclass; cosine only returns `%`; `EXPLAIN` verifies eligible index under representative data.
5. RLS/filter test với approximate index đủ top-K, iterative scan behavior và no cross-entity leakage.
6. Failure/recovery: provider outage, cancel/resume, partial batch retry, source row delete/update.
7. Playwright: create table descriptions, configure profile, start backfill, wait status, search, inspect source; screenshot mỗi phase UI.

## 10. Rollout and rollback

1. Ship Phase 0 first to make comments visible/editable and close current UI gap.
2. Enable profiles behind feature flag; migrate only `schema-metadata`, run full E2E/RLS checks.
3. Pilot one non-sensitive domain table; measure cost, completion time, recall/latency before broad enablement.
4. Rollback disables profile/runtime job and UI; never drops source columns/index/data automatically. Destructive removal is a separate reviewed plan.

## 11. Sources consulted

- PostgreSQL current `COMMENT` command: supports comments on both tables and columns and exposes them from system catalogs.
- pgvector upstream README: documents adding `embedding vector(n)` to existing tables, distance operators, HNSW/IVFFlat trade-offs, matching opclasses, filtering behavior, multitenancy/RLS considerations, and mixed-dimension indexing constraints.
