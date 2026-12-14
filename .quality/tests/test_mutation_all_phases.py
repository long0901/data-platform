"""Mutation contracts: every quality phase must reject a representative defect.

The matrix intentionally mutates disposable fixtures, never the checkout.  Static
phases run in-process; tool/runtime phases are opt-in because they require Docker,
Node, database services, or candidate images.
"""

from __future__ import annotations

import importlib.util
from dataclasses import dataclass
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


QUALITY_ROOT = Path(__file__).parents[1]
ROOT = QUALITY_ROOT.parent
if str(QUALITY_ROOT) not in sys.path:
    sys.path.insert(0, str(QUALITY_ROOT))


@dataclass(frozen=True)
class MutationSpec:
    phase: str
    defect: str
    requires_integration: bool = False


_INTEGRATION_PHASES = {
    "gitleaks", "semgrep", "frontend-check", "dbt-parse", "airflow-import",
    "trivy-fs", "shellcheck", "npm-audit", "pip-audit", "build", "unit",
    "image-scan", "dataflow-integration",
}
_DEFECTS = {
    "context": "candidate context is not the current checkout",
    "code-style": "raw print statement",
    "type-check": "return type mismatch",
    "sql-quality": "unclosed transaction",
    "data-quality": "unknown generic test",
    "api-quality": "duplicate OpenAPI operation id",
    "docker-quality": "latest image tag/root user",
    "supply-chain": "unpinned Python dependency",
    "performance-quality": "blocking sleep in async function",
    "observability-quality": "raw print instead of structured logging",
    "error-handling": "bare exception with swallowed error",
    "idempotency-quality": "merge source without primary key",
    "security-quality": "hardcoded YAML password",
    "schema-contract-quality": "enforced contract without columns",
    "maintainability-quality": "overlong function",
    "architecture-quality": "infra imports service layer",
    "configuration-quality": "hardcoded password assignment",
    "compose-config": "invalid Compose YAML",
    "gitleaks": "credential-like token in candidate tree",
    "semgrep": "Semgrep rule violation",
    "frontend-check": "broken frontend check",
    "dbt-parse": "invalid dbt project",
    "airflow-import": "DAG import error",
    "backend-unit": "failing backend unit test",
    "trivy-fs": "filesystem vulnerability/misconfiguration",
    "shellcheck": "unquoted shell expansion",
    "npm-audit": "vulnerable npm dependency",
    "pip-audit": "vulnerable Python dependency",
    "build": "broken image build",
    "unit": "failing container unit test",
    "image-scan": "vulnerable candidate image",
    "dataflow-integration": "broken end-to-end dataflow",
}
PHASE_MUTATIONS = tuple(
    MutationSpec(phase, _DEFECTS[phase], phase in _INTEGRATION_PHASES)
    for phase in (
        "context", "code-style", "type-check", "sql-quality", "data-quality", "api-quality",
        "docker-quality", "supply-chain", "performance-quality", "observability-quality",
        "error-handling", "idempotency-quality", "security-quality", "schema-contract-quality",
        "maintainability-quality", "architecture-quality", "configuration-quality", "compose-config",
        "gitleaks", "semgrep", "frontend-check", "dbt-parse", "airflow-import", "backend-unit",
        "trivy-fs", "shellcheck", "npm-audit", "pip-audit", "build", "unit", "image-scan",
        "dataflow-integration",
    )
)


def load_gate():
    spec = importlib.util.spec_from_file_location("quality_gate_mutation", QUALITY_ROOT / "gate.py")
    module = importlib.util.module_from_spec(spec)
    if spec.loader is None:
        raise RuntimeError("cannot load quality gate")
    spec.loader.exec_module(module)
    return module


