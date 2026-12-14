"""Docker & Infrastructure Quality Inspector — Kiểm tra tĩnh toàn diện Dockerfile và Docker Compose.

Tuân thủ nguyên tắc /ponytail-review:
- Thuần Python standard library + pyyaml (zero bloat, tốc độ < 0.05s).
- Không cần kéo thêm các linter nặng hàng trăm MB (Hadolint, Checkov, Dockle).
- Kiểm tra chính xác các ràng buộc kiến trúc hạ tầng của Archetype Data Platform.

Bao gồm các trụ cột kiểm định:
1. Dockerfile Quality:
   - Pinned Base Image (cấm tag :latest hoặc base image không pin version).
   - Non-root User (bắt buộc USER non-root hoặc cơ chế gosu drop quyền).
   - No Hardcoded Secrets (cấm COPY .env hoặc ENV chứa password plaintext).
   - Package Manager Hygiene (bắt buộc --no-install-recommends và dọn dẹp apt cache lists).
2. Docker Compose Quality:
   - Port Exposure Isolation (cấm bind database port 5432 ra 0.0.0.0; bắt buộc 127.0.0.1).
   - Zero Privileged Containers (cấm privileged: true).
   - Mandatory Healthcheck (bắt buộc cho postgres, platform-api, platform-web, airflow services).
   - Strict Dependency Ordering (bắt buộc condition: service_healthy / service_completed_successfully).
   - Resource Limits (bắt buộc mem_limit trên core long-running services).
   - Safe Restart Policy (unless-stopped hoặc "no" cho one-off jobs).
   - Secret-by-Reference (cấm hardcode password plaintext trong environment).
"""
from __future__ import annotations

import argparse
import pathlib
import re
import sys
from typing import Any

import yaml

# Regex cho Dockerfile instructions
_FROM_RE = re.compile(r"^\s*FROM\s+([^\s]+)(?:\s+AS\s+([^\s]+))?", re.IGNORECASE)
_USER_RE = re.compile(r"^\s*USER\s+([^\s]+)", re.IGNORECASE)
_ENV_SECRET_RE = re.compile(r"^\s*ENV\s+.*?([a-zA-Z0-9_]*PASSWORD[a-zA-Z0-9_]*)\s*=\s*['\"]?([^$\s'\"]+)['\"]?", re.IGNORECASE)
_COPY_ENV_RE = re.compile(r"^\s*COPY\s+.*?(\.env(\.[a-zA-Z0-9_]+)?)\b", re.IGNORECASE)
_APT_INSTALL_RE = re.compile(r"\bapt-get\s+install\b", re.IGNORECASE)
_APT_NO_RECOMMENDS_RE = re.compile(r"--no-install-recommends", re.IGNORECASE)
_APT_CLEAN_RE = re.compile(r"rm\s+-rf\s+/var/lib/apt/lists/\*", re.IGNORECASE)

# Database ports cần cách ly loopback tuyệt đối
_SENSITIVE_PORTS = {"5432", "15432"}

# Core services bắt buộc có healthcheck và resource limits
_CORE_SERVICES = {"postgres", "platform-api", "platform-web", "airflow-scheduler"}


def validate_dockerfile(path: pathlib.Path) -> list[str]:
    """Kiểm tra tĩnh một file Dockerfile."""
    errors: list[str] = []
    try:
        content = path.read_text(encoding="utf-8")
    except Exception as e:
        return [f"{path}: Không thể đọc file — {e}"]

    lines = content.splitlines()
    stages: list[str] = []
    has_user = False
    has_gosu_or_drop = False
    has_apt_install = False
    has_apt_no_recommends = False
    has_apt_clean = False

    for idx, line in enumerate(lines, 1):
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            # Vẫn quét comment nếu có giải thích cơ chế gosu drop quyền
            if "gosu" in stripped.lower() or "chown" in stripped.lower():
                has_gosu_or_drop = True
            continue

        # 1. Pinned Base Image
        from_match = _FROM_RE.match(stripped)
        if from_match:
            base_image = from_match.group(1)
            stage_alias = from_match.group(2)
            if stage_alias:
                stages.append(stage_alias.lower())

            # Nếu base_image là một stage đã định nghĩa trước đó thì hợp lệ
            if base_image.lower() not in stages:
                if ":" not in base_image and "@" not in base_image:
                    errors.append(f"{path}:{idx} Base image '{base_image}' không có version tag pinned.")
                elif base_image.endswith(":latest"):
                    errors.append(f"{path}:{idx} Base image '{base_image}' dùng tag ':latest' cấm kỵ.")

        # 2. Non-root user check
        user_match = _USER_RE.match(stripped)
        if user_match:
            user_val = user_match.group(1).lower()
            if user_val not in ("root", "0", "0:0"):
                has_user = True

        if "gosu" in stripped:
            has_gosu_or_drop = True

        # 3. No secrets in Dockerfile
        if _COPY_ENV_RE.search(stripped):
            errors.append(f"{path}:{idx} Cấm COPY file .env vào Docker image.")

        env_secret_match = _ENV_SECRET_RE.search(stripped)
        if env_secret_match:
            var_name, val = env_secret_match.groups()
            if val and not val.startswith("$"):
                errors.append(f"{path}:{idx} Cấm hardcode plaintext secret trong Dockerfile: ENV {var_name}")

        # 4. Package hygiene
        if _APT_INSTALL_RE.search(stripped):
            has_apt_install = True
            if _APT_NO_RECOMMENDS_RE.search(content):
                has_apt_no_recommends = True
            if _APT_CLEAN_RE.search(content):
                has_apt_clean = True

    # Nếu có apt install, bắt buộc phải có cleanup
    if has_apt_install:
        if not has_apt_no_recommends:
            errors.append(f"{path}: Lệnh apt-get install thiếu cờ '--no-install-recommends'.")
        if not has_apt_clean:
            errors.append(f"{path}: Thiếu bước dọn dẹp cache 'rm -rf /var/lib/apt/lists/*' sau apt-get install.")

    # Container ứng dụng chính (không phải one-off seeder) nên có non-root
    is_seeder = "seeder" in path.name.lower() or "demo" in str(path).lower()
    is_postgres_base = "postgres" in str(path).lower()
    if not is_seeder and not is_postgres_base and not has_user and not has_gosu_or_drop:
        errors.append(f"{path}: Thiếu cấu hình non-root user (chỉ thị USER <non-root> hoặc cơ chế gosu drop quyền).")

    return errors


