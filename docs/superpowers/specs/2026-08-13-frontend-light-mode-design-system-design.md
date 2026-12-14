# Design Specification: Frontend Light Mode & Design System Standardization

**Date**: 2026-08-13  
**Status**: Draft / Approved Design  
**Author**: Antigravity & Cao-Thanh-Huy  
**Reference Document**: [frontend-design-system-rules.md](file:///home/cthuy/archetype/architype/frontend-design-system-rules.md)  

---

## 1. Executive Summary & Goals

This design specification details the comprehensive overhaul of the Archetype Data Platform WebApp (`frontend/`) to enforce strict compliance with `frontend-design-system-rules.md`.

Key Objectives:
1. **Design Tokens Architecture**: Implement 2-layer CSS variables (Primitive -> Semantic) for colors, typography scale, 4px spacing grid, radii, shadows, z-index hierarchy, transitions, and WCAG 2.2 focus ring formatting.
2. **Shared UI Component Library (`frontend/src/components/ui/`)**: Create standard reusable components (`Button`, `Input`, `FormField`, `Table`, `Modal`/`Dialog`, `ToastProvider`, `ConfirmDangerDialog`, `PageContainer`).
3. **Format Utilities (`frontend/src/lib/format.ts`)**: Centralize `Intl` number, currency, date, and relative time formatting.
4. **App Shell & Page Overhaul**: Refactor header navigation and all 4 core pages (`/dlt`, `/dbt`, `/pipelines`, `/workspace`) to use 100% tokens and reusable components.

---

## 2. Design Tokens Architecture

### 2.1. CSS Variables (`frontend/src/app/globals.css`)

```css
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

  /* Z-Index Hierarchy */
  --z-sticky-header: 100;
  --z-dropdown: 1000;
  --z-drawer: 1100;
  --z-modal-overlay: 1200;
  --z-modal: 1300;
  --z-toast: 1400;
  --z-tooltip: 1500;

  /* Motion / Transition */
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
```

### 2.2. Tailwind Configuration (`frontend/tailwind.config.ts`)

Extend Tailwind theme with CSS variable mapping so utility classes like `bg-surface`, `text-primary`, `border-semantic`, `shadow-sm`, `z-modal` function natively.

---

## 3. Shared Reusable Component Specifications (`frontend/src/components/ui/`)

### 3.1. `<Button>` (`Button.tsx`)
- **Variants**: `primary` (blue), `secondary` (gray border), `ghost` (transparent hover), `danger` (red).
- **Sizes**: `sm` (32px), `md` (40px), `lg` (48px).
- **Accessibility**: Minimum target size 24px/40px. Focus ring `:focus-visible`. Disabled state styles & `disabled` attribute.

### 3.2. `<Input>` & `<FormField>` (`Input.tsx`, `FormField.tsx`)
- **Structure**: Top label, input box matching button height per size, helper text / error message with icon (`--color-danger`).
- **States**: `default`, `focus` (2px ring), `error` (red border + message), `disabled`.

### 3.3. `<Table>` (`Table.tsx`)
- **Structure**: Header row with uppercase text-secondary, row height 48–56px.
- **States**: Shared Empty state, Loading skeleton/spinner, Error message container.

### 3.4. `<Modal>` / `<Dialog>` (`Modal.tsx`)
- **Structure**: Overlay backdrop `rgba(0,0,0,0.5)` with `z-index: 1200`, Modal container with `z-index: 1300`.
- **Interactions**: Esc key handling, backdrop click dismiss, Header close button (X), focus trap.

### 3.5. `<ToastProvider>` & `<Toast>` (`Toast.tsx`)
- **Placement**: Top-right desktop, top-center mobile.
- **Auto-dismiss**: Success/Info = 4s, Warning = 6s, Error = manual close. Stack max 3 items.

### 3.6. `<ConfirmDangerDialog>` (`ConfirmDangerDialog.tsx`)
- **Standardized 3-tier dangerous action dialog**:
  1. Low risk: Toast Undo.
  2. Medium risk: Standard confirm modal.
  3. High risk: Destructive warning + Type resource name / `DELETE` to enable action button.

### 3.7. `<PageContainer>` (`PageContainer.tsx`)
- Standardized page wrapper with max-width `1280px`, centered, responsive horizontal padding (16px mobile / 24px desktop).

---

## 4. Format Utilities (`frontend/src/lib/format.ts`)

- `formatNumber(value: number): string` -> `Intl.NumberFormat('vi-VN')`
- `formatCurrency(value: number): string` -> `Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })`
- `formatDate(date: string | Date): string` -> `Intl.DateTimeFormat('vi-VN')`
- `formatRelativeTime(date: string | Date): string` -> Human readable relative timestamp.

---

## 5. App Shell & Page Overhauls

1. **Header Navigation (`frontend/src/app/layout.tsx`)**:
   - Clean Light Mode navbar with active route styling, `Archetype DP` logo badge, and quick status indicator.
2. **Page `/dlt` (`frontend/src/app/dlt/page.tsx`)**:
   - Reusable Table for sources list, Monaco YAML editor panel, Test Run terminal using UI tokens & buttons.
3. **Page `/dbt` (`frontend/src/app/dbt/page.tsx`)**:
   - Reusable Table for dbt models, Lineage graph container styled with token variables.
4. **Page `/pipelines` (`frontend/src/app/pipelines/page.tsx`)**:
   - Airflow DAG manager using standard Table, status Badges, and action Buttons.
5. **Page `/workspace` (`frontend/src/app/workspace/page.tsx`)**:
   - Reusable `PlanApplyPanel`, ZIP import form, diff view table, Apply/Rollback danger confirm dialog.

---

## 6. Verification & Quality Gate

1. **Build Verification**: `npm --prefix frontend run build` completes with 0 errors.
2. **Dev Server Verification**: Next.js server loads pages at `http://localhost:3000` with 200 OK.
3. **Accessibility**: All buttons/inputs respond cleanly to keyboard navigation (`Tab`, `Enter`, `Esc`). Focus indicators visible on keyboard tab.
