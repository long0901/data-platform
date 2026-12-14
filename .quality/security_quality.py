#!/usr/bin/env python3
"""
SECURITY & SECRETS LEAKAGE QUALITY GATE
---------------------------------------
Kiểm chuẩn an toàn thông tin, bảo mật mã nguồn và ngăn chặn rò rỉ
thông tin nhạy cảm trong Data Platform & Control Plane.

Các quy tắc (Guardrails):
  - [SEC-01][ERROR]: Cấm tuyệt đối Hardcoded Secrets trong Declarative Bundle (workspace/):
                     Các trường password, secret, api_key, token không được chứa giá trị thật.
  - [SEC-02][ERROR]: Cấm Connection URI chứa Plaintext Password trong mã nguồn production.
                     Bắt buộc che giấu dạng :***@ hoặc đọc qua biến môi trường.
  - [SEC-03][ERROR]: Chống Dynamic SQL Injection: Cấm dùng raw f-string, toán tử % hoặc
                     str.format() trực tiếp trong các lệnh execute(). Bắt buộc dùng psycopg2.sql
                     hoặc parameterized query (%s).
  - [SEC-04][WARN]:  Audit PII Exposure: Cảnh báo nếu model phân tích (mart) chứa cột PII
                     (email, phone, national_id, credit_card) chưa qua macro masking (mask_*).
"""

from __future__ import annotations

import argparse
import ast
from dataclasses import dataclass
import os
from pathlib import Path
import re
import sys

try:
    import yaml
except ImportError:
    yaml = None  # type: ignore


@dataclass
class SecurityViolation:
    file_path: str
    line_number: int | None
    severity: str  # "ERROR" | "WARN"
    rule_id: str
    message: str


# Danh sách các key nhạy cảm bị cấm lưu giá trị trong declarative bundle
SENSITIVE_CONFIG_KEYS = {
    "password", "secret", "secret_key", "api_key", "private_key",
    "access_token", "auth_token", "jwt_secret", "encryption_key"
}

# Các giá trị placeholder vô hại được bỏ qua
SAFE_PLACEHOLDER_VALUES = {
    "", "null", "none", "secret", "dummy", "fake", "***",
    "changeme", "your_password", "placeholder", "pass", "password"
}

# Regex tìm connection string có password lộ liễu
RE_URI_PLAINTEXT_PASS = re.compile(
    r"""(?i)(?:postgres(?:ql)?|mysql|mssql|mongodb|redis|amqp)://(?![^:]+:\*{3}@)(?:[a-zA-Z0-9_\-\.%]+):([^@\s/'"<>]+)@"""
)

# Danh sách cột PII cần bảo vệ
PII_COLUMNS = {"email", "phone", "phone_number", "national_id", "credit_card", "cccd", "identity_card"}


def inspect_yaml_secrets(base_dir: Path) -> tuple[list[SecurityViolation], list[SecurityViolation]]:
    """SEC-01: Quét các file YAML cấu hình trong workspace/ để tìm hardcoded secrets."""
    errors: list[SecurityViolation] = []
    warnings: list[SecurityViolation] = []

    if not yaml:
        return errors, warnings

    ws_dir = base_dir / "workspace"
    if not ws_dir.is_dir():
        return errors, warnings

    yaml_files: list[Path] = []
    for p in ws_dir.rglob("*.yaml"):
        # Bỏ qua runs run artifacts
        if "/runs/" in str(p):
            continue
        yaml_files.append(p)
    for p in ws_dir.rglob("*.yml"):
        if "/runs/" in str(p):
            continue
        yaml_files.append(p)

    def _walk_dict(data: Any, path_prefix: str, file_path: Path):
        if isinstance(data, dict):
            for k, v in data.items():
                k_lower = str(k).lower()
                cur_path = f"{path_prefix}.{k}" if path_prefix else str(k)
                if any(sk in k_lower for sk in SENSITIVE_CONFIG_KEYS):
                    v_str = str(v).strip().lower() if v is not None else ""
                    # Nếu có giá trị thật (không phải placeholder và không phải biến môi trường ${...})
                    if v_str not in SAFE_PLACEHOLDER_VALUES and not v_str.startswith("${"):
                        errors.append(SecurityViolation(
                            file_path=str(file_path),
                            line_number=None,
                            severity="ERROR",
                            rule_id="SEC-01",
                            message=f"Phát hiện Hardcoded Secret tại '{cur_path}'. Cấm lưu trữ mật khẩu/token trong bundle YAML! Hãy dùng connection registry hoặc biến môi trường.",
                        ))
                _walk_dict(v, cur_path, file_path)
        elif isinstance(data, list):
            for idx, item in enumerate(data):
                _walk_dict(item, f"{path_prefix}[{idx}]", file_path)

    for yf in yaml_files:
        try:
            content = yf.read_text(encoding="utf-8")
            parsed = yaml.safe_load(content)
            _walk_dict(parsed, "", yf)
        except Exception:
            continue

    return errors, warnings


