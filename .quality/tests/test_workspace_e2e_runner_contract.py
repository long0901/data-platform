from pathlib import Path
import unittest


QUALITY_ROOT = Path(__file__).parents[1]
ROOT = QUALITY_ROOT.parent


class WorkspaceE2ERunnerContractTest(unittest.TestCase):
    def test_quality_mode_is_explicit_and_keeps_isolated_ports(self):
        script = (ROOT / "scripts" / "run-workspace-e2e.sh").read_text(encoding="utf-8")
        self.assertIn("WORKSPACE_E2E_QUALITY_MODE:-0", script)
        self.assertIn('e2e_api_url="http://127.0.0.1:8110"', script)
        self.assertIn('e2e_web_url="http://127.0.0.1:3110"', script)


if __name__ == "__main__":
    unittest.main()
