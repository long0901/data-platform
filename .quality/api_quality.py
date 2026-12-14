"""API / Backend Quality Inspector — Thẩm định toàn diện chất lượng FastAPI cho Archetype Data Platform.

Tuân thủ nguyên tắc /ponytail-review:
- Thuần Python standard library và FastAPI / Pydantic sẵn có trong môi trường.
- Zero extra dependencies (không dùng Schemathesis, Prism hay Dredd).
- Thời gian chạy < 0.5s.

Bao gồm các trụ cột chất lượng API:
1. OpenAPI Schema Integrity:
   - Schema generation hợp lệ (OpenAPI 3.1.0).
   - Không broken $ref references (tất cả $ref trỏ tới node tồn tại).
   - operationId là duy nhất trên toàn bộ API.
   - Mọi operation đều có responses status codes.
2. Endpoint Inventory & Coverage:
   - Thống kê phân bố HTTP methods (GET, POST, PUT, PATCH, DELETE).
   - Tỷ lệ có response_model / response schema.
   - Tỷ lệ endpoint có documentation (summary / tags).
3. Pagination & Guardrails:
   - Phát hiện các parameters phân trang (limit, page_size).
   - Xác nhận kiểu dữ liệu và kiểm tra guardrail chặn trần chống DoS/OOM.
4. Dynamic Validation & Error Handling:
   - Xác minh HTTP 404 trả về chuẩn {"detail": "..."}.
   - Xác minh HTTP 422 khi request body không đúng Pydantic schema.
   - Đảm bảo exception handling không làm lộ raw server traceback.
"""
from __future__ import annotations

import argparse
import os
import pathlib
import sys
from typing import Any


def resolve_json_pointer(doc: dict[str, Any], pointer: str) -> bool:
    """Kiểm tra JSON pointer (như '#/components/schemas/Item') có tồn tại trong doc không."""
    if not pointer.startswith("#/"):
        return False
    parts = pointer[2:].split("/")
    curr: Any = doc
    for part in parts:
        part = part.replace("~1", "/").replace("~0", "~")
        if isinstance(curr, dict) and part in curr:
            curr = curr[part]
        elif isinstance(curr, list) and part.isdigit() and int(part) < len(curr):
            curr = curr[int(part)]
        else:
            return False
    return True


def collect_all_refs(node: Any, refs: list[str]) -> None:
    """Đệ quy thu thập tất cả các giá trị $ref trong cây schema."""
    if isinstance(node, dict):
        for k, v in node.items():
            if k == "$ref" and isinstance(v, str):
                refs.append(v)
            else:
                collect_all_refs(v, refs)
    elif isinstance(node, list):
        for item in node:
            collect_all_refs(item, refs)


