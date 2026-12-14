import importlib.util
from pathlib import Path
import tempfile
import unittest


QUALITY_ROOT = Path(__file__).parents[1]


def load_gate():
    spec = importlib.util.spec_from_file_location("quality_gate", QUALITY_ROOT / "gate.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module



class FailingOnlyExecutor:
    def __init__(self, failing_binary):
        self.failing_binary = failing_binary
        self.commands = []

    def run(self, command, **kwargs):
        self.commands.append(command)
        command_list = list(command)
        # Check if the command involves the failing binary or tool
        if any(self.failing_binary in str(part) for part in command_list):
            import subprocess
            raise subprocess.CalledProcessError(1, command_list)
        output = ""
        if any("pip-audit" in str(part) for part in command_list):
            ids = [
                line.strip()
                for line in (QUALITY_ROOT / "pip_audit_ignore.txt").read_text(encoding="utf-8").splitlines()
                if line.strip() and not line.strip().startswith("#")
            ]
            output = '{"dependencies": [{"name": "fixture", "version": "0", "vulns": ['
            output += ", ".join(f'{{"id": "{vuln_id}"}}' for vuln_id in ids)
            output += ']}]}'
        elif "audit" in command_list and "npm" in command_list:
            output = '{"metadata": {"vulnerabilities": {"total": 0}}, "vulnerabilities": {}}'
        class DummyCompletedProcess:
            returncode = 0
            stdout = output
            stderr = ""
        return DummyCompletedProcess()


class ScannerContractTest(unittest.TestCase):
    def test_runtime_compose_and_images_do_not_start_quality_tooling(self):
        compose = (QUALITY_ROOT.parent / "docker-compose.yml").read_text(encoding="utf-8").lower()
        runtime_files = [
            QUALITY_ROOT.parent / "Dockerfile",
            QUALITY_ROOT.parent / "backend" / "platform" / "Dockerfile",
            QUALITY_ROOT.parent / "backend" / "platform" / "docker-entrypoint.sh",
            QUALITY_ROOT.parent / "frontend" / "Dockerfile",
        ]
        scanner_names = ("gitleaks", "semgrep", "shellcheck", "pip-audit", "npm audit", "trivy", "ruff")
        self.assertFalse(any(name in compose for name in scanner_names))
        self.assertFalse(any(".quality" in path.read_text(encoding="utf-8").lower() for path in runtime_files))

    def test_quality_dataflow_compose_is_explicitly_opt_in_and_non_restarting(self):
        compose = (QUALITY_ROOT / "compose.dataflow.yml").read_text(encoding="utf-8")
        self.assertIn('profiles: ["quality"]', compose)
        self.assertIn('restart: "no"', compose)

    def test_images_lock_requires_digest_for_every_tool(self):
        gate = load_gate()
        images = gate.load_images_lock(QUALITY_ROOT / "images.lock")
        self.assertTrue({"gitleaks", "semgrep", "trivy", "shellcheck", "pip_audit"} <= images.keys())
        self.assertTrue(all("@sha256:" in value for value in images.values()))

    def test_source_controls_continue_after_first_failure(self):
        gate = load_gate()
        with tempfile.TemporaryDirectory() as worktree_dir:
            Path(worktree_dir, "check.sh").write_text("#!/bin/sh\n", encoding="utf-8")
            fake_candidate = gate.Candidate("a" * 40, Path(worktree_dir))
            executor = FailingOnlyExecutor("gitleaks")
            results = gate.run_source_controls(fake_candidate, executor=executor)
        
        gitleaks_result = next((r for r in results if r["name"] == "gitleaks"), None)
        semgrep_result = next((r for r in results if r["name"] == "semgrep"), None)
        self.assertIsNotNone(gitleaks_result)
        self.assertEqual(gitleaks_result["status"], "failed")
        self.assertIsNotNone(semgrep_result)
        self.assertIn(semgrep_result["status"], {"passed", "failed"})

    def test_default_quality_phases_includes_security_controls(self):
        gate = load_gate()
        phases = set(gate.DEFAULT_QUALITY_PHASES.split(","))
        self.assertTrue({"gitleaks", "semgrep", "shellcheck", "npm-audit", "pip-audit"} <= phases)

    def test_gitleaks_config_declares_custom_secret_rules(self):
        gitleaks_file = QUALITY_ROOT.parent / ".gitleaks.toml"
        self.assertTrue(gitleaks_file.exists(), ".gitleaks.toml must exist")
        content = gitleaks_file.read_text(encoding="utf-8")
        for secret_name in ["aws_access_key", "aws_secret", "api_key", "database_password", "jwt_secret"]:
            self.assertIn(secret_name, content.lower())

    def test_gitleaks_excludes_local_generated_state_from_tree_scan(self):
        content = (QUALITY_ROOT.parent / ".gitleaks.toml").read_text(encoding="utf-8")
        for path in [".env", ".superpowers", "artifacts|cache|state|worktrees", "backend/dlt/\\.dlt"]:
            self.assertIn(path, content)

    def test_gitleaks_uses_current_git_command_and_persists_sarif(self):
        gate = load_gate()
        with tempfile.TemporaryDirectory() as artifacts_dir:
            candidate = gate.Candidate("a" * 40, QUALITY_ROOT.parent)
            executor = FailingOnlyExecutor("never-fail")
            results = gate.run_source_controls(
                candidate,
                executor=executor,
                artifacts_dir=artifacts_dir,
                only_phases=["gitleaks"],
            )

        self.assertEqual(results[0]["status"], "passed")
        gitleaks_command = executor.commands[0]
        image_index = next(i for i, part in enumerate(gitleaks_command) if "gitleaks" in str(part) and ":" in str(part))
        gitleaks_args = gitleaks_command[image_index + 1 :]
        self.assertEqual(gitleaks_args[0], "git")
        self.assertNotIn("detect", gitleaks_args)
        self.assertIn("--report-format", gitleaks_args)
        self.assertIn("sarif", gitleaks_args)
        self.assertIn("--redact=100", gitleaks_args)
        self.assertIn("--report-path", gitleaks_args)
        self.assertIn("/artifacts/gitleaks.sarif", gitleaks_args)
        tree_image_index = next(
            i for i, part in enumerate(executor.commands[1]) if "gitleaks" in str(part) and ":" in str(part)
        )
        tree_args = executor.commands[1][tree_image_index + 1 :]
        self.assertEqual(tree_args[0], "dir")
        self.assertIn("/candidate", tree_args)
        self.assertIn("/artifacts/gitleaks-tree.sarif", tree_args)

    def test_gitleaks_custom_rule_checks_secret_value(self):
        import tomllib

        config = tomllib.loads((QUALITY_ROOT.parent / ".gitleaks.toml").read_text(encoding="utf-8"))
        custom_rule = next(rule for rule in config["rules"] if rule["id"] == "custom-sensitive-secret-assignment")
        self.assertEqual(custom_rule["secretGroup"], 2)
        self.assertIn("['\"]([^'\"", custom_rule["regex"])

    def test_semgrep_command_is_strict_and_persists_sarif(self):
        gate = load_gate()
        with tempfile.TemporaryDirectory() as artifacts_dir:
            candidate = gate.Candidate("a" * 40, QUALITY_ROOT.parent)
            executor = FailingOnlyExecutor("never-fail")
            results = gate.run_source_controls(
                candidate,
                executor=executor,
                artifacts_dir=artifacts_dir,
                only_phases=["semgrep"],
            )

        self.assertEqual(results[0]["status"], "passed")
        command = executor.commands[0]
        image_index = next(i for i, part in enumerate(command) if "semgrep" in str(part) and ":" in str(part))
        args = command[image_index + 1 :]
        self.assertEqual(args[:2], ["semgrep", "scan"])
        self.assertIn("--error", args)
        self.assertIn("--metrics=off", args)
        self.assertIn("--exclude", args)
        self.assertIn(".agents", args)
        self.assertIn("--sarif", args)
        self.assertIn("--sarif-output=/artifacts/semgrep.sarif", args)
        validate_image_index = next(
            i for i, part in enumerate(executor.commands[1]) if "semgrep" in str(part) and ":" in str(part)
        )
        validate_args = executor.commands[1][validate_image_index + 1 :]
        self.assertEqual(validate_args[:2], ["semgrep", "scan"])
        self.assertIn("--validate", validate_args)
        self.assertIn("--metrics=off", validate_args)
        self.assertIn("--no-git-ignore", validate_args)

    def test_shellcheck_command_lints_sh_files_and_persists_json(self):
        gate = load_gate()
        with tempfile.TemporaryDirectory() as artifacts_dir:
            candidate = gate.Candidate("a" * 40, QUALITY_ROOT.parent)
            executor = FailingOnlyExecutor("never-fail")
            results = gate.run_source_controls(
                candidate,
                executor=executor,
                artifacts_dir=artifacts_dir,
                only_phases=["shellcheck"],
            )
            report_path = Path(artifacts_dir) / "shellcheck.json"
            self.assertTrue(report_path.exists())
            self.assertEqual(report_path.read_text(encoding="utf-8"), "[]")

        self.assertEqual(results[0]["status"], "passed")
        command = executor.commands[0]
        image_index = next(i for i, part in enumerate(command) if "shellcheck" in str(part) and ":" in str(part))
        args = command[image_index + 1 :]
        self.assertEqual(args[:1], ["-x"])
        self.assertIn("--format=json1", args)
        self.assertTrue(any(str(arg).startswith("/candidate/") and str(arg).endswith(".sh") for arg in args))
        self.assertIn("/candidate/.githooks/pre-push", args)
        self.assertFalse(any("node_modules" in str(arg) for arg in args))

    def test_dependency_audits_use_strict_thresholds_and_persist_json(self):
        gate = load_gate()
        with tempfile.TemporaryDirectory() as artifacts_dir:
            candidate = gate.Candidate("a" * 40, QUALITY_ROOT.parent)
            executor = FailingOnlyExecutor("never-fail")
            results = gate.run_source_controls(
                candidate,
                executor=executor,
                artifacts_dir=artifacts_dir,
                only_phases=["npm-audit", "pip-audit"],
            )
            self.assertTrue((Path(artifacts_dir) / "npm-audit.json").exists())
            self.assertTrue((Path(artifacts_dir) / "pip-audit.json").exists())

        self.assertEqual([result["status"] for result in results], ["passed", "passed"])
        npm_args = executor.commands[0]
        self.assertIn("--audit-level=low", npm_args)
        self.assertIn("--json", npm_args)
        pip_args = executor.commands[1]
        self.assertIn("--format", pip_args)
        self.assertIn("json", pip_args)
        self.assertIn("--strict", pip_args)
        self.assertNotIn("--ignore-vuln", pip_args)

    def test_semgrep_rules_block_hardcoded_secrets_with_error_severity(self):
        rules_file = QUALITY_ROOT / "semgrep" / "rules.yml"
        self.assertTrue(rules_file.exists(), "semgrep rules.yml must exist")
        import yaml
        data = yaml.safe_load(rules_file.read_text(encoding="utf-8"))
        rule_map = {r["id"]: r for r in data.get("rules", [])}
        self.assertIn("avoid-hardcoded-secret-key-python", rule_map)
        self.assertIn("avoid-hardcoded-secret-key-web", rule_map)
        self.assertEqual(rule_map["avoid-hardcoded-secret-key-python"]["severity"], "ERROR")
        self.assertEqual(rule_map["avoid-hardcoded-secret-key-web"]["severity"], "ERROR")
        self.assertNotIn("pattern-not: yaml.load(...)\n", rules_file.read_text(encoding="utf-8"))

    def test_pip_audit_ignore_file_is_valid(self):
        ignore_file = QUALITY_ROOT / "pip_audit_ignore.txt"
        self.assertTrue(ignore_file.exists(), "pip_audit_ignore.txt must exist")
        lines = [line.strip() for line in ignore_file.read_text(encoding="utf-8").splitlines() if line.strip() and not line.strip().startswith("#")]
        self.assertTrue(len(lines) > 0)
        for line in lines:
            self.assertTrue(line.startswith("PYSEC-") or line.startswith("GHSA-") or line.startswith("CVE-"), f"Invalid vulnerability ID: {line}")


if __name__ == "__main__":
    unittest.main()
