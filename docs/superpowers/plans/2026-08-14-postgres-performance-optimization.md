# Tối Ưu Hiệu Năng Trang `/postgres` (Backend & Frontend) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Triệt tiêu các điểm nghẽn hiệu năng cho page `/postgres`: COUNT(*) có điều kiện tránh timeout trên bảng lớn, connection pool 10 kết nối an toàn cho PostgreSQL, React Query client-side cache + deduplication + invalidation, gzip response payload, và lazy-load Monaco Editor.

**Architecture:** 
- Backend: `ThreadedConnectionPool(minconn=1, maxconn=10)` + context manager `get_connection()`, query guards cho `overview(exact=False)`, GZipMiddleware.
- Frontend: `@tanstack/react-query` trong `providers.tsx`, query keys chuẩn hóa cho schemas/tables/columns/preview/overview/ddl, `LazyMonaco.tsx` với `next/dynamic`, response compression tại Next.js proxy route.

**Tech Stack:** FastAPI, psycopg2-binary ThreadedConnectionPool, Next.js 14/15, TanStack React Query, Lucide React, Playwright CDP.

## Global Constraints

- Không sửa đổi interface/contract hiện có của `with get_connection() as conn:` để 151 unit test backend tiếp tục pass 100%.
- Không dùng arbitrary values trong TSX.
- Giữ vững toàn bộ quy tắc bảo vệ schema hệ thống (`raw`, `staging`, `intermediate`, `dwh`, `mart`).
- Commit local sau mỗi task hoàn thành, không push, không amend.
- Kiểm thử tự động Web UI qua Chrome DevTools Protocol (CDP) và chụp ảnh màn hình bằng chứng trực quan.

---

### Task 1: BE — COUNT(*) Có Điều Kiện & Overview UX

**Files:**
- Modify: `backend/platform/app/catalog.py`
- Modify: `backend/platform/app/api.py`
- Modify: `backend/platform/tests/test_catalog.py`
- Modify: `frontend/src/lib/pgApi.ts`
- Modify: `frontend/src/components/postgres/OverviewTab.tsx`

- [ ] **Step 1: Viết test failing cho overview với exact flag và threshold**
Trong `backend/platform/tests/test_catalog.py`, thêm test case:
```python
def test_overview_skips_count_when_estimate_is_large_unless_exact():
    # Khi row_estimate >= 100_000 và exact=False -> exact_row_count is None
    # Khi exact=True -> gọi SELECT count(*)
```

- [ ] **Step 2: Cập nhật `catalog.py` và `api.py`**
Thêm `COUNT_EXACT_THRESHOLD = 100_000`.
Cập nhật `overview(schema: str, table: str, exact: bool = False)`:
Chỉ chạy `SELECT count(*)` nếu `exact=True` hoặc `row_estimate < COUNT_EXACT_THRESHOLD`.
Trong `api.py`, cập nhật route:
`@router.get("/schemas/{schema}/tables/{table}/overview")` nhận `exact: bool = False`.

- [ ] **Step 3: Cập nhật frontend `pgApi.ts` và `OverviewTab.tsx`**
Trong `pgApi.ts`, hàm `pgOverview(schema, table, exact: boolean = False)`.
Trong `OverviewTab.tsx`, nếu `exact_row_count !== null` hiển thị số dòng chính xác; nếu `null` hiển thị `~formatNumber(row_estimate) (ước lượng)` kèm nút bấm nhỏ `"Đếm chính xác"` gọi lại với `exact=true`.

- [ ] **Step 4: Chạy backend pytest**
Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_catalog.py -v`
Expected: PASS

- [ ] **Step 5: Commit**
```bash
git add backend/platform/app/catalog.py backend/platform/app/api.py backend/platform/tests/test_catalog.py frontend/src/lib/pgApi.ts frontend/src/components/postgres/OverviewTab.tsx
git commit -m "feat(perf): implement conditional count(*) and exact count on demand"
```

---

### Task 2: BE — Threaded Connection Pool & Chống Connection Lồng

**Files:**
- Modify: `backend/platform/app/catalog.py`
- Modify: `backend/platform/tests/test_catalog.py`

- [ ] **Step 1: Viết test failing cho Connection Pool và reuse connection**
Thêm test case kiểm tra `get_connection()` lấy và trả connection về pool, và `_list_columns` tái sử dụng connection trong `build_ddl`/`insert_row`.

- [ ] **Step 2: Cấu hình `ThreadedConnectionPool` trong `catalog.py`**
Khởi tạo lazy module-level pool `minconn=1, maxconn=10` với lock an toàn thread:
```python
_POOL: psycopg2.pool.ThreadedConnectionPool | None = None
_POOL_LOCK = threading.Lock()

