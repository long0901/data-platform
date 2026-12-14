# Frontend Light Mode & Design System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Overhaul the Archetype Data Platform WebApp (`frontend/`) to enforce 100% compliance with `frontend-design-system-rules.md`, implementing 2-layer design tokens, shared reusable UI components (`frontend/src/components/ui/`), formatters, and refactoring all 4 pages and the root app layout.

**Architecture:** Implement CSS variables (Primitives & Semantics) in `globals.css`, extend Tailwind theme in `tailwind.config.ts`, build reusable UI primitives (`Button`, `Input`, `FormField`, `Table`, `Modal`, `Toast`, `ConfirmDangerDialog`, `PageContainer`), format utilities (`format.ts`), and refactor all pages (`/dlt`, `/dbt`, `/pipelines`, `/workspace`).

**Tech Stack:** Next.js 16 (React 19), Tailwind CSS 3.4, TypeScript 5.6.

## Global Constraints

- **WCAG 2.2 AA Contrast**: Text contrast >= 4.5:1, UI components >= 3:1.
- **Focus Ring**: 2px outline solid `--color-focus-ring` with `:focus-visible`.
- **Target Size**: Minimum 24px/40px.
- **Tokens**: Component code MUST use semantic token CSS variables (`var(--color-...)` or Tailwind mapped classes), NO arbitrary hardcoded hex values in page/component files.
- **Spacing Grid**: Multiples of 4px.

---

### Task 1: Design Tokens & Tailwind Theme Configuration

**Files:**
- Modify: `frontend/src/app/globals.css`
- Modify: `frontend/tailwind.config.ts`

**Interfaces:**
- Consumes: Design system spec rules.
- Produces: CSS Variables layer and Tailwind theme extension for semantic tokens (`bg-surface`, `text-primary`, `border-semantic`, `z-modal`, `shadow-sm`, etc.).

- [ ] **Step 1: Write Primitive and Semantic CSS Variables in `frontend/src/app/globals.css`**

```css
@tailwind base;
@tailwind components;
@tailwind utilities;

@layer base {
  :root {
    /* Layer 1 — Primitives */
    --blue-50: #eff6ff;
    --blue-100: #dbeafe;
    --blue-600: #2563eb;
    --blue-700: #1d4ed8;
    --gray-50: #f9fafb;
    --gray-100: #f3f4f6;
    --gray-200: #e5e7eb;
    --gray-300: #d1d5db;
    --gray-500: #6b7280;
    --gray-700: #374151;
    --gray-900: #111827;
    --red-50: #fef2f2;
    --red-600: #dc2626;
    --red-700: #b91c1c;
    --green-50: #f0fdf4;
    --green-600: #16a34a;
    --amber-50: #fffbeb;
    --amber-600: #d97706;

    /* Layer 2 — Semantics */
    --color-bg: var(--gray-50);
    --color-surface: #ffffff;
    --color-border: var(--gray-200);
    --color-text-primary: var(--gray-900);
    --color-text-secondary: var(--gray-500);
    --color-text-disabled: #9ca3af;

    --color-primary: var(--blue-600);
    --color-primary-hover: var(--blue-700);
    --color-danger: var(--red-600);
    --color-danger-hover: var(--red-700);
    --color-success: var(--green-600);
    --color-warning: var(--amber-600);
    --color-focus-ring: var(--blue-600);

    /* Radius Tokens */
    --radius-sm: 6px;
    --radius-md: 8px;
    --radius-lg: 12px;
    --radius-full: 9999px;

    /* Shadow Tokens */
    --shadow-sm: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
    --shadow-md: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
    --shadow-lg: 0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05);

    /* Z-Index Scale */
    --z-sticky-header: 100;
    --z-dropdown: 1000;
    --z-drawer: 1100;
    --z-modal-overlay: 1200;
    --z-modal: 1300;
    --z-toast: 1400;
    --z-tooltip: 1500;

    /* Motion */
    --duration-fast: 100ms;
    --duration-base: 150ms;
    --duration-slow: 200ms;
    --easing-standard: cubic-bezier(0.4, 0, 0.2, 1);
  }

  /* WCAG 2.2 Focus Ring */
  :focus-visible {
    outline: 2px solid var(--color-focus-ring);
    outline-offset: 2px;
  }
}
```

