# Thiết kế: Chuẩn hóa Luồng Dữ liệu Chuyển động (Unified Flowing Lineage Graph) dùng chung cho toàn bộ Hệ thống

**Ngày tạo**: 2026-09-04  
**Trạng thái**: Đã phê duyệt (Approved by User)  
**Mục tiêu**: Chuẩn hóa toàn bộ cơ chế chuyển động quan hệ (edge animation) và tương tác focus trực tiếp bên trong component [`LineageGraph.tsx`](frontend/src/components/LineageGraph.tsx) làm Single Source of Truth, giúp cả DBT Studio, Pipelines page và các modal tự động đồng bộ hành vi chuyển động dòng chảy sống động mà không cần cấu hình prop rời rạc.

---

## 1. Bối cảnh & Mục đích

- Trước đây, việc chuyển động các cạnh trong đồ thị phụ thuộc vào `selectedNodeId` do component cha truyền vào (`/dbt` có truyền, `/pipelines` không truyền).
- Việc tạo thêm prop cục bộ `animateAllEdges` ở trang Pipelines tạo ra sự phân mảnh cấu hình giữa các trang cùng dùng chung một component đồ thị.
- Bản chất của Lineage Graph trong Data Platform là sơ đồ dòng chảy dữ liệu (Data Flow Lineage). Do đó:
  1. Khi chưa có node nào được chọn, toàn bộ quan hệ giữa các bảng/model phải tự động chuyển động nét đứt liên tục (`animated: true`) với màu xanh thương hiệu (`var(--color-primary)`).
  2. Bất kỳ trang nào sử dụng `LineageGraph` đều cho phép người dùng click chọn node để kích hoạt Focus Mode (nhánh liên kết sáng và chuyển động, các nhánh ngoài mờ đi) mà không bắt buộc component cha phải tự quản lý state.
  3. Khi có tác vụ đang nạp hoặc build (`isSourceRunning`), đường nối liên quan tự động chuyển sang màu cam cảnh báo (`var(--color-warning)`).

---

## 2. Thiết kế Kỹ thuật Chi tiết

### 2.1. Quản lý Selection Kép (Controlled & Uncontrolled State)
File: [frontend/src/components/LineageGraph.tsx](file:///home/cthuy/archetype/architype/frontend/src/components/LineageGraph.tsx)

- **Loại bỏ**: Prop `animateAllEdges?: boolean`.
- **State nội bộ**:
  ```typescript
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  ```
- **Xác định Node đang được Focus**:
  ```typescript
  const effectiveSelectedId = selectedNodeId !== undefined ? selectedNodeId : internalSelectedId;
  ```
- **Xử lý Click Node**:
  ```typescript
  const handleSelectNode = (id: string) => {
    if (onSelectNode) {
      onSelectNode(id);
    }
    if (selectedNodeId === undefined) {
      setInternalSelectedId((prev) => (prev === id ? null : id));
    }
  };
  ```
  Nếu click lại vào chính node đang chọn, hệ thống tự hủy chọn (`null`) để trở về trạng thái dòng chảy toàn cảnh.

### 2.2. Logic Hiệu ứng Chuyển động (Edge Styling & Flow Animation)

Trong quá trình ánh xạ `filteredEdges` thành `flowEdges`:
- Điều kiện `isFocusActive`:
  ```typescript
  const isFocusActive = Boolean(
    effectiveSelectedId && (userFocusOverride || isLargeGraph || selectedHops !== "all")
  );
  ```
- Tính toán thuộc tính cho từng Edge:
  - Nếu `isFocusActive = false` (Không chọn node hoặc xem tất cả Hops):
    - `animated: true` (Chuyển động toàn bộ dòng chảy).
    - `stroke`: `isSourceRunning ? "var(--color-warning)" : "var(--color-primary)"`.
    - `strokeWidth`: 2.
    - `opacity`: 0.85.
  - Nếu `isFocusActive = true` (Đang Focus vào 1 node cụ thể):
    - Nếu thuộc nhánh liên kết (`isConnectedEdge`):
      - `animated: true`.
      - `stroke`: `isSourceRunning ? "var(--color-warning)" : "var(--color-primary)"`.
      - `strokeWidth`: 2.
      - `opacity`: 1.
    - Nếu không thuộc nhánh (`!isConnectedEdge`):
      - `animated: false`.
      - `stroke`: `"var(--color-border)"`.
      - `strokeWidth`: 1.5.
      - `opacity`: 0.25.

### 2.3. Tối ưu & Dọn dẹp Code tại các Consumer
File: [frontend/src/app/pipelines/page.tsx](file:///home/cthuy/archetype/architype/frontend/src/app/pipelines/page.tsx)
- Gỡ bỏ thuộc tính thừa `animateAllEdges={true}` trong thẻ `<LineageGraph>`.
- Toàn bộ giao diện Pipeline tự động thừa hưởng cơ chế chuyển động và tương tác click mà không cần thêm code boilerplate.

### 2.4. Đóng gói & Triển khai Docker Container
- Kiểm tra biên dịch TypeScript với `npm run build` trong `frontend/`.
- Chạy lệnh Docker Compose để rebuild lại container `platform-web`:
  ```bash
  docker compose build platform-web && docker compose up -d platform-web
  ```
- Xác minh runtime container chạy bình thường và phản ánh ngay hiệu ứng trên `http://localhost:3010`.

---

## 3. Kế hoạch Kiểm thử & Nghiệm thu (MANDATORY GATE)

1. **Kiểm tra biên dịch tĩnh**:
   - `npm run build` thành công, không có lỗi kiểu TypeScript hay cảnh báo JSX.
2. **Kiểm tra Runtime Container**:
   - Khởi động lại container `platform-web`, kiểm tra container status đạt `healthy`.
3. **Kiểm thử Trực quan trên Trình duyệt**:
   - Truy cập `/pipelines`: Xác nhận các đường nối chuyển động nét đứt màu xanh liên tục.
   - Click vào một node trên `/pipelines`: Xác nhận kích hoạt Focus Mode (nhánh liên quan sáng, các nhánh khác mờ đi), click lại để hủy focus.
   - Truy cập `/dbt`: Xác nhận tính năng nguyên bản của DBT Studio tiếp tục hoạt động hoàn hảo và đồng nhất.
   - Chụp ảnh màn hình làm bằng chứng trực quan đưa vào walkthrough.
