# Design Spec: Sửa lỗi Critical + High cho trang /workspace (Plan & Apply) — Fullstack (BE + FE)

**Ngày tạo:** 2026-08-17  
**Trạng thái:** Proposed  
**Mục tiêu:** Khắc phục toàn bộ các lỗi Critical và High trên trang `/workspace` (Plan & Apply panel) bao gồm: cơ chế Rollback an toàn (can_rollback flag, disable khi GC), bảo vệ upload chống DoS/Zip-bomb, loại bỏ TOCTOU race conditions, dbt parse validation ngay từ khâu Plan, cảnh báo shared dest_table, format lịch sử datetime/summary badge, chống CSRF proxy và trải nghiệm xác nhận 2 lớp (Confirm Modal).

---

## 1. Bối cảnh & Vấn đề Cần Khắc Phục

1. **Rollback 404 & Thiếu trạng thái Version khả dụng**:
   - `gc_versions(keep=20)` dọn dẹp các version cũ nhưng `history.json` không đồng bộ, dẫn đến 24/44 nút "Rollback về đây" gây lỗi 404.
2. **Nguy cơ DoS qua Upload Zip-bomb**:
   - `POST /api/plan` đọc toàn bộ file vào RAM không giới hạn dung lượng; `unzip_entries` không kiểm tra số lượng file hay kích thước giải nén.
3. **Race Condition (TOCTOU) khi Plan**:
   - `plan_diff()` và `save_plan()` không nằm trong `workspace_lock()`. Nếu có 2 request plan hoặc 1 apply chen ngang, `base_apply_id` và diff bị sai lệch.
4. **dbt Parse chỉ chạy lúc Apply**:
   - Bundle sai cú pháp dbt vẫn báo Plan thành công (xanh), nhưng khi Apply thì bị 400. Ngoài ra, thiếu dbt binary trong strict mode âm thầm bỏ qua validation.
5. **Shared `dest_table` không cảnh báo**:
   - Cho phép nhiều source ghi vào cùng 1 `dest_table`, nhưng nếu có source cấu hình `write_disposition: replace` thì sẽ xóa dữ liệu của source khác mà không cảnh báo.
6. **Lỗi Collision `plan_id` & `history.json` ghi không atomic**:
   - `plan_id` dùng timestamp độ phân giải giây (dễ trùng); `history.json` ghi trực tiếp không qua atomic replace; lỗi đọc JSON corrupt bị nuốt im lặng.
7. **Bảo mật Proxy CSRF**:
   - Route handler `/api/[...path]` chưa kiểm tra `Sec-Fetch-Site` / `Origin`.
8. **Trải nghiệm Frontend (UX)**:
   - Nút Apply không có Confirm Modal; Modal Rollback hiển thị nhầm "Confirm & Delete"; plan cũ không bị clear sau khi rollback; lỗi fetch history bị nuốt; cột thời gian chỉ hiện ngày mà không có giờ; summary là JSON thô; button disabled mất tooltip do `pointer-events-none`.

---

## 2. Thiết kế Chi tiết: Phase A — Backend

```mermaid
flowchart TD
    subgraph Plan Flow
        U[User Upload Zip] -->|1MB stream chunks, max 50MB| API[api.py: POST /api/plan]
        API -->|max 2000 files, max 200MB| ZIP[zipper.py: unzip_entries]
        ZIP --> VAL[validator.py: validate_workspace + collect_workspace_warnings]
        VAL --> DBT[apply_engine.py: _run_dbt_parse]
        DBT --> LOCK[with store.workspace_lock]
        LOCK --> DIFF[plan_diff + save_plan]
        DIFF --> RES[Return plan_id + diff + errors + warnings]
    end
```

### BE-1. Flag `can_rollback` trên `GET /api/history`
- **Vị trí**: `backend/platform/app/store.py` và `backend/platform/app/api.py`.
- **Triển khai**:
  - Thêm hàm `store.rollbackable_apply_ids() -> set[str]`:
    Quét `versions_dir()`, trả về tập hợp các `apply_id` có thư mục con chứa `manifest.json`.
  - Trong route `GET /api/history`:
    Với mỗi history record:
    - Nếu `action == "apply"` ➔ `target_id = record.get("apply_id")`
    - Nếu `action == "rollback"` ➔ `target_id = record.get("to_apply_id")`
    - Gán `record["can_rollback"] = target_id in rollbackable_ids if target_id else False`.

### BE-2. Giới hạn Upload & Chống Zip-bomb trên `POST /api/plan`
- **Hằng số**:
  - `MAX_PLAN_ZIP_BYTES = 50 * 1024 * 1024` (50MB).
  - `MAX_ZIP_MEMBERS = 2000`.
  - `MAX_TOTAL_UNCOMPRESSED = 200 * 1024 * 1024` (200MB).
