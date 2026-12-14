import type { ButtonHTMLAttributes, ReactNode } from "react";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  // Biến thể layout cho button dạng "hàng danh sách" (full width, chữ canh trái, chiều
  // cao tự giãn) — VD: item chọn trong danh sách source ở trang /dlt. Tách riêng thay vì
  // cố override qua `className` vì các class căn lề/chiều cao trong `sizes` xung đột
  // cùng nhóm utility với override (justify-center vs justify-start, h-* vs h-auto) —
  // Tailwind xếp cả 2 class vào CSS cùng lúc, class nào đứng sau trong stylesheet biên
  // dịch (không phải trong chuỗi `className`) mới thắng, nên override qua className bên
  // ngoài không đáng tin cậy. Nhánh riêng ở đây tránh hẳn xung đột đó.
  fullWidth?: boolean;
  children: ReactNode;
}

export function Button({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
  children,
  ...props
}: ButtonProps) {
  const base =
    "inline-flex items-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none select-none";

  const variants = {
    primary: "bg-primary text-white enabled:hover:bg-primary-hover shadow-sm rounded-md",
    secondary: "bg-surface text-text-primary border border-border enabled:hover:bg-bg shadow-sm rounded-md",
    ghost: "text-text-primary enabled:hover:bg-bg rounded-md",
    danger: "bg-danger text-white enabled:hover:bg-danger-hover shadow-sm rounded-md",
  };

  // Target size WCAG 2.5.8 — token --size-target-sm/md/lg (24/40/44px), không dùng
  // arbitrary value (vd min-w-[24px]) — xem §4.4 frontend-design-system-rules.md.
  const sizes = {
    sm: "h-8 px-3 text-xs min-w-target-sm justify-center",
    md: "h-10 px-4 text-sm min-w-target-md justify-center",
    lg: "h-12 px-6 text-base min-w-target-lg justify-center",
  };

  const layout = fullWidth
    ? "w-full min-h-target-md h-auto px-4 py-3 text-left justify-start"
    : sizes[size];

  return (
    <button
      className={`${base} ${variants[variant]} ${layout} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
