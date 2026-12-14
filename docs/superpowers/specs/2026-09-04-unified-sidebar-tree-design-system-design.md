# Đặc Tả Thiết Kế: Chuẩn Hoá Toàn Diện Hệ Thống Sidebar (Left Sidebar Design System)

## 1. Mục Tiêu (Goals)
Thiết lập và áp dụng bộ quy chuẩn thiết kế thống nhất cho thanh điều hướng/cây danh mục bên trái (**Left Sidebar / Tree Panel**) trên toàn bộ các phân hệ chính của Archetype:
- **Chuẩn tham chiếu (Golden Standard):** Lấy thanh Sidebar của **PostgreSQL Catalog** (`SchemaTree.tsx`) làm khuôn mẫu chuẩn mực.
- **Phạm vi áp dụng đồng bộ:**
  1. `frontend/src/app/pipelines/page.tsx` (**Pipelines Studio**)
  2. `frontend/src/app/dbt/page.tsx` (**dbt Studio**)
  3. `frontend/src/components/dlt/IngestionSidebar.tsx` (**Ingestion Studio**)
  4. `frontend/src/app/workspace/page.tsx` (**Workspace Studio**)
  5. `frontend/src/components/vectors/VectorTreeSidebar.tsx` (**Vectors Studio**)
- **Nguyên tắc thẩm mỹ & kỹ thuật:**
  - **In hoa nhất quán (Uppercase):** Toàn bộ tiêu đề nhóm và tầng dữ liệu/danh mục (`SCHEMAS`, `RAW`, `STAGING`, `DWH`, `MART`, `PIPELINES`, `SOURCES`, `MODELS`, `CONNECTIONS`, v.v.) hiển thị in hoa với tracking rộng (`uppercase tracking-wider font-semibold text-xs`).
  - **Tối giản & Không màu mè (Clean Minimalism):** Xoá bỏ triệt để các chấm tròn trạng thái màu xanh/vàng (`bg-success`, `bg-warning`) và chữ màu mè trên tiêu đề nhóm của Pipelines/Ingestion. Toàn bộ icon nhóm và chevron đều dùng tone xám trung tính `text-text-secondary` size 14.
  - **Trạng thái chọn thanh lịch (Refined Selection State):** Đồng bộ hiệu ứng item được chọn sang nền `bg-primary-light font-semibold text-primary rounded transition-colors`, loại bỏ toàn bộ các đường viền đứng thô ráp `border-l-2 border-primary`.
  - **Công cụ header đồng bộ:** Nút Refresh thiết kế phẳng (`size-6 rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary`), không kẻ viền hộp nổi cộm.

---

## 2. Đặc Tả Chi Tiết Quy Chuẩn Thiết Kế (Design System Specs)

### 2.1. Thanh Khung Sidebar (Sidebar Shell)
- Chiều rộng: Thống nhất chuẩn `w-72` hoặc `w-tree-panel` (288px) / `w-80` (320px).
- Bố cục: `shrink-0 border-r border-border bg-surface flex flex-col h-[calc(100vh-48px)] select-none`.

### 2.2. Header Phân Hệ & Thanh Công Cụ (Top Section Header)
- Icon phân hệ: Size 16-18, tone trung tính hoặc accent nhẹ (`text-primary` hoặc `text-info-text`).
- Tên phân hệ: `text-sm font-semibold text-text-primary`.
- Nút Refresh: `flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors`.

### 2.3. Hộp Tìm Kiếm (Search Box)
- Input: `w-full rounded-md border border-border bg-bg-app py-1.5 pl-8 pr-2.5 text-13 text-text-primary placeholder:text-text-disabled focus:border-primary focus:bg-surface focus:outline-none`.
- Icon kính lúp: `Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"`.

### 2.4. Tiêu Đề Nhóm Danh Mục Cấp 1 (Group Section Header)
- Khung: `mb-1.5 flex items-center justify-between border-b border-border px-2 pb-2`.
- Chữ: `text-2xs font-bold uppercase tracking-wider text-text-secondary`.
- Nút Action (nếu có, ví dụ `+ New`): `flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-primary`.

### 2.5. Tầng Dữ Liệu / Nhóm Con Cấp 2 (Layer / Collapsible Node)
- Khung nút toggle: `flex w-full items-center justify-between rounded py-1.5 px-2 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary hover:bg-bg transition-colors cursor-pointer`.
- Icon mũi tên: `ChevronDown/Right size={14} className="shrink-0 text-text-secondary"`.
- Icon nhóm (Layers, Database, FileText...): `size={14} className="shrink-0 text-text-secondary"`.
- Typography: `truncate text-xs font-semibold uppercase tracking-wider text-text-secondary`.
- Badge đếm số lượng (nếu có): `font-mono text-3xs font-normal text-text-disabled` hoặc `rounded bg-bg px-1.5 py-0.2 text-3xs text-text-secondary`.