- **Triển khai**:
  - `backend/platform/app/api.py`:
    Đọc upload file theo chunk 1MB, nếu tổng dung lượng > 50MB ➔ raise `HTTPException(413, "Dung lượng file zip vượt quá 50MB")`.
  - `backend/platform/app/bundle/zipper.py`:
    Trong `unzip_entries(data)`:
    - Kiểm tra `len(z.infolist()) > MAX_ZIP_MEMBERS` ➔ raise `ValueError("Zip chứa quá 2000 files")`.
    - Kiểm tra `sum(info.file_size for info in z.infolist()) > MAX_TOTAL_UNCOMPRESSED` ➔ raise `ValueError("Tổng dung lượng giải nén vượt quá 200MB")`.

### BE-3. Loại bỏ TOCTOU Race Condition khi Plan
- **Vị trí**: `backend/platform/app/api.py`.
- **Triển khai**:
  - Helper đồng bộ:
    ```python
    def _diff_and_save_plan_locked(ws: WorkspaceDoc, zip_data: bytes) -> dict:
        with store.workspace_lock():
            diff = plan_diff(ws.resources, store.get_workspace_docs())
            plan_id = save_plan(zip_data, diff, base_apply_id=store.get_active_apply_id())
            return {"plan_id": plan_id, "diff": diff}
    ```
  - Trong async route `POST /api/plan`: Chạy helper qua `run_in_threadpool`.
  - Refactor `_plan_from_edited_entries(updated_entries)` để gom chung flow locking an toàn.

### BE-4. dbt Parse trong lúc Plan & Trả về 3-tuple `(lineage, errors, warnings)`
- **Vị trí**: `backend/platform/app/apply_engine.py` và `backend/platform/app/api.py`.
- **Triển khai**:
  - `_run_dbt_parse(compiled, parse_mode)` trả về `(lineage, errors, warnings)`:
    - `strict` + thiếu binary dbt ➔ Trả về `(None, ["dbt binary không tìm thấy trong PATH — cài dbt hoặc set PLATFORM_DBT_PARSE=warn"], [])`.
    - `warn` + thiếu binary dbt ➔ Trả về `(None, [], ["dbt validation skipped: dbt binary không tìm thấy trong PATH"])`.
    - `off` + có dbt files ➔ Trả về `(None, [], ["dbt validation disabled (PLATFORM_DBT_PARSE=off)"])`.
  - Trong `api.py` `plan()` (cho đường upload zip):
    Chạy `compile_workspace` ➔ nếu có lỗi compile thì trả về ngay `errors`.
    Chạy `_run_dbt_parse` ➔ nếu có parse errors thì gán vào `errors` (và `plan_id = None`), nếu có warnings thì gộp vào `warnings`.
  - Trong `apply_plan`: Gộp parse warnings vào danh sách warnings trước khi lưu history.

### BE-5. Cảnh báo Shared `dest_table`
- **Vị trí**: `backend/platform/app/bundle/validator.py`.
- **Triển khai**:
  - Thêm hàm `collect_workspace_warnings(ws: WorkspaceDoc) -> list[str]`:
    - Gom nhóm các source theo `dest_table` (hoặc `table` hoặc `name`).
    - Nếu 1 `dest_table` có $\ge 2$ sources cùng ghi vào:
      - Cảnh báo nếu có source dùng `write_disposition: replace` (sẽ truncate đè dữ liệu của source khác).
      - Cảnh báo nếu cùng là `merge` nhưng `primary_key` không khớp nhau.
  - Thêm trường `"warnings": list[str]` vào response của `plan()` và `_plan_from_edited_entries()`.

### BE-6. Thêm Microsecond vào `plan_id` & Robust `_gc`
- **Vị trí**: `backend/platform/app/plan_store.py`.
- **Triển khai**:
  - Định dạng `plan_id`: `f"plan_{datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d_%H%M%S_%f')}_{uuid.uuid4().hex[:6]}"`.
  - Hàm `_gc`: Sort theo `p.stat().st_mtime`, xóa bằng `shutil.rmtree(old, ignore_errors=True)`.

### BE-7. Atomic `history.json` & Ghi Log khi File Corrupt
- **Vị trí**: `backend/platform/app/store.py`.
- **Triển khai**:
  - `save_history`: Ghi ra file tạm cùng thư mục rồi gọi `os.replace` (atomic). Caller phải giữ `workspace_lock()`.
  - `list_history`: Bắt `json.JSONDecodeError`, ghi log `logger.warning("history.json bị lỗi định dạng: %s", e)` trước khi trả về `[]`.

### BE-8. Chống CSRF trên Next.js Proxy & Cảnh báo Token Startup
- **Vị trí**: `frontend/src/app/api/[...path]/route.ts` và `backend/platform/app/main.py`.
- **Triển khai**:
  - Proxy route: Với các method `POST`, `PUT`, `PATCH`, `DELETE`:
    - Nếu có header `Sec-Fetch-Site` mà giá trị khác `"same-origin"` và khác `"none"` ➔ Trả về `403 Forbidden`.
    - Nếu không có `Sec-Fetch-Site`: So sánh `Origin` với `Host` ➔ Nếu lệch ➔ Trả về `403 Forbidden`.
  - `main.py`: Ghi `logger.warning("PLATFORM_API_TOKEN chưa set — API chạy ở chế độ dev không auth")` 1 lần duy nhất trong lifespan startup.

