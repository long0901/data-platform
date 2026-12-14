import importlib.util
from pathlib import Path
import unittest


QUALITY_ROOT = Path(__file__).parents[1]


def load_gate():
    spec = importlib.util.spec_from_file_location("quality_gate", QUALITY_ROOT / "gate.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_sql(filename):
    path = QUALITY_ROOT / "sql" / filename
    return path.read_text(encoding="utf-8") if path.exists() else ""


class QualityDatabaseContractTest(unittest.TestCase):
    def test_quality_bootstrap_uses_identifiers_and_no_live_dwh_connection(self):
        sql = load_sql("bootstrap_quality_data.sql")
        self.assertIn(':"quality_data_db"', sql)
        self.assertNotIn(r"\connect dwh", sql)
        self.assertIn('CREATE SCHEMA raw AUTHORIZATION :"quality_dlt_role"', sql)


if __name__ == "__main__":
    unittest.main()
