# Thiết kế Kỹ thuật: Trích xuất Thành phần Dùng chung `ExecutionRunsDrawer` cho Pipeline & DLT Detail Pages

- **Mục tiêu**: Loại bỏ mã trùng lặp giữa trang chi tiết Pipeline (`/pipelines/[dag]`) và trang chi tiết DLT Source (`/dlt/[source]`), tạo thành phần dùng chung `ExecutionRunsDrawer` (Slide-Over Drawer từ cạnh phải tích hợp Light Console Terminal và dbt Model Results).

---

## 1. Thiết kế Thành phần Dùng chung: `frontend/src/components/ExecutionRunsDrawer.tsx`

### 1.1. Props Interface
```typescript
export interface ExecutionRunsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  dagId: string;
  runId: string;
  initialType?: "logs" | "dbt";
  activeTask?: string;
  tasks?: string[];
  isIngestionOnly?: boolean;
  state?: string;
}
```

### 1.2. Chức năng bên trong Drawer
1. **Lớp nền (Backdrop)**: Nền mờ `bg-black/50 backdrop-blur-xs` với `z-modal-overlay`.
2. **Khung trượt (Slide-Over Container)**: Mở từ mép phải màn hình (`max-w-3xl sm:max-w-4xl`) với `z-modal`.
3. **Thanh Header**:
   - Icon động (`Terminal` khi xem log, `Layers` khi xem dbt).
   - Tiêu đề (`Live Task Execution Log` / `dbt Model Execution Results`).
   - Run ID & State badge (`success` / `failed` / `running`).
   - Toggle switch nhanh giữa `[ Live Logs ]` và `[ dbt Models ]` (nếu không phải ingestion-only).
   - Nút đóng `✕`.
4. **Hàng Task Tabs**:
   - Khi ở tab Logs: Hiển thị các task có thể chọn (`dlt_<source>`, `dbt_build`).
5. **Khung nội dung (Body)**:
   - Tab Logs: `<RunTerminal fillHeight />` (Modern Light Console với mã màu ANSI và copy log).
   - Tab dbt: Bảng danh sách kết quả từng model dbt với trạng thái, thời gian chạy và thông báo lỗi.
6. **Tương tác**: Đóng bằng nút `✕`, click ra ngoài nền mờ, hoặc nhấn phím `Escape`.

---

## 2. Tái cấu trúc 2 Trang Chi tiết

1. **`frontend/src/app/pipelines/[dag]/page.tsx`**:
   - Thay thế toàn bộ mã drawer inline bằng component `<ExecutionRunsDrawer>`.
2. **`frontend/src/app/dlt/[source]/page.tsx`**:
   - Thay thế việc render `RunTerminal` và `dbtPanel` ở dưới đáy bảng bằng component `<ExecutionRunsDrawer>`.
   - Bảng "Airflow Task Execution History" hiển thị 2 nút action rõ ràng: **View Logs** và **dbt Results**.

---

## 3. Kế hoạch Kiểm thử (Verification Plan)
- TypeScript (`tsc --noEmit`) và ESLint: 0 errors.
- Build Next.js & Rebuild Docker container.
- Chạy Playwright E2E automation xác nhận cả 2 trang `/pipelines/[dag]` và `/dlt/[source]` đều mở được Slide-Over Drawer mượt mà.
