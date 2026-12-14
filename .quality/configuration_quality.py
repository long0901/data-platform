#!/usr/bin/env python3
"""
CONFIGURATION QUALITY & ENVIRONMENT INTEGRITY INSPECTOR
-------------------------------------------------------
Kiểm chuẩn cấu hình môi trường, biến môi trường, giá trị mặc định (default values)
và cơ chế Fail-Fast lúc khởi động trong Data Platform.

Các quy tắc (Guardrails):
  - [CONF-01][ERROR]: Cấm cung cấp Plaintext Password / Secret làm giá trị mặc định trong
                      os.getenv(var, default) hoặc os.environ.get(var, default).
                      Bắt buộc để None hoặc kiểm tra thiếu biến tường minh.
  - [CONF-02][ERROR]: Cấm gán cứng Plaintext Secrets (PASSWORD = "123456") trong mã nguồn production.
                      Bắt buộc phải đọc qua os.getenv() hoặc Pydantic BaseSettings.
  - [CONF-03][WARN]:  Đồng bộ Biến Môi trường (.env.example Coverage):
                      Cảnh báo nếu biến môi trường production được dùng trong code nhưng chưa
                      được tài liệu hóa trong file .env.example.
  - [CONF-04][ERROR]: Bắt buộc Fail-Fast khi khởi động: Hàm validate_startup_config() phải
                      được định nghĩa trong config.py và được gọi trong lifespan() của main.py.
  - [CONF-05][ERROR]: Cấm cấu hình mật khẩu/secret mặc định trong Docker Compose (${VAR:-admin}, ${VAR:-123456}).
                      Bắt buộc dùng cú pháp fail-fast ${VAR:?VAR required in .env}.
"""

from __future__ import annotations

import argparse
import ast
from dataclasses import dataclass
import os
from pathlib import Path
import re
import sys
from typing import Any


@dataclass
class ConfigurationViolation:
    file_path: str
    line_number: int | None
    severity: str  # "ERROR" | "WARN"
    rule_id: str
    message: str


# Từ khóa nhận diện biến môi trường nhạy cảm
SENSITIVE_ENV_KEYWORDS = {
    "PASSWORD", "SECRET", "API_KEY", "AUTH_TOKEN", "PRIVATE_KEY",
    "ACCESS_TOKEN", "JWT_SECRET", "DB_PASS"
}

# Tên biến nhạy cảm trong code
SENSITIVE_VAR_NAMES = {
    "password", "secret", "secret_key", "api_key", "private_key",
    "database_password", "db_password", "jwt_secret", "auth_token"
}

# Giá trị placeholder an toàn
SAFE_PLACEHOLDER_VALUES = {
    "", "null", "none", "secret", "dummy", "fake", "***",
    "changeme", "your_password", "placeholder", "test", "mock"
}