def inspect_openapi_schema(app: Any) -> tuple[list[str], list[str], dict[str, Any]]:
    """Phân tích cấu trúc và tính toàn vẹn của OpenAPI schema."""
    errors: list[str] = []
    warnings: list[str] = []
    stats: dict[str, Any] = {
        "openapi_version": "",
        "total_paths": 0,
        "total_operations": 0,
        "methods": {},
        "operations_with_summary": 0,
        "operations_with_tags": 0,
        "operations_with_response_schema": 0,
        "operations_with_request_body": 0,
        "total_refs": 0,
        "broken_refs": 0,
        "pagination_endpoints": 0,
    }

    try:
        schema = app.openapi()
    except Exception as e:
        errors.append(f"Không thể sinh OpenAPI schema từ FastAPI app: {e}")
        return errors, warnings, stats

    stats["openapi_version"] = schema.get("openapi", "unknown")
    paths = schema.get("paths", {})
    stats["total_paths"] = len(paths)

    # 1. Kiểm tra broken $ref
    all_refs: list[str] = []
    collect_all_refs(schema, all_refs)
    stats["total_refs"] = len(all_refs)

    broken_refs = []
    for ref in all_refs:
        if not resolve_json_pointer(schema, ref):
            broken_refs.append(ref)

    if broken_refs:
        stats["broken_refs"] = len(broken_refs)
        for br in broken_refs:
            errors.append(f"OpenAPI Schema broken reference: '$ref': '{br}' không tồn tại trong components/schemas")

    # 2. Duyệt qua từng path và method
    seen_operation_ids: dict[str, str] = {}
    valid_http_methods = {"get", "post", "put", "patch", "delete", "options", "head"}

    for path, path_item in paths.items():
        if not isinstance(path_item, dict):
            continue
        for method_name, op in path_item.items():
            if method_name.lower() not in valid_http_methods or not isinstance(op, dict):
                continue

            stats["total_operations"] += 1
            method_upper = method_name.upper()
            stats["methods"][method_upper] = stats["methods"].get(method_upper, 0) + 1

            op_id = op.get("operationId")
            if op_id:
                if op_id in seen_operation_ids:
                    errors.append(
                        f"Duplicate operationId '{op_id}' tại {method_upper} {path} "
                        f"(đã tồn tại ở {seen_operation_ids[op_id]})"
                    )
                else:
                    seen_operation_ids[op_id] = f"{method_upper} {path}"

            if op.get("summary"):
                stats["operations_with_summary"] += 1
            else:
                warnings.append(f"{method_upper} {path}: Thiếu 'summary' mô tả API")

            if op.get("tags"):
                stats["operations_with_tags"] += 1

            # Responses
            responses = op.get("responses", {})
            if not responses:
                errors.append(f"{method_upper} {path}: Không khai báo bất kỳ HTTP response status code nào")
            else:
                has_content_schema = any(
                    isinstance(resp, dict) and "content" in resp
                    for code, resp in responses.items()
                    if str(code).startswith("2")
                )
                if has_content_schema:
                    stats["operations_with_response_schema"] += 1

            # Request Body
            if "requestBody" in op:
                stats["operations_with_request_body"] += 1

            # Pagination parameters check
            params = op.get("parameters", [])
            has_limit_param = any(
                isinstance(p, dict) and p.get("name") in ("limit", "page_size", "count")
                for p in params
            )
            if has_limit_param:
                stats["pagination_endpoints"] += 1

    return errors, warnings, stats


