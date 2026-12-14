# Kế hoạch: Vector Search Production Control Plane

**Trạng thái:** Draft — chờ review trước khi triển khai  
**Ngày:** 2026-09-03  
**Phạm vi:** `frontend/src/app/vectors`, `frontend/src/components/vectors`, `backend/platform/app/ai`, declarative bundle `workspace/vectors` và Plan/Apply engine.

## 1. Mục tiêu

Đưa Vector Search Studio thành một control plane pgvector hoàn chỉnh, vận hành nhất quán với các studio Postgres, dlt và dbt:

1. Khám phá động mọi relation có cột pgvector từ PostgreSQL.
2. Tạo, xem, sửa và xóa `vector_profile` qua declarative bundle + Plan/Apply.
3. Tạo/cập nhật/xóa cột embedding và index pgvector bằng migration đã được review.
4. Đồng bộ embedding đúng nghĩa incremental: tạo mới, cập nhật khi nội dung đổi, chạy tiếp được theo batch và có telemetry.
5. Tìm kiếm nearest-neighbor đúng metric/opclass/index, có metadata filter và trạng thái vận hành rõ ràng.
6. Có test backend, integration, browser E2E và screenshot evidence trước khi bàn giao.

## 2. Hiện trạng và các gap cần giải quyết

| Hạng mục | Hiện trạng | Gap cần đóng |
| --- | --- | --- |
| Catalog/UI | Dynamic theo `pgVectorRelations`, có sidebar/detail/playground | Tốt, giữ kiến trúc này |
| Tạo profile | Wizard sinh YAML và hiển thị DDL | Nút Save chỉ lưu YAML; DDL add column/index chưa đi vào Apply |
| Sửa profile | Có nút Edit | Wizard không prefill spec hiện tại; không phân loại thay đổi cần migration/re-embed/reindex |
| Xóa profile | Chưa có | Thiếu API/UI và policy drop profile/index/column |
| Incremental sync | Chỉ lấy `embedding IS NULL` | Không re-embed khi content đổi; `force_full` chỉ xử lý một batch |
| Profile YAML tab | UI dựng template | Format/path khác source-of-truth bundle; copy ra không dùng lại được |
| Model/dimension | UI cho chọn `text-embedding-3-large` 3072 | Validator giới hạn 2.000; model chọn được nhưng Plan/Apply sẽ fail |
| Metric/index | Search cho đổi metric độc lập | Có thể lệch opclass index và rơi vào exact scan mà không báo rõ |
| Filters/RLS | Có type trong profile | Chưa có filter UI/query lifecycle đầy đủ |

## 3. Quy ước ownership và kiến trúc đích

- **Postgres Studio** tiếp tục là nơi quản lý schema/table/row chung.
- **Vector Studio** sở hữu `vector_profile`, embedding lifecycle, pgvector index và semantic retrieval.
- Không có DDL trực tiếp từ frontend. Mọi mutation đi qua `POST /api/plan` → review zipper diff → `POST /api/apply`; rollback dùng `POST /api/rollback/{apply_id}`.
- `workspace/vectors/<slug>.yaml` là source of truth; build artifact là `build/vectors/<slug>.json`.
- Phase đầu chỉ hỗ trợ đầy đủ `mode: inline` (embedding ở bảng nguồn). `sidecar` chỉ được mở khi có migration, FK/PK mapping và cleanup implementation đầy đủ.

## 4. Contract declarative `vector_profile`

```yaml
kind: vector_profile
version: 1
metadata:
  name: mart_sales_profile
  description: Semantic retrieval for sales records
spec:
  mode: inline
  relation: mart.sales
  primary_key: sale_id
  embedding_column: embedding
  content_columns: [product_name, description]
  result_columns: [sale_id, product_name, region]
  provider: openai_compatible
  embedding_model: text-embedding-3-small
  dimensions: 1536
  distance_metric: cosine
  index:
    method: hnsw
    name: mart_sales_embedding_hnsw_idx
    options:
      m: 16
      ef_construction: 64
  sync:
    strategy: incremental
    cursor_column: updated_at
    content_hash_column: embedding_content_hash
    batch_size: 100
  access:
    rls_mode: inherit_relation
    filter_columns: [tenant_id, region]
```

### 4.1 Compatibility matrix

| Cấu hình | Chính sách |
| --- | --- |
| Cosine | `<=>` + `vector_cosine_ops` |
| L2 | `<->` + `vector_l2_ops` |
| Inner product | `<#>` + `vector_ip_ops` |
| `text-embedding-3-small` | 1536 dimensions, HNSW `vector` được hỗ trợ |
| Model/dimension vượt giới hạn index đang dùng | Chặn từ wizard/validator hoặc yêu cầu kiểu/index đã được hệ thống hỗ trợ rõ ràng; không cho tạo cấu hình sẽ fail lúc Apply |

