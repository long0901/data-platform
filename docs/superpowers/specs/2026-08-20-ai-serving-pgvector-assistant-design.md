# Design Spec: AI Serving (`pgvector`) & AI Assistant (Text-to-SQL / Vector Search)

**Status:** Proposed  
**Date:** 2026-08-20  
**Target:** Data Platform Control Plane & PostgreSQL 18 DWH  
**Prerequisites:** 4-Layer Architecture (`raw` -> `staging` -> `dwh` -> `mart`), PostgreSQL Native RLS (`dwh.dim_user_entity_access`).

---

## 1. Overview & Business Objective

Hệ thống Data Platform bổ sung lớp **AI Serving Native** sử dụng extension `pgvector` trên PostgreSQL 18 và **AI Assistant** (Text-to-SQL + Semantic Search) nhằm mục tiêu:
1. **Self-Service Analytics**: Cho phép người dùng kinh doanh đặt câu hỏi bằng ngôn ngữ tự nhiên (tiếng Việt / tiếng Anh) và nhận kết quả truy vấn SQL, bảng số liệu và biểu đồ trực quan.
2. **Zero-Leakage Security via Native RLS**: Mọi câu truy vấn do AI sinh ra khi thực thi đều tự động áp dụng session context `app.user_id`, kế thừa toàn bộ cơ chế bảo mật cách ly đa pháp nhân (Multi-Entity RLS) đã xây dựng ở Item 2.
3. **Low-TCO & Zero Extra Vector DB**: Tận dụng trực tiếp `pgvector` và index `HNSW` trong PostgreSQL 18 hiện có, không cần triển khai thêm các dịch vụ Vector Database rời.
4. **Hybrid LLM Flexibility**: Hỗ trợ linh hoạt cả Cloud API (OpenAI, Gemini, Claude) và Local LLM (Ollama / Qwen2.5-Coder / DeepSeek-R1) qua cấu hình chuẩn.

---

## 2. Architecture & Data Model

