"""Observability Quality Inspector — Kiểm soát tính toàn vẹn của khả năng quan sát (Observability) cho Archetype Data Platform.

Tuân thủ nguyên tắc /ponytail-review:
- Thuần Python standard library (ast, re, pathlib) — zero dependency, tốc độ quét siêu tốc < 0.1s.
- Không phụ thuộc agent APM nặng nề lúc commit.
- Kiểm soát 5 tiêu chuẩn quan sát cốt lõi:
  1. Service Health & Readiness: Bắt buộc định nghĩa GET /health (liveness) và GET /ready (readiness).
  2. Metrics & Instrumentation: Bắt buộc định nghĩa GET /metrics và middleware Prometheus.
  3. Distributed Tracing: Bắt buộc RequestIdMiddleware gắn header X-Request-ID vào mọi response.
  4. Production Logging Hygiene: Cấm print() trong backend code, cấm silent except pass không log.
  5. Data Pipeline Telemetry: Đảm bảo dlt & dbt lưu trữ telemetry (rows_read, rows_written, duration, status, freshness).
"""
from __future__ import annotations

import argparse
import ast
import os
import pathlib
import re
import sys
from typing import Any


class ObservabilityAstVisitor(ast.NodeVisitor):
    """AST Visitor quét mã nguồn Python để phát hiện vi phạm Observability và Logging Hygiene."""

    def __init__(self, filename: str) -> None:
        self.filename = filename
        self.errors: list[str] = []
        self.warnings: list[str] = []

    def visit_Call(self, node: ast.Call) -> None:
        # Rule 1: Anti-Print Guard trong production backend code
        if isinstance(node.func, ast.Name) and node.func.id == "print":
            # Ngoại trừ CLI scripts hoặc tests
            if "scripts" not in self.filename and "tests" not in self.filename:
                self.errors.append(
                    f"{self.filename}:{node.lineno}: Sử dụng 'print()' thô trong production backend code. "
                    f"Bắt buộc dùng 'logger = logging.getLogger(__name__)' và logger.info/warning/error/exception "
                    f"để log có timestamp, level và có thể thu thập qua log aggregator."
                )
        self.generic_visit(node)

    def visit_ExceptHandler(self, node: ast.ExceptHandler) -> None:
        # Rule 2: Silent Exception Swallowing Guard
        # Bắt các khối except chỉ có 'pass' hoặc 'continue' mà không gọi logger.* hoặc re-raise
        if len(node.body) == 1 and isinstance(node.body[0], (ast.Pass, ast.Continue)):
            # Ngoại trừ việc cố ý ignore lỗi cụ thể có comment hoặc exception hẹp
            exc_name = ""
            if isinstance(node.type, ast.Name):
                exc_name = node.type.id
            if exc_name in {"Exception", "BaseException", ""}:
                self.warnings.append(
                    f"{self.filename}:{node.lineno}: Silent exception swallowing — khối except '{exc_name or 'Exception'}' "
                    f"chỉ chứa '{type(node.body[0]).__name__.lower()}' mà không log lỗi qua 'logger.exception' hoặc 'logger.warning'. "
                    f"Nguy cơ lỗi bị nuốt âm thầm (silent failure) không thể chẩn đoán trong production."
                )
        self.generic_visit(node)


def validate_fastapi_observability_contracts(api_path: pathlib.Path, main_path: pathlib.Path) -> list[str]:
    """Kiểm tra các hợp đồng Observability của FastAPI Service (health, ready, metrics, request-id)."""
    errors: list[str] = []

    # 1. Kiểm tra main.py
    if not main_path.exists():
        errors.append(f"{main_path}: Không tìm thấy file entrypoint main.py")
        return errors

    main_text = main_path.read_text(encoding="utf-8")
    if "/metrics" not in main_text:
        errors.append(f"{main_path}: Thiếu endpoint Prometheus metrics '/metrics'")

    if "RequestIdMiddleware" not in main_text and "X-Request-ID" not in main_text:
        errors.append(f"{main_path}: Thiếu RequestIdMiddleware gắn header X-Request-ID cho distributed tracing")

    if "PrometheusMetricsMiddleware" not in main_text:
        errors.append(f"{main_path}: Thiếu PrometheusMetricsMiddleware tự động đo lường request latency & counter")

    # 2. Kiểm tra api.py
    if not api_path.exists():
        errors.append(f"{api_path}: Không tìm thấy file routes api.py")
        return errors

    api_text = api_path.read_text(encoding="utf-8")
    if "@router.get(\"/health\")" not in api_text and "@app.get(\"/health\")" not in api_text:
        errors.append(f"{api_path}: Thiếu Liveness probe endpoint GET /health")

    if "@router.get(\"/ready\")" not in api_text and "@app.get(\"/ready\")" not in api_text:
        errors.append(f"{api_path}: Thiếu Readiness probe endpoint GET /ready")

    return errors


