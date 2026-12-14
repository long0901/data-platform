from pathlib import Path
import unittest
import importlib.util


ROOT = Path(__file__).parents[2]


def load_gate():
    spec = importlib.util.spec_from_file_location("quality_gate_script", ROOT / ".quality/gate.py")
    module = importlib.util.module_from_spec(spec)
    if spec.loader is None:
        raise RuntimeError("cannot load quality gate")
    spec.loader.exec_module(module)
    return module


class QualityScriptTest(unittest.TestCase):
    def test_quality_script_runs_full_working_tree_gate_with_runtime(self):
        script = ROOT / "quality.sh"
        self.assertTrue(script.exists())
        self.assertTrue(script.stat().st_mode & 0o111)
        content = script.read_text(encoding="utf-8")
        self.assertIn("--working-tree", content)
        self.assertIn("--auto-runtime", content)
        self.assertIn("--phases all", content)

    def test_gate_expands_all_to_exactly_32_phases(self):
        gate = load_gate()
        self.assertEqual(gate._parse_phases("all"), gate.ALL_PHASES)


if __name__ == "__main__":
    unittest.main()
