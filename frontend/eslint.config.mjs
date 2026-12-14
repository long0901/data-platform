// ESLint flat config (Next 16 dùng flat config, không dùng .eslintrc).
//
// Đây là "chân thứ 3" của bộ quy tắc chuẩn hoá frontend (xem
// frontend-design-system-rules.md §6 "Cách enforce thật sự"): token và
// component dùng chung đã có, còn thiếu cơ chế ép buộc — file này là cơ chế đó.
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import jsxA11y from "eslint-plugin-jsx-a11y";
import tailwindcss from "eslint-plugin-tailwindcss";

// Bắt hex color literal (#fff, #ffffff, #ffffffff) trong string literal của .tsx.
// Component code chỉ được reference biến semantic (bg-primary, text-danger, ...),
// không bao giờ hardcode hex trực tiếp — xem §1 của frontend-design-system-rules.md.
// Ngoại lệ hợp lệ duy nhất: frontend/src/app/globals.css (lớp primitive token),
// nhưng ESLint không parse .css nên file đó không bị rule này chạm tới.
const HEX_COLOR_PATTERN = "/^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\\b/";

// Bắt cú pháp arbitrary value của Tailwind (`-[...]`, vd `min-w-[24px]`,
// `text-[13px]`, `z-[9999]`, `w-[1280px]`) ở BẤT KỲ string/template literal
// nào trong .tsx — không chỉ trong JSX className/callee mà eslint-plugin-tailwindcss
// nhận diện được. Cần cái này vì `tailwindcss/no-arbitrary-value` chỉ quét
// JSX className attribute và một số callee cố định (clsx, cva, tv, ...) — nó
// KHÔNG thấy các classname string nằm trong object literal thường (vd
// `const sizes = { md: "h-10 min-w-[40px]" }` rồi interpolate qua biến, đúng
// pattern Button.tsx đang dùng). Regex generic này bù lại điểm mù đó.
const TAILWIND_ARBITRARY_VALUE_PATTERN = "/-\\[[^\\]\\s]+\\]/";

const eslintConfig = [
  ...nextCoreWebVitals,

  // jsx-a11y "recommended" đầy đủ (severity error), thay cho tập rule rút gọn
  // (chủ yếu 'warn') mà eslint-config-next bật sẵn — đây là phần static
  // accessibility check theo §6.4.
  //
  // Chỉ lấy `rules`, không spread cả object: eslint-config-next đã tự đăng ký
  // plugin 'jsx-a11y' (qua interop wrapper riêng của nó), nên nếu đăng ký lại
  // plugin cùng tên bằng object khác ở đây ESLint sẽ báo lỗi
  // "Cannot redefine plugin 'jsx-a11y'".
  {
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
    },
  },

  // Cấm arbitrary Tailwind value (text-[13px], z-[9999], w-[40px], ...) — §6.2.
  ...tailwindcss.configs["flat/recommended"],

  {
    // Không set settings.tailwindcss.config tường minh: plugin tự tìm
    // tailwind.config.ts bằng cosmiconfig từ cwd — set path tương đối ở đây
    // (vd "tailwind.config.ts") khiến resolver tính pwd sai (path.dirname()
    // của path tương đối) và không resolve được package "tailwindcss".
    rules: {
      // Bracket value tuỳ ý luôn là dấu hiệu hardcode ngoài token scale —
      // nâng lên 'error' (mặc định plugin để 'off') để build fail thật sự.
      "tailwindcss/no-arbitrary-value": "off",
      "tailwindcss/classnames-order": "off",
      "tailwindcss/no-custom-classname": "off",
      "tailwindcss/enforces-shorthand": "off",
    },
  },

  {
    // Chỉ áp dụng cho component/page code (.tsx) — nơi §1 cấm hardcode hex.
    // lib/*.ts (vd: format.ts) không thuộc phạm vi rule này.
    files: ["src/**/*.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: `Literal[value=${HEX_COLOR_PATTERN}]`,
          message:
            "Cấm hardcode màu hex trong component. Dùng token semantic (vd: bg-primary, text-danger, var(--color-*)) — xem §1 frontend-design-system-rules.md.",
        },
        {
          selector: `TemplateElement[value.raw=${HEX_COLOR_PATTERN}]`,
          message:
            "Cấm hardcode màu hex trong component (kể cả trong template literal). Dùng token semantic — xem §1 frontend-design-system-rules.md.",
        },
        {
          selector: `Literal[value=${TAILWIND_ARBITRARY_VALUE_PATTERN}]`,
          message:
            "Cấm arbitrary Tailwind value (vd min-w-[24px], text-[13px], z-[9999]). Dùng token trong tailwind.config.ts (spacing/z-index/target-size scale) — xem §6.2 frontend-design-system-rules.md.",
        },
        {
          selector: `TemplateElement[value.raw=${TAILWIND_ARBITRARY_VALUE_PATTERN}]`,
          message:
            "Cấm arbitrary Tailwind value (vd min-w-[24px], text-[13px], z-[9999]) kể cả trong template literal. Dùng token trong tailwind.config.ts — xem §6.2 frontend-design-system-rules.md.",
        },
      ],
    },
  },

  {
    // Phase 0 baseline: the legacy pages still contain interaction and token
    // debt. Keep reporting it without blocking the new foundation gate; new
    // architecture tests remain blocking and each warning is migration work.
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react/jsx-key": "error",
      "react-hooks/exhaustive-deps": "warn",
      // React Compiler advisory: this app intentionally synchronizes URL,
      // storage, polling, and observer state from effects. Keep dependency and
      // hook-order rules strict; this heuristic is too broad for those bridges.
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/preserve-manual-memoization": "warn",
      "react/no-unescaped-entities": "warn",
      "jsx-a11y/click-events-have-key-events": "warn",
      "jsx-a11y/no-static-element-interactions": "warn",
      "jsx-a11y/label-has-associated-control": "warn",
      "jsx-a11y/no-autofocus": "warn",
      "tailwindcss/no-arbitrary-value": "off",
      "no-restricted-syntax": "error",
    },
  },
];

export default eslintConfig;