def inspect_plaintext_uri_credentials(base_dir: Path) -> tuple[list[SecurityViolation], list[SecurityViolation]]:
    """SEC-02: Quét mã nguồn production tìm các connection URI chứa mật khẩu chưa mask."""
    errors: list[SecurityViolation] = []
    warnings: list[SecurityViolation] = []

    target_dirs = [
        base_dir / "backend" / "platform" / "app",
        base_dir / "backend" / "airflow" / "dags",
    ]

    for d in target_dirs:
        if not d.is_dir():
            continue
        for pf in d.rglob("*.py"):
            if "/.venv/" in str(pf) or "/__pycache__/" in str(pf):
                continue
            try:
                content = pf.read_text(encoding="utf-8")
                for line_idx, line in enumerate(content.splitlines(), 1):
                    # Bỏ qua comment dòng
                    stripped = line.strip()
                    if stripped.startswith("#"):
                        continue
                    m = RE_URI_PLAINTEXT_PASS.search(line)
                    if m:
                        pass_val = m.group(1).lower()
                        if pass_val not in SAFE_PLACEHOLDER_VALUES and not pass_val.startswith("${"):
                            errors.append(SecurityViolation(
                                file_path=str(pf),
                                line_number=line_idx,
                                severity="ERROR",
                                rule_id="SEC-02",
                                message="Connection URI chứa mật khẩu plaintext chưa được mask! Cần dùng :***@ hoặc đọc mật khẩu từ biến môi trường.",
                            ))
            except Exception:
                continue

    return errors, warnings


def inspect_sql_injection(base_dir: Path) -> tuple[list[SecurityViolation], list[SecurityViolation]]:
    """SEC-03: Dùng ast.walk quét mã nguồn tìm các mẫu SQL Injection trong lệnh execute()."""
    errors: list[SecurityViolation] = []
    target_dirs = [base_dir / "backend" / "platform" / "app", base_dir / "backend" / "airflow" / "dags"]
    for d in target_dirs:
        if not d.is_dir():
            continue
        for pf in d.rglob("*.py"):
            if any(part in pf.parts for part in (".venv", "__pycache__")):
                continue
            try:
                tree = ast.parse(pf.read_text(encoding="utf-8"), filename=str(pf))
            except Exception:
                continue
            for node in ast.walk(tree):
                if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "execute" and node.args:
                    arg = node.args[0]
                    msg = None
                    if isinstance(arg, ast.JoinedStr):
                        msg = "Lệnh execute() dùng f-string nối chuỗi trực tiếp, nguy cơ SQL Injection cao! Bắt buộc dùng psycopg2.sql.SQL hoặc parameterized query (%s)."
                    elif isinstance(arg, ast.BinOp) and isinstance(arg.op, ast.Mod):
                        msg = "Lệnh execute() dùng toán tử '%' định dạng chuỗi, nguy cơ SQL Injection! Hãy truyền tuple tham số làm đối số thứ 2 của execute()."
                    elif isinstance(arg, ast.Call) and isinstance(arg.func, ast.Attribute) and arg.func.attr == "format" and isinstance(arg.func.value, ast.Constant) and isinstance(arg.func.value.value, str):
                        msg = "Lệnh execute() dùng str.format() trên string literal! Nếu cần dynamic identifier, hãy dùng psycopg2.sql.SQL(...).format()."
                    if msg:
                        errors.append(SecurityViolation(str(pf), node.lineno, "ERROR", "SEC-03", msg))

    return errors, []


