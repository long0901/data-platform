#!/usr/bin/env python3
"""
IDEMPOTENCY & PIPELINE RE-RUN SAFETY QUALITY GATE
-------------------------------------------------
Kiểm chuẩn bảo đảm 100% data pipelines, dlt sources và dbt models có thể
chạy lại (re-run / retry) bất kỳ lúc nào mà không sinh duplicate rows,
không làm mất dữ liệu của nguồn khác và không gây lỗi cú pháp upsert.

Các quy tắc (Guardrails):
  - [IDEM-01][ERROR]: dlt_source có write_disposition='merge' bắt buộc phải khai báo primary_key.
  - [IDEM-02][ERROR]: dbt_model có materialized='incremental' bắt buộc phải khai báo unique_key.
  - [IDEM-03][ERROR]: Xung đột dest_table: Nếu 2+ sources cùng trỏ vào 1 dest_table,
                      không được có source nào dùng write_disposition='replace' (gây mất dữ liệu khi re-run lẻ).
  - [IDEM-04][ERROR]: File SQL dbt có config(materialized='incremental'...) bắt buộc phải có unique_key=...
  - [IDEM-05][WARN]:  dlt_source có write_disposition='append' nhưng thiếu incremental_key (nguy cơ nhân bản khi re-run).
  - [IDEM-06][WARN]:  dbt_model layer dwh/mart thiếu test 'unique' trên grain dữ liệu.
"""

from __future__ import annotations

import argparse
from collections import defaultdict
from dataclasses import dataclass
import os
from pathlib import Path
import re
import sys
from typing import Any

try:
    import yaml
except ImportError:
    yaml = None  # type: ignore


@dataclass
class IdempotencyViolation:
    file_path: str
    line_number: int | None
    severity: str  # "ERROR" | "WARN"
    rule_id: str
    message: str


def _find_bundle_dirs(base_dir: Path) -> list[Path]:
    """Tìm tất cả thư mục bundle hợp lệ trong workspace/ hoặc repo."""
    found: list[Path] = []
    
    # 1. Thử workspace/current/bundle nếu là symlink/folder hợp lệ
    current_bundle = base_dir / "workspace" / "current" / "bundle"
    if current_bundle.is_dir():
        found.append(current_bundle)

    # 2. Thử bundle trong versions mới nhất
    versions_dir = base_dir / "workspace" / "versions"
    if versions_dir.is_dir():
        for v in sorted(versions_dir.iterdir(), reverse=True):
            b = v / "bundle"
            if b.is_dir() and b not in found:
                found.append(b)
                break  # Lấy bundle version mới nhất

    # 3. Thử trực tiếp thư mục workspace nếu có cấu trúc ingestion / transformation
    ws_ingest = base_dir / "workspace" / "ingestion"
    if ws_ingest.is_dir() and (base_dir / "workspace") not in found:
        found.append(base_dir / "workspace")

    return found