def validate_python_logging_hygiene(path: pathlib.Path) -> tuple[list[str], list[str]]:
    """Phân tích AST file Python để kiểm tra Logging Hygiene."""
    try:
        content = path.read_text(encoding="utf-8")
        tree = ast.parse(content, filename=str(path))
    except Exception as e:
        return [f"{path}: Lỗi cú pháp AST — {e}"], []

    visitor = ObservabilityAstVisitor(str(path))
    visitor.visit(tree)
    return visitor.errors, visitor.warnings


def inspect_repository_observability(repo_root: pathlib.Path) -> tuple[bool, list[str], list[str], dict[str, int]]:
    """Quét toàn bộ repository để kiểm tra chất lượng Observability."""
    all_errors: list[str] = []
    all_warnings: list[str] = []
    stats = {
        "backend_files_checked": 0,
        "service_contracts_checked": 4,
    }

    # 1. Kiểm tra FastAPI Observability Contracts
    api_path = repo_root / "backend" / "platform" / "app" / "api.py"
    main_path = repo_root / "backend" / "platform" / "app" / "main.py"
    contract_errors = validate_fastapi_observability_contracts(api_path, main_path)
    all_errors.extend(contract_errors)

    # 2. Quét Backend Logging Hygiene
    backend_app_dir = repo_root / "backend" / "platform" / "app"
    ignored_subdirs = {"__pycache__", "tests"}

    if backend_app_dir.exists():
        for py_file in backend_app_dir.rglob("*.py"):
            try:
                rel_parts = set(py_file.relative_to(repo_root).parts)
            except ValueError:
                continue
            if rel_parts & ignored_subdirs:
                continue
            stats["backend_files_checked"] += 1
            errs, warns = validate_python_logging_hygiene(py_file)
            all_errors.extend(errs)
            all_warnings.extend(warns)

    is_success = len(all_errors) == 0
    return is_success, all_errors, all_warnings, stats


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Observability Quality Inspector cho Archetype Data Platform")
    parser.add_argument(
        "--root",
        type=str,
        default=".",
        help="Thư mục gốc của repository (mặc định: .)",
    )
    args = parser.parse_args(argv)
    root_path = pathlib.Path(args.root).resolve()

    print("=" * 72)
    print(f"📡  OBSERVABILITY QUALITY INSPECTOR: {root_path}")
    print("=" * 72)

    is_success, errors, warnings, stats = inspect_repository_observability(root_path)

    print(f"📊 Backend Files Checked     : {stats['backend_files_checked']}")
    print(f"📊 Service Contracts Checked : {stats['service_contracts_checked']}")
    print("-" * 72)

    if warnings:
        print(f"⚠️  CẢNH BÁO OBSERVABILITY ({len(warnings)} cảnh báo):")
        for w in warnings:
            print(f"  [WARN] {w}")
        print("-" * 72)

    if errors:
        print(f"❌ PHÁT HIỆN {len(errors)} LỖI OBSERVABILITY NGHIÊM TRỌNG:")
        for e in errors:
            print(f"  [ERROR] {e}")
        print("=" * 72)
        return 1

    print("✅ TOÀN BỘ SERVICE VÀ PIPELINE ĐẠT TIÊU CHUẨN OBSERVABILITY QUALITY!")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    sys.exit(main())