- [ ] **Step 2: Extend Tailwind Theme in `frontend/tailwind.config.ts`**

Map CSS variables to Tailwind theme extensions:

```typescript
import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        bg: "var(--color-bg)",
        surface: "var(--color-surface)",
        border: "var(--color-border)",
        "text-primary": "var(--color-text-primary)",
        "text-secondary": "var(--color-text-secondary)",
        "text-disabled": "var(--color-text-disabled)",
        primary: {
          DEFAULT: "var(--color-primary)",
          hover: "var(--color-primary-hover)",
        },
        danger: {
          DEFAULT: "var(--color-danger)",
          hover: "var(--color-danger-hover)",
        },
        success: "var(--color-success)",
        warning: "var(--color-warning)",
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        full: "var(--radius-full)",
      },
      boxShadow: {
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
      },
      zIndex: {
        "sticky-header": "var(--z-sticky-header)",
        dropdown: "var(--z-dropdown)",
        drawer: "var(--z-drawer)",
        "modal-overlay": "var(--z-modal-overlay)",
        modal: "var(--z-modal)",
        toast: "var(--z-toast)",
        tooltip: "var(--z-tooltip)",
      },
      transitionDuration: {
        fast: "var(--duration-fast)",
        base: "var(--duration-base)",
        slow: "var(--duration-slow)",
      },
    },
  },
  plugins: [],
};

export default config;
```

- [ ] **Step 3: Test Tailwind Compilation**

Run: `npm --prefix frontend run build`
Expected: Build passes cleanly with 0 CSS errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/app/globals.css frontend/tailwind.config.ts
git commit -m "feat(frontend): setup Light Mode design tokens and Tailwind theme extension"
```

---

### Task 2: Centralized Format Utilities

**Files:**
- Create: `frontend/src/lib/format.ts`

**Interfaces:**
- Consumes: Standard `Intl` web APIs.
- Produces: `formatNumber()`, `formatCurrency()`, `formatDate()`, `formatRelativeTime()`.

- [ ] **Step 1: Write `frontend/src/lib/format.ts`**

```typescript
export function formatNumber(value: number): string {
  return new Intl.NumberFormat("vi-VN").format(value);
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  }).format(value);
}

