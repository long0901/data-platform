"""Idempotent first-run provisioner for the built-in Retail Analytics demo."""
from __future__ import annotations

import io
import json
import os
import pathlib
import time
import urllib.request
import zipfile

API = os.getenv("PLATFORM_API_URL", "http://platform-api:8000").rstrip("/")
TOKEN = os.getenv("PLATFORM_API_TOKEN", "")
MODE = os.getenv("DEMO_SEED_MODE", "if_empty")
ROOT = pathlib.Path("/opt/platform/workspace")
MARKER = ROOT / ".system" / "demo_seed_state.json"
BUNDLE = pathlib.Path("/opt/platform/examples/retail_analytics_bundle")
LANDING = pathlib.Path("/opt/landing")


def request(path: str, method: str = "GET", body: bytes | None = None, content_type: str | None = None):
    headers = {"X-API-Token": TOKEN}
    if content_type:
        headers["Content-Type"] = content_type
    req = urllib.request.Request(API + path, data=body, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=30) as response:
        return json.loads(response.read().decode())


def wait_api() -> dict:
    for attempt in range(30):
        try:
            return request("/api/health")
        except Exception:
            time.sleep(min(2 + attempt, 10))
    raise RuntimeError("platform-api did not become ready")


def make_zip() -> bytes:
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(BUNDLE.rglob("*.yaml")):
            archive.write(path, path.relative_to(BUNDLE).as_posix())
    return data.getvalue()


def plan_apply() -> dict:
    boundary = "----dp-demo-boundary"
    payload = make_zip()
    body = b"--" + boundary.encode() + b"\r\n"
    body += b'Content-Disposition: form-data; name="file"; filename="retail_analytics_bundle.zip"\r\n'
    body += b"Content-Type: application/zip\r\n\r\n" + payload
    body += b"\r\n--" + boundary.encode() + b"--\r\n"
    planned = request("/api/plan", "POST", body, f"multipart/form-data; boundary={boundary}")
    if planned.get("errors"):
        raise RuntimeError(f"demo plan failed: {planned['errors']}")
    applied = request("/api/apply", "POST", json.dumps({"plan_id": planned["plan_id"]}).encode(), "application/json")
    return applied


def write_marker(status: str, **extra):
    MARKER.parent.mkdir(parents=True, exist_ok=True)
    current = {"workspace_mode": "demo", "bundle_name": "retail_analytics_bundle", "status": status, **extra}
    MARKER.write_text(json.dumps(current, indent=2) + "\n", encoding="utf-8")


def wait_run(dag_id: str, run_id: str) -> dict:
    for _ in range(90):
        runs = request(f"/api/dags/{dag_id}/runs?limit=20").get("dag_runs", [])
        current = next((r for r in runs if r.get("dag_run_id") == run_id or r.get("run_id") == run_id), None)
        state = (current or {}).get("state", "queued")
        if state in {"success", "failed", "upstream_failed"}:
            if state != "success":
                raise RuntimeError(f"demo DAG {dag_id} failed: {current}")
            return current
        time.sleep(2)
    raise RuntimeError(f"demo DAG {dag_id} timed out: {run_id}")


def main() -> None:
    wait_api()
    if MODE == "disabled":
        print("[demo-seeder] disabled")
        return
    if MARKER.exists() or (wait_api().get("active_apply_id") and MODE == "if_empty"):
        print("[demo-seeder] existing workspace detected; nothing to do")
        return
    write_marker("applying")
    applied = plan_apply()
    write_marker("applied", apply_id=applied.get("apply_id"), bundle_version=applied.get("version_id"))
    LANDING.mkdir(parents=True, exist_ok=True)
    sample = BUNDLE / "data" / "sales_targets.csv"
    (LANDING / sample.name).write_bytes(sample.read_bytes())
    run = request("/api/sources/filesystem_sales_targets/run", "POST", json.dumps({"test": False, "with_dbt": False}).encode(), "application/json")
    write_marker("ingesting", apply_id=applied.get("apply_id"), seeded_file=sample.name, dag_run_id=run.get("dag_run_id"))
    wait_run("adhoc_ingest", run["dag_run_id"])
    build = request("/api/models/mart_sales_target_attainment/run", "POST", json.dumps({"action": "build", "mode": "all"}).encode(), "application/json")
    write_marker("transforming", apply_id=applied.get("apply_id"), seeded_file=sample.name, dag_run_id=run.get("dag_run_id"), dbt_run_id=build.get("dag_run_id"))
    wait_run("adhoc_dbt", build["dag_run_id"])
    write_marker("ready", apply_id=applied.get("apply_id"), seeded_file=sample.name, dag_run_id=run.get("dag_run_id"), dbt_run_id=build.get("dag_run_id"))
    print(f"[demo-seeder] ready: {applied.get('apply_id')}")


if __name__ == "__main__":
    main()