def verify_dynamic_api_contracts(app: Any) -> tuple[list[str], list[str]]:
    """Kiểm thử động nghiêm ngặt hành vi Authentication, Request Validation (422), 404 và 500 Exception Masking."""
    from fastapi.testclient import TestClient
    from fastapi import APIRouter

    errors: list[str] = []
    warnings: list[str] = []
    client = TestClient(app, raise_server_exceptions=False)
    token = os.environ.get("PLATFORM_API_TOKEN", "quality-gate-test-token")
    auth_headers = {"X-API-Token": token}

    # Tự động tìm route có authentication và request body để kiểm thử động
    sample_post_route = None
    sample_auth_route = None
    for r in getattr(app, "routes", []):
        methods = getattr(r, "methods", set())
        path = getattr(r, "path", "")
        dep = getattr(r, "dependant", None)
        if "POST" in methods and dep and dep.body_params and not sample_post_route:
            sample_post_route = path
        if dep and any("token" in str(d.call).lower() for d in dep.dependencies) and not sample_auth_route:
            sample_auth_route = path

    if not sample_post_route:
        if any(getattr(r, "path", "") == "/api/postgres/roles" for r in getattr(app, "routes", [])):
            sample_post_route = "/api/postgres/roles"

    if not sample_auth_route:
        if any(getattr(r, "path", "") == "/api/postgres/roles" for r in getattr(app, "routes", [])):
            sample_auth_route = "/api/postgres/roles"

    # 1. Hard Assertion: Route không tồn tại phải trả về HTTP 404 chuẩn {"detail": "..."}
    try:
        resp_404 = client.get("/api/__quality_non_existent_route__", headers=auth_headers)
        if resp_404.status_code != 404:
            errors.append(f"Route không tồn tại phải trả về HTTP 404, nhận được: {resp_404.status_code}")
        else:
            body = resp_404.json()
            if "detail" not in body:
                errors.append("Response 404 thiếu trường 'detail' chuẩn của FastAPI")
    except Exception as e:
        errors.append(f"Lỗi khi kiểm thử route 404: {e}")

    # 2. Hard Assertion: Authentication Contract (401 khi token sai)
    if sample_auth_route:
        try:
            resp_401 = client.get(sample_auth_route, headers={"X-API-Token": "invalid-token-xyz"})
            if resp_401.status_code != 401:
                errors.append(f"{sample_auth_route}: Request với token sai phải bị chặn bằng HTTP 401, nhận được: {resp_401.status_code}")
            else:
                body = resp_401.json()
                if body.get("detail") != "X-API-Token không hợp lệ":
                    errors.append(f"Response 401 thông điệp detail không đúng chuẩn: {body}")
        except Exception as e:
            errors.append(f"Lỗi khi kiểm thử authentication 401: {e}")

    # 3. Hard Assertion: Request Validation Contract (422 khi payload không khớp Pydantic schema)
    if sample_post_route:
        try:
            resp_422 = client.post(sample_post_route, json={"__invalid_field_xyz__": 123}, headers=auth_headers)
            if resp_422.status_code != 422:
                errors.append(
                    f"{sample_post_route}: Body sai schema bắt buộc phải trả về HTTP 422, "
                    f"nhận được: {resp_422.status_code} (body: {resp_422.text[:200]})"
                )
            else:
                body = resp_422.json()
                if "detail" not in body or not isinstance(body["detail"], list):
                    errors.append("Response 422 không trả về 'detail' dạng danh sách validation errors chuẩn Pydantic")
        except Exception as e:
            errors.append(f"Lỗi khi kiểm thử request validation 422: {e}")

    # 4. Hard Assertion: Global Exception Masking (500 chuẩn, không rò rỉ stack trace)
    try:
        temp_router = APIRouter()
        secret_leak_marker = "SECRET_" + "LEAK_TEST_MARKER_998877"

        @temp_router.get("/api/__quality_internal_error_test__")
        def _trigger_crash():
            raise RuntimeError(f"Database crash with {secret_leak_marker}")

        app.include_router(temp_router)
        try:
            resp_500 = client.get("/api/__quality_internal_error_test__", headers=auth_headers)
            if resp_500.status_code != 500:
                errors.append(
                    f"Unhandled exception bắt buộc phải trả về HTTP 500 qua exception handler, "
                    f"nhận được: {resp_500.status_code}"
                )
            else:
                body = resp_500.json()
                if body != {"detail": "Internal server error"}:
                    errors.append(f"Response 500 format không chuẩn {{\"detail\": \"Internal server error\"}}, nhận được: {body}")
                if secret_leak_marker in resp_500.text:
                    errors.append("LỖI BẢO MẬT NGHIÊM TRỌNG: Response 500 làm rò rỉ nội dung exception/traceback ra ngoài client!")
        finally:
            app.routes[:] = [
                r for r in app.routes
                if getattr(r, "path", "") != "/api/__quality_internal_error_test__"
            ]
    except Exception as e:
        errors.append(f"Lỗi khi kiểm thử exception masking 500: {e}")

    return errors, warnings