class ConfigASTVisitor(ast.NodeVisitor):
    def __init__(self, file_path: str):
        self.file_path = file_path
        self.violations: list[ConfigurationViolation] = []

    def visit_Call(self, node: ast.Call):
        func = node.func
        # Phát hiện os.getenv(...) hoặc os.environ.get(...)
        is_getenv = False
        if isinstance(func, ast.Attribute) and func.attr == "getenv":
            is_getenv = True
        elif isinstance(func, ast.Attribute) and func.attr == "get":
            # os.environ.get
            if isinstance(func.value, ast.Attribute) and func.value.attr == "environ":
                is_getenv = True

        if is_getenv and len(node.args) >= 2:
            first_arg = node.args[0]
            second_arg = node.args[1]

            # Kiểm tra tên biến môi trường
            var_name = ""
            if isinstance(first_arg, ast.Constant) and isinstance(first_arg.value, str):
                var_name = first_arg.value

            if any(kw in var_name.upper() for kw in SENSITIVE_ENV_KEYWORDS):
                # Kiểm tra đối số default thứ 2
                if isinstance(second_arg, ast.Constant) and isinstance(second_arg.value, str):
                    default_val = second_arg.value.strip().lower()
                    if default_val and default_val not in SAFE_PLACEHOLDER_VALUES and not default_val.startswith("${"):
                        self.violations.append(ConfigurationViolation(
                            file_path=self.file_path,
                            line_number=node.lineno,
                            severity="ERROR",
                            rule_id="CONF-01",
                            message=f"Biến nhạy cảm '{var_name}' được cung cấp giá trị mặc định plaintext '{second_arg.value}'. Cấm hardcode fallback mật khẩu trong os.getenv/os.environ.get!",
                        ))

        self.generic_visit(node)

    def visit_Assign(self, node: ast.Assign):
        # Kiểm tra gán biến nhạy cảm top-level: PASSWORD = "..."
        for target in node.targets:
            t_name = ""
            if isinstance(target, ast.Name):
                t_name = target.id
            elif isinstance(target, ast.Attribute):
                t_name = target.attr

            if any(sv in t_name.lower() for sv in SENSITIVE_VAR_NAMES):
                if isinstance(node.value, ast.Constant) and isinstance(node.value.value, str):
                    val = node.value.value.strip().lower()
                    if val and val not in SAFE_PLACEHOLDER_VALUES and not val.startswith("${"):
                        self.violations.append(ConfigurationViolation(
                            file_path=self.file_path,
                            line_number=node.lineno,
                            severity="ERROR",
                            rule_id="CONF-02",
                            message=f"Phát hiện gán cứng chuỗi mật khẩu vào biến '{t_name} = \"{node.value.value}\"'. Bắt buộc phải đọc từ biến môi trường os.getenv() hoặc BaseSettings.",
                        ))
        self.generic_visit(node)


def inspect_python_config_code(base_dir: Path) -> tuple[list[ConfigurationViolation], list[ConfigurationViolation]]:
    """CONF-01 & CONF-02: Quét toàn bộ file Python tìm insecure default fallbacks & hardcoded assignments."""
    errors: list[ConfigurationViolation] = []
    warnings: list[ConfigurationViolation] = []

    target_dirs = [
        base_dir / "backend" / "platform" / "app",
        base_dir / "backend" / "platform" / "scripts",
        base_dir / "backend" / "airflow" / "dags",
    ]

    for d in target_dirs:
        if not d.is_dir():
            continue
        for pf in d.rglob("*.py"):
            if "/.venv/" in str(pf) or "/__pycache__/" in str(pf) or "/tests/" in str(pf):
                continue
            try:
                tree = ast.parse(pf.read_text(encoding="utf-8"), filename=str(pf))
                visitor = ConfigASTVisitor(str(pf))
                visitor.visit(tree)
                for v in visitor.violations:
                    if v.severity == "ERROR":
                        errors.append(v)
                    else:
                        warnings.append(v)
            except Exception:
                continue

    return errors, warnings


def read_env_example_keys(base_dir: Path) -> set[str]:
    """Đọc toàn bộ keys có trong .env.example và .env.resources.example bằng python-dotenv."""
    from dotenv import dotenv_values
    keys: set[str] = set()
    for fname in [".env.example", ".env.resources.example"]:
        fpath = base_dir / fname
        if fpath.is_file():
            keys.update(dotenv_values(fpath).keys())
    return keys


# Regex tìm các biến môi trường PLATFORM_* và POSTGRES_* trong code
RE_ENV_USAGE = re.compile(r"""['"]((?:PLATFORM|DESTINATION__POSTGRES|POSTGRES)_[A-Z0-9_]+)['"]""")


