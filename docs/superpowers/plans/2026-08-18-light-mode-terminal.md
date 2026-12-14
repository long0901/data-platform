# Kế hoạch Thực hiện: Giao diện Terminal Light Mode & Bộ Phân tích Màu ANSI

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuyển đổi giao diện `RunTerminal` từ nền đen chữ xanh neon kiểu cũ sang Modern Light Console (GitHub Actions / Vercel style) hòa hợp với Light Mode, đồng thời phân tích và tô màu chính xác các mã escape ANSI (`\x1b[...]`) và thêm nút Copy Logs.

**Architecture:** Tạo module tiện ích `frontend/src/lib/ansi.ts` để phân tích các đoạn text có chứa mã escape ANSI thành danh sách token/React elements với màu sắc ngữ nghĩa (info, warning, error, success). Cập nhật token CSS trong `globals.css` và giao diện `RunTerminal.tsx` với thanh header Light Console, copy to clipboard, auto-scroll.

**Tech Stack:** Next.js 16 (React 19), TailwindCSS với semantic CSS variables, Playwright E2E automation.

## Global Constraints
- Không dùng arbitrary Tailwind values (vd `text-[13px]`, `bg-[#123456]`). Dùng token trong `tailwind.config.ts` hoặc semantic CSS variables.
- Không phá vỡ các tính năng hiện có của `RunTerminal` (`fillHeight`, polling `apiRunLogs`, auto-retry).
- Bắt buộc kiểm thử trực quan bằng Browser CDP và nhúng ảnh chụp màn hình vào báo cáo nghiệm thu theo `AGENTS.md`.

---

### Task 1: Tạo Module Phân tích ANSI & Log Tokenizer (`frontend/src/lib/ansi.ts`)

**Files:**
- Create: `frontend/src/lib/ansi.ts`
- Create: `frontend/src/lib/__tests__/ansi.test.ts` (hoặc test script xác thực)

**Interfaces:**
- Produces:
  - `export interface AnsiToken { text: string; className?: string; bold?: boolean }`
  - `export function parseAnsiLine(line: string): AnsiToken[]`
  - `export function stripAnsi(text: string): string`

- [ ] **Step 1: Viết test case cho `parseAnsiLine` và `stripAnsi`**

```typescript
// Test verifying ANSI stripping and tokenizing:
// 1. \x1b[32mCREATE VIEW\x1b[0m -> text: "CREATE VIEW", className: "text-success font-semibold"
// 2. \x1b[33mWARNING\x1b[0m -> text: "WARNING", className: "text-warning font-semibold"
// 3. \x1b[31mERROR\x1b[0m -> text: "ERROR", className: "text-danger font-semibold"
// 4. Raw log line -> [info] colored, timestamps muted
```

- [ ] **Step 2: Tạo `frontend/src/lib/ansi.ts`**

```typescript
export interface AnsiToken {
  text: string;
  className?: string;
  bold?: boolean;
}

const ANSI_REGEX = /\x1b\[([0-9;]*)m/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, "");
}

export function parseAnsiLine(line: string): AnsiToken[] {
  // Parses ANSI escape codes into colored tokens
  // Handles 30-37 foreground colors, 1 bold, 0 reset
  // Handles [info], [warning], [error] markers
}
```

- [ ] **Step 3: Chạy test xác thực `ansi.ts`**

Run: `node -e "import('./frontend/src/lib/ansi.ts')..."` hoặc vitest
Expected: PASS

- [ ] **Step 4: Commit Task 1**

```bash
git add frontend/src/lib/ansi.ts
git commit -m "feat(terminal): add ANSI escape code parser and log formatter utility"
```

---

### Task 2: Cập nhật CSS Theme Tokens & Nâng cấp `RunTerminal.tsx`

**Files:**
- Modify: `frontend/src/app/globals.css:59-65`
- Modify: `frontend/src/components/RunTerminal.tsx`

**Interfaces:**
- Consumes: `parseAnsiLine`, `stripAnsi` from `@/lib/ansi`
- Produces: `RunTerminal` component with Light Console styling, ANSI parsed spans, copy logs button, status indicator.

- [ ] **Step 1: Cập nhật `globals.css`**
  - `--color-terminal-bg: #f8fafc;` (nền xám sáng êm dịu)
  - `--color-terminal-fg: var(--gray-900);` (`#111827`)

- [ ] **Step 2: Cập nhật `RunTerminal.tsx`**
  - Header: Thanh tiêu đề nền `bg-surface-light border-b border-border text-xs`, có icon, Run ID, Task ID, chấm trạng thái pulse, nút **Copy Logs** (icon Clipboard $\rightarrow$ Check sau khi bấm).
  - Body: Thẻ `<pre>` nền `bg-terminal-bg border border-border/40 text-xs font-mono`, render từng dòng log qua `parseAnsiLine` để hiển thị màu sắc trực quan.
  - Auto-scroll to bottom khi có dòng log mới.

- [ ] **Step 3: Kiểm tra Typecheck và Lint**

Run: `cd frontend && npx tsc --noEmit && npx eslint src/components/RunTerminal.tsx`
Expected: 0 errors

- [ ] **Step 4: Commit Task 2**

```bash
git add frontend/src/app/globals.css frontend/src/components/RunTerminal.tsx
git commit -m "feat(terminal): implement light mode console UI with ANSI highlighting and copy logs"
```

---

### Task 3: Cập nhật Container Drawer, Rebuild Container & Kiểm thử Trực quan (MANDATORY CDP GATE)

**Files:**
- Modify: `frontend/src/app/pipelines/[dag]/page.tsx`
- Modify: `frontend/src/app/dlt/[source]/page.tsx`
- Modify: `scripts/e2e_pipeline_detail_verify.mjs`

- [ ] **Step 1: Xóa các class `bg-black` dư thừa xung quanh `RunTerminal`**
  - Trong `frontend/src/app/pipelines/[dag]/page.tsx` và `frontend/src/app/dlt/[source]/page.tsx`, đổi `bg-black` sang `bg-surface-light` hoặc `border border-border`.

- [ ] **Step 2: Build frontend & Rebuild Docker Container**

```bash
cd frontend && npm run build
docker compose up -d --build platform-web
```

- [ ] **Step 3: Chạy Playwright E2E Visual Verification**

```bash
node scripts/e2e_pipeline_detail_verify.mjs
```
Expected: Chụp ảnh màn hình mới vào artifact directory, kiểm tra:
- Khung Terminal có nền sáng `#f8fafc`, chữ rõ nét.
- Không còn ký tự rác `[32m`, `[33m` mà đã được tô màu xanh/cam/đỏ trực quan.
- Nút Copy Logs hoạt động.

- [ ] **Step 4: Commit Task 3 & Cập nhật Báo cáo Walkthrough**

```bash
git add frontend/src/app/pipelines/[dag]/page.tsx frontend/src/app/dlt/[source]/page.tsx scripts/e2e_pipeline_detail_verify.mjs
git commit -m "feat(pipelines): polish light mode terminal containers and verify with visual evidence"
```
