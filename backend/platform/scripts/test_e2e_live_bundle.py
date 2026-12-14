"""E2E Live Verification Script for Declarative Retail Analytics Bundle.

Thực thi kiểm thử End-to-End thực tế:
1. Nén bundle examples/retail_analytics_bundle
2. Gửi POST /api/plan tới container platform-api (127.0.0.1:8010)
3. Xác minh Zipper Diff & Semantic errors
4. Gửi POST /api/apply để áp dụng vào live workspace
5. Kiểm tra runtime build artifacts trên thư mục mount ./workspace/current/
"""
import json
import os
import pathlib
import sys
import urllib.error
import urllib.request
import zipfile

BASE_URL = os.getenv("PLATFORM_API_URL", "http://127.0.0.1:8010")
API_TOKEN = os.getenv("PLATFORM_API_TOKEN")
if not API_TOKEN:
    raise RuntimeError("PLATFORM_API_TOKEN is required in environment")
WORKSPACE_ROOT = pathlib.Path(__file__).resolve().parent.parent.parent.parent


def package_bundle() -> pathlib.Path:
    bundle_dir = WORKSPACE_ROOT / "examples" / "retail_analytics_bundle"
    assert bundle_dir.is_dir(), f"Bundle directory not found: {bundle_dir}"
    zip_path = pathlib.Path("/tmp/retail_analytics_bundle.zip")

    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for p in sorted(bundle_dir.rglob("*.yaml")):
            rel = str(p.relative_to(bundle_dir)).replace("\\", "/")
            zf.write(p, arcname=rel)

    print(f"[1/5] Đã đóng gói bundle ZIP tại {zip_path} ({zip_path.stat().st_size} bytes)")

    with zipfile.ZipFile(zip_path, "r") as zf:
        names = sorted(zf.namelist())
        print(f"      Tổng số file trong ZIP: {len(names)}")
        # 42 YAML files: system + 10 ingestion + 10 staging + 8 dwh + 5 mart + 7 pipelines + 1 dashboard.
        assert len(names) == 42, f"Kỳ vọng 42 file, thực tế: {len(names)}"
        assert any(n.startswith("ingestion/") for n in names), "Thiếu folder ingestion/"
        assert any(n.startswith("transformation/") for n in names), "Thiếu folder transformation/"
        assert any(n.startswith("pipelines/") for n in names), "Thiếu folder pipelines/"
        assert any(n.startswith("dashboards/") for n in names), "Thiếu folder dashboards/"
        assert not any(n.startswith("sources/") or n.startswith("models/") or n.startswith("dags/") for n in names), "Còn sót folder cũ!"

    print("      Kiểm tra danh mục cấu trúc ZIP hoàn tất: 100% hợp lệ.")
    return zip_path


def send_plan(zip_path: pathlib.Path) -> dict:
    url = f"{BASE_URL}/api/plan"
    boundary = "----WebKitFormBoundary7MA4YWxkTrZu0gW"
    headers = {
        "X-API-Token": API_TOKEN,
        "Content-Type": f"multipart/form-data; boundary={boundary}",
    }

    file_bytes = zip_path.read_bytes()
    body = bytearray()
    body.extend(f"--{boundary}\r\n".encode("utf-8"))
    body.extend(b'Content-Disposition: form-data; name="file"; filename="retail_analytics_bundle.zip"\r\n')
    body.extend(b"Content-Type: application/zip\r\n\r\n")
    body.extend(file_bytes)
    body.extend(b"\r\n")
    body.extend(f"--{boundary}--\r\n".encode("utf-8"))

    req = urllib.request.Request(url, data=bytes(body), headers=headers, method="POST")
    print(f"[2/5] Đang gửi POST /api/plan tới {url}...")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            print(f"      Plan ID: {data.get('plan_id')}")
            print(f"      Errors: {data.get('errors')}")
            print(f"      Summary: {data.get('summary')}")
            assert not data.get("errors"), f"Plan thất bại với lỗi: {data.get('errors')}"
            assert data.get("plan_id"), "Thiếu plan_id trong response!"
            return data
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8")
        print(f"HTTP {e.code} Error: {err_body}", file=sys.stderr)
        raise


def send_apply(plan_id: str) -> dict:
    url = f"{BASE_URL}/api/apply"
    headers = {
        "X-API-Token": API_TOKEN,
        "Content-Type": "application/json",
    }
    payload = json.dumps({"plan_id": plan_id}).encode("utf-8")
    req = urllib.request.Request(url, data=payload, headers=headers, method="POST")
    print(f"[3/5] Đang gửi POST /api/apply cho plan {plan_id}...")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            print(f"      Apply Status: {data.get('status')}")
            print(f"      Apply ID: {data.get('apply_id')}")
            print(f"      Compiled files count: {len(data.get('compiled_files', []))}")
            assert data.get("status") == "applied", f"Apply thất bại: {data}"
            return data
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8")
        print(f"HTTP {e.code} Error: {err_body}", file=sys.stderr)
        raise