---

## 3. Thiết kế Chi tiết: Phase B — Frontend

### FE-10 & FE-9. ConfirmDangerDialog Cải tiến & Confirm cho Apply/Rollback
- **Vị trí**: `frontend/src/components/ui/ConfirmDangerDialog.tsx` và `PlanApplyPanel.tsx`.
- **Triển khai**:
  - `ConfirmDangerDialog`:
    - Prop `onConfirm: () => void | Promise<void>`.
    - Prop `cancelLabel?: string` (mặc định `"Cancel"`).
    - Quản lý state `submitting`: khi đang submit, disable các nút, đổi nhãn thành `"Đang xử lý..."`, chặn đóng modal qua Escape.
  - `PlanApplyPanel`:
    - Nút **Apply** mở modal xác nhận: Title `"Xác nhận Apply Plan"`, nội dung tóm tắt số lượng thay đổi (Insert, Update, Unchanged, Orphan), nút xác nhận `"Xác nhận Apply"`.
    - Nút **Rollback**: Đổi nhãn confirm thành `"Xác nhận Rollback"`, cancel `"Hủy"`.

### FE-11. Quản lý Vòng đời Stale Plan
- Trong `doPlan`: Gọi `setPlan(null)` ngay khi bắt đầu.
- Điều kiện `canApply`: `Boolean(plan?.plan_id && !plan?.errors?.length && !applying && !planning)`.
- Trong `executeRollback`: Gọi `setPlan(null)` khi rollback thành công (tránh bấm Apply plan cũ gây 409).

### FE-12. Xử lý Lỗi Tải History
- Quản lý state `historyError: string | null`.
- Khi fetch history lỗi: Hiển thị banner cảnh báo đỏ `"Không tải được lịch sử: ..."` kèm nút `"Thử lại"`.
- Trong `doApply`: Bọc `refreshHistory()` an toàn để không làm hỏng thông báo Apply thành công.

### FE-13 & FE-14. Định dạng Thời gian (Ngày + Giờ) & Badges Summary
- Sử dụng `formatDateTime` từ `@/lib/format` để hiển thị cả ngày và giờ local.
- Hiển thị thanh tóm tắt badge 4 màu trên bảng Diff: Thêm (`+`), Sửa (`~`), Không đổi (`=`), Orphan (`!`).
- Cột Summary trong bảng Lịch sử: Hiển thị các badge nhỏ gọn tương ứng hoặc dấu `-` cho dòng rollback.

### FE-15 & FE-16. Trực quan hóa Nút Rollback Bị Vô Hiệu Hóa & Tooltip
- `HistoryItem` có `can_rollback?: boolean`.
- Nút "Rollback về đây": `disabled={h.can_rollback === false}`, kèm tooltip `"Version đã bị dọn dẹp (GC giữ 20 bản gần nhất) — không thể rollback"`.
- Trong `Button.tsx`: Bỏ `disabled:pointer-events-none`, thêm `disabled:cursor-not-allowed disabled:shadow-none`, chuyển các hover style sang `enabled:hover:...` để tooltip hoạt động trơn tru.

### FE-17. Hiển thị Khối Cảnh báo (Warnings)
- `PlanResult` có thêm trường `warnings?: string[]`.
- Nếu `plan.warnings?.length > 0`: Hiển thị khung cảnh báo màu vàng (`border-warning bg-yellow-50 text-warning-text`) ngay dưới danh sách lỗi (nếu có). Cảnh báo không chặn quyền bấm Apply.

---

## 4. Kế hoạch Kiểm thử & Xác thực (Verification Plan)

### Automated Tests
1. **Backend Tests**:
   - `test_api.py`: Kiểm tra `can_rollback` sau khi gc, giới hạn upload 50MB (413), zip bomb members/size (400), response có field `warnings`.
   - `test_validator_warnings.py`: Kiểm tra phát hiện shared `dest_table` (replace -> warn, merge khác pk -> warn, merge cùng pk -> ok).
   - `test_plan_store.py`: Kiểm tra format `plan_id` có microsecond, `_gc` xóa sạch thư mục.
   - `test_apply_dbt_parse.py`: Cập nhật signature 3-tuple `(lineage, errors, warnings)` và test các mode `strict`, `warn`, `off`.
   - `test_store_apply.py`: Kiểm tra atomic `save_history` và xử lý file corrupt.
2. **Frontend Tests**:
   - `cd frontend && npm run typecheck && npm run lint && npm run build`.

### Manual & E2E Browser Verification
- Rebuild stack: `docker compose up -d --build platform-api platform-web`.
- Chạy E2E Browser script kiểm tra:
  - Mở `/workspace`, kiểm tra cột thời gian có ngày + giờ.
  - Nút rollback cho các version ngoài 20 bản bị disabled và có tooltip.
  - Upload zip có cảnh báo shared dest_table: hiện box cảnh báo vàng, vẫn bấm được Apply.
  - Bấm Apply hiện Modal xác nhận tiếng Việt.
  - Rollback thành công thì plan cũ bị xóa sạch.
  - Chụp ảnh màn hình làm bằng chứng trực quan.
