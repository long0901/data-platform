import { ApiError, toApiError } from "./errors";

export type RequestOptions = Omit<RequestInit, "body" | "method">;
export type FetchImplementation = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface ApiClient {
  get<T>(path: string, options?: RequestOptions): Promise<T>;
  post<TBody, TResponse>(path: string, body: TBody, options?: RequestOptions): Promise<TResponse>;
  put<TBody, TResponse>(path: string, body: TBody, options?: RequestOptions): Promise<TResponse>;
  patch<TBody, TResponse>(path: string, body: TBody, options?: RequestOptions): Promise<TResponse>;
  delete<T>(path: string, options?: RequestOptions): Promise<T>;
  upload<T>(path: string, formData: FormData, options?: RequestOptions): Promise<T>;
}

function isFormData(value: unknown): value is FormData {
  return typeof FormData !== "undefined" && value instanceof FormData;
}

export async function parseApiResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw await toApiError(response);
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  if (!text) return undefined as T;

  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return JSON.parse(text) as T;
  }

  return text as T;
}

export function createApiClient(fetchImplementation: FetchImplementation = fetch): ApiClient {
  const request = async <T>(
    method: string,
    path: string,
    body: unknown,
    options: RequestOptions = {},
  ): Promise<T> => {
    const headers = new Headers(options.headers);
    let requestBody: BodyInit | undefined;

    if (body !== undefined) {
      if (isFormData(body)) {
        requestBody = body;
      } else {
        headers.set("Content-Type", "application/json");
        requestBody = JSON.stringify(body);
      }
    }

    try {
      const response = await fetchImplementation(path, {
        ...options,
        method,
        headers,
        body: requestBody,
      });
      return parseApiResponse<T>(response);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw error;
    }
  };

  return {
    get: <T>(path: string, options?: RequestOptions) => request<T>("GET", path, undefined, options),
    post: <TBody, TResponse>(path: string, body: TBody, options?: RequestOptions) =>
      request<TResponse>("POST", path, body, options),
    put: <TBody, TResponse>(path: string, body: TBody, options?: RequestOptions) =>
      request<TResponse>("PUT", path, body, options),
    patch: <TBody, TResponse>(path: string, body: TBody, options?: RequestOptions) =>
      request<TResponse>("PATCH", path, body, options),
    delete: <T>(path: string, options?: RequestOptions) => request<T>("DELETE", path, undefined, options),
    upload: <T>(path: string, formData: FormData, options?: RequestOptions) =>
      request<T>("POST", path, formData, options),
  };
}

export const apiClient = createApiClient();
