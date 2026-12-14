import { describe, expect, it } from "vitest";
import { getRuntimeConfig } from "@/shared/config/runtime";

describe("runtime configuration", () => {
  it("normalizes configured external service URLs", () => {
    expect(
      getRuntimeConfig({ NEXT_PUBLIC_AIRFLOW_UI_URL: "https://airflow.example/" }).airflowUrl,
    ).toBe("https://airflow.example");
  });

  it("leaves optional links empty when production has no configuration", () => {
    expect(getRuntimeConfig({ NODE_ENV: "production" })).toEqual({
      airflowUrl: "",
      grafanaUrl: "",
      metabaseUrl: "",
    });
  });

  it("provides local defaults explicitly in development", () => {
    expect(getRuntimeConfig({ NODE_ENV: "development" }).airflowUrl).toBe("http://localhost:8080");
  });
});