Dimension limit phải được quyết định theo **kiểu vector và index method thực tế** trong pgvector đang cài, không dùng một hard limit 2.000 áp dụng cho mọi profile. Nếu chưa hỗ trợ `halfvec`/3072 + index, UI không được hiển thị lựa chọn có vẻ hoạt động.

## 5. Các phase triển khai

### Phase A — Chuẩn hóa schema, validation và compiler

**Backend:** `app/bundle/schema.py`, `app/bundle/validator.py`, `app/compiler/__init__.py`.

1. Chuẩn hóa enum metric nhất quán: `cosine | l2 | ip`; chỉ map sang `inner_product` ở DTO search nếu thật sự cần.
2. Validate identifier, primary key, content/result/filter columns, mode, provider, dimensions, index options và model/index compatibility.
3. Compiler xuất JSON profile chuẩn và một migration intent có đủ thông tin để Plan engine tính DDL.
4. Cập nhật YAML tab để đọc source-of-truth thật thay vì dựng YAML giả.

**Acceptance criteria:** bundle hợp lệ được compile; bundle có model/index không tương thích fail trước Apply với message cụ thể.

**Commit:** `feat(vectors): normalize vector profile contract`

### Phase B — Plan/Apply migration thật cho create/update/delete

**Backend:** Plan/Apply engine, vector router/service; **Frontend:** wizard review.

1. Thêm action create/update/delete profile vào planner.
2. Planner phải sinh và diff các DDL cần thiết:
   - `ADD COLUMN ... vector(n)` nếu thiếu;
   - add `embedding_content_hash` và index/cursor phụ trợ khi profile cần;
   - `CREATE INDEX ... USING hnsw` hoặc `ivfflat` với đúng opclass/options;
   - `DROP INDEX`/`DROP COLUMN` chỉ khi user chọn policy destructive rõ ràng.
3. Update phải phân loại: config-only, needs re-embed, needs index rebuild, needs both.
4. Apply thực thi migration đã review, lưu audit trail; rollback đảo được các thay đổi an toàn.
5. Wizard Review hiển thị chính xác bundle diff và DDL sẽ được Apply; bỏ mọi DDL preview không thực thi.

**Acceptance criteria:** tạo profile trên relation chưa có embedding column tạo được column, index và profile thật; Sync chạy được ngay sau Apply.

**Commit:** `feat(vectors): apply profile migrations through plan engine`

### Phase C — CRUD profile đầy đủ

1. API tối thiểu:
   - `GET /api/vectors/profiles`
   - `GET /api/vectors/profiles/{slug}`
   - create/update/delete plan endpoints
   - status, sync, sync-runs, reindex endpoints.
2. Edit mở wizard với profile hiện hành được prefill; review hiển thị diff thay vì tạo profile mới mơ hồ.
3. Delete dialog bắt buộc chọn một policy:
   - chỉ xóa bundle/profile;
   - xóa bundle + index;
   - xóa bundle + index + embedding column (destructive).
4. Refresh cache/query keys sau apply; handling conflict khi profile/DDL đã đổi bên ngoài.

**Acceptance criteria:** người dùng thực hiện Create → Edit → Delete trọn vẹn từ Vector Studio, không cần tự sửa file hay thao tác SQL.

**Commit:** `feat(vectors): add profile CRUD lifecycle`

### Phase D — Embedding sync incremental, resumable và observable

**Backend:** `EmbeddingSyncService`, Airflow runtime hook và telemetry.

1. Canonicalize content theo `content_columns`, tính `embedding_content_hash`.
2. Candidate row là vector null **hoặc** hash khác hash đã lưu; không chỉ `embedding IS NULL`.
3. Phân trang theo PK/cursor, xử lý toàn bộ relation qua nhiều batch; không dừng sau một `LIMIT batch_size`.
4. Sync modes:
   - `pending`: chỉ embedding null;
   - `changed`: null hoặc content hash đổi;
   - `full`: re-embed toàn bộ relation có phân trang.
5. Ghi progress/checkpoint, scanned/upserted/skipped/failed/duration; retry an toàn và error message có ngữ cảnh.
6. Không fallback im lặng sang mock embedding trên production; provider failure phải hiển thị trạng thái failed rõ ràng.
7. Với inline mode, row bị xóa tự mất embedding; sidecar chỉ bật sau khi có orphan cleanup đầy đủ.

**Acceptance criteria:** đổi content một row rồi chạy `changed` phải re-embed đúng row đó; full sync trên relation lớn hoàn tất qua nhiều batch.

**Commit:** `feat(vectors): make embedding sync incremental and resumable`

