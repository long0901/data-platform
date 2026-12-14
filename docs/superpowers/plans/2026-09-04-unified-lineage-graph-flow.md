# Unified Lineage Graph Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuẩn hóa toàn bộ cơ chế chuyển động quan hệ (edge flow animation) và tương tác chọn node trực tiếp bên trong `LineageGraph.tsx`, giúp trang Pipelines, DBT Studio và các modal tự động đồng bộ dòng chảy dữ liệu sống động mà không cần thêm prop rời rạc.

**Architecture:** Biến `LineageGraph` thành single-source-of-truth với cơ chế dual-mode selection (hỗ trợ cả controlled và uncontrolled state). Khi không có node nào được focus, tất cả các quan hệ tự động chuyển động nét đứt màu xanh (`var(--color-primary)`). Khi người dùng click chọn 1 node, graph kích hoạt Focus Mode (nhánh liên quan sáng và chuyển động, các nhánh khác mờ đi). Rebuild Docker container `platform-web` để đưa trực tiếp mã nguồn vào runtime.

**Tech Stack:** Next.js 16, React 19, @xyflow/react, Tailwind CSS, Docker Compose.

## Global Constraints

- Không nâng cấp dependency ngoài version pin.
- Giữ nguyên toàn bộ logic hiện có của DBT Studio (`/dbt`).
- Sau khi chỉnh sửa code UI, BẮT BUỘC kiểm tra build và kiểm thử trực quan trên trình duyệt (MANDATORY GATE).

---

### Task 1: Refactor `LineageGraph.tsx` với Unified Flow & Internal Selection

**Files:**
- Modify: `frontend/src/components/LineageGraph.tsx:50-420,565-585`

**Interfaces:**
- Removes: `animateAllEdges?: boolean` from `LineageGraphProps`.
- Manages: `internalSelectedId: string | null`.
- Produces: `effectiveSelectedId: string | null` combining controlled `selectedNodeId` and uncontrolled `internalSelectedId`.

- [ ] **Step 1: Cập nhật Props và State trong `LineageGraph.tsx`**
  - Xoá `animateAllEdges?: boolean` khỏi `LineageGraphProps`.
  - Khai báo state `const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);`.
  - Tính `const effectiveSelectedId = selectedNodeId !== undefined ? selectedNodeId : internalSelectedId;`.

- [ ] **Step 2: Cập nhật xử lý click node và toolbar**
  - Thay thế `selectedNodeId` bằng `effectiveSelectedId` trong tính toán `isFocusModeEnabled`, `connectedNodeIds`, `CustomLineageNode`, và thanh công cụ Hops Selector.
  - Tạo hàm `handleNodeClick = (_: React.MouseEvent, node: Node)`:
    - Gọi `onSelectNode?.(node.id)`.
    - Nếu `selectedNodeId === undefined`: `setInternalSelectedId((prev) => (prev === node.id ? null : node.id))`.
  - Gắn `onNodeClick={handleNodeClick}` vào component `<ReactFlow>`.

- [ ] **Step 3: Cập nhật logic tính toán `flowEdges`**
  - Tính toán `shouldAnimate = !isFocusActive || isConnectedEdge || Boolean(isSourceRunning)`.
  - Cập nhật style cho edge:
    - Nếu `isFocusActive && !isConnectedEdge`: `stroke: "var(--color-border)"`, `strokeWidth: 1.5`, `opacity: 0.25`.
    - Cạnh đang chạy: `stroke: "var(--color-warning)"`, `strokeWidth: 2`, `opacity: 1`.
    - Cạnh đang hoạt động hoặc mặc định: `stroke: "var(--color-primary)"`, `strokeWidth: 2`, `opacity: 0.9`.

---

### Task 2: Dọn dẹp Consumer Props tại `frontend/src/app/pipelines/page.tsx`

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx:1145-1160`

- [ ] **Step 1: Gỡ bỏ prop thừa `animateAllEdges`**
  - Xoá `animateAllEdges={true}` khỏi `<LineageGraph>` trong `frontend/src/app/pipelines/page.tsx`.

---

### Task 3: Build Verification & Docker Runtime Rebuild

**Files:**
- Run commands in repository root.

- [ ] **Step 1: Kiểm tra build tĩnh Next.js**
  - Chạy `npm run build` trong thư mục `frontend/`.
  - Xác nhận build thành công 0 lỗi.

- [ ] **Step 2: Rebuild Docker container `platform-web`**
  - Chạy lệnh: `docker compose build platform-web && docker compose up -d platform-web`.
  - Kiểm tra trạng thái container bằng `docker ps` bảo đảm trạng thái `healthy`.

---

### Task 4: Kiểm thử Trực quan & Bằng chứng Nghiệm thu (MANDATORY GATE)

- [ ] **Step 1: Kiểm thử trên trình duyệt**
  - Mở `http://localhost:3010/pipelines`.
  - Kiểm tra các đường nối chuyển động dòng chảy liên tục.
  - Click vào 1 node (ví dụ `raw.erp_stores` hoặc `stg_stores`), xác minh kích hoạt Focus Mode.
  - Mở `http://localhost:3010/dbt`, xác minh trang DBT hoạt động bình thường.
  - Chụp ảnh màn hình làm bằng chứng trực quan.

- [ ] **Step 2: Commit Git**
  - Thực hiện commit local cho toàn bộ thay đổi.
