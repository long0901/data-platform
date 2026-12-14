# Khắc phục Tràn Màn hình Modal & Tối ưu UX Preflight Test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khắc phục triệt để lỗi tràn màn hình của các dialog modal khi form dài, và tối ưu UX cho nút Preflight Test (hiển thị thẻ tóm tắt kết quả tinh gọn, ẩn log thô mặc định).

**Architecture:** Cập nhật `Modal.tsx` để giới hạn chiều cao `max-h-[90vh] flex flex-col overflow-hidden` với header cố định và body cuộn nội bộ (`flex-1 overflow-y-auto`). Cập nhật `SourceFormModal.tsx` với state tóm tắt kết quả kiểm tra (Pass/Fail/Testing), chỉ mở rộng log khi người dùng click xem chi tiết.

**Tech Stack:** Next.js 16 (React 19), TypeScript, Tailwind CSS, Lucide React, Playwright CDP.

## Global Constraints

- Tuân thủ quy tắc MANDATORY GATE: Chạy Playwright Browser Test thực tế và chụp ảnh màn hình kết quả sau khi sửa UI frontend.
- Commit local sau mỗi task, không push.

---

### Task 1: Tối ưu cấu trúc khung `Modal.tsx` chống tràn màn hình

**Files:**
- Modify: `frontend/src/components/ui/Modal.tsx`

**Interfaces:**
- Consumes: `ModalProps`
- Produces: Component `Modal` với `max-h-[90vh] flex flex-col overflow-hidden` và `flex-1 overflow-y-auto` cho children.

- [ ] **Step 1: Cập nhật `Modal.tsx`**

Sửa `frontend/src/components/ui/Modal.tsx` để container dialog có `max-h-[90vh] flex flex-col overflow-hidden` và body có `flex-1 overflow-y-auto`:

```tsx
export function Modal({ isOpen, onClose, title, size = "md", children }: ModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (isOpen) window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sizeClass = size === "lg" ? "max-w-3xl" : "max-w-lg";

  return (
    <div className="fixed inset-0 z-modal-overlay flex items-center justify-center bg-black/50 p-4 transition-opacity">
      <div className={`z-modal w-full ${sizeClass} max-h-[90vh] flex flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl transition-all`}>
        <div className="flex flex-shrink-0 items-center justify-between border-b border-border px-6 py-4 bg-surface">
          <h3 className="text-lg font-semibold text-text-primary">{title}</h3>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close modal">
            ✕
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5 overscroll-contain">{children}</div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Commit Task 1**

```bash
git add frontend/src/components/ui/Modal.tsx
git commit -m "fix(ui): prevent modal overflow with max-height and scrollable body"
```

---

### Task 2: Tối ưu UX Preflight Check trong `SourceFormModal.tsx`

**Files:**
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`

**Interfaces:**
- Consumes: Preflight trigger API & `RunTerminal`
- Produces: Thẻ tóm tắt kết quả Preflight tinh gọn (Pass/Fail) và collapsible raw terminal.

- [ ] **Step 1: Thêm state tóm tắt Preflight và toggle log**

Thêm `preflightState` ("idle" | "testing" | "success" | "failed") và `showRawLogs` (boolean, mặc định `false`).

- [ ] **Step 2: Cập nhật giao diện Preflight Test Section trong `SourceFormModal.tsx`**

- Thay thế việc bung terminal log trực tiếp bằng Summary Card gọn gàng.
- Hiển thị badge kết quả:
  - Nếu `success`: Thẻ xanh với icon `CheckCircle2` ("Xác thực kết nối & cấu trúc bảng thành công (5/5 checks passed).")
  - Nếu `failed`: Thẻ đỏ với icon `AlertCircle` ("Kiểm tra kết nối thất bại.")
- Nút nhỏ `[👁 Xem chi tiết log]` toggle mở/đóng terminal khi cần.

- [ ] **Step 3: Build frontend để kiểm tra type-safety**

Run: `npm --prefix frontend run build`
Expected: Build thành công 0 errors.

- [ ] **Step 4: Commit Task 2**

```bash
git add frontend/src/components/ui/SourceFormModal.tsx
git commit -m "feat(ui): add summary card for preflight test and collapse raw terminal logs"
```

---

### Task 3: Kiểm thử Trình duyệt Thực tế (Playwright CDP Automation)

**Files:**
- Test: Browser UI verification

**Interfaces:**
- Consumes: Giao diện Web UI tại `http://127.0.0.1:3010/sources`
- Produces: Screenshot xác nhận modal không bị tràn, nút bấm đáy luôn hiển thị rõ ràng, preflight summary card hoạt động mượt mà.

- [ ] **Step 1: Khởi động container platform-web nếu cần**

Run: `docker compose up -d platform-web`

- [ ] **Step 2: Chạy script Playwright kiểm thử giao diện & chụp ảnh**

Mở modal Add Source / Clone Source, bấm Test Source, xác nhận giao diện hiển thị gọn gàng, chụp ảnh lưu vào artifacts.

- [ ] **Step 3: Commit Task 3 & Hoàn thành**
