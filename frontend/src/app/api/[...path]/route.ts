// Route Handler proxy — thay cho next.config.mjs -> rewrites() (đã kiểm chứng bị
// đóng băng destination lúc build, xem next.config.mjs). Handler này chạy trên Next
// server, đọc process.env.PLATFORM_API_URL MỖI REQUEST (không phải module scope —
// module scope chỉ chạy 1 lần khi server khởi động, vẫn còn rủi ro gần giống build-time)
// rồi forward request sang platform-api. Same-origin với browser -> hết CORS.
//
// dev: http://localhost:8000 · compose: http://platform-api:8000 (PLATFORM_API_URL)

export const dynamic = "force-dynamic"; // không prerender/cache route này
export const runtime = "nodejs"; // cần Node runtime để stream body upload (duplex)

async function proxy(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  // Đọc env NGAY TRONG handler (mỗi lần gọi) — đây là điểm khác biệt duy nhất so
  // với rewrites() giúp giá trị runtime thật sự có tác dụng.
  const base = process.env.PLATFORM_API_URL ?? "http://localhost:8000";
  const { path } = await ctx.params; // Next 16: params là Promise, phải await
  const url = new URL(req.url);
  const target = `${base}/api/${path.join("/")}${url.search}`;

  // CSRF Guard: Chặn request thay đổi trạng thái (non-GET/HEAD) gửi từ domain lạ qua trình duyệt.
  if (!["GET", "HEAD"].includes(req.method)) {
    const secFetchSite = req.headers.get("sec-fetch-site");
    if (secFetchSite && !["same-origin", "none"].includes(secFetchSite)) {
      return new Response("CSRF check failed: cross-site request forbidden", {
        status: 403,
        headers: { "content-type": "text/plain" },
      });
    }
    if (!secFetchSite) {
      const origin = req.headers.get("origin");
      const host = req.headers.get("host");
      if (origin && host) {
        try {
          const originHost = new URL(origin).host;
          if (originHost !== host) {
            return new Response("CSRF check failed: origin mismatch", {
              status: 403,
              headers: { "content-type": "text/plain" },
            });
          }
        } catch {
          return new Response("CSRF check failed: invalid origin header", {
            status: 403,
            headers: { "content-type": "text/plain" },
          });
        }
      }
    }
  }

  // Forward nguyên method/header/body; loại "host" để không lệch Host header khi
  // sang platform-api; loại "content-length" vì fetch tự tính lại khi body là stream.
  const headers = new Headers(req.headers);
  headers.delete("host");
  headers.delete("content-length");
  const serverToken = process.env.PLATFORM_API_TOKEN;
  if (serverToken && !headers.has("x-api-token")) {
    headers.set("X-API-Token", serverToken);
  }

  const hasBody = !["GET", "HEAD"].includes(req.method);
  let res: Response;
  try {
    res = await fetch(target, {
      method: req.method,
      headers,
      body: hasBody ? req.body : undefined,
      // duplex bắt buộc khi body là stream (upload multipart /api/plan) — Node fetch
      // (undici) yêu cầu option này, TypeScript's lib.dom chưa khai báo trên RequestInit.
      // @ts-expect-error duplex chưa có trong type RequestInit của TS/lib.dom
      duplex: hasBody ? "half" : undefined,
      redirect: "manual",
    });
  } catch (err) {
    // platform-api không tới được (down, DNS fail, connection refused, ...) — trả
    // 502 rõ ràng thay vì để fetch throw rồi Next tự biến thành 500 chung chung
    // (không phân biệt được với bug ở chính proxy này). Đồng nhất với Task 7 phía
    // Python: lỗi transport Airflow cũng map sang 502, không để lộ ra 500.
    //
    // Body trả về client CỐ Ý generic (Task 14 addendum §A): `target` là
    // PLATFORM_API_URL đã resolve (vd "http://platform-api:8000/api/health"), lộ
    // topology mạng nội bộ cho bất kỳ ai reach được proxy này một khi UI public.
    // Chi tiết đầy đủ vẫn log server-side (console.error, vào log của platform-web,
    // không lộ ra response) để debug.
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[api proxy] upstream unreachable: ${target} (${message})`);
    return new Response("upstream unreachable", {
      status: 502,
      headers: { "content-type": "text/plain" },
    });
  }

  // Trả nguyên body (kể cả nhị phân: /api/export trả zip) + giữ content-type/
  // content-disposition nguyên vẹn; bỏ các header hop-by-hop có thể sai lệch vì
  // Next/undici đã tự giải nén/định dạng lại khi nhận response từ platform-api:
  // content-encoding/transfer-encoding (đã giải nén), và content-length — undici tự
  // giải nén body nén (Content-Encoding) trước khi expose qua res.body nhưng KHÔNG
  // sửa lại Content-Length, nên header cũ vẫn phản ánh kích thước nén trên wire; nếu
  // giữ lại, client sẽ đọc thiếu/treo khi backend (hoặc thứ gì đó đứng trước nó sau
  // này, CDN chẳng hạn) bật nén. Bỏ để runtime tự tính lại framing.
  const outHeaders = new Headers(res.headers);
  outHeaders.delete("content-encoding");
  outHeaders.delete("transfer-encoding");
  outHeaders.delete("content-length");

  const acceptEncoding = req.headers.get("accept-encoding") || "";
  const contentType = res.headers.get("content-type") || "";
  const shouldGzip =
    acceptEncoding.includes("gzip") &&
    res.body !== null &&
    (contentType.includes("application/json") || contentType.includes("text/"));

  if (shouldGzip && typeof CompressionStream !== "undefined") {
    outHeaders.set("Content-Encoding", "gzip");
    // @ts-expect-error CompressionStream on ReadableStream
    const compressedBody = res.body.pipeThrough(new CompressionStream("gzip"));
    return new Response(compressedBody, { status: res.status, headers: outHeaders });
  }

  return new Response(res.body, { status: res.status, headers: outHeaders });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
