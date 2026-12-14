import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        bg: "var(--color-bg)",
        "bg-app": "var(--color-bg-app)",
        surface: "var(--color-surface)",
        "surface-hover": "var(--color-surface-hover)",
        "surface-light": "var(--color-surface-light)",
        "surface-subtle": "var(--color-surface-subtle)",
        border: "var(--color-border)",
        "border-subtle": "var(--color-border-subtle)",
        "text-primary": "var(--color-text-primary)",
        "text-secondary": "var(--color-text-secondary)",
        "text-disabled": "var(--color-text-disabled)",
        "text-muted": "var(--color-text-muted)",
        "text-tertiary": "var(--color-text-tertiary)",
        "info-text": "var(--color-info-text)",
        brand: "var(--color-brand)",
        "info-light": "var(--color-info-light)",
        "info-dark": "var(--color-info-dark)",
        primary: {
          DEFAULT: "var(--color-primary)",
          hover: "var(--color-primary-hover)",
          light: "var(--color-primary-light)",
          border: "var(--color-primary-border)",
        },
        danger: {
          DEFAULT: "var(--color-danger)",
          hover: "var(--color-danger-hover)",
          light: "var(--color-danger-light)",
          border: "var(--color-danger-border)",
        },
        success: {
          DEFAULT: "var(--color-success)",
          light: "var(--color-success-light)",
          border: "var(--color-success-border)",
        },
        warning: {
          DEFAULT: "var(--color-warning)",
          light: "var(--color-warning-light)",
          border: "var(--color-warning-border)",
          dark: "var(--color-warning-dark)",
        },
        "accent-purple": {
          DEFAULT: "var(--color-accent-purple)",
          light: "var(--color-accent-purple-light)",
        },
        code: {
          bg: "var(--color-code-bg)",
          fg: "var(--color-code-fg)",
        },
        terminal: {
          bg: "var(--color-terminal-bg)",
          fg: "var(--color-terminal-fg)",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      fontSize: {
        "4xs": ["0.5625rem", { lineHeight: "0.75rem" }],
        "3xs": ["0.625rem", { lineHeight: "0.875rem" }],
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
        "13": ["0.8125rem", { lineHeight: "1.25rem" }],
        md: ["var(--text-md)", { lineHeight: "var(--line-md)" }],
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        full: "var(--radius-full)",
      },
      boxShadow: {
        sm: "var(--shadow-sm)",
        card: "var(--shadow-card)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
      },
      zIndex: {
        "sticky-header": "var(--z-sticky-header)",
        dropdown: "var(--z-dropdown)",
        drawer: "var(--z-drawer)",
        "ai-fab": "var(--z-ai-fab)",
        "modal-overlay": "var(--z-modal-overlay)",
        modal: "var(--z-modal)",
        toast: "var(--z-toast)",
        tooltip: "var(--z-tooltip)",
      },
      maxHeight: {
        modal: "90vh",
        "run-summary": "32.5rem",
        "data-table": "33.75rem",
        "data-table-sm": "31.25rem",
        "code-panel": "22.5rem",
        "preview-lg": "37.5rem",
        "composer-max": "8.75rem",
      },
      transitionDuration: {
        fast: "var(--duration-fast)",
        base: "var(--duration-base)",
        slow: "var(--duration-slow)",
      },
      // Target size tokens — WCAG 2.2 §2.5.8 (xem §4.4 frontend-design-system-rules.md).
      // Cho phép `min-w-target-*` / `min-h-target-*` thay cho arbitrary value
      // kiểu `min-w-[44px]` không có ý nghĩa ngữ nghĩa gì.
      minWidth: {
        "target-sm": "var(--size-target-sm)",
        "target-md": "var(--size-target-md)",
        "target-lg": "var(--size-target-lg)",
        table: "56rem",
        popover: "15rem",
        panel: "17.5rem",
      },
      minHeight: {
        "target-sm": "var(--size-target-sm)",
        "target-md": "var(--size-target-md)",
        "target-lg": "var(--size-target-lg)",
        "nav-tab-sm": "var(--nav-tab-height-sm)",
        "nav-tab-md": "var(--nav-tab-height-md)",
        "empty-state": "28.125rem",
        "preview-sm": "18.75rem",
        "preview-md": "26.25rem",
        "empty-compact": "6.25rem",
        "empty-loading": "8.75rem",
        composer: "2.25rem",
      },
      padding: {
        "nav-tab-x": "var(--nav-tab-padding-x)",
      },
      width: {
        sidebar: "var(--size-sidebar)",
        "tree-panel": "var(--size-tree-panel)",
        "access-drawer": "min(20rem, 85vw)",
        "assistant-drawer": "26.25rem",
      },
      height: {
        topbar: "var(--size-topbar)",
        "screen-minus-topbar": "calc(100vh - var(--size-topbar))",
        preview: "30rem",
        "preview-md": "26.25rem",
      },
      spacing: {
        topbar: "var(--size-topbar)",
      },
      inset: {
        topbar: "var(--size-topbar)",
      },
      maxWidth: {
        "label-xs": "10rem",
        "label-sm": "10.625rem",
        "label-md": "13.75rem",
        "label-lg": "17.5rem",
        "label-xl": "21.25rem",
        "cell-id": "12.5rem",
        message: "88%",
      },
      scale: {
        press: ".99",
      },
      transitionProperty: {
        width: "width",
      },
      gridTemplateColumns: {
        "table-definition": "8.75rem 6.875rem 8.125rem 2.875rem 2.875rem minmax(0, 1fr) 2.25rem",
      },
    },
  },
  plugins: [],
};

export default config;
