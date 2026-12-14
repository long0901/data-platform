import importlib.util
from pathlib import Path
import unittest


QUALITY_ROOT = Path(__file__).parents[1]


def load_gate():
    spec = importlib.util.spec_from_file_location("quality_gate", QUALITY_ROOT / "gate.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class RecordingExecutor:
    def __init__(self):
        self.commands = []

    def run(self, command, **_kwargs):
        self.commands.append(command)


class GateSafetyTest(unittest.TestCase):
    def test_working_tree_candidate_points_at_current_checkout(self):
        gate = load_gate()
        candidate = gate.create_working_tree_candidate(gate.CommandExecutor())
        self.assertEqual(candidate.worktree, gate.ROOT)
        self.assertEqual(len(candidate.sha), 40)

    def test_pre_push_ignores_deletion_and_deduplicates_sha(self):
        gate = load_gate()
        rows = "refs/heads/dev " + "a" * 40 + " refs/heads/dev " + "b" * 40 + "\n"
        rows += "refs/tags/x " + "0" * 40 + " refs/tags/x " + "c" * 40 + "\n"
        rows += "refs/heads/x " + "a" * 40 + " refs/heads/x " + "0" * 40 + "\n"

        self.assertEqual(gate.parse_pre_push(rows), ["a" * 40])

    def test_protected_name_cannot_enter_cleanup(self):
        gate = load_gate()
        executor = RecordingExecutor()

        self.assertFalse(
            gate.safe_cleanup(
                gate.RunResources("r", "dwh", "quality_airflow_x", ()), executor
            )
        )
        self.assertEqual(executor.commands, [])

    def test_generated_names_are_run_scoped_and_only_quality_names_are_accepted(self):
        gate = load_gate()

        resources = gate.create_run_resources("a" * 40, "42")

        self.assertEqual(resources.data_db, "quality_data_" + "a" * 12 + "_42")
        self.assertEqual(resources.airflow_db, "quality_airflow_" + "a" * 12 + "_42")
        self.assertTrue(gate.is_safe_database_name(resources.data_db))
        self.assertFalse(gate.is_safe_database_name("quality_data_" + "a" * 11 + "_42"))
        self.assertFalse(gate.is_safe_database_name("template0"))

    def test_cleanup_drops_only_fully_valid_recorded_resources(self):
        gate = load_gate()
        executor = RecordingExecutor()
        resources = gate.create_run_resources("a" * 40, "42")

        self.assertTrue(gate.safe_cleanup(resources, executor))

        commands = "\n".join(" ".join(command) for command in executor.commands)
        self.assertIn('DROP DATABASE IF EXISTS "quality_data_' + "a" * 12 + '_42" WITH (FORCE);', commands)
        self.assertIn('DROP DATABASE IF EXISTS "quality_airflow_' + "a" * 12 + '_42" WITH (FORCE);', commands)
        self.assertNotIn(" dwh", commands)

    def test_cleanup_refuses_a_ledger_missing_generated_roles(self):
        gate = load_gate()
        executor = RecordingExecutor()
        run_id = "a" * 12 + "_42"

        self.assertFalse(
            gate.safe_cleanup(
                gate.RunResources(
                    run_id,
                    f"quality_data_{run_id}",
                    f"quality_airflow_{run_id}",
                    (),
                ),
                executor,
            )
        )
        self.assertEqual(executor.commands, [])


if __name__ == "__main__":
    unittest.main()
