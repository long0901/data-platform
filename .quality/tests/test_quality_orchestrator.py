from __future__ import annotations

import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch


QUALITY_ROOT = Path(__file__).parents[1]
ROOT = QUALITY_ROOT.parent


def load_gate():
    spec = importlib.util.spec_from_file_location("quality_gate_orchestrator", QUALITY_ROOT / "gate.py")
    module = importlib.util.module_from_spec(spec)
    if spec.loader is None:
        raise RuntimeError("cannot load quality gate")
    spec.loader.exec_module(module)
    return module


class RecordingExecutor:
    def __init__(self):
        self.commands = []

    def run(self, command, **_kwargs):
        self.commands.append(list(command))


class QualityOrchestratorTest(unittest.TestCase):
    def test_quality_compose_commands_are_project_scoped_and_portless(self):
        gate = load_gate()
        candidate = gate.Candidate("a" * 40, ROOT)
        with self.subTest("local env file is explicit"):
            with tempfile.TemporaryDirectory() as tmp:
                env_file = Path(tmp) / ".env"
                env_file.write_text("POSTGRES_PASSWORD=test\n", encoding="utf-8")
                start = gate.quality_runtime_command(candidate, "up", env_file)
                stop = gate.quality_runtime_command(candidate, "down", env_file)

        self.assertIn("-p", start)
        self.assertIn("quality-gate-aaaaaaaaaaaa", start)
        self.assertIn(str(QUALITY_ROOT / "compose.runtime.override.yml"), start)
        self.assertIn("--wait", start)
        self.assertIn("down", stop)
        self.assertIn("--volumes", stop)
        override = (QUALITY_ROOT / "compose.runtime.override.yml").read_text(encoding="utf-8")
        self.assertEqual(override.count("ports: !reset []"), 4)

    def test_runtime_lifecycle_always_cleans_up_after_start_failure(self):
        gate = load_gate()

        class FailingExecutor(RecordingExecutor):
            def run(self, command, **kwargs):
                super().run(command, **kwargs)
                if "up" in command:
                    raise RuntimeError("compose failed")

        executor = FailingExecutor()
        with self.assertRaises(RuntimeError):
            gate.start_quality_runtime(gate.Candidate("b" * 40, ROOT), executor)
        self.assertTrue(any("down" in command for command in executor.commands))

    def test_pre_push_selects_all_32_phases_and_enables_runtime(self):
        gate = load_gate()
        calls = []

        def fake_run_gate(commit, phases, artifacts, executor, verbose, auto_runtime):
            calls.append((commit, phases, auto_runtime))
            path = Path(artifacts) / "manifest.json"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('{"phases": []}', encoding="utf-8")
            return path

        with patch.object(gate, "run_gate", side_effect=fake_run_gate):
            gate.run_pre_push("refs/heads/dev " + "a" * 40 + " refs/heads/dev " + "b" * 40 + "\n", ROOT / ".quality" / "artifacts", executor=RecordingExecutor())
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][1], ",".join(gate.ALL_PHASES))
        self.assertTrue(calls[0][2])


if __name__ == "__main__":
    unittest.main()