def verify_runtime_disk_artifacts():
    workspace_dir = WORKSPACE_ROOT / "workspace"
    current_link = workspace_dir / "current"
    print(f"[4/5] Kiểm tra trực tiếp trên đĩa runtime: {current_link}...")

    # The API container writes a Linux-container symlink target (/opt/platform/...),
    # which is intentionally not dereferenceable from the host. Resolve the same
    # active version from the host-mounted versions directory instead.
    assert current_link.is_symlink(), f"Symlink {current_link} không tồn tại!"
    versions = sorted((workspace_dir / "versions").iterdir(), key=lambda p: p.stat().st_mtime)
    assert versions, "Không có version artifact nào trên host mount!"
    active_version = versions[-1]
    active_bundle_dir = active_version / "bundle"
    active_build_dir = active_version / "build"

    assert active_bundle_dir.is_dir(), f"Bundle dir không tồn tại: {active_bundle_dir}"
    assert active_build_dir.is_dir(), f"Build dir không tồn tại: {active_build_dir}"

    # 1. Check bundle yaml
    dash_yaml = active_bundle_dir / "dashboards" / "retail_executive_studio.yaml"
    assert dash_yaml.is_file(), f"File khai báo dashboard không tìm thấy trong bundle: {dash_yaml}"
    print(f"      [OK] Bundle Dashboard spec: {dash_yaml.name} ({dash_yaml.stat().st_size} bytes)")

    # 2. Check compiled BI JSON artifact
    bi_json = active_build_dir / "bi" / "dashboards" / "retail_executive_studio.json"
    assert bi_json.is_file(), f"File compiled BI artifact không tìm thấy: {bi_json}"
    dash_content = json.loads(bi_json.read_text(encoding="utf-8"))
    print(f"      [OK] Compiled BI JSON artifact: {bi_json.name} ({bi_json.stat().st_size} bytes)")
    print(f"           - Tiêu đề: {dash_content.get('title')}")
    print(f"           - Số lượng tabs: {len(dash_content.get('tabs', []))}")
    total_cards = sum(len(t.get("cards", [])) for t in dash_content.get("tabs", []))
    print(f"           - Tổng số cards: {total_cards}")
    print(f"           - Số curated models: {len(dash_content.get('curated_models', []))}")
    print(f"           - Số bộ lọc toàn cục: {len(dash_content.get('filters', []))}")
    assert len(dash_content.get("tabs", [])) == 3
    assert total_cards == 19
    assert len(dash_content.get("curated_models", [])) == 5
    assert len(dash_content.get("filters", [])) == 4

    # 10 dlt source modules plus package __init__.py.
    sources_dir = active_build_dir / "sources"
    source_files = [p for p in sources_dir.glob("*.py") if p.name != "__init__.py"]
    print(f"      [OK] Compiled dlt source modules ({len(source_files)} sources)")
    assert len(source_files) == 10, f"Kỳ vọng 10 dlt sources, thực tế: {len(source_files)}"

    # 3. Check compiled DAGs
    dags_dir = active_build_dir / "dags"
    assert dags_dir.is_dir(), f"DAGs dir không tìm thấy: {dags_dir}"
    dag_files = list(dags_dir.glob("*.py"))
    print(f"      [OK] Compiled DAG files ({len(dag_files)} DAGs): {[f.name for f in dag_files]}")
    assert len(dag_files) == 7, f"Kỳ vọng 7 DAGs, thực tế: {len(dag_files)}"

    # 4. Check compiled dbt models
    dbt_models_dir = active_build_dir / "dbt" / "models"
    assert dbt_models_dir.is_dir(), f"dbt models dir không tìm thấy: {dbt_models_dir}"
    sql_files = list(dbt_models_dir.rglob("*.sql"))
    print(f"      [OK] Compiled dbt models ({len(sql_files)} SQL files)")
    assert len(sql_files) == 23, f"Kỳ vọng 23 dbt models, thực tế: {len(sql_files)}"


def check_api_workspace_tree():
    url = f"{BASE_URL}/api/workspace/tree"
    headers = {"X-API-Token": API_TOKEN}
    req = urllib.request.Request(url, headers=headers)
    print(f"[5/5] Kiểm tra API GET /api/workspace/tree...")
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
        stats = data.get("stats", {})
        print(f"      Thống kê Workspace Tree:")
        print(f"      - Ingestion Sources: {stats.get('sources')}")
        print(f"      - dbt Models: {stats.get('models')}")
        print(f"      - Airflow DAGs: {stats.get('dags')}")
        print(f"      - BI Dashboards: {stats.get('dashboards')}")
        print(f"      - Tổng số files: {stats.get('total_files')}")
        assert stats.get("dashboards", 0) >= 1, "Stats dashboards phải >= 1!"
        print("      [OK] API Tree xác nhận Dashboard và các resource cấu trúc mới thành công!")


if __name__ == "__main__":
    print("=== BẮT ĐẦU KIỂM THỬ THỰC TẾ END-TO-END RETAIL BUNDLE ===")
    zip_path = package_bundle()
    plan_data = send_plan(zip_path)
    apply_data = send_apply(plan_data["plan_id"])
    verify_runtime_disk_artifacts()
    check_api_workspace_tree()
    print("=== TẤT CẢ CÁC BƯỚC KIỂM THỬ THỰC TẾ END-TO-END ĐỀU THÀNH CÔNG 100%! ===")
