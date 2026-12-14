// Sao chép asset core của Monaco Editor (thư mục "vs") từ node_modules/monaco-editor
// vào frontend/public/monaco/vs, để Next.js serve trực tiếp từ origin của app thay vì
// @monaco-editor/react tải qua CDN công cộng (jsdelivr) lúc runtime — xem Task 18.
// Lý do: (1) môi trường triển khai đích cách ly mạng, editor không được phép gọi ra
// Internet; (2) đây là control plane biên dịch/ghi DAG chạy trên warehouse, không nên
// tải mã JS thực thi của bên thứ ba mỗi lần mở trang.
//
// Output (public/monaco/) KHÔNG commit vào git — được coi là build artifact sinh ra
// từ node_modules/monaco-editor (đã pin version), giống cách .next/ không commit.
// Script này chạy ở "postinstall" (đảm bảo có asset ngay sau npm install/npm ci) và
// lặp lại ở "predev"/"prebuild" để phòng trường hợp node_modules được cache sẵn mà
// asset public/ bị xoá (vd. sau khi dọn dẹp thư mục build). Idempotent: xoá đích cũ
// rồi copy lại toàn bộ.
import { existsSync, rmSync, cpSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(scriptDir, "..");
const src = path.join(projectRoot, "node_modules", "monaco-editor", "min", "vs");
const monacoPublicDir = path.join(projectRoot, "public", "monaco");
const dest = path.join(monacoPublicDir, "vs");

if (!existsSync(src)) {
  console.error(
    "[copy-monaco-assets] Không tìm thấy node_modules/monaco-editor/min/vs — " +
      "kiểm tra dependency monaco-editor đã được cài đặt (npm install) chưa."
  );
  process.exit(1);
}

rmSync(monacoPublicDir, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, {
  recursive: true,
  filter: (source) => {
    const filename = path.basename(source);
    // Bỏ qua các file ngôn ngữ thừa nls.messages.<lang>.js, chỉ giữ tiếng Anh mặc định
    if (filename.startsWith("nls.messages.") && filename.endsWith(".js") && filename !== "nls.messages.js") {
      return false;
    }
    return true;
  },
});

console.log(
  `[copy-monaco-assets] Đã sao chép Monaco core vào ${path.relative(process.cwd(), dest)}`
);
