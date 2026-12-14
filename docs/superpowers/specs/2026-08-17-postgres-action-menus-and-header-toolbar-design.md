# Design Spec: PostgreSQL Catalog Action Menus & Header Toolbar

- **Ngày tạo**: 2026-08-17
- **Mục tiêu**: Bổ sung và làm rõ nét các điểm tương tác (3-dots menu & action toolbar) trên trang `/postgres` để người dùng dễ dàng tạo bảng/view, xóa bảng/view/schema và thêm dữ liệu trực tiếp từ cả Sidebar Tree lẫn Main Content Header.

---

## 1. Bối cảnh & Vấn đề

- Trang `/postgres` (`Postgres Storage & Catalog`) quản lý các schemas, tables, và views trong cơ sở dữ liệu `dwh`.
- Hiện tại, menu 3 chấm (`NodeMenu`) ở Sidebar Tree bị ẩn với CSS `opacity-0` (chỉ hiện khi rê chuột đúng dòng), khiến người dùng khó phát hiện tính năng.
- Trên khung nội dung chính (Main Content Area), khi người dùng đang xem chi tiết một Schema hoặc Table/View, thanh tiêu đề chưa có cụm nút thao tác (Action Toolbar / 3-dots Menu) để thực hiện nhanh các tác vụ như Xóa bảng, Xóa view, Xóa schema, hoặc Thêm dữ liệu.

---

## 2. Thiết kế chi tiết

### 2.1. Cải tiến Sidebar Tree (`SchemaTree.tsx` & `NodeMenu.tsx`)

1. **Hiển thị nút 3 chấm (`NodeMenu`)**:
   - Thay đổi class wrapper từ `opacity-0 focus-within:opacity-100 group-hover:opacity-100` thành `opacity-70 hover:opacity-100 focus-within:opacity-100` trên cả schema item và table/view item.
   - Nút 3 chấm luôn hiển thị rõ ràng với độ tương phản tinh tế và nổi bật khi hover/focus.

2. **Các mục hành động trên Schema Node**:
   - `Tạo bảng` (icon `Plus`): Mở `CreateTableDialog`.
   - `Tạo view` (icon `Table2`): Mở `CreateViewDialog`.
   - `Xóa schema` (icon `Trash2`, `danger: true`): Mở `DropSchemaDialog`. Bị disabled nếu `schema.is_protected` là `true`.

3. **Các mục hành động trên Relation Node (Table / View)**:
   - Với **Table**:
     - `Thêm dữ liệu` (icon `Plus`): Mở `InsertRowDialog`.
     - `Xóa bảng` (icon `Trash2`, `danger: true`): Mở `ConfirmDangerDialog`.
   - Với **View**:
     - `Xóa view` (icon `Trash2`, `danger: true`): Mở `ConfirmDangerDialog`.

---

### 2.2. Bổ sung Action Toolbar trên Main Content Header (`page.tsx`)

Khi người dùng chọn một đối tượng từ danh mục bên trái, thanh Header chính của khung bên phải sẽ hiển thị các nút thao tác tương ứng:

1. **Khi chọn Schema (chưa chọn Table/View)**:
   - **Tiêu đề**: Tên schema, icon `Layers`, badge trạng thái nếu có.
   - **Action Toolbar góc phải**:
     - Nút `+ Tạo Bảng Mới` (Primary Button): Mở `CreateTableDialog(schema)`.
     - Nút `+ Tạo View Mới` (Secondary Button): Mở `CreateViewDialog(schema)`.
     - Nút `NodeMenu` (3 chấm): Chứa hành động `Xóa schema` (disabled nếu là protected schema).

2. **Khi chọn Table hoặc View**:
   - **Tiêu đề**: Breadcrumb `postgres / {schema} / {table}`, tên Table/View kèm badge loại relation (`TABLE` hoặc `VIEW`).
   - **Action Toolbar góc phải**:
     - Nếu là `TABLE`: Nút `+ Thêm Dữ Liệu` (Primary/Outline Button) mở `InsertRowDialog`.
     - Nút `NodeMenu` (3 chấm):
       - Cho Table: `Xóa bảng` (mở `ConfirmDangerDialog`).
       - Cho View: `Xóa view` (mở `ConfirmDangerDialog`).

---

## 3. Quản lý trạng thái & Modal Dialogs

- Các trạng thái Dialog đã được xây dựng sẵn trong `PostgresPage` (`page.tsx`):
  - `isCreateSchemaOpen`: Modal tạo schema.
  - `createTableSchema`: Modal tạo table trong schema được chọn.
  - `createViewSchema`: Modal tạo view trong schema được chọn.
  - `dropSchemaName`: Modal xóa schema kèm xác nhận.
  - `dropRelationTarget`: Modal xác nhận xóa bảng / view (bắt buộc nhập đúng tên).
  - `insertRowTarget`: Modal chèn dữ liệu dòng mới vào bảng.
- Khi người dùng kích hoạt hành động từ bất kỳ đâu (Sidebar Tree hoặc Main Header), event handler sẽ cập nhật state tương ứng để mở Modal Dialog thích hợp.
- Sau khi thao tác thành công (tạo/xóa/chèn), React Query tự động invalidate cache (`["pg"]`, `["pg", "tables", schema]`) để cập nhật dữ liệu tức thì.

---

## 4. Kế hoạch kiểm thử & Bằng chứng trực quan

1. **TypeScript & Linter**:
   - `npm run typecheck`
   - `npm run lint`
2. **Rebuild Container**:
   - Rebuild và khởi động container `platform-web` qua `docker compose build platform-web && docker compose up -d platform-web`.
3. **Kiểm thử Web UI qua CDP (Real User Simulation)**:
   - Mô phỏng di chuyển chuột và click vào nút 3 chấm ở Sidebar Tree.
   - Mô phỏng click vào các nút hành động trên Main Header.
   - Chụp ảnh màn hình (Screenshot) làm bằng chứng cho từng trạng thái giao diện.
