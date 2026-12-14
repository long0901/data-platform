import { describe, expect, it } from "vitest";
import { ApiError } from "@/shared/api/errors";
import { createApiClient } from "@/shared/api/client";

describe("api client", () => {
  it("serializes JSON request bodies and returns typed JSON", async () => {
    const requests: Request[] = [];
    const client = createApiClient(async (input, init) => {
      requests.push(new Request(new URL(input.toString(), "http://test.local"), init));
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    await expect(client.post("/api/example", { value: 1 })).resolves.toEqual({ ok: true });
    expect(await requests[0].text()).toBe(JSON.stringify({ value: 1 }));
    expect(requests[0].headers.get("content-type")).toContain("application/json");
  });

  it("preserves abort signals and converts non-2xx responses to ApiError", async () => {
    const controller = new AbortController();
    const client = createApiClient(async (_input, init) => {
      expect(init?.signal).toBe(controller.signal);
      return new Response(JSON.stringify({ message: "Failed" }), { status: 500 });
    });

    await expect(
      client.get("/api/example", { signal: controller.signal }),
    ).rejects.toMatchObject({
      status: 500,
      message: "Failed",
    });
  });

  it("does not set a JSON content type for FormData uploads", async () => {
    const requests: Request[] = [];
    const client = createApiClient(async (input, init) => {
      requests.push(new Request(new URL(input.toString(), "http://test.local"), init));
      return new Response(JSON.stringify({ uploaded: true }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    });
    const formData = new FormData();
    formData.append("file", new Blob(["data"], { type: "text/plain" }), "file.txt");

    await expect(client.upload("/api/upload", formData)).resolves.toEqual({ uploaded: true });
    expect(requests[0].headers.get("content-type")).toMatch(/^multipart\/form-data; boundary=/);
  });

  it("returns undefined for a successful empty response", async () => {
    const client = createApiClient(async () => new Response(null, { status: 204 }));

    await expect(client.delete("/api/example")).resolves.toBeUndefined();
  });

  it("exposes the normalized error type to callers", async () => {
    const client = createApiClient(async () =>
      new Response(JSON.stringify({ detail: "Denied" }), { status: 403 }),
    );

    await expect(client.get("/api/example")).rejects.toBeInstanceOf(ApiError);
  });
});