def inspect_env_example_drift(base_dir: Path) -> tuple[list[ConfigurationViolation], list[ConfigurationViolation]]:
    """CONF-03: Kiểm tra biến môi trường production trong code có được khai báo trong .env.example không."""
    errors: list[ConfigurationViolation] = []
    warnings: list[ConfigurationViolation] = []

    example_keys = read_env_example_keys(base_dir)
    if not example_keys:
        warnings.append(ConfigurationViolation(
            file_path=str(base_dir / ".env.example"),
            line_number=None,
            severity="WARN",
            rule_id="CONF-03",
            message="Không tìm thấy file .env.example hoặc file rỗng. Khuyến nghị tạo .env.example để tài liệu hóa các biến môi trường.",
        ))
        return errors, warnings

    used_keys: dict[str, str] = {}  # key -> file_path

    target_dirs = [
        base_dir / "backend" / "platform" / "app",
        base_dir / "backend" / "platform" / "scripts",
        base_dir / "backend" / "airflow" / "dags",
    ]

    for d in target_dirs:
        if not d.is_dir():
            continue
        for pf in d.rglob("*.py"):
            if "/.venv/" in str(pf) or "/__pycache__/" in str(pf) or "/tests/" in str(pf):
                continue
            try:
                content = pf.read_text(encoding="utf-8")
                for m in RE_ENV_USAGE.finditer(content):
                    env_var = m.group(1)
                    if env_var not in used_keys:
                        used_keys[env_var] = str(pf)
            except Exception:
                continue

    # Kiểm tra biến nào thiếu trong .env.example
    for var, src_file in sorted(used_keys.items()):
        if var not in example_keys:
            # Kiểm tra xem có tiền tố khớp không (như PLATFORM_CONN_*)
            if var.startswith("PLATFORM_CONN_"):
                continue
            warnings.append(ConfigurationViolation(
                file_path=src_file,
                line_number=None,
                severity="WARN",
                rule_id="CONF-03",
                message=f"Biến môi trường '{var}' được sử dụng trong mã nguồn nhưng chưa được ghi nhận trong '.env.example'. Hãy bổ sung biến mẫu để người vận hành nắm rõ.",
            ))

    return errors, warnings


def inspect_fail_fast_mechanisms(base_dir: Path) -> tuple[list[ConfigurationViolation], list[ConfigurationViolation]]:
    """CONF-04: Xác nhận có hàm validate_startup_config và được gọi trong main.py lifespan."""
    errors: list[ConfigurationViolation] = []
    warnings: list[ConfigurationViolation] = []

    config_py = base_dir / "backend" / "platform" / "app" / "config.py"
    if config_py.is_file():
        content = config_py.read_text(encoding="utf-8")
        if "validate_startup_config" not in content:
            errors.append(ConfigurationViolation(
                file_path=str(config_py),
                line_number=None,
                severity="ERROR",
                rule_id="CONF-04",
                message="Thiếu hàm kiểm tra Fail-Fast cấu hình khởi động 'validate_startup_config(settings)' trong config.py.",
            ))

    main_py = base_dir / "backend" / "platform" / "app" / "main.py"
    if main_py.is_file():
        content = main_py.read_text(encoding="utf-8")
        if "validate_startup_config" not in content:
            errors.append(ConfigurationViolation(
                file_path=str(main_py),
                line_number=None,
                severity="ERROR",
                rule_id="CONF-04",
                message="main.py chưa gọi 'validate_startup_config' trong startup lifespan() để thực hiện Fail-Fast!",
            ))

    return errors, warnings


# Regex tìm cú pháp default trong docker compose: ${VAR:-default}
RE_COMPOSE_FALLBACK = re.compile(r"""\$\{([A-Za-z0-9_]+):-([^}]+)\}""")


