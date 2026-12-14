# Đặc Tả Thiết Kế: Thu Gọn Mặc Định & Ghi Nhớ Trạng Thái Cây Thư Mục Workspace Qua LocalStorage

## 1. Mục tiêu (Goals)
Nâng cấp trải nghiệm người dùng trên trang Workspace Studio (`/workspace`):
- Mặc định thu gọn toàn bộ các nhóm thư mục (`PIPELINES`, `INGESTION`, `TRANSFORMATION`, `SEEDS`, `VECTORS`, `DASHBOARDS`, `CONFIG & OTHERS`) khi người dùng mới vào trang.
- Chỉ bung danh mục khi người dùng chủ động click mở nhóm đó.
- Ghi nhớ trạng thái đóng/mở của từng nhóm vào `localStorage` của trình duyệt để giữ nguyên trạng thái khi reload hoặc quay lại trang.
- Hỗ trợ tự động bung nhóm tạm thời khi người dùng nhập từ khóa tìm kiếm (`searchQuery`).

---

## 2. Chi Tiết Kỹ Thuật (Technical Design)

### 2.1. Khởi tạo Trạng Thái Ban Đầu (Initial State)
- Hằng số mặc định:
  ```ts
  const DEFAULT_EXPANDED_GROUPS: Record<string, boolean> = {
    pipelines: false,
    ingestion: false,
    transformation: false,
    seeds: false,
    vectors: false,
    dashboards: false,
    other: false,
  };
  ```
- Storage Key: `archetype_workspace_tree_expanded_groups`.

### 2.2. Xử lý Hydration Client-Side (Next.js)
- Khởi tạo React state với `DEFAULT_EXPANDED_GROUPS` nhằm ngăn chặn Hydration Mismatch giữa SSR và Client.
- Sử dụng hook `useEffect` chạy một lần khi mount để đọc `localStorage`:
  ```ts
  useEffect(() => {
    try {
      const saved = localStorage.getItem("archetype_workspace_tree_expanded_groups");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed === "object" && parsed !== null) {
          setExpandedGroups((prev) => ({ ...prev, ...parsed }));
        }
      }
    } catch {
      // Ignore localStorage errors (e.g. storage disabled)
    }
  }, []);
  ```

### 2.3. Cập nhật và Lưu Trữ Khi Toggle
- Hàm `toggleGroup(key)` cập nhật state và ghi đè vào `localStorage`:
  ```ts
  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem("archetype_workspace_tree_expanded_groups", JSON.stringify(next));
      } catch {
        // Ignore write errors
      }
      return next;
    });
  };
  ```

### 2.4. Trải Nghiệm Tìm Kiếm Thông Minh (Search Auto-Expand)
- Khi `searchQuery.trim().length > 0`:
  Một nhóm sẽ được bung nếu:
  1. Người dùng đã chủ động mở nó (`expandedGroups[groupKey] === true`), HOẶC
  2. Đang có tìm kiếm và nhóm đó có ít nhất 1 file khớp từ khóa (`groupedFiles[groupKey].length > 0`).
- Khi người dùng xóa rỗng ô tìm kiếm, cây thư mục tự động trở về cấu hình `expandedGroups` đã lưu.

---

## 3. Kế Hoạch Kiểm Thử (Verification Plan)
1. **Kiểm thử Typecheck & Build**:
   - `npm run typecheck` trong `frontend/`.
   - `docker compose up -d --build platform-web`.
2. **Kiểm thử Trình duyệt Playwright (MANDATORY GATE)**:
   - **Test 1**: Vào `/workspace`, kiểm tra toàn bộ 7 nhóm đều ở trạng thái đóng (chevron hướng sang phải, danh sách file ẩn). Chụp ảnh bằng chứng.
   - **Test 2**: Click vào nhóm `DASHBOARDS` $\rightarrow$ nhóm bung ra hiển thị file `retail_executive_studio.yaml`.
   - **Test 3**: Reload trang (`page.reload()`) $\rightarrow$ xác nhận `DASHBOARDS` vẫn mở (được khôi phục từ `localStorage`), các nhóm khác vẫn đóng. Chụp ảnh bằng chứng.
   - **Test 4**: Nhập `"master"` vào ô tìm kiếm $\rightarrow$ xác nhận nhóm `PIPELINES` tự động bung ra hiển thị file khớp.
