# [Plan] 3 Chế Độ Thực Thi (Only, All, Custom Selection) Cho Build & Run Tests Trong dbt Studio

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nâng cấp thanh công cụ chạy dbt Model trong dbt Studio thành hệ thống 3 chế độ thực thi linh hoạt (Only, All, Custom Selection) cho cả thao tác Build và Run Tests.

**Architecture:** Mở rộng backend API `/api/models/{name}/run` hỗ trợ các chế độ `mode: "only" | "all" | "custom"` và biểu thức `select_expr`. Trên Frontend, thiết kế Split Button Dropdown cho nút `Build` và `Run Tests` kèm Modal trực quan `DbtCustomRunModal` hỗ trợ chọn nhanh model qua checkbox phân tầng hoặc dbt selector syntax.

**Tech Stack:** Next.js 16, React, TypeScript, Tailwind CSS, FastAPI, Airflow 3 `adhoc_dbt` DAG, dbt 1.11.

## Global Constraints

- Phản hồi bằng tiếng Việt. Tên hàm, model, table giữ tiếng Anh (snake_case).
- Không phá vỡ luồng chạy adhoc hiện tại của Airflow DAG `adhoc_dbt`.
- Giữ vững quy tắc bắt buộc: Tự động chạy kiểm thử trình duyệt CDP/Puppeteer và chụp ảnh bằng chứng visual sau khi build frontend.

---

### Task 1: Nâng cấp Backend API `/api/models/{name}/run` hỗ trợ 3 chế độ (Only, All, Custom)

**Files:**
- Modify: `backend/platform/app/api.py:831-875`
- Test: `backend/platform/tests/test_dbt_run_modes.py` (hoặc curl test)

**Interfaces:**
- `ModelRunBody`:
  ```python
  class ModelRunBody(BaseModel):
      action: Literal["preview", "compile", "build", "test", "run"] = "preview"
      mode: Literal["only", "all", "custom"] = "only"
      select_expr: Optional[str] = None
      models: Optional[list[str]] = None
  ```
- Produces: DAG trigger config với `select` phù hợp (`None` cho All, `model_name` cho Only, `expr` / `" ".join(models)` cho Custom).

- [ ] **Step 1: Cập nhật `ModelRunBody` và logic `run_model` trong `backend/platform/app/api.py`**
- [ ] **Step 2: Restart container `platform-api` và kiểm tra response của endpoint**
- [ ] **Step 3: Commit local**

---

### Task 2: Cập nhật Frontend API Client & Tạo Component `DbtCustomRunModal.tsx`

**Files:**
- Modify: `frontend/src/lib/api.ts`
- Create: `frontend/src/components/dbt/DbtCustomRunModal.tsx`

**Interfaces:**
- `apiRunModel(name: string, action: ModelRunAction, options?: { mode?: "only" | "all" | "custom"; selectExpr?: string; models?: string[] })`
- `DbtCustomRunModalProps`:
  ```tsx
  export interface DbtCustomRunModalProps {
    isOpen: boolean;
    onClose: () => void;
    action: "build" | "test";
    currentModelName: string;
    models: ModelSummaryItem[];
    onRun: (options: { mode: "only" | "all" | "custom"; selectExpr?: string; models?: string[] }) => void;
  }
  ```

- [ ] **Step 1: Mở rộng `apiRunModel` trong `frontend/src/lib/api.ts`**
- [ ] **Step 2: Viết component `DbtCustomRunModal.tsx` với 2 tab: Visual Checklist và Advanced Selector**
- [ ] **Step 3: Hỗ trợ các nút chọn nhanh: Select All, Select Upstream (+), Select Downstream (+)**
- [ ] **Step 4: Commit local**

---

### Task 3: Tích hợp Split Button Dropdown & Modal vào `frontend/src/app/dbt/page.tsx`

**Files:**
- Modify: `frontend/src/app/dbt/page.tsx`

**Interfaces:**
- Nút `Build` và `Run Tests` dạng Split Dropdown:
  - Bấm nút chính: Chạy chế độ mặc định `Build / Test Only`
  - Bấm mũi tên `▾`: Mở Dropdown 3 tùy chọn (⚡ Only, 🌐 All, ⚙️ Custom Selection...)

- [ ] **Step 1: Tích hợp Split Dropdown Menu cho nút `Build` và `Run Tests`**
- [ ] **Step 2: Kết nối `DbtCustomRunModal` vào state của page**
- [ ] **Step 3: Rebuild container `platform-web`**
- [ ] **Step 4: Commit local**

---

### Task 4: Kiểm Thử Tự Động Giao Diện & Bằng Chứng Trực Quan (Visual Verification Gate)

**Files:**
- Create: `scripts/verify_dbt_run_modes.js`

- [ ] **Step 1: Viết kịch bản Puppeteer mở dbt Studio, bấm mở dropdown Build, mở Custom Run Modal, tick chọn model và chụp ảnh**
- [ ] **Step 2: Chạy kiểm thử tự động `node scripts/verify_dbt_run_modes.js`**
- [ ] **Step 3: Nhúng ảnh bằng chứng vào `walkthrough.md`**
- [ ] **Step 4: Commit local và báo cáo hoàn thành**