def inspect_compose_defaults(base_dir: Path) -> tuple[list[ConfigurationViolation], list[ConfigurationViolation]]:
    """CONF-05: Cấm hardcode mật khẩu/secrets mặc định trong các file Docker Compose."""
    errors: list[ConfigurationViolation] = []
    warnings: list[ConfigurationViolation] = []

    compose_files = [
        base_dir / "docker-compose.yml",
        base_dir / "mock_sources" / "docker-compose.yml",
    ]

    for cf in compose_files:
        if not cf.is_file():
            continue
        try:
            lines = cf.read_text(encoding="utf-8").splitlines()
            for lineno, line in enumerate(lines, start=1):
                line_strip = line.strip()
                if line_strip.startswith("#"):
                    continue
                for m in RE_COMPOSE_FALLBACK.finditer(line):
                    var_name, default_val = m.group(1), m.group(2).strip()
                    if any(kw in var_name.upper() for kw in SENSITIVE_ENV_KEYWORDS):
                        # Nếu default_val không phải là biến lồng khác (${...}) và không phải safe placeholder
                        val_clean = default_val.strip("\"'").lower()
                        if val_clean and val_clean not in SAFE_PLACEHOLDER_VALUES and not default_val.startswith("${"):
                            errors.append(ConfigurationViolation(
                                file_path=str(cf),
                                line_number=lineno,
                                severity="ERROR",
                                rule_id="CONF-05",
                                message=(
                                    f"File compose chứa secret mặc định không an toàn '${{{var_name}:-{default_val}}}'. "
                                    f"Bắt buộc dùng cú pháp fail-fast '${{{var_name}:?{var_name} required in .env}}'."
                                ),
                            ))
        except Exception:
            continue

    return errors, warnings


def inspect_configuration_quality(base_dir: Path | None = None) -> tuple[list[ConfigurationViolation], list[ConfigurationViolation]]:
    """Entrypoint chính quét kiểm chuẩn Configuration & Environment Quality."""
    if base_dir is None:
        base_dir = Path.cwd()

    all_errors: list[ConfigurationViolation] = []
    all_warnings: list[ConfigurationViolation] = []

    err1, warn1 = inspect_python_config_code(base_dir)
    all_errors.extend(err1)
    all_warnings.extend(warn1)

    err2, warn2 = inspect_env_example_drift(base_dir)
    all_errors.extend(err2)
    all_warnings.extend(warn2)

    err3, warn3 = inspect_fail_fast_mechanisms(base_dir)
    all_errors.extend(err3)
    all_warnings.extend(warn3)

    err4, warn4 = inspect_compose_defaults(base_dir)
    all_errors.extend(err4)
    all_warnings.extend(warn4)

    return all_errors, all_warnings


def main() -> int:
    parser = argparse.ArgumentParser(description="Configuration Quality & Environment Integrity Inspector")
    parser.add_argument("--dir", default=".", help="Thư mục gốc repo kiểm tra (mặc định .)")
    parser.add_argument("--fail-on-warn", action="store_true", help="Fail cả khi có warning")
    args = parser.parse_args()

    root = Path(args.dir).resolve()
    print("========================================================================")
    print("⚙️  KIỂM TRA CHẤT LƯỢNG CẤU HÌNH & BIẾN MÔI TRƯỜNG (CONFIGURATION QUALITY)")
    print(f"📁 Thư mục kiểm tra: {root}")
    print("========================================================================")

    errors, warnings = inspect_configuration_quality(root)

    if warnings:
        print(f"\n⚠️  PHÁT HIỆN {len(warnings)} CẢNH BÁO CẤU HÌNH / ENV DRIFT:")
        for w in warnings:
            loc = f"{w.file_path}:{w.line_number}" if w.line_number else w.file_path
            print(f"  [{w.rule_id}][WARN] {loc}: {w.message}")

    if errors:
        print(f"\n❌ PHÁT HIỆN {len(errors)} LỖI CẤU HÌNH NGHIÊM TRỌNG (CONFIGURATION ERRORS):")
        for e in errors:
            loc = f"{e.file_path}:{e.line_number}" if e.line_number else e.file_path
            print(f"  [{e.rule_id}][ERROR] {loc}: {e.message}")
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI! Vui lòng loại bỏ các plaintext fallback hoặc gán cứng mật khẩu.")
        print("========================================================================")
        return 1

    if args.fail_on_warn and warnings:
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI DO BẬT CỜ --fail-on-warn!")
        print("========================================================================")
        return 1

    print("\n------------------------------------------------------------------------")
    print("✅ TOÀN BỘ CẤU HÌNH & BIẾN MÔI TRƯỜNG ĐẠT CHUẨN AN TOÀN & FAIL-FAST!")
    print("========================================================================")
    return 0


if __name__ == "__main__":
    sys.exit(main())
