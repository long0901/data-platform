# Thiết kế: Kích hoạt Dòng chảy Dữ liệu (Flowing Animated Edges) trên Pipeline Lineage Graph

**Ngày tạo**: 2026-09-04  
**Trạng thái**: Đã phê duyệt (Approved by User)  
**Mục tiêu**: Bật hiệu ứng chuyển động nét đứt liên tục (`animated: true`) cho toàn bộ các quan hệ (edges) trong Lineage Graph của trang Pipelines (`/pipelines`), thể hiện trực quan bản chất dòng chảy dữ liệu (data stream) xuyên suốt từ Ingestion đến Transformation và Data Mart.

---

## 1. Bối cảnh & Vấn đề

- Trên trang DBT Studio (`/dbt`), người dùng thấy các quan hệ trên đồ thị lineage chuyển động nét đứt liên tục màu xanh primary.
- Lý do: Trang DBT luôn chọn mặc định một model/source (`lineageSelectedNodeId`), kích hoạt chế độ **Focus Mode** (`isFocusActive = true`), khiến các edge liên quan được gán `animated: true`.
- Trên trang Pipelines (`/pipelines`), `<LineageGraph>` không truyền `selectedNodeId` và `onSelectNode`, dẫn đến `isFocusActive = false`. Toàn bộ các cạnh bị gán `animated: false`, khiến đường nối ở trạng thái tĩnh (màu border xám), mất đi cảm giác trực quan của dòng chảy dữ liệu pipeline.

---

## 2. Giải pháp Kiến trúc

Bổ sung prop declarative `animateAllEdges?: boolean` cho component `LineageGraph`. Khi cờ này bật, toàn bộ các cạnh trong đồ thị sẽ có hoạt ảnh nét đứt chuyển động từ nguồn sang đích mà không phụ thuộc vào việc có node nào được focus hay không.

### 2.1. Cập nhật `LineageGraphProps`
File: [frontend/src/components/LineageGraph.tsx](file:///home/cthuy/archetype/architype/frontend/src/components/LineageGraph.tsx)

```typescript
export interface LineageGraphProps {
  // ... existing props
  animateAllEdges?: boolean;
}
```

### 2.2. Logic tính toán `flowEdges`
Trong `useMemo` tạo `edges`:
- Nếu `animateAllEdges` là `true`:
  - `animated: true` cho tất cả các cạnh.
  - `stroke`:
    - Nếu node nguồn đang chạy (`isSourceRunning`): `var(--color-warning)` (màu cam).
    - Mặc định: `var(--color-primary)` (màu xanh thương hiệu).
  - `strokeWidth`: `2px`.
  - `opacity`: `isFocusActive && !isConnectedEdge ? 0.2 : 0.85`.
- Nếu `animateAllEdges` là `false` hoặc `undefined`: Giữ nguyên hành vi hiện tại (chỉ animate khi `isConnectedEdge` hoặc `isSourceRunning`).

### 2.3. Tích hợp trên trang Pipelines
File: [frontend/src/app/pipelines/page.tsx](file:///home/cthuy/archetype/architype/frontend/src/app/pipelines/page.tsx)
- Truyền `animateAllEdges={true}` vào thẻ `<LineageGraph>` của container đồ thị pipeline.

---

## 3. Kế hoạch Kiểm thử & Bằng chứng Trực quan (MANDATORY GATE)

1. **Kiểm tra biên dịch & kiểu dữ liệu**:
   - Chạy `npm run build` trong thư mục `frontend/` để bảo đảm không có lỗi TypeScript hay JSX.
2. **Kiểm thử giao diện thực tế (Playwright / Browser Automation)**:
   - Truy cập `http://localhost:3010/pipelines`.
   - Xác minh các đường nối giữa dlt source và các dbt models hiển thị nét đứt màu xanh primary và đang chuyển động theo thời gian thực.
   - Chụp ảnh màn hình làm bằng chứng trực quan đưa vào báo cáo nghiệm thu.
