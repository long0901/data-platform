export interface ApiErrorData {
  code?: string;
  message?: string;
  detail?: string;
  details?: unknown;
  errors?: unknown;
  [key: string]: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;
  readonly data?: unknown;

  constructor(
    message: string,
    status: number,
    options: { code?: string; details?: unknown; data?: unknown } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = options.code;
    this.details = options.details;
    this.data = options.data;
  }
}

function isRecord(value: unknown): value is ApiErrorData {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseBody(text: string, contentType: string): unknown {
  if (!text) return undefined;
  if (contentType.includes("application/json") || text.trimStart().startsWith("{")) {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      // Fall through to the original text so the transport error is not hidden.
    }
  }
  return text;
}

export async function toApiError(response: Response): Promise<ApiError> {
  const text = await response.text().catch(() => "");
  const data = parseBody(text, response.headers.get("content-type") || "");

  if (isRecord(data)) {
    const message =
      (typeof data.detail === "string" && data.detail) ||
      (typeof data.message === "string" && data.message) ||
      `Request failed with status ${response.status}`;

    return new ApiError(message, response.status, {
      code: typeof data.code === "string" ? data.code : undefined,
      details: data.errors ?? data.details,
      data,
    });
  }

  const message =
    typeof data === "string" && data.trim()
      ? data
      : `Request failed with status ${response.status}`;

  return new ApiError(message, response.status, { data });
}
