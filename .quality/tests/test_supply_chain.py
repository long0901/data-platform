"""Unit tests cho Dependency & Supply Chain Quality Inspector (.quality/supply_chain.py)."""
from __future__ import annotations

import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from supply_chain import (
    inspect_supply_chain,
    is_permissive_license,
    validate_node_package_manifests,
    validate_python_requirements_file,
)


class SupplyChainInspectorTest(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp_dir.name)

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_is_permissive_license(self):
        # Permissive licenses
        self.assertTrue(is_permissive_license("MIT"))
        self.assertTrue(is_permissive_license("Apache-2.0"))
        self.assertTrue(is_permissive_license("BSD-3-Clause"))
        self.assertTrue(is_permissive_license("0BSD"))
        self.assertTrue(is_permissive_license("ISC"))

        # Dual licenses with permissive option
        self.assertTrue(is_permissive_license("(MIT OR GPL-3.0-or-later)"))
        self.assertTrue(is_permissive_license("Apache-2.0 AND MIT"))

        # Banned strong copyleft
        self.assertFalse(is_permissive_license("AGPL-3.0"))
        self.assertFalse(is_permissive_license("AGPL-3.0-only"))
        self.assertFalse(is_permissive_license("GPL-3.0"))

    def test_python_requirements_flags_unpinned_and_http_index(self):
        req = self.root / "requirements.txt"
        req.write_text(
            "--extra-index-url http://insecure.internal.repo/simple\n"
            "fastapi\n"
            "uvicorn==*\n",
            encoding="utf-8",
        )
        errors = validate_python_requirements_file(req)
        self.assertTrue(any("HTTP không mã hóa" in e for e in errors))
        self.assertTrue(any("fastapi" in e and "không có version constraint" in e for e in errors))
        self.assertTrue(any("wildcard trần" in e for e in errors))

    def test_python_requirements_accepts_pinned_and_operators(self):
        req = self.root / "requirements.txt"
        req.write_text(
            "fastapi==0.115.*\n"
            "uvicorn[standard]==0.30.6\n"
            "pydantic>=2.9.0\n"
            "pyyaml~=6.0.2\n",
            encoding="utf-8",
        )
        errors = validate_python_requirements_file(req)
        self.assertEqual(errors, [])

    def test_node_manifests_flags_missing_private_and_star_version(self):
        frontend = self.root / "frontend"
        frontend.mkdir()
        (frontend / "package.json").write_text(
            json.dumps({
                "name": "insecure-app",
                "dependencies": {
                    "bad-dep": "*",
                },
            }),
            encoding="utf-8",
        )
        errors = validate_node_package_manifests(frontend)
        self.assertTrue(any('"private": true' in e for e in errors))
        self.assertTrue(any("bad-dep" in e and "*" in e for e in errors))
        self.assertTrue(any("package-lock.json" in e for e in errors))

    def test_node_manifests_flags_banned_copyleft_license(self):
        frontend = self.root / "frontend"
        frontend.mkdir()
        (frontend / "package.json").write_text(
            json.dumps({"name": "app", "private": True, "dependencies": {"agpl-pkg": "1.0.0"}}),
            encoding="utf-8",
        )
        (frontend / "package-lock.json").write_text(
            json.dumps({
                "lockfileVersion": 3,
                "packages": {
                    "node_modules/agpl-pkg": {
                        "version": "1.0.0",
                        "license": "AGPL-3.0",
                        "resolved": "https://registry.npmjs.org/agpl-pkg/-/agpl-pkg-1.0.0.tgz",
                    },
                },
            }),
            encoding="utf-8",
        )
        errors = validate_node_package_manifests(frontend)
        self.assertTrue(any("AGPL-3.0" in e for e in errors))

    def test_repository_supply_chain_passes_cleanly(self):
        repo_root = pathlib.Path(__file__).parents[2]
        code, issues = inspect_supply_chain(repo_root, strict=True)
        self.assertEqual(issues, [])
        self.assertEqual(code, 0)


if __name__ == "__main__":
    unittest.main()