```
                                  ┌────────────────────────────────────────────────────────┐
                                  │            Frontend UI (Next.js 16)                    │
                                  │   - AI Assistant Floating Drawer / Tab /assistant      │
                                  │   - Prompt Input, NL-to-SQL Viewer, Data & Chart Grid  │
                                  │   - Multi-Entity User Selector (Simulate RLS)          │
                                  └───────────────────────────┬────────────────────────────┘
                                                              │ POST /api/ai/query
                                                              │ POST /api/ai/sync-embeddings
                                                              ▼
                                  ┌────────────────────────────────────────────────────────┐
                                  │            Platform Backend (FastAPI)                  │
                                  │   - AI Service Router (`/api/ai/*`)                    │
                                  │   - Schema Embedding Syncer (dbt manifest + catalog)   │
                                  │   - Semantic RAG Retriever (Cosine Sim via HNSW)       │
                                  │   - Text-to-SQL Engine + SQL Guardrail Validator       │
                                  └─────────────┬────────────────────────────┬─────────────┘
                                                │                            │
                     (1) Vector Distance Search │                            │ (2) Generate SQL
                                                ▼                            ▼
┌────────────────────────────────────────────────────────────┐   ┌──────────────────────────┐
│              PostgreSQL 18 DWH (`dwh` db)                  │   │   LLM & Embedding Engine │
│  - Extension: `vector` (pgvector)                          │   │   - OpenAI / Compatible  │
│  - Schema: `ai`                                            │   │   - Google Gemini        │
│  - Table: `ai.schema_metadata_embeddings`                  │   │   - Local Ollama         │
│  - Table: `ai.query_history`                               │   │   - Mock Provider (CI)   │
│  - Enforced Session: `SET app.user_id = '<requester>'`     │   └──────────────────────────┘
│  - Tables: `mart.*`, `dwh.*`                               │
└────────────────────────────────────────────────────────────┘
```

### 2.1 Database Schema `ai` (`backend/postgres/init/004_ai_init.sql`)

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
    embedding vector(1536), -- Kích thước vector 1536 (OpenAI / Qwen / tương thích)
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

---

## 3. Backend AI Engine & API Layer

### 3.1 AI Provider Interface (`backend/platform/app/ai/providers.py`)

Tạo abstraction lớp LLM & Embedding độc lập để hỗ trợ đa nền tảng:
- `BaseLLMProvider`:
  - `generate_sql(prompt: str, schema_context: str) -> AIQueryResponse`
  - `generate_embedding(text: str) -> list[float]`
- Triển khai cụ thể:
  1. `OpenAICompatibleProvider`: Dùng cho OpenAI (`gpt-4o-mini`, `text-embedding-3-small`) hoặc Local Ollama (`/v1` API với `qwen2.5-coder:7b`).
  2. `GeminiProvider`: Dùng Google Gemini API (`gemini-2.0-flash`).
  3. `MockProvider`: Dùng cho automated tests & offline CI không cần internet/API keys.

### 3.2 SQL Guardrails & Security Validator (`backend/platform/app/ai/guardrails.py`)
Mọi câu SQL do LLM sinh ra trước khi chạy phải qua bộ lọc kiểm duyệt an toàn:
1. **Chỉ chấp nhận câu lệnh `SELECT`**: Chặn hoàn toàn `DROP`, `DELETE`, `UPDATE`, `INSERT`, `ALTER`, `TRUNCATE`, `GRANT`, `REVOKE`, `EXECUTE`.
2. **Read-Only Transaction Context**: Thực thi trong transaction `SET TRANSACTION READ ONLY`.
3. **Session User Context Injection**: Bắt buộc set `SET app.user_id = :user_id` trong cùng transaction connection để kích hoạt RLS policy.
4. **Statement Timeout & Row Limit**: Giới hạn timeout $5\text{s}$ và `LIMIT 500` để tránh câu query nặng treo DB.

### 3.3 Endpoints API (`backend/platform/app/ai/router.py`)

- `POST /api/ai/query`:
  - Request:
    ```json
    {
      "question": "Doanh thu theo từng pháp nhân trong tháng 8/2026",
      "user_id": "alice_vn@company.com",
      "execute": true,
      "limit": 100
    }
    ```
  - Response:
    ```json
    {
      "question": "...",
      "sql": "SELECT entity_code, SUM(amount) AS total_revenue FROM mart.mart_sales_summary ...",
      "explanation": "Câu truy vấn tính tổng doanh thu nhóm theo pháp nhân từ bảng mart_sales_summary...",
      "chart_suggestion": "bar",
      "tables_used": ["mart.mart_sales_summary"],
      "columns": ["entity_code", "total_revenue"],
      "data": [
        {"entity_code": "LE_VN01", "total_revenue": 450000000}
      ],
      "row_count": 1,
      "execution_time_ms": 42
    }
    ```
- `POST /api/ai/sync-embeddings`: Tự động trích xuất cấu trúc bảng từ `manifest.json` của dbt và Postgres catalog để tính toán vector embedding và lưu vào `ai.schema_metadata_embeddings`.
- `GET /api/ai/history`: Xem lịch sử các câu hỏi và SQL đã sinh.

---

## 4. Frontend UI Experience (`frontend/src/`)

1. **Floating AI Assistant Drawer & Dedicated `/assistant` Page**:
   - Header: Icon `Sparkles`, trạng thái kết nối AI Provider.
   - User Impersonation Bar: Dropdown cho phép chọn user giả lập (`alice_vn@company.com` - LE_VN01, `bob_regional@company.com` - LE_VN01+SG01, `charlie_all@company.com` - Toàn quyền) để kiểm chứng RLS trực quan.
   - Chat Interface:
     - Khung chat hỏi đáp thân thiện.
     - Chip câu hỏi gợi ý nhanh (e.g. *"Top 5 khách hàng nợ cao nhất"*, *"So sánh doanh thu giữa các entity"*).
2. **Interactive SQL & Data Result Card**:
   - SQL Code Snippet có highlight cú pháp.
   - Nút **"Run Query"** / **"Re-run"**.
   - Tab chuyển đổi giữa **Table View (Data Grid)** và **Chart View (Bar Chart / Line Chart)**.
   - Nút **"Convert to dbt Model"**: Mở sẵn `ModelFormModal` với SQL đã điền, chỉ cần bấm Plan -> Apply là tạo thành dbt model chính thức.

---

## 5. Automated Verification & Test Plan

1. **Unit Tests (`backend/platform/tests/test_ai_engine.py`)**:
   - Test SQL Guardrails: Chặn `DROP TABLE`, `UPDATE`, câu lệnh chứa SQL Injection.
   - Test RAG Retrieval: Tìm đúng bảng `mart_sales_summary` khi hỏi về doanh thu.
   - Test Embedding Syncer: Index đầy đủ các dbt models vào bảng vector.
2. **Integration Security Tests (`backend/platform/tests/test_ai_rls_integration.py`)**:
   - Test Text-to-SQL với User Alice (`LE_VN01`) $\to$ Kết quả truy vấn chỉ có dữ liệu `LE_VN01`.
   - Test Text-to-SQL với User Bob (`LE_SG01` + `LE_VN01`) $\to$ Kết quả truy vấn có dữ liệu 2 entity.
   - Test Text-to-SQL Unauthenticated $\to$ Trả về 0 dòng (Fail-Secure).
3. **Playwright E2E Browser Testing (`scripts/e2e_verify_ai_assistant_ui.mjs`)**:
   - Tương tác mở AI Assistant, nhập prompt câu hỏi, kiểm tra SQL được sinh, chuyển đổi sang Chart và chụp ảnh màn hình bằng chứng trực quan.