export function formatDate(date: string | Date | number): string {
  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  if (isNaN(d.getTime())) return String(date);
  return new Intl.DateTimeFormat("vi-VN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function formatRelativeTime(date: string | Date | number): string {
  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  if (isNaN(d.getTime())) return String(date);
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);

  if (diffSec < 60) return "vừa xong";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;
  return `${Math.floor(diffSec / 86400)} ngày trước`;
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/lib/format.ts
git commit -m "feat(frontend): add centralized format utilities for currency, date, and numbers"
```

---

### Task 3: Core UI Components — Button, Input, FormField, PageContainer

**Files:**
- Create: `frontend/src/components/ui/Button.tsx`
- Create: `frontend/src/components/ui/Input.tsx`
- Create: `frontend/src/components/ui/FormField.tsx`
- Create: `frontend/src/components/ui/PageContainer.tsx`

**Interfaces:**
- Consumes: Tailwind semantic tokens.
- Produces: Standard reusable `<Button>`, `<Input>`, `<FormField>`, `<PageContainer>` components.

- [ ] **Step 1: Write `frontend/src/components/ui/Button.tsx`**

```tsx
import type { ButtonHTMLAttributes, ReactNode } from "react";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  children: ReactNode;
}

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  children,
  ...props
}: ButtonProps) {
  const base =
    "inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 select-none";

  const variants = {
    primary: "bg-primary text-white hover:bg-primary-hover shadow-sm rounded-md",
    secondary: "bg-surface text-text-primary border border-border hover:bg-bg shadow-sm rounded-md",
    ghost: "text-text-primary hover:bg-bg rounded-md",
    danger: "bg-danger text-white hover:bg-danger-hover shadow-sm rounded-md",
  };

  const sizes = {
    sm: "h-8 px-3 text-xs min-w-[24px]",
    md: "h-10 px-4 text-sm min-w-[40px]",
    lg: "h-12 px-6 text-base min-w-[44px]",
  };

  return (
    <button
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
```

- [ ] **Step 2: Write `frontend/src/components/ui/Input.tsx` & `frontend/src/components/ui/FormField.tsx`**

```tsx
import type { InputHTMLAttributes } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

export function Input({ error, className = "", ...props }: InputProps) {
  const base =
    "flex h-10 w-full rounded-md border bg-surface px-3 py-2 text-sm text-text-primary placeholder:text-text-disabled transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50";
  const borderStyle = error
    ? "border-danger focus-visible:ring-danger"
    : "border-border focus-visible:ring-primary";

  return <input className={`${base} ${borderStyle} ${className}`} {...props} />;
}
```

```tsx
import type { ReactNode } from "react";

export interface FormFieldProps {
  label: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}

export function FormField({ label, error, required, children }: FormFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-text-primary">
        {label}
        {required && <span className="ml-1 text-danger">*</span>}
      </label>
      {children}
      {error && (
        <span className="flex items-center gap-1 text-xs text-danger">
          <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 20 20">
            <path d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" />
          </svg>
          {error}
        </span>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Write `frontend/src/components/ui/PageContainer.tsx`**

```tsx
import type { ReactNode } from "react";

export function PageContainer({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6">
      {children}
    </div>
  );
}
```

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/ui/
git commit -m "feat(frontend): add core UI components (Button, Input, FormField, PageContainer)"
```

---

### Task 4: Advanced UI Components — Table, Modal, ToastProvider, ConfirmDangerDialog

**Files:**
- Create: `frontend/src/components/ui/Table.tsx`
- Create: `frontend/src/components/ui/Modal.tsx`
- Create: `frontend/src/components/ui/Toast.tsx`
- Create: `frontend/src/components/ui/ConfirmDangerDialog.tsx`

**Interfaces:**
- Consumes: Task 3 components and design tokens.
- Produces: Advanced interactive UI components.

- [ ] **Step 1: Write `frontend/src/components/ui/Table.tsx`**

```tsx
import type { ReactNode } from "react";

export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="w-full overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
      <table className="w-full text-left text-sm text-text-primary">{children}</table>
    </div>
  );
}

export function TableHeader({ children }: { children: ReactNode }) {
  return <thead className="border-b border-border bg-bg text-xs font-semibold uppercase text-text-secondary">{children}</thead>;
}

export function TableRow({ children }: { children: ReactNode }) {
  return <tr className="border-b border-border last:border-0 hover:bg-bg/50 transition-colors h-12">{children}</tr>;
}

export function TableCell({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <td className={`px-4 py-3 ${className}`}>{children}</td>;
}

export function TableHeadCell({ children }: { children: ReactNode }) {
  return <th className="px-4 py-3 font-semibold">{children}</th>;
}
```

- [ ] **Step 2: Write `frontend/src/components/ui/Modal.tsx`**

```tsx
import { useEffect, type ReactNode } from "react";
import { Button } from "./Button";

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

export function Modal({ isOpen, onClose, title, children }: ModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (isOpen) window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-modal-overlay flex items-center justify-center bg-black/50 p-4 transition-opacity">
      <div className="z-modal w-full max-w-lg rounded-lg border border-border bg-surface shadow-lg transition-all">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h3 className="text-lg font-semibold text-text-primary">{title}</h3>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close modal">
            ✕
          </Button>
        </div>
        <div className="px-6 py-4">{children}</div>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Write `frontend/src/components/ui/Toast.tsx`**

```tsx
"use client";
import { createContext, useContext, useState, type ReactNode } from "react";

interface ToastMessage {
  id: string;
  type: "success" | "error" | "warning" | "info";
  message: string;
}

interface ToastContextType {
  showToast: (message: string, type?: ToastMessage["type"]) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = (message: string, type: ToastMessage["type"] = "info") => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev.slice(-2), { id, type, message }]);

    if (type !== "error") {
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, type === "warning" ? 6000 : 4000);
    }
  };

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="fixed top-4 right-4 z-toast flex flex-col gap-2 max-w-sm w-full">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`flex items-center justify-between rounded-md p-3 text-sm shadow-md border ${
              t.type === "success"
                ? "bg-green-50 text-success border-success/30"
                : t.type === "error"
                ? "bg-red-50 text-danger border-danger/30"
                : t.type === "warning"
                ? "bg-amber-50 text-warning border-warning/30"
                : "bg-surface text-text-primary border-border"
            }`}
          >
            <span>{t.message}</span>
            <button onClick={() => removeToast(t.id)} className="ml-2 font-bold opacity-60 hover:opacity-100">
              ✕
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
```

- [ ] **Step 4: Write `frontend/src/components/ui/ConfirmDangerDialog.tsx`**

```tsx
import { useState } from "react";
import { Modal } from "./Modal";
import { Button } from "./Button";
import { Input } from "./Input";
import { FormField } from "./FormField";

export interface ConfirmDangerProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  expectedInput?: string;
}

export function ConfirmDangerDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  expectedInput,
}: ConfirmDangerProps) {
  const [inputValue, setInputValue] = useState("");
  const isMatch = expectedInput ? inputValue === expectedInput : true;

  const handleConfirm = () => {
    if (isMatch) {
      onConfirm();
      onClose();
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-text-secondary">{description}</p>
        {expectedInput && (
          <FormField label={`Gõ "${expectedInput}" để xác nhận`}>
            <Input
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={expectedInput}
            />
          </FormField>
        )}
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Hủy
          </Button>
          <Button variant="danger" disabled={!isMatch} onClick={handleConfirm}>
            Xác nhận xóa
          </Button>
        </div>
      </div>
    </Modal>
  );
}
```

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ui/
git commit -m "feat(frontend): add advanced UI components (Table, Modal, ToastProvider, ConfirmDangerDialog)"
```

---

### Task 5: Refactor RootLayout & App Header Navigation

**Files:**
- Modify: `frontend/src/app/layout.tsx`
- Modify: `frontend/src/app/page.tsx`

**Interfaces:**
- Consumes: `ToastProvider`, `PageContainer`, `Button` and semantic design tokens.
- Produces: Standardized Light Mode app shell navbar.

- [ ] **Step 1: Refactor `frontend/src/app/layout.tsx`**

```tsx
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { ToastProvider } from "@/components/ui/Toast";

export const metadata: Metadata = {
  title: "Archetype Data Platform",
  description: "Declarative Data Platform control plane UI",
};

const NAV_LINKS = [
  { href: "/dlt", label: "dlt Sources" },
  { href: "/dbt", label: "dbt Models" },
  { href: "/pipelines", label: "Pipelines" },
  { href: "/workspace", label: "Workspace" },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-bg text-text-primary font-sans antialiased">
        <ToastProvider>
          <header className="sticky top-0 z-sticky-header border-b border-border bg-surface shadow-sm">
            <nav className="mx-auto flex max-w-[1280px] items-center justify-between px-4 py-3 sm:px-6">
              <div className="flex items-center gap-8">
                <a href="/" className="flex items-center gap-2 font-bold text-lg text-primary">
                  <span className="rounded-md bg-blue-50 px-2 py-1 text-xs uppercase tracking-wider text-primary border border-blue-100">
                    DP
                  </span>
                  Archetype
                </a>
                <ul className="flex gap-1 text-sm font-medium">
                  {NAV_LINKS.map((link) => (
                    <li key={link.href}>
                      <a
                        href={link.href}
                        className="rounded-md px-3 py-2 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors"
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </nav>
          </header>
          <main>{children}</main>
        </ToastProvider>
      </body>
    </html>
  );
}
```

- [ ] **Step 2: Refactor `frontend/src/app/page.tsx`**

```tsx
import { PageContainer } from "@/components/ui/PageContainer";
import { Button } from "@/components/ui/Button";

export default function Home() {
  return (
    <PageContainer>
      <div className="flex flex-col items-center justify-center text-center py-16 gap-6">
        <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-primary border border-blue-100">
          Declarative Data Platform v2.0
        </span>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl text-text-primary">
          Quản lý Pipeline Dữ liệu Khai báo
        </h1>
        <p className="max-w-2xl text-text-secondary text-base">
          Điều khiển hạ tầng ELT dlt, dbt models, và Airflow DAGs tập trung với quy trình Plan & Apply chuẩn hóa.
        </p>
        <div className="flex gap-4 pt-4">
          <a href="/workspace">
            <Button variant="primary" size="lg">
              Đi tới Workspace
            </Button>
          </a>
          <a href="/dlt">
            <Button variant="secondary" size="lg">
              Khám phá Sources
            </Button>
          </a>
        </div>
      </div>
    </PageContainer>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add frontend/src/app/layout.tsx frontend/src/app/page.tsx
git commit -m "refactor(frontend): upgrade RootLayout and header navigation to Light Mode design system"
```

---

### Task 6: Refactor Pages `/dlt` and `/dbt`

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/app/dbt/page.tsx`

**Interfaces:**
- Consumes: UI components and PageContainer.
- Produces: Standardized `/dlt` and `/dbt` pages.

- [ ] **Step 1: Refactor `frontend/src/app/dlt/page.tsx`**

Wrap with `<PageContainer>`, replace ad-hoc buttons and inputs with `<Button>`, `<Input>`, `<Table>`, and semantic classes.

- [ ] **Step 2: Refactor `frontend/src/app/dbt/page.tsx`**

Wrap with `<PageContainer>`, replace table and lineage header controls with `<Button>`, `<Table>`, and semantic tokens.

- [ ] **Step 3: Test compilation**

Run: `npm --prefix frontend run build`
Expected: Passes with 0 TypeScript/CSS errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/app/dlt/page.tsx frontend/src/app/dbt/page.tsx
git commit -m "refactor(frontend): apply Light Mode design system to /dlt and /dbt pages"
```

---

### Task 7: Refactor Pages `/pipelines` & `/workspace` and End-to-End Build Verification

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx`
- Modify: `frontend/src/app/workspace/page.tsx`
- Modify: `frontend/src/components/PlanApplyPanel.tsx`

**Interfaces:**
- Consumes: Full design system suite.
- Produces: Complete standardized frontend application.

- [ ] **Step 1: Refactor `frontend/src/app/pipelines/page.tsx`**

Wrap with `<PageContainer>`, replace DAG table and action buttons with `<Button>`, `<Table>`, status badges (`success`, `warning`, `danger`).

- [ ] **Step 2: Refactor `frontend/src/app/workspace/page.tsx` and `PlanApplyPanel.tsx`**

Apply `<ConfirmDangerDialog>` for Rollback/Apply confirmation, `<Button>`, `<Table>` for diff listing, and `<Input>` for upload forms.

- [ ] **Step 3: Verify Next.js Production Build**

Run: `npm --prefix frontend run build`
Expected: Build succeeds with 0 errors.

- [ ] **Step 4: Verify WebApp HTTP response**

Run: `curl -I http://localhost:3000`
Expected: `HTTP/1.1 200 OK`

- [ ] **Step 5: Commit**

```bash
git add frontend/src/app/pipelines/page.tsx frontend/src/app/workspace/page.tsx frontend/src/components/PlanApplyPanel.tsx
git commit -m "refactor(frontend): apply Light Mode design system to /pipelines and /workspace pages"
```
