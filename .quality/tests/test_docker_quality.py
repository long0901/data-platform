"""Unit tests cho Docker & Infrastructure Quality Inspector (.quality/docker_quality.py)."""
from __future__ import annotations

import pathlib
import tempfile
import unittest

import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from docker_quality import (
    inspect_docker_quality,
    validate_compose_file,
    validate_dockerfile,
)


class DockerQualityInspectorTest(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp_dir.name)

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_dockerfile_flags_latest_tag_and_unpinned_base(self):
        df = self.root / "Dockerfile.bad"
        df.write_text("FROM python:latest\nWORKDIR /app\nUSER app\n", encoding="utf-8")
        errors = validate_dockerfile(df)
        self.assertTrue(any("latest" in e for e in errors))

        df_unpinned = self.root / "Dockerfile.unpinned"
        df_unpinned.write_text("FROM python\nWORKDIR /app\nUSER app\n", encoding="utf-8")
        errors_unpinned = validate_dockerfile(df_unpinned)
        self.assertTrue(any("không có version tag" in e for e in errors_unpinned))

    def test_dockerfile_flags_copy_env_and_hardcoded_env_secret(self):
        df = self.root / "Dockerfile.secret"
        df.write_text(
            "FROM python:3.13-slim\n"
            "COPY .env /app/.env\n"
            "ENV POSTGRES_PASSWORD=myplaintextpassword\n"
            "USER app\n",
            encoding="utf-8",
        )
        errors = validate_dockerfile(df)
        self.assertTrue(any(".env" in e for e in errors))
        self.assertTrue(any("POSTGRES_PASSWORD" in e for e in errors))

    def test_dockerfile_flags_apt_install_without_cleanup(self):
        df = self.root / "Dockerfile.apt"
        df.write_text(
            "FROM python:3.13-slim\n"
            "RUN apt-get update && apt-get install curl\n"
            "USER app\n",
            encoding="utf-8",
        )
        errors = validate_dockerfile(df)
        self.assertTrue(any("--no-install-recommends" in e for e in errors))
        self.assertTrue(any("rm -rf /var/lib/apt/lists/*" in e for e in errors))

    def test_dockerfile_accepts_clean_multi_stage_and_non_root(self):
        df = self.root / "Dockerfile.good"
        df.write_text(
            "FROM python:3.13.15-slim-bookworm AS base\n"
            "RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*\n"
            "RUN useradd -u 10001 platform\n"
            "USER platform\n",
            encoding="utf-8",
        )
        errors = validate_dockerfile(df)
        self.assertEqual(errors, [])

    def test_compose_flags_public_database_port_exposure(self):
        cf = self.root / "docker-compose.yml"
        cf.write_text(
            "services:\n"
            "  postgres:\n"
            "    image: postgres:18\n"
            "    ports:\n"
            "      - '5432:5432'\n"
            "    healthcheck:\n"
            "      test: ['CMD', 'pg_isready']\n"
            "    mem_limit: 1024m\n",
            encoding="utf-8",
        )
        errors = validate_compose_file(cf)
        self.assertTrue(any("Cấm expose database port" in e for e in errors))

    def test_compose_flags_privileged_containers(self):
        cf = self.root / "docker-compose.yml"
        cf.write_text(
            "services:\n"
            "  app:\n"
            "    image: app:1.0.0\n"
            "    privileged: true\n",
            encoding="utf-8",
        )
        errors = validate_compose_file(cf)
        self.assertTrue(any("privileged: true" in e for e in errors))

    def test_compose_flags_missing_healthcheck_or_limits_on_core_services(self):
        cf = self.root / "docker-compose.yml"
        cf.write_text(
            "services:\n"
            "  postgres:\n"
            "    image: postgres:18\n"
            "    ports:\n"
            "      - '127.0.0.1:15432:5432'\n",
            encoding="utf-8",
        )
        errors = validate_compose_file(cf)
        self.assertTrue(any("healthcheck" in e for e in errors))
        self.assertTrue(any("mem_limit" in e for e in errors))

    def test_compose_flags_raw_password_in_environment(self):
        cf = self.root / "docker-compose.yml"
        cf.write_text(
            "services:\n"
            "  postgres:\n"
            "    image: postgres:18\n"
            "    environment:\n"
            "      POSTGRES_PASSWORD: myliteralpassword\n"
            "    healthcheck:\n"
            "      test: ['CMD', 'pg_isready']\n"
            "    mem_limit: 1024m\n",
            encoding="utf-8",
        )
        errors = validate_compose_file(cf)
        self.assertTrue(any("POSTGRES_PASSWORD" in e for e in errors))

    def test_compose_flags_latest_tag_or_unpinned_image(self):
        cf = self.root / "docker-compose.yml"
        cf.write_text(
            "services:\n"
            "  postgres:\n"
            "    image: postgres:latest\n",
            encoding="utf-8",
        )
        errors = validate_compose_file(cf)
        self.assertTrue(any("tag ':latest'" in e for e in errors))

        cf_unpinned = self.root / "docker-compose.yml"
        cf_unpinned.write_text(
            "services:\n"
            "  redis:\n"
            "    image: redis\n",
            encoding="utf-8",
        )
        errors_unpinned = validate_compose_file(cf_unpinned)
        self.assertTrue(any("không có version tag pinned" in e for e in errors_unpinned))

    def test_repository_dockerfiles_and_compose_pass_cleanly(self):
        repo_root = pathlib.Path(__file__).parents[2]
        code, issues = inspect_docker_quality(repo_root, strict=True)
        self.assertEqual(issues, [])
        self.assertEqual(code, 0)


if __name__ == "__main__":
    unittest.main()
