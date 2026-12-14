# Implementation Plan: Tái Cấu Trúc /dashboards Thành BI & Analytics Portal Mỏng (Decoupled Metabase Studio)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tái cấu trúc trang `/dashboards` thành BI & Analytics Portal mỏng chuyên nghiệp: Bỏ iframe tĩnh mặc định và IDOR JWT signing, tập trung vào Data Mart Readiness, Deep-links sang Metabase Studio cổng 3020 và kết nối dữ liệu.

**Architecture:**
- Backend (`app/bi/router.py`): Xóa bỏ endpoint ký JWT tự do; bổ sung `GET /api/bi/dashboards`; tối ưu $O(1)$ đếm dòng schema `mart` qua `pg_class.reltuples`; hỗ trợ `METABASE_PUBLIC_URL` canonical.
- Frontend (`dashboards/page.tsx`): 3 tab chuẩn 1-tier:
  - Tab 1: `Data Mart Readiness & Catalog` (Tên mart, số cột, số dòng, freshness, deep-link explore)
  - Tab 2: `Curated Dashboards & Reports` (Card catalog với deep-link sang Metabase)
  - Tab 3: `BI Gateway & Architecture` (Trạng thái Metabase, thông số kết nối `bi_user`)
- Kiểm thử: Pytest backend 100% pass + Next.js build clean + Playwright E2E visual verification.

**Tech Stack:** FastAPI, PostgreSQL 18, Next.js 16 (React 19), Tailwind CSS, Lucide Icons, Playwright-core.

---

### Task 1: Tái Cấu Trúc Backend BI API (`backend/platform/app/bi/router.py`)

**Files:**
- Modify: `backend/platform/app/bi/router.py`
- Modify: `backend/platform/tests/test_bi_router.py`

- [ ] **Step 1: Cập nhật `GET /api/bi/status`**
Sử dụng `METABASE_PUBLIC_URL` canonical:
```python
metabase_port = os.environ.get("METABASE_PORT", "3020")
external_url = os.environ.get("METABASE_PUBLIC_URL", "").strip() or f"http://localhost:{metabase_port}"
```

- [ ] **Step 2: Tối ưu hóa đếm dòng `GET /api/bi/marts`**
Sử dụng `pg_class.reltuples` thay vì chạy `SELECT COUNT(*)` tuần tự cho từng bảng:
```python
cur.execute("""
    SELECT 
        c.relname AS table_name,
        c.relkind AS relkind,
        COALESCE(pg_catalog.obj_description(c.oid, 'pg_class'), '') AS table_description,
        COUNT(a.attname) AS column_count,
        GREATEST(0, c.reltuples::bigint) AS estimated_rows
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE n.nspname = 'mart'
      AND c.relkind IN ('r', 'v', 'm', 'p')
      AND NOT c.relname LIKE 'pg_%'
    GROUP BY c.relname, c.relkind, c.oid, c.reltuples
    ORDER BY c.relname ASC;
""")
```

- [ ] **Step 3: Bổ sung endpoint `GET /api/bi/dashboards`**
Trả về danh mục dashboard chính thức kèm deep-link:
```python
@router.get("/dashboards", dependencies=[Depends(check_token)])
def get_curated_dashboards():
    """Returns curated Metabase dashboards with deep-links to Metabase Studio."""
    metabase_port = os.environ.get("METABASE_PORT", "3020")
    external_url = os.environ.get("METABASE_PUBLIC_URL", "").strip() or f"http://localhost:{metabase_port}"
    return {
        "items": [
            {
                "id": 1,
                "name": "E-commerce & Revenue Insights",
                "description": "Comprehensive regional revenue, order counts, and category performance breakdown across business entities.",
                "category": "Executive & Sales",
                "metabase_url": f"{external_url}/dashboard/1",
                "updated_at": "Real-time sync",
            }
        ],
        "total": 1,
    }
```

- [ ] **Step 4: Chạy unit test backend**
Run: `pytest backend/platform/tests/test_bi_router.py`
Expected: 100% tests passed.

