"use client";

// Viewer spec dlt_source / SQL model dbt dạng Monaco (highlight theo `language`). Task 10
// KHÔNG bao gồm sửa/lưu từ web (chưa có API ghi lại workspace source/model) -> mặc định
// readOnly để tránh người dùng tưởng gõ vào là lưu được. onChange vẫn để tuỳ chọn (không
// bắt buộc) cho các trang khác tái dùng component này về sau nếu cần editor thật sự ghi
// được. `language` mặc định "yaml" (giữ nguyên hành vi cũ cho /dlt) — Task 11 truyền "sql"
// cho viewer SQL model ở /dbt thay vì tự tạo 1 component Monaco riêng (§1 addendum: reuse).
import Editor, { loader } from "@monaco-editor/react";
import { RefreshCw } from "lucide-react";
import { useTheme } from "@/lib/context/ThemeContext";

// Task 18: trỏ loader của @monaco-editor/react vào asset Monaco tự host tại origin của
// app (public/monaco/vs, xem scripts/copy-monaco-assets.mjs) thay vì mặc định tải qua
// CDN công cộng (jsdelivr) lúc runtime. Bắt buộc vì môi trường triển khai đích cách ly
// mạng (dw-architecture-phase1.md §11) và vì đây là control plane biên dịch
// DAG chạy trên warehouse — không tải mã JS thực thi bên thứ ba mỗi lần mở trang.
// Gọi ở top-level module (không phải trong component) để chỉ chạy đúng 1 lần, chắc
// chắn trước khi <Editor> đầu tiên mount.
loader.config({ paths: { vs: "/monaco/vs" } });

export default function MonacoYaml({
  value,
  onChange,
  language = "yaml",
  height = 400,
}: {
  value: string;
  onChange?: (v: string) => void;
  language?: string;
  height?: number | string;
}) {
  const { theme } = useTheme();
  return (
    <Editor
      height={height}
      width="100%"
      defaultLanguage={language}
      theme={theme === "dark" ? "vs-dark" : "vs"}
      value={value}
      onChange={(v) => onChange?.(v ?? "")}
      loading={
        <div className="flex h-full w-full items-center justify-center gap-2 bg-bg text-xs text-text-secondary">
          <RefreshCw size={15} className="animate-spin text-primary" />
          <span>Loading editor...</span>
        </div>
      }
      options={{
        readOnly: !onChange,
        minimap: { enabled: false },
        fontSize: 13,
        wordWrap: "on",
        tabSize: 2,
        scrollBeyondLastLine: false,
        folding: true,
        renderLineHighlight: "all",
        automaticLayout: true,
        overviewRulerBorder: false,
        scrollbar: {
          verticalScrollbarSize: 8,
          horizontalScrollbarSize: 8,
        },
      }}
    />
  );
}