def inspect_yaml_bundle(bundle_dir: Path) -> tuple[list[IdempotencyViolation], list[IdempotencyViolation]]:
    """Kiểm tra các file YAML trong ingestion/ và transformation/ của bundle."""
    errors: list[IdempotencyViolation] = []
    warnings: list[IdempotencyViolation] = []

    if not yaml:
        errors.append(IdempotencyViolation(
            file_path=str(bundle_dir),
            line_number=None,
            severity="ERROR",
            rule_id="IDEM-CONFIG",
            message="PyYAML chưa được cài đặt trong môi trường Python.",
        ))
        return errors, warnings

    dest_table_usage: dict[str, list[dict[str, Any]]] = defaultdict(list)

    yaml_files = list(bundle_dir.rglob("*.yaml")) + list(bundle_dir.rglob("*.yml"))
    for ypath in yaml_files:
        try:
            content = ypath.read_text(encoding="utf-8")
            data = yaml.safe_load(content)
            if not isinstance(data, dict):
                continue
        except Exception as e:
            warnings.append(IdempotencyViolation(
                file_path=str(ypath),
                line_number=None,
                severity="WARN",
                rule_id="IDEM-PARSE",
                message=f"Không thể đọc file YAML: {e}",
            ))
            continue

        kind = data.get("kind")
        spec = data.get("spec", {})
        metadata = data.get("metadata", {})
        name = metadata.get("name", ypath.stem)

        if kind == "dlt_source":
            wd = spec.get("write_disposition", "merge")
            pk = spec.get("primary_key")
            inc = spec.get("incremental_key")
            dest = spec.get("dest_table") or spec.get("table") or name

            # Ghi nhận dest_table để kiểm tra xung đột replace
            dest_table_usage[dest].append({
                "source_name": name,
                "file_path": str(ypath),
                "write_disposition": wd,
            })

            # IDEM-01: write_disposition=merge yêu cầu primary_key
            if wd == "merge" and not pk:
                errors.append(IdempotencyViolation(
                    file_path=str(ypath),
                    line_number=None,
                    severity="ERROR",
                    rule_id="IDEM-01",
                    message=f"Source '{name}' dùng write_disposition='merge' nhưng thiếu 'primary_key'. Khi pipeline re-run, dlt/Postgres sẽ không thể upsert an toàn.",
                ))

            # IDEM-05: write_disposition=append thiếu incremental_key
            if wd == "append" and not inc:
                warnings.append(IdempotencyViolation(
                    file_path=str(ypath),
                    line_number=None,
                    severity="WARN",
                    rule_id="IDEM-05",
                    message=f"Source '{name}' dùng write_disposition='append' nhưng không có 'incremental_key'. Khi pipeline re-run, có thể nạp lặp lại toàn bộ dữ liệu lịch sử.",
                ))

        elif kind == "dbt_model":
            mat = spec.get("materialized", "view")
            uk = spec.get("unique_key")
            layer = spec.get("layer", "dwh")
            tests = spec.get("tests", {})

            # IDEM-02: materialized=incremental bắt buộc phải có unique_key
            if mat == "incremental" and not uk:
                errors.append(IdempotencyViolation(
                    file_path=str(ypath),
                    line_number=None,
                    severity="ERROR",
                    rule_id="IDEM-02",
                    message=f"Model '{name}' ({layer}) cấu hình materialized='incremental' nhưng thiếu 'unique_key'. Khi dbt run lại, dữ liệu sẽ bị duplicate (append mù).",
                ))

            # IDEM-06: dwh layer model kiểm tra unique test
            if layer in ("dwh", "mart"):
                has_unique = False
                if isinstance(tests, dict):
                    for col_tests in tests.values():
                        if isinstance(col_tests, list):
                            for t in col_tests:
                                if t == "unique" or (isinstance(t, dict) and "unique" in t):
                                    has_unique = True
                                    break
                if not has_unique and mat in ("table", "incremental"):
                    warnings.append(IdempotencyViolation(
                        file_path=str(ypath),
                        line_number=None,
                        severity="WARN",
                        rule_id="IDEM-06",
                        message=f"Model '{name}' ({layer}/{mat}) chưa khai báo test 'unique' trên bất kỳ cột nào. Khuyến nghị thêm test unique hoặc composite key assertion để đảm bảo downstream grain.",
                    ))

    # IDEM-03: Kiểm tra xung đột dest_table
    for dest, sources in dest_table_usage.items():
        if len(sources) > 1:
            has_replace = any(s["write_disposition"] == "replace" for s in sources)
            if has_replace:
                names = [s["source_name"] for s in sources]
                for s in sources:
                    if s["write_disposition"] == "replace":
                        errors.append(IdempotencyViolation(
                            file_path=s["file_path"],
                            line_number=None,
                            severity="ERROR",
                            rule_id="IDEM-03",
                            message=f"Bảng raw '{dest}' được nạp bởi nhiều sources ({', '.join(names)}), nhưng source '{s['source_name']}' dùng write_disposition='replace'. Khi chạy lại độc lập sẽ xoá sạch dữ liệu của các source khác.",
                        ))

    return errors, warnings


# Regex tìm cấu hình incremental trong file .sql của dbt
RE_DBT_CONFIG = re.compile(r"""{{\s*config\s*\((.*?)\)\s*}}""", re.DOTALL)
RE_MATERIALIZED_INCREMENTAL = re.compile(r"""materialized\s*=\s*['"]incremental['"]""")
RE_UNIQUE_KEY = re.compile(r"""unique_key\s*=""")


