import importlib.util
from pathlib import Path
import unittest


QUALITY_ROOT = Path(__file__).parents[1]
MATRIX_DATABASES = ("postgres", "dwh", "airflow", "metabase")
MATRIX_ROLES = (
    "PUBLIC",
    "airflow_user",
    "dlt_user",
    "dbt_user",
    "bi_user",
    "platform_user",
    "monitoring_user",
    "quality_probe",
)
REQUIRED_CONNECT = {
    ("dwh", "dlt_user"),
    ("dwh", "dbt_user"),
    ("dwh", "bi_user"),
    ("dwh", "platform_user"),
    ("dwh", "monitoring_user"),
    ("airflow", "airflow_user"),
}


def load_sql(name):
    return (QUALITY_ROOT / "sql" / name).read_text()


def load_gate():
    spec = importlib.util.spec_from_file_location("quality_gate", QUALITY_ROOT / "gate.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def acl_matrix(*, missing=(), overrides=None):
    overrides = overrides or {}
    return "\n".join(
        f"{database}|{role}|{overrides.get((database, role), 't' if (database, role) in REQUIRED_CONNECT else 'f')}"
        for database in MATRIX_DATABASES
        for role in MATRIX_ROLES
        if (database, role) not in missing
    )


class PostgresAclContractTest(unittest.TestCase):
    def test_protected_database_policy_denies_public_and_quality_roles(self):
        sql = load_sql("harden_shared_postgres.sql")

        self.assertIn("REVOKE CONNECT, TEMPORARY ON DATABASE dwh FROM PUBLIC;", sql)
        self.assertIn(
            "GRANT CONNECT, TEMPORARY ON DATABASE dwh TO dlt_user, dbt_user",
            sql,
        )

    def test_bootstrap_refuses_when_acl_verification_has_any_failure(self):
        gate = load_gate()

        self.assertEqual(
            gate.verify_protected_acl(
                lambda _sql: acl_matrix(overrides={("dwh", "PUBLIC"): "CONNECT"})
            ),
            ["dwh: PUBLIC still has CONNECT"],
        )

    def test_acl_verification_accepts_required_roles_and_denies_quality_probe(self):
        gate = load_gate()

        self.assertEqual(gate.verify_protected_acl(lambda _sql: acl_matrix()), [])

    def test_acl_verification_reports_quality_probe_access(self):
        gate = load_gate()

        self.assertEqual(
            gate.verify_protected_acl(
                lambda _sql: acl_matrix(overrides={("metabase", "quality_probe"): "t"})
            ),
            ["metabase: quality_probe still has CONNECT"],
        )

    def test_acl_verification_fails_closed_when_a_denied_role_result_is_missing(self):
        gate = load_gate()

        self.assertEqual(
            gate.verify_protected_acl(lambda _sql: acl_matrix(missing={("postgres", "dbt_user")})),
            ["postgres: dbt_user CONNECT result is missing"],
        )

    def test_privilege_matrix_sql_emits_every_role_the_verifier_requires(self):
        gate = load_gate()
        query = gate._privilege_matrix_sql()

        self.assertEqual(
            gate.MATRIX_ROLES,
            ("PUBLIC", *gate.APPLICATION_ROLES, gate.QUALITY_PROBE_ROLE),
        )
        self.assertIn("d.datname || '|PUBLIC|'", query)
        self.assertIn("a.grantee = 0", query)
        for role in gate.APPLICATION_ROLES + (gate.QUALITY_PROBE_ROLE,):
            self.assertIn(repr(role), query)
