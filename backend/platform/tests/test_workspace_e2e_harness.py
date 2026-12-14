from __future__ import annotations

import os
from pathlib import Path
import subprocess


import pytest

def _find_repo_root() -> Path:
    cur = Path(__file__).resolve()
    for p in [cur] + list(cur.parents):
        if (p / "scripts" / "run-workspace-e2e.sh").exists():
            return p
    return cur.parents[min(len(cur.parents) - 1, 3)]

REPO_ROOT = _find_repo_root()
HARNESS = REPO_ROOT / "scripts" / "run-workspace-e2e.sh"

pytestmark = pytest.mark.skipif(
    not HARNESS.exists(),
    reason="run-workspace-e2e.sh only available on host filesystem",
)


def _write_executable(path: Path, content: str) -> None:
    path.write_text(content, encoding="utf-8")
    path.chmod(0o755)


def _run_harness(
    tmp_path: Path,
    *,
    playwright_status: int = 0,
    e2e_marker: str = "workspace-e2e",
    production_ids: str = "prod_apply,prod_apply",
    skip_build: bool = False,
) -> subprocess.CompletedProcess[str]:
    fake_bin = tmp_path / "bin"
    fake_bin.mkdir(parents=True)
    calls = tmp_path / "calls.log"
    production_count = tmp_path / "production-count"

    _write_executable(
        fake_bin / "docker",
        "#!/usr/bin/env bash\n"
        'printf "docker %s\\n" "$*" >> "$FAKE_CALLS"\n',
    )
    _write_executable(
        fake_bin / "curl",
        """#!/usr/bin/env bash
printf 'curl %s\n' "$*" >> "$FAKE_CALLS"
case "$*" in
  *127.0.0.1:3010/api/workspace/tree*)
    count=0
    [[ -f "$FAKE_PRODUCTION_COUNT" ]] && count="$(cat "$FAKE_PRODUCTION_COUNT")"
    IFS=, read -r before after <<< "$FAKE_PRODUCTION_IDS"
    if [[ "$count" == 0 ]]; then value="$before"; else value="$after"; fi
    printf '%s' "$((count + 1))" > "$FAKE_PRODUCTION_COUNT"
    printf '{"active_apply_id":"%s"}\n' "$value"
    ;;
  *127.0.0.1:8110/api/health*)
    printf '{"status":"ok","active_apply_id":null,"instance_marker":"%s"}\n' "$FAKE_E2E_MARKER"
    ;;
  *) exit 22 ;;
esac
""",
    )
    _write_executable(
        fake_bin / "npx",
        "#!/usr/bin/env bash\n"
        'printf "npx artifact=%s args=%s\\n" "${WORKSPACE_E2E_ARTIFACT_DIR:-}" "$*" >> "$FAKE_CALLS"\n'
        'exit "$FAKE_PLAYWRIGHT_STATUS"\n',
    )

    env = os.environ.copy()
    env.update(
        {
            "PATH": f"{fake_bin}:{env['PATH']}",
            "FAKE_CALLS": str(calls),
            "FAKE_PRODUCTION_COUNT": str(production_count),
            "FAKE_PRODUCTION_IDS": production_ids,
            "FAKE_E2E_MARKER": e2e_marker,
            "FAKE_PLAYWRIGHT_STATUS": str(playwright_status),
            "WORKSPACE_E2E_SKIP_BUILD": "1" if skip_build else "",
        }
    )
    result = subprocess.run(
        ["bash", str(HARNESS)],
        cwd=REPO_ROOT,
        env=env,
        text=True,
        capture_output=True,
        check=False,
    )
    result.calls = calls.read_text(encoding="utf-8") if calls.exists() else ""  # type: ignore[attr-defined]
    return result


def test_harness_preserves_failed_playwright_exit_code(tmp_path):
    result = _run_harness(tmp_path, playwright_status=23)

    assert result.returncode == 23
    assert "npx artifact=" in result.calls  # type: ignore[attr-defined]


def test_harness_rejects_an_unmarked_e2e_api_target(tmp_path):
    result = _run_harness(tmp_path, e2e_marker="production")

    assert result.returncode != 0
    assert "npx " not in result.calls  # type: ignore[attr-defined]
    assert "workspace-e2e" in result.stderr


def test_harness_fails_if_production_active_apply_changes(tmp_path):
    result = _run_harness(tmp_path, production_ids="prod_before,prod_after")

    assert result.returncode != 0
    production_reads = [
        line
        for line in result.calls.splitlines()  # type: ignore[attr-defined]
        if line.startswith("curl ") and "127.0.0.1:3010/api/workspace/tree" in line
    ]
    assert len(production_reads) == 2
    assert all("--request" not in line and "--data" not in line for line in production_reads)
    assert "prod_before" in result.stderr
    assert "prod_after" in result.stderr


def test_harness_uses_a_distinct_artifact_directory_per_run(tmp_path):
    first = _run_harness(tmp_path / "first")
    second = _run_harness(tmp_path / "second")

    first_artifact = first.calls.split("artifact=", 1)[1].split(" args=", 1)[0]  # type: ignore[attr-defined]
    second_artifact = second.calls.split("artifact=", 1)[1].split(" args=", 1)[0]  # type: ignore[attr-defined]
    assert "/artifacts/e2e/workspace/" in first_artifact
    assert first_artifact != second_artifact


def test_harness_can_reuse_existing_images_without_building(tmp_path):
    result = _run_harness(tmp_path, skip_build=True)

    assert result.returncode == 0
    up_call = next(line for line in result.calls.splitlines() if " up -d" in line)  # type: ignore[attr-defined]
    assert "--build" not in up_call