### Phase E — Search/index chuẩn pgvector

1. Search service xác định metric/opclass/index của embedding column và chỉ cho ANN query compatible.
2. Nếu metric khác index:
   - hiển thị cảnh báo rõ;
   - yêu cầu reindex, hoặc cho exact scan với nhãn explicit;
   - không ngầm báo search đang được index acceleration.
3. Tuning:
   - HNSW: `m`, `ef_construction`, runtime `hnsw.ef_search`;
   - IVFFlat: lists/probes và prerequisite dữ liệu.
4. Metadata/RLS filter chỉ cho phép các cột khai báo ở `access.filter_columns`; SQL parameterized hoàn toàn.
5. Response có metric, vector dimension, provider/model, elapsed time, execution mode, index used/eligible và distance. Similarity score chỉ hiển thị khi có diễn giải đúng theo metric.

**Acceptance criteria:** không thể nhầm cosine/L2/IP và index tương ứng; filter không cho phép arbitrary SQL/column.

**Commit:** `feat(vectors): harden pgvector search and index controls`

### Phase F — Hoàn thiện Vector Studio UI

1. Sidebar profile-first, group theo schema/relation; badge `healthy`, `pending`, `failed`, `no index`, `unmanaged`.
2. Header actions: Edit, Sync dropdown, Reindex, Delete, View in Postgres.
3. Wizard:
   - create và edit riêng ràng;
   - model/dimension/index controls theo compatibility matrix;
   - result columns, filter columns và sync config;
   - review Plan/Apply thật.
4. Tabs:
   - Overview: coverage, profile health, config drift;
   - Sync History: batch/progress/error/retry;
   - Schema & Index: chỉ rõ index phục vụ cột vector/metric;
   - Profile YAML: source-of-truth bundle.
5. Playground có filter chips, metric hợp lệ, top-k, execution state và deep link query/target/tab.

**Acceptance criteria:** toàn bộ create/add/edit/delete/search/sync/reindex thực hiện được trong UI, trạng thái không gây hiểu lầm.

**Commit:** `feat(vectors): complete vector studio lifecycle`

### Phase G — Test, E2E và visual evidence

1. Unit/backend tests:
   - schema/validator/compiler;
   - Plan/Apply/Rollback create-update-delete;
   - DDL, dimension/index/opclass compatibility;
   - hash incremental, full pagination, provider errors;
   - filters/RLS/identifier safety.
2. Integration tests với PostgreSQL + pgvector thật:
   - relation không có vector → create/apply → sync → search;
   - content thay đổi → changed sync → kết quả thay đổi;
   - delete theo từng policy; reindex và rollback.
3. Frontend: typecheck, lint, build.
4. Browser E2E bắt buộc (theo `AGENTS.md`): thao tác chuột/click/gõ text thật cho flow Create → Apply → Sync → Search → Edit → Reindex → Delete, kèm screenshot evidence lưu trong `docs/e2e-evidence/`.

**Acceptance criteria:** full lifecycle chạy qua UI trên stack Docker hiện tại; có screenshot và báo cáo kết quả; không chỉ xác nhận bằng build.

**Commit:** `test(vectors): verify complete vector lifecycle`

## 6. Thứ tự thực hiện và điểm review

| Mốc | Nội dung review | Điều kiện bắt đầu phase sau |
| --- | --- | --- |
| Review 1 | Contract, inline/sidecar scope, model/index matrix | Chốt schema/profile compatibility |
| Review 2 | DDL diff và rollback policy | Chốt trước khi code Plan/Apply mutation |
| Review 3 | Hash/cursor strategy và provider failure behavior | Chốt trước khi sửa sync production |
| Review 4 | UI CRUD/search UX | Chốt trước khi thực hiện frontend |
| Final gate | Test + E2E screenshots | Mọi acceptance criteria đạt |

## 7. Ngoài phạm vi phase này

- Hybrid search BM25/keyword fusion và reranker.
- Quản lý document vector-store độc lập hoàn toàn với bảng PostgreSQL.
- `sidecar` mode đầy đủ nếu chưa có migration/cleanup contract được phê duyệt.
- Multi-provider marketplace; chỉ chuẩn hóa abstraction/provider behavior hiện có.

## 8. Tiêu chí bàn giao cuối cùng

1. Không còn DDL preview “ảo”; mọi DDL được Apply đúng diff đã review.
2. Vector profile có đủ Create, Read, Update, Delete, rollback và audit.
3. Incremental sync phản ánh thay đổi content, chạy được bảng lớn và không fallback mock im lặng.
4. Search đảm bảo metric/index compatibility, filter an toàn, telemetry rõ.
5. UI dùng YAML source-of-truth và có E2E visual evidence sau mọi thay đổi frontend.