def inspect_pii_exposure(base_dir: Path) -> tuple[list[SecurityViolation], list[SecurityViolation]]:
    """SEC-04: Quét các model ở layer mart để cảnh báo nếu select trực tiếp cột PII thô."""
    errors: list[SecurityViolation] = []
    warnings: list[SecurityViolation] = []

    if not yaml:
        return errors, warnings

    ws_dir = base_dir / "workspace"
    if not ws_dir.is_dir():
        return errors, warnings

    for yf in ws_dir.rglob("*.yaml"):
        if "/runs/" in str(yf) or "/mart/" not in str(yf):
            continue
        try:
            content = yf.read_text(encoding="utf-8")
            data = yaml.safe_load(content)
            if not isinstance(data, dict):
                continue
            if data.get("kind") != "dbt_model":
                continue
            spec = data.get("spec", {})
            if spec.get("layer") != "mart":
                continue

            sql_content = spec.get("sql", "").lower()
            name = data.get("metadata", {}).get("name", yf.stem)

            for pii in PII_COLUMNS:
                # Kiểm tra nếu có cột PII mà không dùng macro mask
                pattern = rf"\b{pii}\b"
                if re.search(pattern, sql_content):
                    if f"mask_{pii}" not in sql_content and "mask_hash" not in sql_content:
                        warnings.append(SecurityViolation(
                            file_path=str(yf),
                            line_number=None,
                            severity="WARN",
                            rule_id="SEC-04",
                            message=f"Model mart '{name}' chứa cột nhạy cảm '{pii}' nhưng chưa dùng dbt macro masking (vd: mask_{pii}() hoặc mask_hash()). Khuyến nghị che giấu dữ liệu trước khi cung cấp cho BI/Dashboard.",
                        ))
        except Exception:
            continue

    return errors, warnings


def inspect_security_quality(base_dir: Path | None = None) -> tuple[list[SecurityViolation], list[SecurityViolation]]:
    """Entrypoint chính quét kiểm chuẩn Security & Secrets Leakage."""
    if base_dir is None:
        base_dir = Path.cwd()

    all_errors: list[SecurityViolation] = []
    all_warnings: list[SecurityViolation] = []

    err1, warn1 = inspect_yaml_secrets(base_dir)
    all_errors.extend(err1)
    all_warnings.extend(warn1)

    err2, warn2 = inspect_plaintext_uri_credentials(base_dir)
    all_errors.extend(err2)
    all_warnings.extend(warn2)

    err3, warn3 = inspect_sql_injection(base_dir)
    all_errors.extend(err3)
    all_warnings.extend(warn3)

    err4, warn4 = inspect_pii_exposure(base_dir)
    all_errors.extend(err4)
    all_warnings.extend(warn4)

    return all_errors, all_warnings


def main() -> int:
    parser = argparse.ArgumentParser(description="Security & Secrets Leakage Quality Inspector")
    parser.add_argument("--dir", default=".", help="Thư mục gốc repo kiểm tra (mặc định .)")
    parser.add_argument("--fail-on-warn", action="store_true", help="Fail cả khi có warning")
    args = parser.parse_args()

    root = Path(args.dir).resolve()
    print("========================================================================")
    print("🔒 KIỂM TRA CHẤT LƯỢNG BẢO MẬT & CHỐNG RÒ RỈ DỮ LIỆU (SECURITY QUALITY)")
    print(f"📁 Thư mục gốc: {root}")
    print("========================================================================")

    errors, warnings = inspect_security_quality(root)

    if warnings:
        print(f"\n⚠️  PHÁT HIỆN {len(warnings)} CẢNH BÁO BẢO MẬT / PII:")
        for w in warnings:
            loc = f"{w.file_path}:{w.line_number}" if w.line_number else w.file_path
            print(f"  [{w.rule_id}][WARN] {loc}: {w.message}")

    if errors:
        print(f"\n❌ PHÁT HIỆN {len(errors)} LỖI VI PHẠM BẢO MẬT NGHIÊM TRỌNG (SECURITY ERRORS):")
        for e in errors:
            loc = f"{e.file_path}:{e.line_number}" if e.line_number else e.file_path
            print(f"  [{e.rule_id}][ERROR] {loc}: {e.message}")
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI! Vui lòng loại bỏ thông tin nhạy cảm hoặc sửa lỗi SQL injection.")
        print("========================================================================")
        return 1

    if args.fail_on_warn and warnings:
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI DO BẬT CỜ --fail-on-warn!")
        print("========================================================================")
        return 1

    print("\n------------------------------------------------------------------------")
    print("✅ TOÀN BỘ MÃ NGUỒN & CẤU HÌNH ĐẠT TIÊU CHUẨN AN TOÀN BẢO MẬT (SECURITY QUALITY)!")
    print("========================================================================")
    return 0


if __name__ == "__main__":
    sys.exit(main())