@contextmanager
def get_connection():
    # lấy conn từ pool -> yield -> rollback + putconn
    # xử lý OperationalError retry 1 lần
```
Tách `_list_columns(conn, schema, table)` để `build_ddl` và `insert_row` không mở connection lồng.

- [ ] **Step 3: Chạy toàn bộ backend tests**
Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests -v`
Expected: PASS (151+ tests)

- [ ] **Step 4: Commit**
```bash
git add backend/platform/app/catalog.py backend/platform/tests/test_catalog.py
git commit -m "feat(perf): add ThreadedConnectionPool and eliminate nested connections"
```

---

### Task 3: FE — React Query Integration, Providers & AbortController

**Files:**
- Modify: `frontend/package.json`
- Create: `frontend/src/app/providers.tsx`
- Modify: `frontend/src/app/layout.tsx`
- Modify: `frontend/src/lib/pgApi.ts`

- [ ] **Step 1: Cài đặt `@tanstack/react-query`**
Run: `cd frontend && npm install @tanstack/react-query`

- [ ] **Step 2: Tạo `providers.tsx` và bọc trong `layout.tsx`**
Tạo `frontend/src/app/providers.tsx` (`"use client"`):
```tsx
"use client";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@/components/ui/Toast";

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  );
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}
```
Bọc `Providers` vào `layout.tsx`.

- [ ] **Step 3: Cập nhật `pgApi.ts` hỗ trợ AbortSignal & Default Limit 50**
Thêm tham số `signal?: AbortSignal` vào tất cả các hàm GET trong `pgApi.ts`.
Đặt `DEFAULT_PREVIEW_LIMIT = 50`.

- [ ] **Step 4: Kiểm tra typecheck**
Run: `cd frontend && npm run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**
```bash
git add frontend/package.json frontend/package-lock.json frontend/src/app/providers.tsx frontend/src/app/layout.tsx frontend/src/lib/pgApi.ts
git commit -m "feat(perf): integrate TanStack React Query and AbortController support"
```

---

### Task 4: FE — Refactor Components sang React Query (Cache & Invalidation)

**Files:**
- Modify: `frontend/src/components/postgres/SchemaTree.tsx`
- Modify: `frontend/src/components/postgres/PreviewTab.tsx`
- Modify: `frontend/src/components/postgres/SchemaTab.tsx`
- Modify: `frontend/src/components/postgres/OverviewTab.tsx`
- Modify: `frontend/src/components/postgres/DdlTab.tsx`
- Modify: `frontend/src/components/postgres/CreateSchemaDialog.tsx`
- Modify: `frontend/src/components/postgres/CreateTableDialog.tsx`
- Modify: `frontend/src/components/postgres/CreateViewDialog.tsx`
- Modify: `frontend/src/components/postgres/InsertRowDialog.tsx`
- Modify: `frontend/src/components/postgres/DropSchemaDialog.tsx`
- Modify: `frontend/src/app/postgres/page.tsx`

- [ ] **Step 1: Cập nhật `SchemaTree.tsx` dùng `useQuery`**
Thay thế state `relations` tự quản bằng React Query:
Dùng `useQuery` cho `['pg', 'schemas']` và per-schema query cho `['pg', 'tables', schema]`.
Sử dụng `useMemo` lọc tìm kiếm schemas.

- [ ] **Step 2: Cập nhật các tab (Preview, Schema, Overview, DDL)**
Chuyển đổi fetch trong `PreviewTab`, `SchemaTab`, `OverviewTab`, `DdlTab` sang `useQuery`.
Các request cùng gọi `pgColumns` sẽ tự động dedupe và chia sẻ cache.
Đổi preview limit hiển thị mặc định thành 50 dòng.

- [ ] **Step 3: Cập nhật Dialogs & Invalidation khi mutation**
Thêm `useQueryClient()` vào các dialogs:
- Tạo/xóa bảng/view → `queryClient.invalidateQueries({ queryKey: ['pg', 'tables', schema] })`
- Tạo/xóa schema → `queryClient.invalidateQueries({ queryKey: ['pg', 'schemas'] })`
- Insert row → `queryClient.invalidateQueries({ queryKey: ['pg', 'preview', schema, table] })` và `queryClient.invalidateQueries({ queryKey: ['pg', 'overview', schema, table] })`

- [ ] **Step 4: Kiểm tra lint & typecheck**
Run: `cd frontend && npm run lint -- --fix && npm run typecheck`
Expected: PASS 0 error.

- [ ] **Step 5: Commit**
```bash
git add frontend/src/components/postgres/ frontend/src/app/postgres/
git commit -m "feat(perf): refactor catalog components to React Query with precise cache invalidation"
```

---

### Task 5: Nén Response Gzip (FastAPI & Next.js Proxy)

**Files:**
- Modify: `backend/platform/app/main.py`
- Modify: `frontend/src/app/api/[...path]/route.ts`

- [ ] **Step 1: Thêm `GZipMiddleware` vào `main.py`**
```python
from starlette.middleware.gzip import GZipMiddleware
app.add_middleware(GZipMiddleware, minimum_size=1024)
```

- [ ] **Step 2: Cập nhật `route.ts` trong Next.js API Proxy**
Nếu request có header `Accept-Encoding: gzip` và response upstream là JSON, nén response qua `CompressionStream("gzip")` và gắn header `Content-Encoding: gzip`.

- [ ] **Step 3: Kiểm tra lint & typecheck**
Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS

- [ ] **Step 4: Commit**
```bash
git add backend/platform/app/main.py frontend/src/app/api/[...path]/route.ts
git commit -m "feat(perf): enable gzip response compression across API and Proxy layers"
```

---

### Task 6: Dynamic Lazy Monaco & Prune Locale Assets

**Files:**
- Create: `frontend/src/components/LazyMonaco.tsx`
- Modify: `frontend/src/components/postgres/DdlTab.tsx`
- Modify: `frontend/src/components/postgres/CreateViewDialog.tsx`
- Modify: `frontend/scripts/copy-monaco-assets.mjs`

- [ ] **Step 1: Tạo `LazyMonaco.tsx`**
```tsx
import dynamic from "next/dynamic";

