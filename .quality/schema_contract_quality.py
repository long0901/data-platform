#!/usr/bin/env python3
"""
DATA CONTRACT & SCHEMA DRIFT QUALITY GATE
-----------------------------------------
Kiểm chuẩn Hợp đồng Dữ liệu (Data Contracts), tính toàn vẹn Schema
và độ an toàn khi chuyển đổi kiểu dữ liệu (Type Safety) giữa các layer
từ raw -> staging -> dwh -> mart.

Các quy tắc (Guardrails):
  - [SCHEMA-01][ERROR]: Bắt buộc khai báo đầy đủ data_type cho 100% cột khi bật
                        Data Contract (contract.enforced = true).
  - [SCHEMA-02][ERROR]: Bắt buộc Watermark Timestamp (ingested_at / created_at / _ingested_at)
                        ở 100% model staging để đảm bảo audit lineage.
  - [SCHEMA-03][WARN]:  Nhắc nhở Safe Casting: Kiểm tra các phép cast số thô (::numeric, ::integer)
                        thiếu coalesce() phòng thủ dữ liệu rác/null.
  - [SCHEMA-04][WARN]:  Kiểm tra quan hệ khóa ngoại (Foreign Keys): Khuyến nghị model fact (fct_*)
                        khai báo tests 'relationships' nối về bảng dimension (dim_*) tương ứng.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path
import re
import sys
from typing import Any

try:
    import yaml
except ImportError:
    yaml = None  # type: ignore


@dataclass
class SchemaContractViolation:
    file_path: str
    line_number: int | None
    severity: str  # "ERROR" | "WARN"
    rule_id: str
    message: str


# Các tên cột audit watermark được chấp nhận ở layer staging
ACCEPTED_WATERMARK_COLUMNS = {
    "ingested_at", "created_at", "updated_at", "_ingested_at",
    "record_loaded_at", "loaded_at", "extracted_at"
}

# Regex tìm kiểu cast số thô trực tiếp mà không có coalesce: vd `order_amount::numeric` thay vì `coalesce(order_amount, 0)::numeric`
RE_UNSAFE_NUMERIC_CAST = re.compile(
    r"""(?i)(?<!coalesce\()\s*([a-zA-Z0-9_\.]+)\s*::\s*(numeric|decimal|integer|int|bigint|smallint)\b"""
)


def _find_bundle_dirs(base_dir: Path) -> list[Path]:
    """Tìm tất cả thư mục bundle hợp lệ."""
    found: list[Path] = []
    current_bundle = base_dir / "workspace" / "current" / "bundle"
    if current_bundle.is_dir():
        found.append(current_bundle)

    versions_dir = base_dir / "workspace" / "versions"
    if versions_dir.is_dir():
        for v in sorted(versions_dir.iterdir(), reverse=True):
            b = v / "bundle"
            if b.is_dir() and b not in found:
                found.append(b)
                break

    ws_trans = base_dir / "workspace" / "transformation"
    if ws_trans.is_dir() and (base_dir / "workspace") not in found:
        found.append(base_dir / "workspace")

    return found


def inspect_model_contracts(bundle_dir: Path) -> tuple[list[SchemaContractViolation], list[SchemaContractViolation]]:
    """SCHEMA-01: Kiểm tra tính hợp lệ của Data Contract enforcement."""
    errors: list[SchemaContractViolation] = []
    warnings: list[SchemaContractViolation] = []

    if not yaml:
        return errors, warnings

    yaml_files = list(bundle_dir.rglob("*.yaml")) + list(bundle_dir.rglob("*.yml"))
    for yf in yaml_files:
        try:
            content = yf.read_text(encoding="utf-8")
            data = yaml.safe_load(content)
            if not isinstance(data, dict) or data.get("kind") != "dbt_model":
                continue
            spec = data.get("spec", {})
            name = data.get("metadata", {}).get("name", yf.stem)

            contract_cfg = spec.get("contract") or {}
            is_enforced = False
            if isinstance(contract_cfg, dict):
                is_enforced = bool(contract_cfg.get("enforced"))

            if is_enforced:
                columns = spec.get("columns")
                if not columns or not isinstance(columns, dict):
                    errors.append(SchemaContractViolation(
                        file_path=str(yf),
                        line_number=None,
                        severity="ERROR",
                        rule_id="SCHEMA-01",
                        message=f"Model '{name}' bật contract.enforced=true nhưng thiếu cấu hình 'columns'. Bắt buộc phải liệt kê các cột và kiểu dữ liệu data_type.",
                    ))
                else:
                    for col_name, col_meta in columns.items():
                        if isinstance(col_meta, dict):
                            if not col_meta.get("data_type"):
                                errors.append(SchemaContractViolation(
                                    file_path=str(yf),
                                    line_number=None,
                                    severity="ERROR",
                                    rule_id="SCHEMA-01",
                                    message=f"Model '{name}' bật contract.enforced=true nhưng cột '{col_name}' thiếu khai báo 'data_type'.",
                                ))
                        else:
                            errors.append(SchemaContractViolation(
                                file_path=str(yf),
                                line_number=None,
                                severity="ERROR",
                                rule_id="SCHEMA-01",
                                message=f"Model '{name}' có cấu hình cột '{col_name}' không hợp lệ (phải là dict chứa data_type).",
                            ))
        except Exception:
            continue

    return errors, warnings


def inspect_staging_watermarks(bundle_dir: Path) -> tuple[list[SchemaContractViolation], list[SchemaContractViolation]]:
    """SCHEMA-02: Bắt buộc model staging có cột watermark timestamp."""
    errors: list[SchemaContractViolation] = []
    warnings: list[SchemaContractViolation] = []

    if not yaml:
        return errors, warnings

    yaml_files = list(bundle_dir.rglob("*.yaml")) + list(bundle_dir.rglob("*.yml"))
    for yf in yaml_files:
        try:
            content = yf.read_text(encoding="utf-8")
            data = yaml.safe_load(content)
            if not isinstance(data, dict) or data.get("kind") != "dbt_model":
                continue
            spec = data.get("spec", {})
            layer = spec.get("layer")
            if layer != "staging":
                continue

            sql_content = spec.get("sql", "").lower()
            name = data.get("metadata", {}).get("name", yf.stem)

            # Kiểm tra xem có cột timestamp watermark nào được select không
            has_watermark = any(re.search(rf"\b{col}\b", sql_content) for col in ACCEPTED_WATERMARK_COLUMNS)
            if not has_watermark:
                errors.append(SchemaContractViolation(
                    file_path=str(yf),
                    line_number=None,
                    severity="ERROR",
                    rule_id="SCHEMA-02",
                    message=f"Model staging '{name}' thiếu cột watermark timestamp (như ingested_at, created_at, _ingested_at). Mọi bảng staging bắt buộc phải có thời điểm nạp để bảo đảm audit lineage.",
                ))
        except Exception:
            continue

    return errors, warnings


def inspect_safe_type_casting(bundle_dir: Path) -> tuple[list[SchemaContractViolation], list[SchemaContractViolation]]:
    """SCHEMA-03: Kiểm tra các phép cast số trực tiếp trong staging SQL."""
    errors: list[SchemaContractViolation] = []
    warnings: list[SchemaContractViolation] = []

    if not yaml:
        return errors, warnings

    yaml_files = list(bundle_dir.rglob("*.yaml")) + list(bundle_dir.rglob("*.yml"))
    for yf in yaml_files:
        try:
            content = yf.read_text(encoding="utf-8")
            data = yaml.safe_load(content)
            if not isinstance(data, dict) or data.get("kind") != "dbt_model":
                continue
            spec = data.get("spec", {})
            if spec.get("layer") != "staging":
                continue

            sql_content = spec.get("sql", "")
            name = data.get("metadata", {}).get("name", yf.stem)

            for line_idx, line in enumerate(sql_content.splitlines(), 1):
                # Kiểm tra unsafe cast không qua coalesce
                for m in RE_UNSAFE_NUMERIC_CAST.finditer(line):
                    col = m.group(1)
                    target_type = m.group(2)
                    if "coalesce" not in line.lower() and "case" not in line.lower():
                        warnings.append(SchemaContractViolation(
                            file_path=str(yf),
                            line_number=line_idx,
                            severity="WARN",
                            rule_id="SCHEMA-03",
                            message=f"Model '{name}' cast trực tiếp '{col}::{target_type}' mà không bọc coalesce(..., 0). Khuyến nghị dùng coalesce để tránh crash pipeline khi gặp giá trị null hoặc rỗng.",
                        ))
        except Exception:
            continue

    return errors, warnings


def inspect_foreign_key_contracts(bundle_dir: Path) -> tuple[list[SchemaContractViolation], list[SchemaContractViolation]]:
    """SCHEMA-04: Kiểm tra relationships test trên các cột foreign keys của fact models."""
    errors: list[SchemaContractViolation] = []
    warnings: list[SchemaContractViolation] = []

    if not yaml:
        return errors, warnings

    yaml_files = list(bundle_dir.rglob("*.yaml")) + list(bundle_dir.rglob("*.yml"))
    for yf in yaml_files:
        try:
            content = yf.read_text(encoding="utf-8")
            data = yaml.safe_load(content)
            if not isinstance(data, dict) or data.get("kind") != "dbt_model":
                continue
            spec = data.get("spec", {})
            name = data.get("metadata", {}).get("name", yf.stem)

            # Chỉ áp dụng cho các bảng fact (bắt đầu bằng fct_)
            if not name.startswith("fct_"):
                continue

            tests = spec.get("tests", {})
            has_relationship = False
            if isinstance(tests, dict):
                for col_tests in tests.values():
                    if isinstance(col_tests, list):
                        for t in col_tests:
                            if t == "relationships" or (isinstance(t, dict) and "relationships" in t):
                                has_relationship = True
                                break

            # Nếu là bảng fact lớn mà chưa có bất kỳ relationship test nào
            if not has_relationship:
                warnings.append(SchemaContractViolation(
                    file_path=str(yf),
                    line_number=None,
                    severity="WARN",
                    rule_id="SCHEMA-04",
                    message=f"Model fact '{name}' chưa có test 'relationships' nối về dimension. Khuyến nghị thêm relationship test để ngăn ngừa bản ghi mồ côi (orphan records).",
                ))
        except Exception:
            continue

    return errors, warnings


def inspect_schema_contract_quality(base_dir: Path | None = None) -> tuple[list[SchemaContractViolation], list[SchemaContractViolation]]:
    """Entrypoint chính quét kiểm chuẩn Data Contract & Schema Drift."""
    if base_dir is None:
        base_dir = Path.cwd()

    all_errors: list[SchemaContractViolation] = []
    all_warnings: list[SchemaContractViolation] = []

    bundle_dirs = _find_bundle_dirs(base_dir)
    for b in bundle_dirs:
        err1, warn1 = inspect_model_contracts(b)
        all_errors.extend(err1)
        all_warnings.extend(warn1)

        err2, warn2 = inspect_staging_watermarks(b)
        all_errors.extend(err2)
        all_warnings.extend(warn2)

        err3, warn3 = inspect_safe_type_casting(b)
        all_errors.extend(err3)
        all_warnings.extend(warn3)

        err4, warn4 = inspect_foreign_key_contracts(b)
        all_errors.extend(err4)
        all_warnings.extend(warn4)

    return all_errors, all_warnings


def main() -> int:
    parser = argparse.ArgumentParser(description="Data Contract & Schema Drift Quality Inspector")
    parser.add_argument("--dir", default=".", help="Thư mục gốc repo kiểm tra (mặc định .)")
    parser.add_argument("--fail-on-warn", action="store_true", help="Fail cả khi có warning")
    args = parser.parse_args()

    root = Path(args.dir).resolve()
    print("========================================================================")
    print("📑 KIỂM TRA CHẤT LƯỢNG DATA CONTRACT & SCHEMA DRIFT (SCHEMA CONTRACT QUALITY)")
    print(f"📁 Thư mục gốc: {root}")
    print("========================================================================")

    errors, warnings = inspect_schema_contract_quality(root)

    if warnings:
        print(f"\n⚠️  PHÁT HIỆN {len(warnings)} CẢNH BÁO DATA CONTRACT / TYPE SAFETY:")
        for w in warnings:
            loc = f"{w.file_path}:{w.line_number}" if w.line_number else w.file_path
            print(f"  [{w.rule_id}][WARN] {loc}: {w.message}")

    if errors:
        print(f"\n❌ PHÁT HIỆN {len(errors)} LỖI VI PHẠM HỢP ĐỒNG DỮ LIỆU (SCHEMA ERRORS):")
        for e in errors:
            loc = f"{e.file_path}:{e.line_number}" if e.line_number else e.file_path
            print(f"  [{e.rule_id}][ERROR] {loc}: {e.message}")
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI! Vui lòng khắc phục các lỗi Data Contract ở trên.")
        print("========================================================================")
        return 1

    if args.fail_on_warn and warnings:
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI DO BẬT CỜ --fail-on-warn!")
        print("========================================================================")
        return 1

    print("\n------------------------------------------------------------------------")
    print("✅ TOÀN BỘ DATA CONTRACTS & STAGING WATERMARKS ĐẠT TIÊU CHUẨN!")
    print("========================================================================")
    return 0


if __name__ == "__main__":
    sys.exit(main())
