export interface RuntimeConfig {
  airflowUrl: string;
  grafanaUrl: string;
  metabaseUrl: string;
}

type RuntimeEnvironment = Partial<{
  NODE_ENV: string;
  NEXT_PUBLIC_AIRFLOW_UI_URL: string;
  NEXT_PUBLIC_GRAFANA_URL: string;
  NEXT_PUBLIC_METABASE_URL: string;
}>;

export function normalizeUrl(value: string | undefined): string {
  return value?.trim().replace(/\/+$/, "") ?? "";
}

export function getRuntimeConfig(environment: RuntimeEnvironment = process.env): RuntimeConfig {
  const isProd = environment.NODE_ENV === "production";
  return {
    airflowUrl: normalizeUrl(environment.NEXT_PUBLIC_AIRFLOW_UI_URL) || (isProd ? "" : "http://localhost:8080"),
    grafanaUrl: normalizeUrl(environment.NEXT_PUBLIC_GRAFANA_URL) || (isProd ? "" : "http://localhost:3030"),
    metabaseUrl: normalizeUrl(environment.NEXT_PUBLIC_METABASE_URL) || (isProd ? "" : "http://localhost:3020"),
  };
}

export const runtimeConfig = getRuntimeConfig();