- [ ] **Step 5: Commit thay đổi backend**
```bash
git add backend/platform/app/bi/router.py backend/platform/tests/test_bi_router.py
git commit -m "feat(bi): refactor BI router with curated dashboards, fast mart catalog, and canonical URL"
```

---

### Task 2: Tái Cấu Trúc Giao Diện BI & Analytics Portal (`frontend/src/app/dashboards/page.tsx`)

**Files:**
- Modify: `frontend/src/app/dashboards/page.tsx`

- [ ] **Step 1: Chuẩn hóa Header & Toolbar**
- Nút `[Refresh]` và nút Primary `[Open Metabase Studio ↗]` mở cổng 3020 trên tab mới.
- Khai báo 3 Tab chuẩn:
  - `marts`: "Data Mart Readiness & Catalog" (icon Table)
  - `dashboards`: "Curated Dashboards & Reports" (icon LayoutDashboard / BarChart3)
  - `gateway`: "BI Gateway & Connections" (icon Network / Database)

- [ ] **Step 2: Tab 1 - Data Mart Readiness & Catalog**
- Danh mục toàn bộ bảng thuộc schema `mart`.
- Mỗi dòng có badge `mart.table`, số cột, số dòng ước tính, mô tả nghiệp vụ.
- Hai nút hành động:
  - `[Explore in Metabase ↗]`: Mở URL `{metabaseUrl}/browse/databases` hoặc query trực tiếp bảng đó.
  - `[Query with AI ↗]`: Điều hướng sang `/assistant` để hỏi đáp tự nhiên.

- [ ] **Step 3: Tab 2 - Curated Dashboards & Reports**
- Hiển thị danh mục dashboard dạng Card trực quan.
- Mỗi card có icon biểu đồ, tên báo cáo, danh mục (`Executive & Sales`), mô tả chi tiết, và nút to rõ `[Open Dashboard in Metabase ↗]`.
- Thẻ hướng dẫn nêu rõ: Báo cáo được phục vụ toàn màn hình trên Metabase Studio với đầy đủ bộ lọc tương tác.

- [ ] **Step 4: Tab 3 - BI Gateway & Connections**
- Card 1: Trạng thái container Metabase (Port 3020, Healthy, URL canonical).
- Card 2: Thông số kết nối an toàn PostgreSQL 18 (`host: postgres`, `db: dwh`, `schema: mart`, `user: bi_user` - Read-only isolation).
- Card 3: Hướng dẫn kết nối DBeaver, Tableau, PowerBI trực tiếp.

- [ ] **Step 5: Verify build frontend**
Run: `npm --prefix frontend run build`
Expected: Exited with code 0.

- [ ] **Step 6: Commit thay đổi frontend**
```bash
git add frontend/src/app/dashboards/page.tsx
git commit -m "feat(dashboards): refactor to thin BI & Analytics Portal matching Archetype standard"
```

---

### Task 3: Build & Khởi Động Lại Container `platform-web`

- [ ] **Step 1: Build lại image docker `platform-web`**
Run: `docker compose build platform-web`
Expected: Build thành công với tag `archetype/platform-web:0.2.0`.

- [ ] **Step 2: Khởi động lại container**
Run: `docker compose up -d --no-deps platform-web`
Expected: Container `archetype-dp-platform-web-1` running và `healthy`.

---

### Task 4: Kiểm Thử Tự Động Playwright & Chụp Ảnh Bằng Chứng (MANDATORY GATE)

**Files:**
- Create: `frontend/scripts/verify_dashboards_portal.mjs`

- [ ] **Step 1: Viết script Playwright điều hướng qua cả 3 Tab của BI Portal**
- Chụp ảnh Tab 1: `01_portal_marts_catalog.png`
- Chụp ảnh Tab 2: `02_portal_curated_dashboards.png`
- Chụp ảnh Tab 3: `03_portal_bi_gateway.png`

- [ ] **Step 2: Chạy script Playwright**
Run: `node frontend/scripts/verify_dashboards_portal.mjs`
Expected: Exit code 0, 3 ảnh chụp màn hình được lưu vào `docs/e2e-evidence/` và artifact directory.

- [ ] **Step 3: Cập nhật Walkthrough với bằng chứng trực quan và hoàn tất**
