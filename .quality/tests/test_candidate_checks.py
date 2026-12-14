import importlib.util
from pathlib import Path
import unittest


QUALITY_ROOT = Path(__file__).parents[1]


def load_gate():
    spec = importlib.util.spec_from_file_location("quality_gate", QUALITY_ROOT / "gate.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module



class CandidateChecksTest(unittest.TestCase):
    def test_airflow_worker_build_uses_existing_target(self):
        gate = load_gate()
        commands = gate.build_commands_for("a" * 40, QUALITY_ROOT / "worktrees" / ("a" * 12 + "-fake"))
        worker_cmd = commands.get("airflow_worker")
        self.assertIsNotNone(worker_cmd)
        self.assertIn("--target", worker_cmd)
        self.assertIn("worker", worker_cmd)

    def test_candidate_build_commands_cover_all_required_services(self):
        gate = load_gate()
        commands = gate.build_commands_for("a" * 40, QUALITY_ROOT / "worktrees" / ("a" * 12 + "-fake"))
        self.assertTrue({"platform_api", "frontend", "airflow_control", "airflow_worker"} <= set(commands.keys()))


if __name__ == "__main__":
    unittest.main()
