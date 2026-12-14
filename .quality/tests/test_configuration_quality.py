from pathlib import Path
import sys
import textwrap
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent / "backend" / "platform"))

from configuration_quality import (
    inspect_compose_defaults,
    inspect_configuration_quality,
    inspect_env_example_drift,
    inspect_fail_fast_mechanisms,
    inspect_python_config_code,
)


def test_insecure_default_password_in_getenv_fails(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    py_file = app_dir / "bad_getenv.py"
    py_file.write_text(
        textwrap.dedent(
            """
            import os
            def get_db_password():
                return os.getenv("DATABASE_PASSWORD", "my_hardcoded_default_pass")
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_python_config_code(tmp_path)
    assert any(e.rule_id == "CONF-01" for e in errors), "Phải bắt lỗi CONF-01 khi default password là plaintext"


def test_secure_getenv_passes(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    py_file = app_dir / "good_getenv.py"
    py_file.write_text(
        textwrap.dedent(
            """
            import os
            def get_db_password():
                # Khong co default fallback nguy hiem
                pwd = os.getenv("DATABASE_PASSWORD")
                # Bien khong nhay cam thi duoc co default
                timeout = int(os.getenv("QUERY_TIMEOUT", "30"))
                return pwd, timeout
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_python_config_code(tmp_path)
    assert not any(e.rule_id == "CONF-01" for e in errors)


def test_hardcoded_password_assignment_fails(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    py_file = app_dir / "hardcoded.py"
    password_assignment = "DATABASE_" + "PASSWORD"
    password_value = "plain" + "text_password_123456"
    py_file.write_text(
        textwrap.dedent(f"""
            {password_assignment} = "{password_value}"
            """),
        encoding="utf-8",
    )

    errors, warnings = inspect_python_config_code(tmp_path)
    assert any(e.rule_id == "CONF-02" for e in errors), "Phải bắt lỗi CONF-02 khi gán cứng mật khẩu vào biến"


def test_safe_placeholder_assignment_passes(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    py_file = app_dir / "safe_placeholders.py"
    py_file.write_text(
        textwrap.dedent(
            """
            API_KEY = None
            PASSWORD = ""
            SECRET = "***"
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_python_config_code(tmp_path)
    assert not any(e.rule_id == "CONF-02" for e in errors)


def test_fail_fast_missing_in_config_or_main_fails(tmp_path: Path):
    app_dir = tmp_path / "backend" / "platform" / "app"
    app_dir.mkdir(parents=True)
    cfg_file = app_dir / "config.py"
    cfg_file.write_text(
        textwrap.dedent(
            """
            class Settings:
                pass
            """
        ),
        encoding="utf-8",
    )
    main_file = app_dir / "main.py"
    main_file.write_text(
        textwrap.dedent(
            """
            def lifespan():
                pass
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_fail_fast_mechanisms(tmp_path)
    assert any(e.rule_id == "CONF-04" for e in errors), "Phải bắt lỗi CONF-04 khi config/main thiếu validate_startup_config"


def test_insecure_compose_default_fails(tmp_path: Path):
    compose_file = tmp_path / "docker-compose.yml"
    compose_file.write_text(
        textwrap.dedent(
            """
            services:
              db:
                environment:
                  - DB_PASSWORD=${DB_PASSWORD:-123456}
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_compose_defaults(tmp_path)
    assert any(e.rule_id == "CONF-05" for e in errors), "Phải bắt lỗi CONF-05 khi compose file chứa fallback password 123456"


def test_secure_compose_passes(tmp_path: Path):
    compose_file = tmp_path / "docker-compose.yml"
    compose_file.write_text(
        textwrap.dedent(
            """
            services:
              db:
                environment:
                  - DB_PASSWORD=${DB_PASSWORD:?DB_PASSWORD required in .env}
                  - PORT=${DB_PORT:-5432}
            """
        ),
        encoding="utf-8",
    )

    errors, warnings = inspect_compose_defaults(tmp_path)
    assert not any(e.rule_id == "CONF-05" for e in errors)


def test_runtime_validate_startup_config_fails_on_invalid_port():
    from app.config import Settings, validate_startup_config
    s = Settings(pg_port=99999)
    with pytest.raises(RuntimeError, match="Cổng kết nối Postgres không hợp lệ"):
        validate_startup_config(s)


def test_runtime_validate_startup_config_fails_on_inaccessible_workspace():
    from app.config import Settings, validate_startup_config
    s = Settings(workspace_dir="/root/forbidden_inaccessible_path_12345")
    with pytest.raises(RuntimeError, match="CRITICAL CONFIGURATION ERROR: PLATFORM_WORKSPACE_DIR"):
        validate_startup_config(s)


def test_runtime_validate_startup_config_fails_on_production_weak_token(monkeypatch, tmp_path: Path):
    from app.config import Settings, validate_startup_config
    monkeypatch.setenv("PLATFORM_ENV", "production")
    s = Settings(workspace_dir=str(tmp_path), api_token="123456")
    with pytest.raises(RuntimeError, match="không được sử dụng mật khẩu yếu"):
        validate_startup_config(s)

    s2 = Settings(workspace_dir=str(tmp_path), api_token=None)
    with pytest.raises(RuntimeError, match="bắt buộc phải được cấu hình"):
        validate_startup_config(s2)



def test_repo_configuration_has_zero_errors():
    """Toàn bộ repo hiện tại phải có 0 lỗi cấu hình nghiêm trọng."""
    repo_root = Path(__file__).resolve().parent.parent.parent
    errors, warnings = inspect_configuration_quality(repo_root)
    assert len(errors) == 0, f"Repo có lỗi Configuration: {[e.message for e in errors]}"