export const LazyMonaco = dynamic(() => import("@/components/MonacoYaml"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[450px] items-center justify-center text-xs text-text-secondary">
      Đang tải Monaco Editor...
    </div>
  ),
});
```

- [ ] **Step 2: Cập nhật `DdlTab.tsx` và `CreateViewDialog.tsx` dùng `LazyMonaco`**
Thay thế import tĩnh bằng `LazyMonaco`.

- [ ] **Step 3: Cập nhật `copy-monaco-assets.mjs` để prune locale thừa**
Bỏ qua các file `nls.messages.*.js` trong thư mục monaco editor.

- [ ] **Step 4: Kiểm tra build & lint**
Run: `cd frontend && npm run lint && npm run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**
```bash
git add frontend/src/components/LazyMonaco.tsx frontend/src/components/postgres/DdlTab.tsx frontend/src/components/postgres/CreateViewDialog.tsx frontend/scripts/copy-monaco-assets.mjs
git commit -m "feat(perf): lazy load Monaco Editor and prune unused locale assets"
```

---

### Task 7: Docker Rebuild & CDP Real-User Verification

**Files:**
- Modify: `walkthrough.md`

- [ ] **Step 1: Rebuild container Docker**
Run: `docker compose up -d --build platform-web platform-api`
Expected: All containers started and healthy.

- [ ] **Step 2: Chạy script Playwright CDP kiểm thử toàn diện**
Kịch bản test:
- Mở trang `/postgres`, kiểm tra lazy Monaco (chưa tải đến khi mở DDL tab).
- Chuyển đổi tab Preview ↔ Schema ↔ Overview ↔ DDL: xác nhận hiển thị tức thì từ React Query cache.
- Bấm nút "Đếm chính xác" trong Overview Tab.
- Thao tác Insert Row: xác nhận tab Preview tự động cập nhật dòng mới mà không cần F5.
- Chụp ảnh màn hình các milestone quan trọng.

- [ ] **Step 3: Cập nhật `walkthrough.md`**
Đính kèm kết quả benchmark độ trễ, lưu lượng mạng và hình ảnh nghiệm thu.

- [ ] **Step 4: Commit**
```bash
git commit -am "docs(walkthrough): update performance optimization verification and screenshots"
```
