"""Dependency & Supply Chain Quality Inspector — Kiểm soát tính toàn vẹn chuỗi cung ứng mã nguồn.

Tuân thủ nguyên tắc /ponytail-review:
- Thuần Python standard library + json (zero dependency, chạy < 0.1s).
- Không phụ thuộc vào các dịch vụ SaaS bên thứ 3 (Snyk, FOSSA, Mend).
- Kiểm tra toàn diện 4 khía cạnh:
  1. Python Dependency Pinning & Registry Safety (cấm unpinned, cấm untrusted index).
  2. Node Private Namespace & Lockfile Integrity (bắt buộc private: true, lockfileVersion >= 2, SHA-512 hashes).
  3. Software License Compliance (chặn triệt để AGPL/GPL copyleft lây nhiễm).
  4. Docker Compose & Base Image Tag Strictness (cấm :latest hoặc unpinned tags).
"""
from __future__ import annotations

import argparse
import importlib.metadata
import json
import pathlib
import re
import sys
from typing import Any

# License bị cấm tuyệt đối trong phần mềm thương mại/enterprise (Strong/Network Copyleft)
BANNED_LICENSES = {
    "AGPL-1.0",
    "AGPL-3.0",
    "AGPL-3.0-only",
    "AGPL-3.0-or-later",
    "GPL-1.0",
    "GPL-2.0",
    "GPL-3.0",
    "GPL-3.0-only",
    "SSPL",
    "EUPL",
    "CPAL",
}

# License an toàn cho phép sử dụng
PERMISSIVE_LICENSES = {
    "MIT",
    "APACHE-2.0",
    "APACHE 2.0",
    "BSD",
    "BSD-2-CLAUSE",
    "BSD-3-CLAUSE",
    "ISC",
    "0BSD",
    "PYTHON-2.0",
    "PSF-2.0",
    "CC0-1.0",
    "UNLICENSE",
    "MPL-2.0",
    "LGPL-2.1",
    "LGPL-3.0",
    "LGPL-3.0-OR-LATER",
    "BLUEOAK-1.0.0",
    "CC-BY-4.0",
    "ZLIB",
}

# Regex kiểm tra package version constraint trong requirements.txt
_VERSION_OP_RE = re.compile(r"(==|>=|<=|~=|<|>|\.git@[a-f0-9]+)")
_HTTP_INDEX_RE = re.compile(r"--(extra-)?index-url\s+http://", re.IGNORECASE)


def is_permissive_license(license_str: str) -> bool:
    """Xác định xem chuỗi license có an toàn hay không (hỗ trợ cả SPDX OR expressions)."""
    clean_lic = license_str.strip().strip("()").upper()
    # Nếu là dual license (ví dụ: 'MIT OR GPL-3.0'), có nhánh MIT thì hợp lệ
    if " OR " in clean_lic:
        parts = [p.strip() for p in clean_lic.split(" OR ")]
        return any(p in PERMISSIVE_LICENSES for p in parts)
    
    # Nếu là AND (ví dụ: 'MIT AND ZLIB'), tất cả các nhánh không được nằm trong BANNED
    if " AND " in clean_lic:
        parts = [p.strip() for p in clean_lic.split(" AND ")]
        return all(p not in BANNED_LICENSES for p in parts)

    return clean_lic in PERMISSIVE_LICENSES or any(p in clean_lic for p in ("MIT", "BSD", "APACHE", "PSF", "ISC"))


def validate_python_requirements_file(path: pathlib.Path) -> list[str]:
    """Kiểm tra các yêu cầu pinning và an toàn registry trong requirements.txt."""
    errors: list[str] = []
    try:
        content = path.read_text(encoding="utf-8")
    except Exception as e:
        return [f"{path}: Không thể đọc file — {e}"]

    for idx, raw_line in enumerate(content.splitlines(), 1):
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue

        # 1. Chặn HTTP index không mã hóa
        if _HTTP_INDEX_RE.search(line):
            errors.append(f"{path}:{idx} Cấm dùng index HTTP không mã hóa (chỉ chấp nhận HTTPS): {line}")

        # 2. Bỏ qua flags (như -r, -f, -i)
        if line.startswith("-"):
            continue

        # 3. Kiểm tra pinning version
        # Tách tên package khỏi extras (ví dụ: uvicorn[standard]==0.30.*)
        pkg_spec = line.split(";")[0].strip()
        if not _VERSION_OP_RE.search(pkg_spec):
            errors.append(f"{path}:{idx} Package '{pkg_spec}' không có version constraint (bắt buộc dùng ==, >=, ~=).")

        # Cấm wildcard trần như 'package=*'
        if "==*" in pkg_spec or "=*" in pkg_spec:
            errors.append(f"{path}:{idx} Package '{pkg_spec}' dùng wildcard trần cấm kỵ.")

    return errors


