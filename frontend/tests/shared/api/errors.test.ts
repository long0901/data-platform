import { describe, expect, it } from "vitest";
import { toApiError } from "@/shared/api/errors";

describe("toApiError", () => {
  it("uses JSON detail as the user-facing error message", async () => {
    const error = await toApiError(
      new Response(JSON.stringify({ detail: "Denied" }), { status: 403 }),
    );

    expect(error.status).toBe(403);
    expect(error.message).toBe("Denied");
  });

  it("uses a plain-text response when the body is not JSON", async () => {
    const error = await toApiError(
      new Response("upstream unreachable", { status: 502 }),
    );

    expect(error.status).toBe(502);
    expect(error.message).toBe("upstream unreachable");
  });

  it("preserves structured code and details from an API response", async () => {
    const error = await toApiError(
      new Response(
        JSON.stringify({
          code: "RESOURCE_LOCKED",
          message: "Resource is locked",
          errors: [{ field: "name", message: "Already exists" }],
        }),
        { status: 409 },
      ),
    );

    expect(error).toMatchObject({
      status: 409,
      code: "RESOURCE_LOCKED",
      message: "Resource is locked",
      details: [{ field: "name", message: "Already exists" }],
    });
  });

  it("falls back to the HTTP status for an empty body", async () => {
    const error = await toApiError(new Response(null, { status: 503 }));

    expect(error.message).toBe("Request failed with status 503");
  });
});
