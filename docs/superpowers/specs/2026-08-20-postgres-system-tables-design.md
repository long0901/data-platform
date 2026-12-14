# Thiết Kế Phân Loại và Bảo Vệ Bảng Hệ Thống trong Postgres Studio (System Tables UX & Protection)

**Ngày lập:** 2026-08-20  
**Trạng thái:** Approved by User  
**Mục tiêu:** Tối ưu hóa giao diện cây thư mục Schema & bảng trong Postgres Studio để các bảng hệ thống/nội bộ (`_dlt_*`) không làm rối các bảng nghiệp vụ, có nhận diện icon riêng và được khóa an toàn (không cho phép Drop/Xóa bảng).

---

## 1. Yêu cầu Nghiệp vụ & Phạm vi

1. **Phân loại bảng:**
   - Các bảng có tên bắt đầu bằng tiền tố `_dlt_` (ví dụ `_dlt_loads`, `_dlt_pipeline_state`, `_dlt_version`) được xác định là **System / Metadata Table**.
   - Các bảng khác là **Business / User Data Table**.

2. **Thứ tự sắp xếp (Sorting Order):**
   - Trong mỗi schema (đặc biệt là `raw` và `raw_smoke`), các bảng nghiệp vụ được ưu tiên hiển thị lên đầu (sắp xếp theo A $\to$ Z).
   - Tất cả các bảng `_dlt_*` được tự động đẩy xuống **cuối cùng** của danh sách bảng trong schema đó.

3. **Giao diện & Icon nhận diện (Visual Distinction):**
   - Bảng thường: Giữ icon `Table2` (màu chính/xanh).
   - View: Giữ icon `Eye` (màu lam).
   - Bảng hệ thống `_dlt_*`: Sử dụng icon `Shield` 🛡️ hoặc `Cpu` ⚙️ kèm phong cách muted (`text-text-secondary font-mono`), có thể hiển thị badge nhỏ `SYSTEM` hoặc tooltip giải thích.

4. **Cơ chế khóa bảo vệ an toàn (Safety & Protection Lock):**
   - **Menu ba chấm (`NodeMenu` trên cây thư mục):** Vô hiệu hóa tùy chọn "Drop table" (`disabled: true` hoặc ẩn, hiển thị tooltip "System metadata tables cannot be dropped").
   - **Preview Tab & Overview Tab:** Khóa hoặc ẩn các nút hành động nguy hiểm như "Delete All Rows", "Drop Table" đối với các bảng hệ thống này.

---

## 2. Kiến trúc & Các thành phần liên quan

1. **`frontend/src/components/postgres/SchemaTree.tsx`:**
   - Bổ sung helper function `isSystemTable(tableName: string): boolean`.
   - Cập nhật logic sắp xếp `filteredRels`:
     - Phân tách relations thành: Non-system relations và System relations.
     - Sắp xếp từng nhóm theo Alphabet A $\to$ Z.
     - Ghép lại: `[...businessRels, ...systemRels]`.
   - Cập nhật icon hiển thị cho relation: Nếu `isSystemTable` thì hiển thị icon `Shield` (hoặc `Cpu`).
   - Cập nhật `NodeMenu`: Nếu là system table, không cho phép "Drop table" (`disabled: true` hoặc bỏ qua action Drop).

2. **`frontend/src/components/postgres/PreviewTab.tsx` / `frontend/src/components/postgres/OverviewTab.tsx`:**
   - Kiểm tra `isSystemTable(table)` để ẩn hoặc vô hiệu hóa nút "Delete All Rows".

---

## 3. Kế hoạch Kiểm thử & Bằng chứng Trực quan

1. **Kiểm tra TypeScript Typecheck:** Đảm bảo `0 errors`.
2. **Rebuild Container `platform-web`**.
3. **Playwright Visual Testing:**
   - Mở Postgres Studio trên schema `raw`.
   - Xác nhận bảng `mssql_sales_orders` (và các bảng nghiệp vụ khác) đứng ở trên đầu.
   - Xác nhận 3 bảng `_dlt_loads`, `_dlt_pipeline_state`, `_dlt_version` nằm ở dưới cùng với icon riêng biệt.
   - Chụp ảnh màn hình bằng chứng trực quan.
