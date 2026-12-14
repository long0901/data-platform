# Reusable SelectWithCustom Component Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng component UI dùng chung `SelectWithCustom` và áp dụng đồng bộ trên `SourceFormModal.tsx` (5 trường nạp dữ liệu) và `PipelineFormModal.tsx` (trường Schedule).

**Architecture:**
- Frontend: Tạo component `frontend/src/components/ui/SelectWithCustom.tsx` hỗ trợ chọn preset options hoặc chọn `Custom...` để mở ô input gõ tự do. Thay thế toàn bộ các giải pháp rời rạc trên `PipelineFormModal` và `SourceFormModal`.

**Tech Stack:** React 19, TypeScript, Next.js 16, Tailwind CSS / Vanilla CSS classes, Playwright / CDP Browser Automation.

## Global Constraints

- Không dùng thư viện UI bên thứ ba ngoài hệ thống design system hiện có.
- Frontend build chạy với `npm --prefix frontend run build`.
- BẮT BUỘC chụp ảnh màn hình (Screenshot) qua CDP / Browser Automation làm bằng chứng sau khi hoàn thành code UI.
- Giữ nguyên convention commit, KHÔNG git push.

---

### Task 1: Tạo Component `SelectWithCustom.tsx`

**Files:**
- Create: `frontend/src/components/ui/SelectWithCustom.tsx`

**Interfaces:**
- Produces: Component `SelectWithCustom` với props `value`, `onChange`, `options`, `placeholder`, `customPlaceholder`, `customLabel`, `required`, `disabled`, `allowEmpty`.

- [ ] **Step 1: Viết component `SelectWithCustom.tsx`**

Hỗ trợ:
- Chuẩn hóa options dạng `(string | SelectOption)[]` thành `{ label, value }[]`.
- Logic tự động chọn `__custom__` và mở ô `<Input>` khi `value` không khớp với danh sách preset.
- Khi người dùng đổi select sang option preset, cập nhật `value` và ẩn ô input.
- Khi người dùng đổi select sang `__custom__`, mở ô input và kích hoạt focus.

- [ ] **Step 2: Commit task 1**

```bash
git add frontend/src/components/ui/SelectWithCustom.tsx
git commit -m "feat(ui): add reusable SelectWithCustom component"
```

---

### Task 2: Tích hợp `SelectWithCustom` vào `SourceFormModal` và `PipelineFormModal`

**Files:**
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`
- Modify: `frontend/src/components/ui/PipelineFormModal.tsx`

- [ ] **Step 1: Cập nhật `PipelineFormModal.tsx`**

Dùng `SelectWithCustom` cho trường `Schedule`, loại bỏ state phụ `schedulePreset` và `customCron`.

- [ ] **Step 2: Cập nhật `SourceFormModal.tsx`**

Áp dụng `SelectWithCustom` cho 5 trường:
- `RAW Destination Table` (Database, Navision, Filesystem).
- `Source Table Name` (Database, Navision).
- `Source Schema` (Database, Navision).
- `Incremental Column` (Database, Navision).
- `Primary Key`.
Xóa bỏ các thẻ `<datalist>` cũ.

- [ ] **Step 3: Kiểm tra build TypeScript / Frontend**

Chạy lệnh: `npm --prefix frontend run build`
Kết quả mong đợi: Build thành công không có lỗi type error.

- [ ] **Step 4: Commit task 2**

```bash
git add frontend/src/components/ui/SourceFormModal.tsx frontend/src/components/ui/PipelineFormModal.tsx
git commit -m "refactor(ui): use SelectWithCustom across SourceFormModal and PipelineFormModal"
```

---

### Task 3: Rebuild Container, Browser Automation Test & Visual Evidence

**Files:**
- Test: `scripts/e2e_source_combobox_test.mjs`

- [ ] **Step 1: Rebuild container `platform-web`**

```bash
docker compose build platform-web && docker compose up -d --no-deps platform-web
```

- [ ] **Step 2: Chạy kiểm thử Playwright / CDP và chụp ảnh màn hình**

Cập nhật và chạy script test tương tác với `SelectWithCustom` dropdown, chọn preset, chọn custom, nhập text, và chụp screenshot lưu vào artifact `/home/cthuy/.gemini/antigravity-ide/brain/57368f76-94b3-4ba9-a3b9-4dee55cd8b29/select_with_custom_evidence.png`.

- [ ] **Step 3: Chạy toàn bộ backend test suite**

```bash
PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/
```

- [ ] **Step 4: Cập nhật walkthrough.md với bằng chứng trực quan**