### 2.6. Mục Con Dữ Liệu Được Chọn (Child Item Node & Selection State)
- Item thường: `flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-13 transition-colors text-text-secondary hover:bg-bg hover:text-text-primary cursor-pointer`.
- Item đang được chọn (**Active**): `bg-primary-light font-semibold text-primary rounded transition-colors` (Tuyệt đối không dùng `border-l-2`).

---

## 3. Kế Hoạch Áp Dụng Cho Từng Trang Cụ Thể

### 3.1. Pipelines Studio (`frontend/src/app/pipelines/page.tsx`)
- Thay header nhóm: `PIPELINES` thay vì tiêu đề cồng kềnh.
- Nhóm `ACTIVE`: Bỏ màu `text-success` và chấm xanh tròn `bg-success`, chuyển sang `text-xs font-semibold uppercase tracking-wider text-text-secondary`.
- Nhóm `PAUSED`: Bỏ màu `text-warning` và chấm vàng tròn `bg-warning`, chuyển sang `text-xs font-semibold uppercase tracking-wider text-text-secondary`.
- Nhóm `ADHOC & SYSTEM`: Đồng bộ in hoa.
- Item pipeline: Xoá `border-l-2 border-primary`, thay bằng `bg-primary-light font-semibold text-primary rounded`.

### 3.2. dbt Studio (`frontend/src/app/dbt/page.tsx`)
- Nhóm `SOURCES`: Giữ chuẩn in hoa `text-xs font-semibold uppercase tracking-wider text-text-secondary`.
- Nhóm `MODELS`: Chuẩn hoá các layer `STAGING`, `DWH`, `MART` hiển thị in hoa `text-xs font-semibold uppercase tracking-wider text-text-secondary`.
- Nhóm `SEEDS`: Giữ chuẩn in hoa `text-xs font-semibold uppercase tracking-wider text-text-secondary`.
- Item models & sources: Xoá `border-l-2 border-primary`, thay bằng `bg-primary-light font-semibold text-primary rounded`.
- Nút Refresh: Đổi sang nút phẳng không viền hộp.

### 3.3. Ingestion Studio (`frontend/src/components/dlt/IngestionSidebar.tsx`)
- Tiêu đề nhóm nguồn: Chuyển `Database Sources` sang `DATABASE SOURCES` (`text-2xs font-bold uppercase tracking-wider text-text-secondary`).
- Tên các nhóm Connection: Đổi từ `font-mono text-primary font-bold text-xs` chữ thường sang `text-xs font-semibold uppercase tracking-wider text-text-secondary`.
- Icon Database: Đổi từ `text-primary` sang xám trung tính `text-text-secondary`.
- Nút Refresh: Đổi sang nút phẳng không viền hộp.

### 3.4. Workspace Studio (`frontend/src/app/workspace/page.tsx`)
- Nút Refresh: Đổi sang nút phẳng `size-6 p-1 text-text-secondary hover:bg-bg hover:text-text-primary` không viền hộp.
- Các nhóm `PIPELINES`, `INGESTION`, `TRANSFORMATION`, `SEEDS`, `VECTORS`, `DASHBOARDS`, `CONFIG & OTHERS`: Đảm bảo đồng bộ kích thước font `text-xs font-semibold uppercase tracking-wider text-text-secondary` và icon Chevron size 14.

### 3.5. Vectors Studio (`frontend/src/components/vectors/VectorTreeSidebar.tsx`)
- Header: Đổi sang `VECTOR SCHEMAS` (`text-2xs font-bold uppercase tracking-wider text-text-secondary`).
- Schemas: Hiển thị in hoa `text-xs font-semibold uppercase tracking-wider text-text-secondary`.

---

## 4. Kế Hoạch Xác Minh & Kiểm Thử (Verification Plan)

### 4.1. Static Analysis & Type Checking
- Chạy `npm --prefix frontend run typecheck` để bảo đảm 0 lỗi TypeScript trên toàn bộ 5 trang.

### 4.2. Docker Image Rebuild
- Rebuild container: `docker compose build platform-web && docker compose up -d platform-web`.

### 4.3. Automated Browser Testing & Visual Evidence Matrix (MANDATORY GATE per AGENTS.md)
- Viết kịch bản tự động `scripts/e2e_verify_all_sidebars_design_system.mjs` duyệt qua 5 trang:
  1. `/postgres`
  2. `/pipelines`
  3. `/dbt`
  4. `/dlt`
  5. `/workspace`
- Chụp ảnh màn hình thanh sidebar của từng trang lưu vào `docs/e2e-evidence/` và nhúng vào báo cáo `walkthrough.md`.
- So sánh đối chiếu trực quan để xác nhận:
  - Font size, in hoa, màu xám trung tính giống nhau 100%.
  - Không còn chấm màu mè hay viền đứng `border-l-2`.
  - Trạng thái selected đồng bộ hoàn toàn.