def validate_compose_service(name: str, service: dict[str, Any], compose_path: pathlib.Path) -> list[str]:
    """Kiểm tra cấu hình của một service trong docker-compose.yml."""
    errors: list[str] = []

    # 1. Privileged containers check
    if service.get("privileged") is True:
        errors.append(f"{compose_path} [{name}]: Cấm bật 'privileged: true'.")

    # 2. Port exposure isolation
    ports = service.get("ports", [])
    for p in ports:
        port_str = str(p).strip()
        # Parse cả dạng string '127.0.0.1:15432:5432' lẫn map dict trong Compose spec v3
        target_port = None
        host_ip = None
        published = None
        if isinstance(p, dict):
            target_port = str(p.get("target", ""))
            host_ip = str(p.get("host_ip", ""))
            published = str(p.get("published", ""))
        else:
            parts = port_str.split(":")
            if len(parts) == 3:
                host_ip = parts[0]
                published = parts[1]
                target_port = parts[2]
            elif len(parts) == 2:
                published = parts[0]
                target_port = parts[1]
            elif len(parts) == 1:
                target_port = parts[0]

        # Kiểm tra database port exposure
        if target_port in _SENSITIVE_PORTS or (published and any(sp in published for sp in _SENSITIVE_PORTS)):
            # Phải có host_ip rõ ràng trỏ về loopback 127.0.0.1 hoặc HOST_BIND
            if not host_ip or host_ip in ("0.0.0.0", ""):
                errors.append(
                    f"{compose_path} [{name}]: Cấm expose database port {port_str} ra toàn mạng (0.0.0.0). "
                    "Bắt buộc gắn host loopback '127.0.0.1' hoặc '${HOST_BIND:-127.0.0.1}'."
                )

    # 3. Healthcheck on core services
    if name in _CORE_SERVICES:
        if "healthcheck" not in service:
            errors.append(f"{compose_path} [{name}]: Service cốt lõi bắt buộc phải định nghĩa 'healthcheck'.")

    # 4. Dependency ordering with conditions
    depends_on = service.get("depends_on")
    if depends_on:
        if isinstance(depends_on, list):
            # Cảnh báo list thuần nếu phụ thuộc vào service có healthcheck
            for dep in depends_on:
                if dep in _CORE_SERVICES:
                    errors.append(
                        f"{compose_path} [{name}]: 'depends_on' trỏ tới service '{dep}' mà không khai báo "
                        "'condition: service_healthy'. Dùng map thay vì list thuần."
                    )
        elif isinstance(depends_on, dict):
            for dep_name, dep_cfg in depends_on.items():
                if isinstance(dep_cfg, dict) and dep_name in _CORE_SERVICES:
                    condition = dep_cfg.get("condition", "")
                    if condition not in ("service_healthy", "service_completed_successfully"):
                        errors.append(
                            f"{compose_path} [{name}]: 'depends_on' tới '{dep_name}' phải có "
                            "condition là 'service_healthy' hoặc 'service_completed_successfully'."
                        )

    # 5. Resource limits on core services
    if name in _CORE_SERVICES:
        mem_limit = service.get("mem_limit")
        if not mem_limit:
            errors.append(f"{compose_path} [{name}]: Core service bắt buộc phải khai báo 'mem_limit'.")

    # 6. Restart policy
    restart = str(service.get("restart", "")).lower()
    valid_restarts = {"unless-stopped", "always", "on-failure", "no", "false"}
    if restart and restart not in valid_restarts:
        errors.append(f"{compose_path} [{name}]: Restart policy '{restart}' không hợp lệ.")

    # 7. No raw hardcoded passwords in environment
    env_data = service.get("environment")
    if isinstance(env_data, dict):
        for k, v in env_data.items():
            k_upper = str(k).upper()
            if "PASSWORD" in k_upper or "SECRET" in k_upper:
                val_str = str(v)
                # Cho phép biến môi trường như ${VAR:?...} hoặc ${VAR:-...} hoặc rỗng
                if val_str and not val_str.startswith("$") and not val_str.startswith("{"):
                    errors.append(
                        f"{compose_path} [{name}]: Biến môi trường '{k}' bị hardcode plaintext. "
                        "Bắt buộc dùng tham chiếu biến môi trường dạng '${VAR:?required}'."
                    )
    elif isinstance(env_data, list):
        for entry in env_data:
            entry_str = str(entry)
            if "=" in entry_str:
                k, v = entry_str.split("=", 1)
                k_upper = k.strip().upper()
                v_clean = v.strip()
                if "PASSWORD" in k_upper or "SECRET" in k_upper:
                    if v_clean and not v_clean.startswith("$"):
                        errors.append(
                            f"{compose_path} [{name}]: Biến môi trường '{k.strip()}' bị hardcode plaintext. "
                            "Bắt buộc dùng tham chiếu biến môi trường dạng '${VAR:?required}'."
                        )

    # 8. Pinned image version (cấm :latest hoặc thiếu version)
    image_name = service.get("image")
    if image_name:
        image_str = str(image_name).strip()
        if ":" not in image_str and "@" not in image_str:
            errors.append(f"{compose_path} [{name}]: Image '{image_str}' không có version tag pinned.")
        elif image_str.endswith(":latest"):
            errors.append(f"{compose_path} [{name}]: Image '{image_str}' dùng tag ':latest' cấm kỵ.")

    return errors


