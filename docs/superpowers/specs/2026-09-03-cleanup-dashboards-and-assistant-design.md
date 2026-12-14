# Specification: Xóa Bỏ /dashboards & /assistant — Đặt Nút "Open Metabase ↗" Lên Header Top Bar

## 1. Bối Cảnh & Mục Tiêu
Archetype là một **Data Platform Control Plane** chuyên sâu về kỹ thuật dữ liệu (ELT): Ingestion (`dlt`), Transformation (`dbt`), Orchestration (`Airflow`), Storage (`Postgres 18`) và Semantic Vector (`pgvector`).
- Hai trang `/dashboards` và `/assistant` là các tính năng thừa thãi, không thuộc trách nhiệm của Control Plane:
  - `/dashboards`: Chỉ là một wrapper rỗng dẫn sang Metabase port 3020.
  - `/assistant`: Chatbot Text-to-SQL kèm mock user selector (`admin@company.com`, `user_north@company.com`), không mang lại giá trị vận hành thực tế.
- **Quyết định kiến trúc**:
  1. Xóa sạch 100% mã nguồn, API, tests và UI của hai trang `/dashboards` và `/assistant`.
  2. Dọn sạch mục `AI & SERVING` khỏi Sidebar để Sidebar chỉ còn các module kỹ thuật cốt lõi.
  3. Đặt nút bấm **`[Open Metabase ↗]`** cố định ở góc phải thanh Top Bar Header (`AppShell.tsx`), ngang hàng với logo Archetype, cho phép truy cập Metabase Studio từ mọi trang.

---

## 2. Danh Sách Các File Cần Xóa & Chỉnh Sửa

### 2.1 Xóa Hoàn Toàn (Delete):
- **Frontend Pages & Components**:
  - `frontend/src/app/dashboards/` (toàn bộ thư mục)
  - `frontend/src/app/assistant/` (toàn bộ thư mục)
  - `frontend/src/components/ai/` (gồm `AssistantChat.tsx` và `SqlResultViewer.tsx`)
  - `frontend/scripts/verify_dashboards_portal.mjs`
- **Backend Routers, Services & Tests**:
  - `backend/platform/app/bi/` (gồm `router.py`)
  - `backend/platform/app/ai/router.py` (API Text-to-SQL)
  - `backend/platform/app/ai/service.py` (Service RAG SQL)
  - `backend/platform/app/ai/guardrails.py` (SQL guardrail)
  - `backend/platform/tests/test_bi_router.py`
  - `backend/platform/tests/test_ai_rls_security.py`
  - `backend/platform/tests/test_ai_guardrails.py`

### 2.2 Giữ Nguyên Tuyệt Đối (Keep):
- `backend/platform/app/ai/vector_router.py` (API Vector Studio)
- `backend/platform/app/ai/vector_service.py` (pgvector HNSW sync & search)
- `backend/platform/app/ai/providers.py` (Embedding generator cho Vector Studio)
- `frontend/src/app/vectors/` (Vector Studio UI hoàn chỉnh)
- Toàn bộ tests liên quan đến Vector: `test_vector_bundle_contract.py`, `test_vector_search_api.py`, `test_ai_providers.py`.

### 2.3 Chỉnh Sửa (Modify):
- **`frontend/src/components/layout/AppShell.tsx`**:
  - Thêm nút `[Open Metabase ↗]` (icon `BarChart3` + `ExternalLink`) ở góc phải của `<header>` ngang hàng với Logo Archetype.
- **`frontend/src/components/SidebarNav.tsx`**:
  - Xóa bỏ toàn bộ section `AI & SERVING`.
- **`frontend/src/lib/api.ts`**:
  - Xóa bỏ các hàm và interface `apiAiQuery`, `apiAiSyncEmbeddings`, `apiAiGetHistory`.
- **`backend/platform/app/main.py`**:
  - Xóa bỏ import và `app.include_router` của `ai_router` và `bi_router`.

---

## 3. Kế Hoạch Xác Thực (Verification Plan)
1. **Pytest**: Chạy toàn bộ test suite của `platform-api` trong container:
   `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/` $\to$ 100% tests pass.
2. **Next.js Build**: `npm --prefix frontend run build` $\to$ Exit code 0, không có broken links.
3. **Docker Build**: Build lại image `platform-web:0.2.0` và khởi động lại container healthy.
4. **Playwright E2E**: Chụp ảnh màn hình thanh Top Bar Header trên cổng 3010 chứng minh nút `[Open Metabase ↗]` hoạt động và Sidebar đã sạch sẽ.