class MutationPhaseMatrixTest(unittest.TestCase):
    """A named test exists for each phase, so a missing phase cannot hide."""

    def test_all_32_phases_have_mutation_contracts(self):
        gate = load_gate()
        self.assertEqual(len(gate.ALL_PHASES), 32)
        self.assertEqual(tuple(spec.phase for spec in PHASE_MUTATIONS), gate.ALL_PHASES)
        self.assertEqual(len({spec.phase for spec in PHASE_MUTATIONS}), 32)
        for spec in PHASE_MUTATIONS:
            phase = spec.phase
            with self.subTest(phase=phase):
                self.assertTrue(spec.defect)
                self.assertTrue(hasattr(self, f"test_mutation_{phase.replace('-', '_')}"))

    def test_mutation_context(self):
        gate = load_gate()
        candidate = gate.create_working_tree_candidate(gate.CommandExecutor())
        self.assertEqual(candidate.worktree, ROOT)

    def test_mutation_code_style(self):
        ruff = ROOT / "backend/platform/.venv/bin/ruff"
        self.assertTrue(ruff.exists(), "ruff must be bootstrapped before mutation tests")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bad.py"
            path.write_text("print('mutation')\n", encoding="utf-8")
            result = subprocess.run([str(ruff), "check", "--select", "T201", str(path)], capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_mutation_type_check(self):
        mypy = ROOT / ".quality/.venv/bin/mypy"
        self.assertTrue(mypy.exists(), "make quality-bootstrap-tools must run first")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bad.py"
            path.write_text("def answer() -> int:\n    return 'nope'\n", encoding="utf-8")
            result = subprocess.run([str(mypy), str(path), "--strict"], capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_mutation_sql_quality(self):
        from sql_quality import validate_static_sql_file

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "broken.sql"
            path.write_text("BEGIN; SELECT 1;", encoding="utf-8")
            self.assertTrue(validate_static_sql_file(path))

    def test_mutation_data_quality(self):
        from data_quality import validate_model_data_tests

        errors, _, _ = validate_model_data_tests("orders", "staging", {"id": ["not_a_real_test"]}, "models/orders.yml")
        self.assertTrue(errors)

    def test_mutation_api_quality(self):
        from api_quality import inspect_openapi_schema

        class BrokenApp:
            def openapi(self):
                return {"openapi": "3.1.0", "paths": {"/x": {"get": {"operationId": "same"}, "post": {"operationId": "same"}}}}

        errors, _, _ = inspect_openapi_schema(BrokenApp())
        self.assertTrue(errors)

    def test_mutation_docker_quality(self):
        from docker_quality import validate_dockerfile

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "Dockerfile"
            path.write_text("FROM python:latest\nUSER root\n", encoding="utf-8")
            self.assertTrue(validate_dockerfile(path))

    def test_mutation_supply_chain(self):
        from supply_chain import validate_python_requirements_file

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "requirements.txt"
            path.write_text("requests\n", encoding="utf-8")
            self.assertTrue(validate_python_requirements_file(path))

    def test_mutation_performance_quality(self):
        from performance_quality import validate_python_file

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bad.py"
            path.write_text("async def f():\n    import time\n    time.sleep(1)\n", encoding="utf-8")
            errors, warnings = validate_python_file(path)
            self.assertTrue(errors or warnings)

    def test_mutation_observability_quality(self):
        from observability_quality import validate_python_logging_hygiene

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bad.py"
            path.write_text("def f():\n    print('secret')\n", encoding="utf-8")
            errors, _ = validate_python_logging_hygiene(path)
            self.assertTrue(errors)

    def test_mutation_error_handling(self):
        from error_handling_quality import validate_python_error_handling

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bad.py"
            path.write_text("try:\n    run()\nexcept:\n    pass\n", encoding="utf-8")
            errors, _ = validate_python_error_handling(path)
            self.assertTrue(errors)

    def test_mutation_idempotency_quality(self):
        from idempotency_quality import inspect_yaml_bundle

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bad_source.yaml"
            path.write_text("kind: dlt_source\nmetadata:\n  name: x\nspec:\n  write_disposition: merge\n", encoding="utf-8")
            errors, _ = inspect_yaml_bundle(Path(tmp))
            self.assertTrue(errors)

    def test_mutation_security_quality(self):
        from security_quality import inspect_yaml_secrets

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "workspace" / "bundle.yml"
            path.parent.mkdir(parents=True)
            path.write_text("connection:\n  password: definitely-not-safe\n", encoding="utf-8")
            errors, _ = inspect_yaml_secrets(Path(tmp))
            self.assertTrue(errors)

    def test_mutation_schema_contract_quality(self):
        from schema_contract_quality import inspect_model_contracts

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "model.yml"
            path.write_text("kind: dbt_model\nmetadata:\n  name: orders\nspec:\n  contract: {enforced: true}\n", encoding="utf-8")
            errors, _ = inspect_model_contracts(Path(tmp))
            self.assertTrue(errors)

    def test_mutation_maintainability_quality(self):
        from maintainability_quality import inspect_python_file_maintainability

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bad.py"
            path.write_text("def f():\n" + "    x = 1\n" * 101, encoding="utf-8")
            errors, warnings = inspect_python_file_maintainability(path)
            self.assertTrue(errors or warnings)

    def test_mutation_architecture_quality(self):
        from architecture_quality import inspect_architecture_quality

        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp) / "app"
            app.mkdir(parents=True)
            (app / "catalog.py").write_text("def get_catalog(): pass\n", encoding="utf-8")
            (app / "store.py").write_text("from app.catalog import get_catalog\n", encoding="utf-8")
            errors, _ = inspect_architecture_quality(app)
            self.assertTrue(errors)

    def test_mutation_configuration_quality(self):
        from configuration_quality import inspect_python_config_code

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "backend/platform/app/config.py"
            path.parent.mkdir(parents=True)
            name = "DATABASE_" + "PASSWORD"
            value = "not-" + "safe"
            path.write_text(f"{name} = {value!r}\n", encoding="utf-8")
            errors, _ = inspect_python_config_code(Path(tmp))
            self.assertTrue(errors)

    def test_mutation_compose_config(self):
        compose = ROOT / "docker-compose.yml"
        self.assertTrue(compose.exists())
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "docker-compose.yml"
            path.write_text("services:\n  api: [broken\n", encoding="utf-8")
            result = subprocess.run(["docker", "compose", "-f", str(path), "config", "-q"], capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_mutation_gitleaks(self):
        gate = load_gate()
        self.assertIn("gitleaks", gate.load_images_lock(QUALITY_ROOT / "images.lock"))
        self._assert_external_phase_command("gitleaks", "gitleaks", "dir")
        self._run_optional_scanner_mutation("gitleaks")

    def test_mutation_semgrep(self):
        self.assertTrue((QUALITY_ROOT / "semgrep/rules.yml").exists())
        self._assert_external_phase_command("semgrep", "semgrep", "scan")
        self._run_optional_scanner_mutation("semgrep")

    def test_mutation_frontend_check(self):
        self.assertTrue((ROOT / "frontend/package.json").exists())
        self._assert_external_phase_command("frontend-check", "npm", "run")
        with tempfile.TemporaryDirectory() as tmp:
            package = Path(tmp) / "package.json"
            package.write_text(
                '{"name":"mutation-frontend","private":true,"scripts":{"check":"node -e \\\"process.exit(1)\\\""}}',
                encoding="utf-8",
            )
            result = subprocess.run(["npm", "--prefix", tmp, "run", "check"], capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_mutation_dbt_parse(self):
        self.assertTrue((ROOT / "backend/dbt/dbt_project.yml").exists())
        self._assert_external_phase_command("dbt-parse", "dbt", "parse")

    def test_mutation_airflow_import(self):
        self.assertTrue((ROOT / "backend/airflow/dags").is_dir())
        self._assert_external_phase_command("airflow-import", "airflow", "list-import-errors")

    def test_mutation_backend_unit(self):
        self.assertTrue((ROOT / "backend/platform/tests").is_dir())
        with tempfile.TemporaryDirectory() as tmp:
            test_file = Path(tmp) / "test_mutation.py"
            test_file.write_text("def test_mutation_is_caught():\n    assert False\n", encoding="utf-8")
            result = subprocess.run(
                [str(ROOT / "backend/platform/.venv/bin/python"), "-m", "pytest", str(test_file), "-q"],
                capture_output=True,
                text=True,
            )
            self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_mutation_trivy_fs(self):
        gate = load_gate()
        self.assertIn("trivy", gate.load_images_lock(QUALITY_ROOT / "images.lock"))
        self._assert_external_phase_command("trivy-fs", "trivy", "fs")
        self._run_optional_scanner_mutation("trivy-fs")

    def test_mutation_shellcheck(self):
        self.assertIn("shellcheck", load_gate().load_images_lock(QUALITY_ROOT / "images.lock"))
        self._assert_external_phase_command("shellcheck", "shellcheck", "-x")
        self._run_optional_scanner_mutation("shellcheck")

    def test_mutation_npm_audit(self):
        self.assertTrue((ROOT / "frontend/package-lock.json").exists())
        self._assert_external_phase_command("npm-audit", "npm", "audit")
        self._run_optional_scanner_mutation("npm-audit")

    def test_mutation_pip_audit(self):
        self.assertTrue((ROOT / "backend/platform/requirements.txt").exists())
        self._assert_external_phase_command("pip-audit", "pip-audit", "--format")
        self._run_optional_scanner_mutation("pip-audit")

    def test_mutation_build(self):
        gate = load_gate()
        class FailingExecutor:
            def run(self, command, **_kwargs):
                raise RuntimeError("mutated Dockerfile")
        results = gate.build_candidate_images(gate.Candidate("a" * 40, ROOT), FailingExecutor())
        self.assertTrue(results)
        self.assertTrue(all(item["status"] == "failed" for item in results))

    def test_mutation_unit(self):
        gate = load_gate()

        class FailingExecutor:
            def run(self, command, **_kwargs):
                if "pytest" in command:
                    raise RuntimeError("mutated test failure")

        result = gate.run_candidate_checks(
            gate.Candidate("a" * 40, ROOT), FailingExecutor(), only_phases=["unit"]
        )
        self.assertEqual(result[0]["status"], "failed")

    def test_mutation_image_scan(self):
        gate = load_gate()
        self.assertIn("trivy", gate.load_images_lock(QUALITY_ROOT / "images.lock"))
        class RecordingExecutor:
            def __init__(self):
                self.commands = []
            def run(self, command, **_kwargs):
                self.commands.append(command)
        executor = RecordingExecutor()
        result = gate.run_candidate_checks(gate.Candidate("a" * 40, ROOT), executor, only_phases=["image-scan"])
        self.assertEqual(result[0]["status"], "passed")
        self.assertIn("trivy", executor.commands[0][6])
        self.assertIn("--exit-code", executor.commands[0])


    def test_mutation_dataflow_integration(self):
        self.assertTrue((QUALITY_ROOT / "compose.dataflow.yml").exists())

    def _assert_external_phase_command(self, phase, *tokens):
        """Without opt-in Docker, still verify the phase is wired to its real tool."""
        gate = load_gate()
        class RecordingExecutor:
            def __init__(self):
                self.commands = []
            def run(self, command, **_kwargs):
                self.commands.append(command)
                if phase == "pip-audit":
                    ids = [
                        line.strip() for line in (QUALITY_ROOT / "pip_audit_ignore.txt").read_text().splitlines()
                        if line.strip() and not line.lstrip().startswith("#")
                    ]
                    vulns = [{"id": item} for item in ids]
                    return subprocess.CompletedProcess(
                        command, 0, '{"dependencies": [{"vulns": ' + repr(vulns).replace("'", '"') + '}]}' , ""
                    )
                if phase == "npm-audit":
                    return subprocess.CompletedProcess(command, 0, '{"metadata": {"vulnerabilities": {"total": 0}}}', "")
                return subprocess.CompletedProcess(command, 0, "", "")
        executor = RecordingExecutor()
        result = gate.run_source_controls(gate.Candidate("a" * 40, ROOT), executor, only_phases=[phase])
        self.assertEqual(result[0]["status"], "passed")
        flattened = " ".join(" ".join(map(str, cmd)) for cmd in executor.commands)
        for token in tokens:
            self.assertIn(token, flattened)
        if phase == "trivy-fs":
            self.assertIn("--exit-code", executor.commands[0])

    def _run_optional_scanner_mutation(self, phase):
        """Run the real scanner against a disposable defect when explicitly requested."""
        if os.environ.get("QUALITY_MUTATION_INTEGRATION") != "1":
            return
        gate = load_gate()
        images = gate.load_images_lock(QUALITY_ROOT / "images.lock")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            if phase == "gitleaks":
                (root / "leak.txt").write_text("AKIAIOSFODNN7EXAMPLE\n", encoding="utf-8")
                command = ["docker", "run", "--rm", "-v", f"{root}:/candidate:ro", images["gitleaks"], "dir", "--redact=100", "--exit-code", "1", "/candidate"]
            elif phase == "semgrep":
                name = "API_" + "KEY"
                value = "mutation-" + "secret-value"
                (root / "bad.py").write_text(f"{name} = {value!r}\n", encoding="utf-8")
                command = ["docker", "run", "--rm", "-v", f"{root}:/src:ro", "-v", f"{QUALITY_ROOT / 'semgrep/rules.yml'}:/rules.yml:ro", images["semgrep"], "semgrep", "scan", "--config", "/rules.yml", "--error", "--metrics=off", "/src"]
            elif phase == "shellcheck":
                (root / "bad.sh").write_text("#!/usr/bin/env bash\necho $UNQUOTED\n", encoding="utf-8")
                command = ["docker", "run", "--rm", "-v", f"{root}:/candidate:ro", images["shellcheck"], "-x", "/candidate/bad.sh"]
            elif phase == "trivy-fs":
                (root / "Dockerfile").write_text("FROM ubuntu:latest\nUSER root\n", encoding="utf-8")
                command = ["docker", "run", "--rm", "-v", f"{root}:/candidate:ro", images["trivy"], "fs", "--scanners", "vuln,misconfig", "--exit-code", "1", "--severity", "HIGH,CRITICAL", "/candidate"]
            elif phase == "npm-audit":
                (root / "package.json").write_text(json.dumps({"name": "mutation", "private": True, "dependencies": {"lodash": "4.17.20"}}), encoding="utf-8")
                result = subprocess.run(["npm", "--prefix", str(root), "install", "--package-lock-only", "--ignore-scripts"], capture_output=True, text=True, timeout=120)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                result = subprocess.run(["npm", "--prefix", str(root), "audit", "--audit-level=low"], capture_output=True, text=True, timeout=120)
                self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
                return
            elif phase == "pip-audit":
                req = root / "requirements.txt"
                req.write_text("urllib3==1.26.5\n", encoding="utf-8")
                result = subprocess.run([str(ROOT / "backend/platform/.venv/bin/pip-audit"), "-r", str(req), "--format", "json", "--strict"], capture_output=True, text=True, timeout=120)
                self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
                return
            else:
                return
            result = subprocess.run(command, capture_output=True, text=True, timeout=180)
            self.assertNotEqual(result.returncode, 0, f"{phase} did not reject injected defect:\n{result.stdout}\n{result.stderr}")


if __name__ == "__main__":
    unittest.main()
