# AI Serving (`pgvector`) & AI Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng lớp AI Serving native với extension `pgvector` trên PostgreSQL 18 và hệ thống AI Assistant (Text-to-SQL + Semantic Search) hỗ trợ hỏi đáp dữ liệu tự nhiên, tự động sinh SQL an toàn, hiển thị bảng/biểu đồ trực quan và tích hợp bảo mật cách ly đa pháp nhân qua Native RLS.

**Architecture:** Sử dụng `pgvector` và index `HNSW` trên schema `ai.schema_metadata_embeddings` để RAG truy xuất schema dbt/catalog. Backend FastAPI cung cấp `LLMProvider` linh hoạt (OpenAI, Gemini, Ollama, Mock) cùng bộ lọc `SQLGuardrail` nghiêm ngặt. Khi thực thi SQL, session được gán `SET app.user_id = '<user_email>'` để kế thừa 100% cơ chế Multi-Entity RLS. Frontend Next.js 16 cung cấp giao diện `/assistant` và Assistant Drawer với Chat, SQL Snippet, Data Grid và Auto Charts.

**Tech Stack:** PostgreSQL 18 + `pgvector`, FastAPI, Pydantic v2, Next.js 16 (React 19), Playwright.

---

### Task 1: Database `pgvector` & AI Schema Infrastructure (`004_ai_init.sql`)

**Files:**
- Create: `backend/postgres/init/004_ai_init.sql`
- Test: `backend/platform/tests/test_ai_pgvector_init.py`

**Interfaces:**
- Consumes: PostgreSQL 18 container `dwh` database.
- Produces: `CREATE EXTENSION vector`, schema `ai`, tables `ai.schema_metadata_embeddings`, `ai.query_history`, HNSW index, role grants for `dbt_user` and `bi_user`.

- [ ] **Step 1: Viết script khởi tạo RLS `backend/postgres/init/004_ai_init.sql`**

```sql
-- 004_ai_init.sql: pgvector extension & AI assistant metadata tables

-- 1. Enable extension pgvector
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Schema AI
CREATE SCHEMA IF NOT EXISTS ai;

-- 3. Bảng lưu trữ vector embedding của metadata schema & dbt models
CREATE TABLE IF NOT EXISTS ai.schema_metadata_embeddings (
    id SERIAL PRIMARY KEY,
    resource_type VARCHAR(32) NOT NULL, -- 'dbt_model', 'source_table', 'column_semantic', 'sql_example'
    resource_name VARCHAR(128) NOT NULL, -- 'mart.mart_sales_summary', 'dwh.dim_customers'
    layer VARCHAR(32) NOT NULL, -- 'raw', 'staging', 'dwh', 'mart'
    content TEXT NOT NULL, -- Văn bản mô tả schema, ý nghĩa nghiệp vụ, danh sách cột
    embedding vector(1536), -- Kích thước vector 1536
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Index HNSW phục vụ tìm kiếm tương đồng cosine tốc độ cực cao
CREATE INDEX IF NOT EXISTS idx_schema_embeddings_hnsw 
ON ai.schema_metadata_embeddings 
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

-- 4. Bảng lưu lịch sử hỏi đáp AI
CREATE TABLE IF NOT EXISTS ai.query_history (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(128) NOT NULL,
    question TEXT NOT NULL,
    generated_sql TEXT NOT NULL,
    explanation TEXT,
    execution_status VARCHAR(32) DEFAULT 'success', -- 'success', 'error', 'skipped'
    row_count INT DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 5. Phân quyền
GRANT USAGE ON SCHEMA ai TO dbt_user, bi_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ai TO dbt_user;
GRANT SELECT, INSERT ON ai.query_history TO bi_user;
GRANT SELECT ON ai.schema_metadata_embeddings TO bi_user;
```

- [ ] **Step 2: Thực thi SQL vào container PostgreSQL đang chạy**

Run: `docker compose exec -T postgres psql -U postgres -d dwh < backend/postgres/init/004_ai_init.sql`
Expected: `CREATE EXTENSION`, `CREATE SCHEMA`, `CREATE TABLE`, `CREATE INDEX`, `GRANT`.

- [ ] **Step 3: Viết test xác minh `test_ai_pgvector_init.py`**
- [ ] **Step 4: Chạy test và commit**

```bash
git add backend/postgres/init/004_ai_init.sql backend/platform/tests/test_ai_pgvector_init.py
git commit -m "feat(postgres): add pgvector extension and ai schema tables"
```

---

### Task 2: AI Backend Engine & SQL Guardrails (`backend/platform/app/ai/`)

**Files:**
- Create: `backend/platform/app/ai/__init__.py`
- Create: `backend/platform/app/ai/guardrails.py`
- Create: `backend/platform/app/ai/providers.py`
- Create: `backend/platform/app/ai/service.py`
- Test: `backend/platform/tests/test_ai_guardrails.py`
- Test: `backend/platform/tests/test_ai_providers.py`

**Interfaces:**
- Produces:
  - `SQLGuardrail.validate_and_sanitize(sql: str) -> str`: Chỉ cho phép `SELECT`, loại bỏ injection, chặn DDL/DML.
  - `BaseLLMProvider`: Hỗ trợ sinh SQL và embedding vector.
  - `AIService`: Đồng bộ embedding, thực thi RAG search, sinh SQL và chạy query an toàn với RLS.

- [ ] **Step 1: Viết test failing `test_ai_guardrails.py`**
- [ ] **Step 2: Cài đặt `backend/platform/app/ai/guardrails.py`**
- [ ] **Step 3: Cài đặt `backend/platform/app/ai/providers.py` (OpenAI, Gemini, Ollama, MockProvider)**
- [ ] **Step 4: Cài đặt `backend/platform/app/ai/service.py`**
- [ ] **Step 5: Chạy unit test xác nhận pass và commit**