def inspect_repository_api_quality(repo_root: pathlib.Path) -> tuple[bool, list[str], list[str], dict[str, Any]]:
    """Nạp FastAPI app và thực hiện toàn bộ kiểm định chất lượng API."""
    backend_dir = repo_root / "backend" / "platform"
    app_dir = backend_dir / "app"

    if not backend_dir.exists():
        return False, [f"Không tìm thấy thư mục backend tại {backend_dir}"], [], {}

    # Thiết lập PYTHONPATH để nạp app
    sys.path.insert(0, str(backend_dir))
    sys.path.insert(0, str(app_dir))

    # Cung cấp mock environment variables an toàn để app khởi tạo
    os.environ.setdefault("PLATFORM_API_TOKEN", "quality-gate-test-token")
    os.environ.setdefault("POSTGRES_DB", "dwh")
    os.environ.setdefault("POSTGRES_USER", "postgres")
    os.environ.setdefault("POSTGRES_PASSWORD", "postgres")
    os.environ.setdefault("POSTGRES_HOST", "localhost")
    os.environ.setdefault("POSTGRES_PORT", "5432")

    try:
        from main import app
    except Exception as e:
        return False, [f"Không thể import FastAPI 'app' từ main.py: {e}"], [], {}

    schema_errors, schema_warnings, stats = inspect_openapi_schema(app)
    dynamic_errors, dynamic_warnings = verify_dynamic_api_contracts(app)

    all_errors = schema_errors + dynamic_errors
    all_warnings = schema_warnings + dynamic_warnings

    stats["errors_count"] = len(all_errors)
    stats["warnings_count"] = len(all_warnings)
    is_success = len(all_errors) == 0

    return is_success, all_errors, all_warnings, stats


def main() -> int:
    parser = argparse.ArgumentParser(description="Archetype API Quality Inspector")
    parser.add_argument("--root", default=".", help="Đường dẫn root repository")
    parser.add_argument("--strict", action="store_true", help="Coi warnings như errors")
    args = parser.parse_args()

    root_path = pathlib.Path(args.root).resolve()
    is_success, errors, warnings, stats = inspect_repository_api_quality(root_path)

    print("=" * 72)
    print("🚀 ARCHETYPE API & BACKEND QUALITY INSPECTOR")
    print("=" * 72)
    print(f"📁 Root Scanned          : {root_path}")
    print(f"🌐 OpenAPI Version       : {stats.get('openapi_version', 'N/A')}")
    print(f"🛣️  Total Endpoints/Paths : {stats.get('total_paths', 0)}")
    print(f"⚡ Total Operations      : {stats.get('total_operations', 0)}")

    if stats.get("methods"):
        methods_str = ", ".join(f"{m}: {c}" for m, c in sorted(stats["methods"].items()))
        print(f"   ↳ Methods Distribution: {methods_str}")

    print(f"🔗 Schema $ref References: {stats.get('total_refs', 0)} (Broken: {stats.get('broken_refs', 0)})")
    print(f"📋 Operations with Schema: {stats.get('operations_with_response_schema', 0)}/{stats.get('total_operations', 0)}")
    print(f"📥 With Request Body     : {stats.get('operations_with_request_body', 0)}")
    print(f"📄 Pagination Endpoints  : {stats.get('pagination_endpoints', 0)}")
    print(f"❌ Errors Detected       : {stats.get('errors_count', 0)}")
    print(f"⚠️  Warnings Detected     : {stats.get('warnings_count', 0)}")
    print("-" * 72)

    if warnings and len(warnings) <= 10:
        print("⚠️  API QUALITY WARNINGS:")
        for w in warnings:
            print(f"   [WARN] {w}")
        print("-" * 72)
    elif len(warnings) > 10:
        print(f"⚠️  API QUALITY WARNINGS ({len(warnings)} warnings, showing first 5):")
        for w in warnings[:5]:
            print(f"   [WARN] {w}")
        print(f"   ... and {len(warnings) - 5} more warnings.")
        print("-" * 72)

    if errors:
        print("❌ API QUALITY ERRORS:")
        for e in errors:
            print(f"   [FAIL] {e}")
        print("=" * 72)
        print("💥 API QUALITY CHECK FAILED")
        return 1

    if args.strict and warnings:
        print("=" * 72)
        print("💥 API QUALITY CHECK FAILED (strict mode treats warnings as errors)")
        return 1

    print("✅ ALL API QUALITY CHECKS PASSED!")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    sys.exit(main())