def inspect_raw_sql_models(root_dir: Path) -> tuple[list[IdempotencyViolation], list[IdempotencyViolation]]:
    """Quét các file .sql dbt thuần để kiểm tra config(materialized='incremental') có unique_key không."""
    errors: list[IdempotencyViolation] = []
    warnings: list[IdempotencyViolation] = []

    sql_files: list[Path] = []
    # Quét trong workspace và backend
    for p in root_dir.glob("workspace/**/*.sql"):
        # Bỏ qua runs compiled / run artifact
        if "/runs/" in str(p) or "/compiled/" in str(p) or "/run/" in str(p):
            continue
        sql_files.append(p)

    for sf in sql_files:
        try:
            content = sf.read_text(encoding="utf-8")
        except Exception:
            continue

        for m in RE_DBT_CONFIG.finditer(content):
            config_body = m.group(1)
            if RE_MATERIALIZED_INCREMENTAL.search(config_body):
                if not RE_UNIQUE_KEY.search(config_body):
                    line_no = content[: m.start()].count("\n") + 1
                    errors.append(IdempotencyViolation(
                        file_path=str(sf),
                        line_number=line_no,
                        severity="ERROR",
                        rule_id="IDEM-04",
                        message="File dbt SQL khai báo config(materialized='incremental') nhưng thiếu 'unique_key'. Khi re-run sẽ gây nhân bản dữ liệu.",
                    ))

    return errors, warnings


def inspect_idempotency_quality(base_dir: Path | None = None) -> tuple[list[IdempotencyViolation], list[IdempotencyViolation]]:
    """Entrypoint chính quét kiểm chuẩn Idempotency & Pipeline Re-run Safety."""
    if base_dir is None:
        base_dir = Path.cwd()

    all_errors: list[IdempotencyViolation] = []
    all_warnings: list[IdempotencyViolation] = []

    bundle_dirs = _find_bundle_dirs(base_dir)
    for b in bundle_dirs:
        errs, warns = inspect_yaml_bundle(b)
        all_errors.extend(errs)
        all_warnings.extend(warns)

    sql_errs, sql_warns = inspect_raw_sql_models(base_dir)
    all_errors.extend(sql_errs)
    all_warnings.extend(sql_warns)

    return all_errors, all_warnings


def main() -> int:
    parser = argparse.ArgumentParser(description="Idempotency & Pipeline Re-run Safety Inspector")
    parser.add_argument("--dir", default=".", help="Root directory để kiểm tra (mặc định .)")
    parser.add_argument("--fail-on-warn", action="store_true", help="Fail cả khi chỉ có warning")
    args = parser.parse_args()

    root = Path(args.dir).resolve()
    print("========================================================================")
    print("🔍 KIỂM TRA CHẤT LƯỢNG TÍNH BẤT BIẾN & CHẠY LẠI AN TOÀN (IDEMPOTENCY QUALITY)")
    print(f"📁 Thư mục gốc: {root}")
    print("========================================================================")

    errors, warnings = inspect_idempotency_quality(root)

    if warnings:
        print(f"\n⚠️  PHÁT HIỆN {len(warnings)} CẢNH BÁO TIỀM ẨN:")
        for w in warnings:
            loc = f"{w.file_path}:{w.line_number}" if w.line_number else w.file_path
            print(f"  [{w.rule_id}][WARN] {loc}: {w.message}")

    if errors:
        print(f"\n❌ PHÁT HIỆN {len(errors)} LỖI VI PHẠM TÍNH BẤT BIẾN (IDEMPOTENCY):")
        for e in errors:
            loc = f"{e.file_path}:{e.line_number}" if e.line_number else e.file_path
            print(f"  [{e.rule_id}][ERROR] {loc}: {e.message}")
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI! Vui lòng khắc phục các lỗi Idempotency ở trên.")
        print("========================================================================")
        return 1

    if args.fail_on_warn and warnings:
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI DO BẬT CỜ --fail-on-warn!")
        print("========================================================================")
        return 1

    print("\n------------------------------------------------------------------------")
    print("✅ TOÀN BỘ PIPELINES & MODELS ĐẠT CHUẨN IDEMPOTENCY & RE-RUN SAFETY!")
    print("========================================================================")
    return 0


if __name__ == "__main__":
    sys.exit(main())
