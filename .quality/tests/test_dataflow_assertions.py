import importlib.util
from pathlib import Path
import unittest


QUALITY_ROOT = Path(__file__).parents[1]


def load_gate():
    spec = importlib.util.spec_from_file_location("quality_gate", QUALITY_ROOT / "gate.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class DataflowAssertionsTest(unittest.TestCase):
    def test_fixture_requires_expected_raw_and_mart_values(self):
        gate = load_gate()
        self.assertEqual(gate.assert_fixture_dataflow(20, 8, 20, "1040.00"), [])
        failures = gate.assert_fixture_dataflow(20, 8, 20, "0.00")
        self.assertTrue(len(failures) > 0)
        self.assertIn("mart revenue", failures[0])


if __name__ == "__main__":
    unittest.main()
