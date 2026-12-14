import importlib.util
import json
from pathlib import Path
import unittest


QUALITY_ROOT = Path(__file__).parents[1]
ROOT = QUALITY_ROOT.parent


def load_gate():
    spec = importlib.util.spec_from_file_location("quality_gate", QUALITY_ROOT / "gate.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class HookAndEvidenceTest(unittest.TestCase):
    def test_hook_delegates_without_build_logic(self):
        hook_path = ROOT / ".githooks" / "pre-push"
        hook = hook_path.read_text(encoding="utf-8") if hook_path.exists() else ""
        self.assertIn('exec python3 "$repo_root/.quality/gate.py" pre-push "$@"', hook)
        self.assertNotIn("docker build", hook)

    def test_manifest_redacts_secret_and_failing_dependency_skip_is_nonzero(self):
        gate = load_gate()
        manifest = gate.make_manifest(
            commit="a" * 40,
            candidate=gate.Candidate("a" * 40, Path("/tmp/fake")),
            phases=[gate.PhaseResult("build", "failed"), gate.PhaseResult("unit", "skipped")],
            resources=gate.create_run_resources("a" * 40, "123"),
            cleanup={"worktree_removed": True},
            extra={"password": "super-secret"},
        )
        self.assertNotIn("super-secret", json.dumps(manifest))
        summary = gate.summarize([gate.PhaseResult("build", "failed"), gate.PhaseResult("unit", "skipped")])
        self.assertEqual(summary.exit_code, 1)


if __name__ == "__main__":
    unittest.main()