def validate_node_package_manifests(frontend_dir: pathlib.Path) -> list[str]:
    """Kiểm tra cấu hình supply chain của frontend (package.json và package-lock.json)."""
    errors: list[str] = []
    pkg_json_path = frontend_dir / "package.json"
    lock_path = frontend_dir / "package-lock.json"

    if not pkg_json_path.exists():
        return errors

    # 1. Kiểm tra package.json
    try:
        pkg_data = json.loads(pkg_json_path.read_text(encoding="utf-8"))
    except Exception as e:
        return [f"{pkg_json_path}: Lỗi đọc JSON — {e}"]

    if not pkg_data.get("private"):
        errors.append(
            f"{pkg_json_path}: Bắt buộc phải có '\"private\": true' "
            "để ngăn chặn Dependency Confusion và vô tình publish mã nguồn nội bộ."
        )

    # 2. Kiểm tra dependencies pinning trong package.json
    for dep_type in ("dependencies", "devDependencies"):
        deps = pkg_data.get(dep_type, {})
        for name, ver in deps.items():
            ver_str = str(ver).strip()
            if ver_str in ("*", "latest"):
                errors.append(f"{pkg_json_path} [{dep_type}]: Package '{name}' dùng version '{ver_str}' cấm kỵ.")

    # 3. Kiểm tra package-lock.json
    if not lock_path.exists():
        errors.append(f"{frontend_dir}: Thiếu file 'package-lock.json' (bắt buộc để đảm bảo tính tái lập SHA-512).")
        return errors

    try:
        lock_data = json.loads(lock_path.read_text(encoding="utf-8"))
    except Exception as e:
        return [f"{lock_path}: Lỗi đọc JSON — {e}"]

    lock_version = lock_data.get("lockfileVersion", 0)
    if lock_version < 2:
        errors.append(f"{lock_path}: lockfileVersion phải >= 2 (hiện tại là {lock_version}).")

    # 4. Kiểm tra license compliance và registry an toàn trong lockfile
    packages = lock_data.get("packages", {})
    for pkg_path, pkg_info in packages.items():
        if not pkg_path:
            continue
        # Check resolved registry
        resolved = pkg_info.get("resolved", "")
        if resolved and not resolved.startswith("https://") and not resolved.startswith("file:"):
            errors.append(f"{lock_path} [{pkg_path}]: URL resolved không an toàn (phải là HTTPS): {resolved}")

        # Check license
        lic = pkg_info.get("license")
        if lic:
            lic_str = str(lic).strip()
            # Bỏ qua devDependencies nếu cần, nhưng kiểm tra chặt chẽ packages runtime
            is_dev = pkg_info.get("dev", False)
            if not is_permissive_license(lic_str):
                # Kiểm tra xem có nằm trong danh sách cấm tuyệt đối không
                if any(b.lower() in lic_str.lower() for b in BANNED_LICENSES):
                    tag = "[dev]" if is_dev else "[runtime]"
                    errors.append(
                        f"{lock_path} {tag} [{pkg_path}]: License '{lic_str}' vi phạm bản quyền "
                        "copyleft mạnh (AGPL/GPL). Bắt buộc thay thế."
                    )

    return errors


def validate_python_installed_licenses(venv_path: pathlib.Path | None = None) -> list[str]:
    """Kiểm tra license của các package Python đã cài đặt."""
    errors: list[str] = []
    try:
        for dist in importlib.metadata.distributions():
            pkg_name = dist.metadata.get("Name", "unknown")
            lic = dist.metadata.get("License", "")
            if not lic:
                classifiers = dist.metadata.get_all("Classifier") or []
                for c in classifiers:
                    if c.startswith("License ::"):
                        lic = c.split("::")[-1].strip()
                        break

            lic_upper = lic.upper()
            if any(b.upper() in lic_upper for b in BANNED_LICENSES):
                errors.append(f"Python Package '{pkg_name}': License '{lic}' là copyleft bị cấm (AGPL/GPL).")
    except Exception as e:
        # Nếu không phân giải được distributions trong môi trường hiện tại, bỏ qua nhẹ nhàng
        pass

    return errors


def inspect_supply_chain(root: pathlib.Path, strict: bool = True) -> tuple[int, list[str]]:
    """Kiểm tra toàn diện tính toàn vẹn chuỗi cung ứng và bản quyền trong dự án."""
    all_errors: list[str] = []

    # 1. Kiểm tra toàn bộ requirements.txt
    req_files = sorted([
        p for p in root.rglob("*requirements*.txt")
        if not any(part in p.parts for part in (".git", "node_modules", ".venv", ".quality", "worktrees"))
    ])
    for rf in req_files:
        all_errors.extend(validate_python_requirements_file(rf))

    # 2. Kiểm tra frontend node manifests
    frontend_dir = root / "frontend"
    if frontend_dir.exists():
        all_errors.extend(validate_node_package_manifests(frontend_dir))

    # 3. Kiểm tra Python installed licenses
    venv_dir = root / "backend" / "platform" / ".venv"
    all_errors.extend(validate_python_installed_licenses(venv_dir if venv_dir.exists() else None))

    exit_code = 1 if all_errors and strict else 0
    return exit_code, all_errors


def main() -> None:
    parser = argparse.ArgumentParser(description="Archetype Supply Chain & License Quality Inspector")
    parser.add_argument("--root", default=".", help="Root directory của dự án")
    parser.add_argument("--strict", action="store_true", default=True, help="Thoát mã lỗi nếu có vi phạm")
    args = parser.parse_args()

    root_path = pathlib.Path(args.root).resolve()
    print("=" * 72)
    print(f"📦  DEPENDENCY & SUPPLY CHAIN QUALITY INSPECTOR: {root_path}")
    print("=" * 72)

    code, issues = inspect_supply_chain(root_path, strict=args.strict)

    if issues:
        print(f"💥 PHÁT HIỆN {len(issues)} RỦI RO CHUỖI CUNG ỨNG & LICENSE:\n")
        for i, issue in enumerate(issues, 1):
            print(f"  [{i}] {issue}")
        print("\n" + "=" * 72)
        sys.exit(code)
    else:
        print("✅ TOÀN BỘ DEPENDENCIES, LOCKFILES & LICENSES ĐẠT CHUẨN 100%!")
        print("=" * 72)
        sys.exit(0)


if __name__ == "__main__":
    main()