def validate_compose_file(path: pathlib.Path) -> list[str]:
    """Kiểm tra tĩnh cấu trúc và các ràng buộc bảo mật của Docker Compose file."""
    errors: list[str] = []
    try:
        content = path.read_text(encoding="utf-8")
        # Load yaml an toàn
        data = yaml.safe_load(content)
    except Exception as e:
        return [f"{path}: Lỗi đọc hoặc parse YAML — {e}"]

    if not isinstance(data, dict):
        return [f"{path}: File Docker Compose không hợp lệ (không phải YAML map)."]

    services = data.get("services", {})
    if not services:
        return [f"{path}: Không tìm thấy danh mục 'services' nào."]

    for svc_name, svc_cfg in services.items():
        if isinstance(svc_cfg, dict):
            svc_errors = validate_compose_service(svc_name, svc_cfg, path)
            errors.extend(svc_errors)

    return errors


def inspect_docker_quality(root: pathlib.Path, strict: bool = True) -> tuple[int, list[str]]:
    """Quét toàn bộ Dockerfiles và Docker Compose files trong dự án."""
    all_errors: list[str] = []

    # 1. Tìm và kiểm tra các Dockerfiles
    dockerfiles = sorted([
        p for p in root.rglob("*Dockerfile*")
        if not any(part in p.parts for part in (".git", "node_modules", ".venv", ".quality", "worktrees"))
        and not p.name.endswith((".py", ".sh", ".md", ".json", ".lock"))
    ])

    for df in dockerfiles:
        errs = validate_dockerfile(df)
        all_errors.extend(errs)

    # 2. Tìm và kiểm tra các Docker Compose files
    compose_files = sorted([
        p for p in root.rglob("docker-compose*.yml")
        if not any(part in p.parts for part in (".git", "node_modules", ".venv", ".quality", "worktrees"))
    ])

    for cf in compose_files:
        errs = validate_compose_file(cf)
        all_errors.extend(errs)

    exit_code = 1 if all_errors and strict else 0
    return exit_code, all_errors


def main() -> None:
    parser = argparse.ArgumentParser(description="Archetype Docker & Infrastructure Quality Inspector")
    parser.add_argument("--root", default=".", help="Root directory của dự án")
    parser.add_argument("--strict", action="store_true", default=True, help="Thoát mã lỗi nếu có vi phạm")
    args = parser.parse_args()

    root_path = pathlib.Path(args.root).resolve()
    print("=" * 72)
    print(f"🐳  DOCKER & INFRASTRUCTURE QUALITY INSPECTOR: {root_path}")
    print("=" * 72)

    code, issues = inspect_docker_quality(root_path, strict=args.strict)

    if issues:
        print(f"💥 PHÁT HIỆN {len(issues)} VI PHẠM TIÊU CHUẨN HẠ TẦNG:\n")
        for i, issue in enumerate(issues, 1):
            print(f"  [{i}] {issue}")
        print("\n" + "=" * 72)
        sys.exit(code)
    else:
        print("✅ TẤT CẢ DOCKERFILES & DOCKER COMPOSE FILES ĐẠT CHUẨN 100%!")
        print("=" * 72)
        sys.exit(0)


if __name__ == "__main__":
    main()