```bash
git add backend/platform/app/ai/ backend/platform/tests/test_ai_guardrails.py backend/platform/tests/test_ai_providers.py
git commit -m "feat(ai): implement SQL guardrails, LLM provider abstraction, and AI service"
```

---

### Task 3: AI REST API Router & Workspace Integration

**Files:**
- Create: `backend/platform/app/ai/router.py`
- Modify: `backend/platform/app/main.py`
- Test: `backend/platform/tests/test_ai_api_endpoints.py`

**Interfaces:**
- Produces:
  - `POST /api/ai/query`: Text-to-SQL + RLS Query execution.
  - `POST /api/ai/sync-embeddings`: Synchronize metadata & dbt models to vector store.
  - `GET /api/ai/history`: Query audit log.

- [ ] **Step 1: Viết test failing `test_ai_api_endpoints.py`**
- [ ] **Step 2: Cài đặt `router.py` và mount vào `main.py`**
- [ ] **Step 3: Chạy test API endpoints và commit**

```bash
git add backend/platform/app/ai/router.py backend/platform/app/main.py backend/platform/tests/test_ai_api_endpoints.py
git commit -m "feat(api): expose AI query, sync embeddings, and history endpoints"
```

---

### Task 4: AI & RLS Security Integration Tests (5 Kịch Bản)

**Files:**
- Create: `backend/platform/tests/test_ai_rls_security.py`

**Test Cases:**
1. **RAG Schema Discovery**: Tìm đúng `mart_sales_summary` khi người dùng hỏi về doanh thu.
2. **Text-to-SQL Multi-Entity RLS Isolation (Alice)**: Alice hỏi doanh thu $\to$ Chỉ nhận số liệu `LE_VN01`.
3. **Text-to-SQL Multi-Entity RLS Isolation (Bob)**: Bob hỏi doanh thu $\to$ Nhận đúng số liệu 2 pháp nhân `LE_VN01` & `LE_SG01`.
4. **SQL Injection & DDL Guardrail Enforcement**: Prompt cố tình inject `DROP TABLE` bị chặn và báo lỗi rõ ràng.
5. **Embedding Cosine Search Accuracy via HNSW**: Truy vấn vector tương đồng trả về kết quả chính xác theo cosine distance.

- [ ] **Step 1: Viết test integration `test_ai_rls_security.py`**
- [ ] **Step 2: Chạy integration test trên PostgreSQL 18**
- [ ] **Step 3: Commit**

```bash
git add backend/platform/tests/test_ai_rls_security.py
git commit -m "test(ai): add comprehensive security and RLS integration test suite for AI Assistant"
```

---

### Task 5: Frontend AI Assistant UI (`/assistant` page & Drawer)

**Files:**
- Create: `frontend/src/components/ai/AssistantChat.tsx`
- Create: `frontend/src/components/ai/SqlResultViewer.tsx`
- Create: `frontend/src/app/assistant/page.tsx`
- Modify: `frontend/src/components/Navigation.tsx` (or sidebar layout)
- Modify: `frontend/src/lib/api.ts` (add AI client functions)
- Test: `npm --prefix frontend run typecheck` & `npm --prefix frontend run build`

**Interfaces:**
- Produces: Trang `/assistant` đầy đủ với chat bot, thanh chọn user mô phỏng RLS, hiển thị SQL sinh ra, Data Grid và Bar/Line chart renderer, nút "Convert to dbt Model".

- [ ] **Step 1: Bổ sung AI API client trong `frontend/src/lib/api.ts`**
- [ ] **Step 2: Xây dựng `SqlResultViewer.tsx` (Table & Chart View)**
- [ ] **Step 3: Xây dựng `AssistantChat.tsx` và trang `app/assistant/page.tsx`**
- [ ] **Step 4: Thêm link điều hướng AI Assistant trên Sidebar**
- [ ] **Step 5: Kiểm tra TypeScript & Next.js build và commit**

```bash
git add frontend/src/components/ai/ frontend/src/app/assistant/ frontend/src/lib/api.ts frontend/src/components/
git commit -m "feat(ui): implement interactive AI Assistant page with NL-to-SQL, data grid, and auto charts"
```

---

### Task 6: E2E Playwright Browser Testing & Visual Evidence Gate (MANDATORY GATE)

**Files:**
- Create: `scripts/e2e_verify_ai_assistant_ui.mjs`

- [ ] **Step 1: Viết kịch bản Playwright `scripts/e2e_verify_ai_assistant_ui.mjs`**
  - Mở `/assistant`.
  - Chọn user Alice (`LE_VN01`).
  - Gửi prompt: *"Thống kê doanh thu theo pháp nhân trong tháng này"*.
  - Kiểm tra SQL render, Data Grid hiển thị 1 dòng `LE_VN01`.
  - Chuyển sang user Bob (`LE_SG01` + `LE_VN01`) $\to$ Data Grid hiển thị 2 dòng.
  - Chuyển sang Chart View (Bar Chart).
  - Chụp ảnh màn hình: `ai_assistant_chat.png`, `ai_assistant_chart.png`.
- [ ] **Step 2: Chạy kiểm thử trình duyệt Playwright**
- [ ] **Step 3: Chạy full regression test suite 355+ tests**
- [ ] **Step 4: Cập nhật artifact `walkthrough.md` với đầy đủ bằng chứng hình ảnh**
- [ ] **Step 5: Commit local**
