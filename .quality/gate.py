#!/usr/bin/env python3
"""Local quality-gate bootstrap commands."""

import argparse
from contextlib import ExitStack
from dataclasses import asdict, dataclass
from datetime import datetime
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time


ROOT = Path(__file__).resolve().parents[1]
POLICY_SQL = ROOT / ".quality" / "sql" / "harden_shared_postgres.sql"
WORKTREES_DIR = ROOT / ".quality" / "worktrees"
PROTECTED_DATABASES = ("postgres", "dwh", "airflow", "metabase", "template0", "template1")
ACL_DATABASES = ("postgres", "dwh", "airflow", "metabase")
SHA_RE = re.compile(r"[0-9a-f]{40}")
RUN_ID_RE = re.compile(r"[0-9a-f]{12}_[0-9]+")
QUALITY_DATABASE_RE = re.compile(r"quality_(?:data|airflow)_[0-9a-f]{12}_[0-9]+")
QUALITY_ROLE_RE = re.compile(r"quality_(?:dlt|dbt|platform|airflow)_[0-9a-f]{12}_[0-9]+")
ZERO_SHA = "0" * 40
APPLICATION_ROLES = (
    "airflow_user",
    "dlt_user",
    "dbt_user",
    "bi_user",
    "platform_user",
    "monitoring_user",
)
REQUIRED_CONNECT = {
    "dwh": {"dlt_user", "dbt_user", "bi_user", "platform_user", "monitoring_user"},
    "airflow": {"airflow_user"},
}
QUALITY_PROBE_ROLE = "quality_probe"
MATRIX_ROLES = ("PUBLIC", *APPLICATION_ROLES, QUALITY_PROBE_ROLE)


@dataclass(frozen=True)
class Candidate:
    sha: str
    worktree: Path


@dataclass(frozen=True)
class RunResources:
    run_id: str
    data_db: str
    airflow_db: str
    roles: tuple[str, ...]


@dataclass(frozen=True)
class PhaseResult:
    name: str
    status: str
    details: any = None


@dataclass(frozen=True)
class Summary:
    exit_code: int
    phases: tuple[PhaseResult, ...]
    failed: tuple[str, ...]
    skipped: tuple[str, ...]


def summarize(phases):
    """Summarize phase results and compute gate exit code."""
    phase_objects = [
        PhaseResult(name=p["name"], status=p["status"], details=p.get("details")) if isinstance(p, dict) else p
        for p in phases
    ]
    failed = tuple(p.name for p in phase_objects if p.status == "failed")
    skipped = tuple(p.name for p in phase_objects if p.status == "skipped")
    exit_code = 1 if (failed or skipped) else 0
    return Summary(exit_code=exit_code, phases=tuple(phase_objects), failed=failed, skipped=skipped)


def _redact_value(val):
    if isinstance(val, dict):
        return {
            k: ("[REDACTED]" if any(s in k.lower() for s in ("password", "secret", "token", "key")) else _redact_value(v))
            for k, v in val.items()
        }
    if isinstance(val, list):
        return [_redact_value(v) for v in val]
    if isinstance(val, tuple):
        return tuple(_redact_value(v) for v in val)
    return val


def make_manifest(commit, candidate, phases, resources, cleanup, extra=None):
    """Produce a validated, redacted run manifest dictionary."""
    manifest = {
        "commit": commit,
        "candidate": {"sha": candidate.sha, "worktree": str(candidate.worktree)},
        "phases": [
            asdict(p) if isinstance(p, PhaseResult) else p
            for p in phases
        ],
        "resources": asdict(resources) if isinstance(resources, RunResources) else resources,
        "cleanup": cleanup,
    }
    if extra:
        manifest["extra"] = _redact_value(extra)
    return manifest


class CommandExecutor:
    """Run argument-list commands from the repository root."""

    def __init__(self, cwd=ROOT):
        self.cwd = Path(cwd)
        self._capturing = False
        self._captured_lines = []

    def start_capture(self):
        self._capturing = True
        self._captured_lines = []

    def stop_capture(self) -> str:
        self._capturing = False
        out = "".join(self._captured_lines)
        self._captured_lines = []
        return out

    def append_output(self, text: str):
        if text:
            self._captured_lines.append(text)

    def run(self, command, **kwargs):
        if isinstance(command, (str, bytes)):
            raise TypeError("commands must be argument lists")
        cwd = kwargs.pop("cwd", self.cwd)

        # Intercept output if capturing is active and no redirect was given
        if self._capturing:
            if "capture_output" not in kwargs and "stdout" not in kwargs and "stderr" not in kwargs:
                kwargs["stdout"] = subprocess.PIPE
                kwargs["stderr"] = subprocess.STDOUT
                kwargs["text"] = True

        check = kwargs.pop("check", True)
        try:
            res = subprocess.run(
                list(command),
                cwd=cwd,
                check=check,
                shell=False,
                **kwargs,
            )
            if self._capturing:
                if hasattr(res, "stdout") and res.stdout:
                    self.append_output(res.stdout if isinstance(res.stdout, str) else res.stdout.decode("utf-8", errors="replace"))
                if hasattr(res, "stderr") and res.stderr:
                    self.append_output(res.stderr if isinstance(res.stderr, str) else res.stderr.decode("utf-8", errors="replace"))
            return res
        except subprocess.CalledProcessError as err:
            if self._capturing:
                if hasattr(err, "output") and err.output:
                    self.append_output(err.output if isinstance(err.output, str) else err.output.decode("utf-8", errors="replace"))
                if hasattr(err, "stderr") and err.stderr:
                    self.append_output(err.stderr if isinstance(err.stderr, str) else err.stderr.decode("utf-8", errors="replace"))
            raise


class TerminalProgress:
    """Interactive terminal spinner and timer for running phases."""

    SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]

    def __init__(self, is_tty=None):
        self.is_tty = sys.stdout.isatty() if is_tty is None else is_tty
        self._stop_event = threading.Event()
        self._thread = None
        self._current_phase = ""
        self._step_idx = 0
        self._total_steps = 0
        self._start_time = 0.0

    def start_phase(self, step_idx, total_steps, phase_name):
        self._step_idx = step_idx
        self._total_steps = total_steps
        self._current_phase = phase_name
        self._start_time = time.perf_counter()
        self._stop_event.clear()

        if self.is_tty:
            self._thread = threading.Thread(target=self._spin, daemon=True)
            self._thread.start()
        else:
            sys.stdout.write(f"[{step_idx:02d}/{total_steps:02d}] ⏳ Running '{phase_name}'...\n")
            sys.stdout.flush()

    def _spin(self):
        idx = 0
        while not self._stop_event.is_set():
            elapsed = time.perf_counter() - self._start_time
            mins, secs = divmod(int(elapsed), 60)
            frame = self.SPINNER_FRAMES[idx % len(self.SPINNER_FRAMES)]
            line = f"\r\033[36m{frame}\033[0m [{self._step_idx:02d}/{self._total_steps:02d}] ⏳ Running '\033[1m{self._current_phase}\033[0m'... ({mins:02d}:{secs:02d}s)"
            sys.stdout.write(f"\r\033[K{line}")
            sys.stdout.flush()
            idx += 1
            time.sleep(0.08)

    def complete_phase(self, status, duration, stats_str="", error_str=None):
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=0.5)

        phase_col_width = 30
        padded_phase = f"'{self._current_phase}'".ljust(phase_col_width, ".")

        if status == "passed":
            icon = "\033[32m✔\033[0m" if self.is_tty else "✔"
            status_text = "\033[32mPASSED\033[0m" if self.is_tty else "PASSED"
        elif status == "skipped":
            icon = "\033[33m-\033[0m" if self.is_tty else "-"
            status_text = "\033[33mSKIPPED\033[0m" if self.is_tty else "SKIPPED"
        else:
            icon = "\033[31m✖\033[0m" if self.is_tty else "✖"
            status_text = "\033[31mFAILED\033[0m" if self.is_tty else "FAILED"

        detail_text = f" [{stats_str}]" if stats_str else ""
        line = f"{icon} [{self._step_idx:02d}/{self._total_steps:02d}] {padded_phase} {status_text} ({duration:.2f}s){detail_text}\n"

        if self.is_tty:
            sys.stdout.write(f"\r\033[K{line}")
        else:
            sys.stdout.write(line)

        if status == "failed" and error_str:
            short_err = error_str.strip().splitlines()[0][:120] if error_str.strip() else "Execution failed"
            err_prefix = "   \033[31m↳ Error:\033[0m" if self.is_tty else "   ↳ Error:"
            sys.stdout.write(f"{err_prefix} {short_err}\n")
            sys.stdout.write("      ↳ Full details in .quality/artifacts/quality.log\n")

        sys.stdout.flush()


def extract_phase_stats(phase_name, status, output, details=None):
    """Parse concise pass/error/warning statistics from phase execution output."""
    try:
        if details and isinstance(details, str) and details not in ("Current working tree", "Clean detached worktree"):
            return details

        text = output.strip() if output else ""

        if phase_name == "context":
            return details if details else "Working tree validated"

        if phase_name == "code-style":
            m_prob = re.search(r"(\d+)\s+problems?\s*\((\d+)\s+errors?,\s*(\d+)\s+warnings?\)", text)
            if m_prob:
                return f"{m_prob.group(2)} errors, {m_prob.group(3)} warnings"
            warn_count = len(re.findall(r"\bwarning\b", text, re.IGNORECASE))
            err_count = len(re.findall(r"\berror\b", text, re.IGNORECASE))
            if warn_count or err_count:
                return f"{err_count} errors, {warn_count} warnings"
            return "0 errors, 0 warnings"

        if phase_name == "type-check":
            m_mypy = re.search(r"Success: no issues found in (\d+) source files", text)
            m_tsc = re.search(r"Found (\d+) errors?", text)
            if m_tsc and int(m_tsc.group(1)) > 0:
                return f"{m_tsc.group(1)} TypeScript errors"
            if m_mypy:
                return f"0 errors ({m_mypy.group(1)} Python files typed)"
            return "0 errors"

        if phase_name in (
            "sql-quality", "data-quality", "api-quality", "docker-quality",
            "supply-chain", "performance-quality", "observability-quality",
            "error-handling", "idempotency-quality", "security-quality",
            "schema-contract-quality", "maintainability-quality",
            "architecture-quality", "configuration-quality",
        ):
            m_err = re.search(r"Errors Detected\s*:\s*(\d+)", text)
            m_warn = re.search(r"Warnings Detected\s*:\s*(\d+)", text)
            errs = m_err.group(1) if m_err else ("0" if status == "passed" else "1")
            warns = m_warn.group(1) if m_warn else "0"
            return f"{errs} errors, {warns} warnings"

        if phase_name == "compose-config":
            return "Compose config valid"

        if phase_name == "gitleaks":
            return "0 secrets detected" if status == "passed" else "secrets detected"

        if phase_name == "semgrep":
            return "0 findings" if status == "passed" else "findings detected"

        if phase_name == "frontend-check":
            m_pass = re.search(r"(\d+)\s+passed", text)
            m_fail = re.search(r"(\d+)\s+failed", text)
            if m_pass:
                fails = f", {m_fail.group(1)} failed" if m_fail else ""
                return f"{m_pass.group(1)} tests passed{fails}"
            return "0 errors"

        if phase_name == "dbt-parse":
            m = re.search(r"Parsed (\d+) models", text)
            return f"Parsed {m.group(1)} models" if m else "parse successful"

        if phase_name == "airflow-import":
            return "0 import errors" if status == "passed" else "import errors detected"

        if phase_name == "backend-unit":
            m = re.search(r"(\d+)\s+passed(?:,\s*(\d+)\s+skipped)?(?:,\s*(\d+)\s+warnings?)?", text)
            if m:
                passed = m.group(1)
                skipped = f", {m.group(2)} skipped" if m.group(2) else ""
                warns = f", {m.group(3)} warnings" if m.group(3) else ""
                return f"{passed} tests passed{skipped}{warns}"
            m_failed = re.search(r"(\d+)\s+failed", text)
            if m_failed:
                return f"{m_failed.group(1)} tests failed"
            return "0 errors"

        if phase_name in ("trivy-fs", "image-scan"):
            return "0 vulnerabilities (HIGH/CRIT)" if status == "passed" else "vulnerabilities found"

        if phase_name == "shellcheck":
            return "0 shell errors" if status == "passed" else "shellcheck issues detected"

        if phase_name == "npm-audit":
            return details if details else ("0 vulnerabilities" if status == "passed" else "vulnerabilities found")

        if phase_name == "pip-audit":
            return details if details else ("0 vulnerabilities" if status == "passed" else "vulnerabilities found")

        if phase_name == "build":
            if isinstance(details, list):
                passed_b = sum(1 for d in details if d.get("status") == "passed")
                return f"{passed_b}/{len(details)} images built/cached"
            return "images built/cached"

        if phase_name in ("unit", "dataflow-integration"):
            m = re.search(r"(\d+)\s+passed", text)
            if m:
                return f"{m.group(1)} tests passed"
            return "tests passed" if status == "passed" else "test failures"
    except Exception:
        pass
    return ""


def _is_full_sha(value):
    return isinstance(value, str) and SHA_RE.fullmatch(value) is not None


def is_safe_database_name(name):
    return (
        isinstance(name, str)
        and name not in PROTECTED_DATABASES
        and QUALITY_DATABASE_RE.fullmatch(name) is not None
    )


def is_safe_role_name(name):
    return isinstance(name, str) and QUALITY_ROLE_RE.fullmatch(name) is not None


def create_run_resources(sha, nonce):
    """Create identifiers for one run; this does not create PostgreSQL objects."""
    normalized_sha = sha.lower()
    normalized_nonce = str(nonce)
    if not _is_full_sha(normalized_sha) or not normalized_nonce.isdecimal():
        raise ValueError("run resources require a full SHA and numeric nonce")
    run_id = f"{normalized_sha[:12]}_{normalized_nonce}"
    resources = RunResources(
        run_id=run_id,
        data_db=f"quality_data_{run_id}",
        airflow_db=f"quality_airflow_{run_id}",
        roles=tuple(f"quality_{role}_{run_id}" for role in ("dlt", "dbt", "platform", "airflow")),
    )
    if not _resources_are_safe(resources):
        raise RuntimeError("generated unsafe quality resource name")
    return resources


def _resources_are_safe(resources):
    if not isinstance(resources, RunResources) or RUN_ID_RE.fullmatch(resources.run_id) is None:
        return False
    if resources.data_db != f"quality_data_{resources.run_id}":
        return False
    if resources.airflow_db != f"quality_airflow_{resources.run_id}":
        return False
    if not all(is_safe_database_name(name) for name in (resources.data_db, resources.airflow_db)):
        return False
    return resources.roles == tuple(
        f"quality_{role}_{resources.run_id}"
        for role in ("dlt", "dbt", "platform", "airflow")
    )


def _admin_psql_command(sql):
    return [
        "docker",
        "compose",
        "exec",
        "-T",
        "postgres",
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "--username",
        "postgres",
        "--dbname",
        "postgres",
        "--command",
        sql,
    ]


def safe_cleanup(resources, executor):
    """Drop only a fully validated, run-owned set of generated resources."""
    if not _resources_are_safe(resources):
        return False
    for database in (resources.data_db, resources.airflow_db):
        if not is_safe_database_name(database):
            return False
    for role in resources.roles:
        if not is_safe_role_name(role):
            return False
    for database in (resources.data_db, resources.airflow_db):
        executor.run(_admin_psql_command(f'DROP DATABASE IF EXISTS "{database}" WITH (FORCE);'))
    for role in resources.roles:
        executor.run(_admin_psql_command(f'DROP ROLE IF EXISTS "{role}";'))
    return True


def assert_fixture_dataflow(raw_orders, raw_customers, mart_orders, mart_revenue):
    """Validate dataflow counts and revenue against fixture expectations."""
    failures = []
    if raw_orders != 20:
        failures.append(f"raw orders: expected 20, got {raw_orders}")
    if raw_customers != 8:
        failures.append(f"raw customers: expected 8, got {raw_customers}")
    if mart_orders != 20:
        failures.append(f"mart orders: expected 20, got {mart_orders}")
    if str(mart_revenue) != "1040.00":
        failures.append(f"mart revenue: expected 1040.00, got {mart_revenue}")
    return failures


def provision_quality_databases(resources, executor=None):
    """Provision safe quality databases and roles on the shared PostgreSQL instance."""
    executor = executor or CommandExecutor()
    if not _resources_are_safe(resources):
        raise ValueError("refusing to provision invalid quality resources")

    passwords = {role: secrets.token_urlsafe(32) for role in resources.roles}

    # 1. Create roles
    for role in resources.roles:
        pwd = passwords[role]
        executor.run(_admin_psql_command(
            f"CREATE ROLE \"{role}\" WITH LOGIN PASSWORD '{pwd}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;"
        ))

    # 2. Create databases with ALLOW_CONNECTIONS false
    for db in (resources.data_db, resources.airflow_db):
        executor.run(_admin_psql_command(f'CREATE DATABASE "{db}" WITH ALLOW_CONNECTIONS false;'))
        executor.run(_admin_psql_command(f'REVOKE ALL ON DATABASE "{db}" FROM PUBLIC;'))

    # Grant CONNECT to specific roles
    executor.run(_admin_psql_command(
        f'GRANT CONNECT, TEMPORARY ON DATABASE "{resources.data_db}" TO "quality_dlt_{resources.run_id}", "quality_dbt_{resources.run_id}", "quality_platform_{resources.run_id}";'
    ))
    executor.run(_admin_psql_command(
        f'GRANT CONNECT, TEMPORARY ON DATABASE "{resources.airflow_db}" TO "quality_airflow_{resources.run_id}";'
    ))

    # Allow connections
    for db in (resources.data_db, resources.airflow_db):
        executor.run(_admin_psql_command(f'ALTER DATABASE "{db}" WITH ALLOW_CONNECTIONS true;'))

    # Bootstrap data schemas
    bootstrap_data_sql = ROOT / ".quality" / "sql" / "bootstrap_quality_data.sql"
    if bootstrap_data_sql.exists():
        executor.run([
            "docker", "compose", "exec", "-T", "postgres", "psql",
            "-v", "ON_ERROR_STOP=1",
            "--username", "postgres",
            "-v", f"quality_data_db={resources.data_db}",
            "-v", f"quality_dlt_role=quality_dlt_{resources.run_id}",
            "-v", f"quality_dbt_role=quality_dbt_{resources.run_id}",
            "-f", "-",
        ], input=bootstrap_data_sql.read_text(encoding="utf-8"), text=True)

    # Bootstrap airflow schemas
    bootstrap_airflow_sql = ROOT / ".quality" / "sql" / "bootstrap_quality_airflow.sql"
    if bootstrap_airflow_sql.exists():
        executor.run([
            "docker", "compose", "exec", "-T", "postgres", "psql",
            "-v", "ON_ERROR_STOP=1",
            "--username", "postgres",
            "-v", f"quality_airflow_db={resources.airflow_db}",
            "-v", f"quality_airflow_role=quality_airflow_{resources.run_id}",
            "-f", "-",
        ], input=bootstrap_airflow_sql.read_text(encoding="utf-8"), text=True)

    return passwords


def parse_pre_push(stdin):

    """Return unique local SHAs from non-deletion pre-push rows in input order."""
    shas = []
    seen = set()
    for row in stdin.splitlines():
        fields = row.split()
        if len(fields) != 4:
            continue
        local_sha = fields[1].lower()
        if local_sha == ZERO_SHA or not _is_full_sha(local_sha) or local_sha in seen:
            continue
        seen.add(local_sha)
        shas.append(local_sha)
    return shas


def _resolve_commit(commit, executor):
    result = executor.run(
        ["git", "rev-parse", "--verify", f"{commit}^{{commit}}"],
        capture_output=True,
        text=True,
    )
    sha = result.stdout.strip().lower()
    if not _is_full_sha(sha):
        raise RuntimeError(f"git did not resolve {commit!r} to a full commit SHA")
    return sha


def create_candidate(commit, executor):
    sha = _resolve_commit(commit, executor)
    WORKTREES_DIR.mkdir(parents=True, exist_ok=True)
    worktree = Path(tempfile.mkdtemp(prefix=f"{sha[:12]}-", dir=WORKTREES_DIR))
    worktree.rmdir()
    candidate = Candidate(sha, worktree)
    executor.run(["git", "worktree", "add", "--detach", str(candidate.worktree), candidate.sha])

    # Ensure frontend node_modules is symlinked so typescript and vitest can run in candidate
    root_nm = ROOT / "frontend" / "node_modules"
    target_nm = candidate.worktree / "frontend" / "node_modules"
    if root_nm.exists() and not target_nm.exists():
        try:
            target_nm.symlink_to(root_nm, target_is_directory=True)
        except Exception:
            pass

    return candidate


def create_working_tree_candidate(executor):
    """Return the current checkout so explicit local runs include uncommitted edits."""
    return Candidate(_resolve_commit("HEAD", executor), ROOT)


def remove_candidate(candidate, executor):
    """Remove exactly the recorded quality worktree, never an arbitrary path."""
    try:
        candidate.worktree.resolve().relative_to(WORKTREES_DIR.resolve())
    except ValueError:
        return False
    if not _is_full_sha(candidate.sha):
        return False
    executor.run(["git", "worktree", "remove", "--force", str(candidate.worktree)])
    return True


ALL_PHASES = (
    "context",
    "code-style",
    "type-check",
    "sql-quality",
    "data-quality",
    "api-quality",
    "docker-quality",
    "supply-chain",
    "performance-quality",
    "observability-quality",
    "error-handling",
    "idempotency-quality",
    "security-quality",
    "schema-contract-quality",
    "maintainability-quality",
    "architecture-quality",
    "configuration-quality",
    "compose-config",
    "gitleaks",
    "semgrep",
    "frontend-check",
    "dbt-parse",
    "airflow-import",
    "backend-unit",
    "trivy-fs",
    "shellcheck",
    "npm-audit",
    "pip-audit",
    "build",
    "unit",
    "image-scan",
    "dataflow-integration",
)

DEFAULT_QUALITY_PHASES = (
    "context,code-style,type-check,sql-quality,data-quality,api-quality,docker-quality,supply-chain,performance-quality,observability-quality,error-handling,idempotency-quality,security-quality,schema-contract-quality,maintainability-quality,architecture-quality,configuration-quality,compose-config,gitleaks,semgrep,shellcheck,frontend-check,dbt-parse,airflow-import,backend-unit,dataflow-integration,npm-audit,pip-audit"
)


def load_images_lock(path):
    """Load digest-locked tool image references from path."""
    text = Path(path).read_text(encoding="utf-8")
    data = json.loads(text)
    if not isinstance(data, dict):
        raise ValueError("images.lock must contain a JSON object mapping tool names to image references")
    return data


def build_commands_for(sha, worktree):
    """Return candidate image build argument lists for one candidate worktree."""
    worktree = Path(worktree)
    short_sha = sha[:12].lower()
    return {
        "platform_api": [
            "docker", "build",
            "-t", f"quality-platform-api:{short_sha}",
            "-f", str(worktree / "backend" / "platform" / "Dockerfile"),
            str(worktree),
        ],
        "frontend": [
            "docker", "build",
            "-t", f"quality-frontend:{short_sha}",
            "-f", str(worktree / "frontend" / "Dockerfile"),
            str(worktree),
        ],
        "airflow_control": [
            "docker", "build",
            "-t", f"quality-airflow-control:{short_sha}",
            "--target", "control",
            "-f", str(worktree / "Dockerfile"),
            str(worktree),
        ],
        "airflow_worker": [
            "docker", "build",
            "-t", f"quality-airflow-worker:{short_sha}",
            "--target", "worker",
            "-f", str(worktree / "Dockerfile"),
            str(worktree),
        ],
    }


QUALITY_RUNTIME_SERVICES = (
    "postgres",
    "airflow-init",
    "dlt-state-init",
    "airflow-api-server",
    "airflow-scheduler",
    "platform-api",
)


def quality_runtime_base_command(candidate, env_file=None, reuse_runtime=False):
    """Build the isolated, portless Compose command prefix for one candidate."""
    env_file = Path(env_file) if env_file else ROOT / ".env"
    if not env_file.exists():
        raise RuntimeError("quality pre-push requires a local .env with development credentials")
    project = "quality-gate-local" if reuse_runtime else f"quality-gate-{candidate.sha[:12].lower()}"
    return [
        "docker", "compose", "-p", project,
        "--env-file", str(env_file),
        "-f", str(Path(candidate.worktree) / "docker-compose.yml"),
        "-f", str(ROOT / ".quality" / "compose.runtime.override.yml"),
    ]


def quality_runtime_command(candidate, action, env_file=None, reuse_runtime=False, rebuild=False):
    """Build an isolated, portless Compose lifecycle command for one candidate."""
    if action not in {"up", "down"}:
        raise ValueError("quality runtime action must be 'up' or 'down'")
    command = quality_runtime_base_command(candidate, env_file, reuse_runtime=reuse_runtime)
    if action == "up":
        build_flags = ["--build"] if rebuild else []
        return [*command, "up", "--detach", *build_flags, "--pull", "missing", "--wait", *QUALITY_RUNTIME_SERVICES]
    return [*command, "down", "--volumes", "--remove-orphans"]


def are_quality_services_running(candidate, executor=None, reuse_runtime=False):
    """Check if the core background services in quality compose are already healthy and running."""
    executor = executor or CommandExecutor()
    cmd = quality_runtime_base_command(candidate, reuse_runtime=reuse_runtime)
    try:
        res = executor.run(
            [*cmd, "ps", "--status", "running", "--services"],
            capture_output=True,
            text=True,
            check=False,
        )
        running = set((res.stdout or "").split())
        needed = {"postgres", "airflow-api-server", "airflow-scheduler", "platform-api"}
        return needed.issubset(running)
    except Exception:
        return False


def start_quality_runtime(candidate, executor=None, reuse_runtime=False, rebuild=False):
    """Start only the candidate's isolated quality dependencies; clean partial starts."""
    executor = executor or CommandExecutor()
    if reuse_runtime and not rebuild and are_quality_services_running(candidate, executor, reuse_runtime=reuse_runtime):
        return
    try:
        executor.run(quality_runtime_command(candidate, "up", reuse_runtime=reuse_runtime, rebuild=rebuild))
    except Exception:
        try:
            executor.run(quality_runtime_command(candidate, "down", reuse_runtime=reuse_runtime), check=False)
        except Exception:
            pass
        raise


def stop_quality_runtime(candidate, executor=None, reuse_runtime=False):
    """Remove only this candidate's Compose project and its named volumes."""
    executor = executor or CommandExecutor()
    try:
        executor.run(quality_runtime_command(candidate, "down", reuse_runtime=reuse_runtime), check=False)
    except Exception:
        return False
    return True


def clean_quality_runtime(executor=None):
    """Tear down and remove all reusable quality containers and named volumes."""
    executor = executor or CommandExecutor()
    candidate = Candidate("0" * 40, ROOT)
    sys.stdout.write("🧹 Stopping and removing quality runtime containers and volumes...\n")
    sys.stdout.flush()
    stop_quality_runtime(candidate, executor, reuse_runtime=True)
    sys.stdout.write("✅ Quality runtime cleaned successfully.\n")
    sys.stdout.flush()


def bootstrap_quality_integration(candidate, executor=None, reuse_runtime=False):
    """Load deterministic RLS/mart fixtures into the isolated quality database."""
    executor = executor or CommandExecutor()
    fixture = ROOT / ".quality" / "sql" / "bootstrap_quality_integration.sql"
    if not fixture.exists():
        raise RuntimeError(f"missing quality integration fixture: {fixture}")
    executor.run(
        [
            *quality_runtime_base_command(candidate, reuse_runtime=reuse_runtime),
            "exec", "-T", "postgres", "psql",
            "-v", "ON_ERROR_STOP=1", "--username", "postgres", "--dbname", "postgres", "-f", "-",
        ],
        input=fixture.read_text(encoding="utf-8"),
        text=True,
    )


def build_candidate_images(candidate, executor=None):
    """Build all candidate images from the detached worktree."""
    executor = executor or CommandExecutor()
    commands = build_commands_for(candidate.sha, candidate.worktree)
    results = []
    for service, command in commands.items():
        start_time = time.perf_counter()
        try:
            executor.run(command)
            duration = time.perf_counter() - start_time
            results.append({"name": f"build-{service}", "status": "passed", "duration": round(duration, 2)})
        except Exception as err:
            duration = time.perf_counter() - start_time
            results.append({"name": f"build-{service}", "status": "failed", "duration": round(duration, 2), "error": str(err)})
    return results


def run_source_controls(candidate, executor=None, artifacts_dir=None, only_phases=None, compose_project=None):
    """Run all source-level quality controls, continuing past the first failure."""
    executor = executor or CommandExecutor()
    worktree = Path(candidate.worktree)
    lock_file = ROOT / ".quality" / "images.lock"
    images = load_images_lock(lock_file) if lock_file.exists() else {}

    env_file = worktree / ".env.example" if (worktree / ".env.example").exists() else worktree / ".env"
    python_venv = ROOT / "backend" / "platform" / ".venv" / "bin" / "python3"
    python_bin = str(python_venv) if python_venv.exists() else "python3"
    mypy_candidates = [
        ROOT / ".quality" / ".venv" / "bin" / "mypy",
        ROOT / "backend" / "platform" / ".venv" / "bin" / "mypy",
    ]
    mypy_bin = next((str(path) for path in mypy_candidates if path.exists()), shutil.which("mypy") or "mypy")
    pip_audit_venv = ROOT / "backend" / "platform" / ".venv" / "bin" / "pip-audit"
    pip_audit_bin = str(pip_audit_venv) if pip_audit_venv.exists() else "pip-audit"

    compose_prefix = ["docker", "compose"]
    if compose_project:
        compose_prefix += [
            "-p", compose_project,
            "--env-file", str(ROOT / ".env"),
            "-f", str(worktree / "docker-compose.yml"),
        ]
    else:
        compose_prefix += ["--env-file", str(env_file), "-f", str(worktree / "docker-compose.yml")]

    pip_ignore_file = worktree / ".quality" / "pip_audit_ignore.txt"
    pip_ignore_ids = {
        line.strip()
        for line in (pip_ignore_file.read_text(encoding="utf-8").splitlines() if pip_ignore_file.exists() else [])
        if line.strip() and not line.strip().startswith("#")
    }

    gitleaks_report_mount = []
    gitleaks_report_args = []
    gitleaks_tree_report_args = []
    semgrep_report_mount = []
    semgrep_report_args = []
    shellcheck_report_args = []
    npm_audit_report_args = []
    if artifacts_dir is not None:
        report_dir = Path(artifacts_dir).resolve()
        report_dir.mkdir(parents=True, exist_ok=True)
        gitleaks_report_mount = ["-v", f"{report_dir}:/artifacts"]
        gitleaks_report_args = ["--report-path", "/artifacts/gitleaks.sarif"]
        gitleaks_tree_report_args = ["--report-path", "/artifacts/gitleaks-tree.sarif"]
        semgrep_report_mount = ["-v", f"{report_dir}:/artifacts"]
        semgrep_report_args = ["--sarif", "--sarif-output=/artifacts/semgrep.sarif"]
        shellcheck_report_args = ["--format=json1"]
        npm_audit_report_args = ["--json"]

    excluded_parts = {".git", ".venv", "venv", "node_modules", "__pycache__"}
    shell_files = []
    for path in worktree.rglob("*"):
        if not path.is_file() or excluded_parts.intersection(path.parts):
            continue
        first_line = ""
        if path.suffix != ".sh":
            try:
                if not path.stat().st_mode & 0o111:
                    continue
            except OSError:
                continue
            try:
                with path.open("r", encoding="utf-8", errors="ignore") as source:
                    first_line = source.readline()
            except OSError:
                continue
        if path.suffix == ".sh" or re.search(r"(?:^|\s|/)(?:ba|da|k|z)?sh(?:\s|$)", first_line):
            shell_files.append(f"/candidate/{path.relative_to(worktree).as_posix()}")
    shell_files.sort()
    if not shell_files:
        raise RuntimeError("ShellCheck found no .sh files in candidate")

    controls = [
        (
            "code-style",
            None,
        ),
        (
            "type-check",
            None,
        ),
        (
            "compose-config",
            [*compose_prefix, "config", "-q"],
        ),
        (
            "trivy-fs",
            [
                "docker", "run", "--rm",
                "-v", f"{worktree}:/candidate:ro",
                "-v", "trivy_cache:/root/.cache",
                images.get("trivy", "aquasec/trivy:latest"),
                "fs", "--skip-dirs", "/candidate/workspace/runs,/candidate/.quality/artifacts",
                "--scanners", "vuln,misconfig", "--ignore-unfixed",
                "--ignorefile", "/candidate/.quality/trivyignore",
                "--exit-code", "1", "--severity", "HIGH,CRITICAL",
                "--format", "json", "/candidate",
            ],
        ),
        (
            "gitleaks",
            [
                "docker", "run", "--rm",
                "-v", f"{ROOT / '.git'}:{ROOT / '.git'}:ro",
                "-v", f"{worktree}:/candidate:ro",
                *gitleaks_report_mount,
                images.get("gitleaks", "zricethezav/gitleaks:latest"),
                "git",
                *(["--config", "/candidate/.gitleaks.toml"] if (worktree / ".gitleaks.toml").exists() else []),
                "--log-opts", "HEAD~1..HEAD",
                "--platform", "gitlab",
                "--redact=100",
                "--report-format", "sarif",
                *gitleaks_report_args,
                "/candidate",
            ],
        ),
        (
            "semgrep",
            [
                "docker", "run", "--rm",
                "-v", f"{ROOT / '.git'}:{ROOT / '.git'}:ro",
                "-v", f"{worktree}:/src:ro",
                *semgrep_report_mount,
                images.get("semgrep", "semgrep/semgrep:latest"),
                "semgrep", "scan",
                "--config", "/src/.quality/semgrep/rules.yml",
                "--error",
                "--metrics=off",
                "--exclude", ".agents",
                *semgrep_report_args,
                "/src",
            ],
        ),
        (
            "frontend-check",
            [
                "npm", "--prefix", str(worktree / "frontend"),
                "run", "check",
            ],
        ),
        (
            "dbt-parse",
            [
                "docker", "run", "--rm",
                "-v", f"{worktree}:/candidate:ro",
                "-w", "/candidate/backend/dbt",
                "archetype/platform-api:latest",
                "dbt", "parse",
                "--profiles-dir", "/candidate/backend/dbt",
                "--log-path", "/tmp/dbt_logs",
                "--target-path", "/tmp/dbt_target",
            ],
        ),
        (
            "airflow-import",
            [
                *compose_prefix, "exec", "-T",
                "airflow-scheduler",
                "airflow", "dags", "list-import-errors", "--output=json",
            ],
        ),
        (
            "sql-quality",
            None,
        ),
        (
            "data-quality",
            None,
        ),
        (
            "api-quality",
            None,
        ),
        (
            "docker-quality",
            None,
        ),
        (
            "supply-chain",
            None,
        ),
        (
            "performance-quality",
            None,
        ),
        (
            "observability-quality",
            None,
        ),
        (
            "error-handling",
            None,
        ),
        (
            "idempotency-quality",
            None,
        ),
        (
            "security-quality",
            None,
        ),
        (
            "schema-contract-quality",
            None,
        ),
        (
            "maintainability-quality",
            None,
        ),
        (
            "architecture-quality",
            None,
        ),
        (
            "configuration-quality",
            None,
        ),
        (
            "backend-unit",
            None,
        ),
        (
            "shellcheck",
            [
                "docker", "run", "--rm",
                "-v", f"{worktree}:/candidate:ro",
                images.get("shellcheck", "koalaman/shellcheck:latest"),
                "-x",
                *shellcheck_report_args,
                *shell_files,
            ],
        ),
        (
            "npm-audit",
            [
                "npm", "--prefix", str(worktree / "frontend"),
                "audit", "--audit-level=low",
                *npm_audit_report_args,
            ],
        ),
        (
            "pip-audit",
            [
                pip_audit_bin,
                "-r", str(worktree / "backend" / "platform" / "requirements.txt"),
                "--format", "json",
                "--strict",
            ]
            if pip_audit_venv.exists()
            else [
                "docker", "run", "--rm",
                "-v", f"{worktree}:/candidate:ro",
                images.get("pip_audit", "pypa/pip-audit:latest"),
                "pip-audit", "--format", "json",
                "--strict",
                "-r", "/candidate/backend/platform/requirements.txt",
            ],
        ),
    ]

    if only_phases is not None:
        controls = [c for c in controls if c[0] in only_phases]

    results = []
    for name, command in controls:
        start_time = time.perf_counter()
        phase_details = None
        try:
            kwargs = {}
            if name == "code-style":
                ruff_candidates = [
                    ROOT / "backend" / "platform" / ".venv" / "bin" / "ruff",
                    worktree / "backend" / "platform" / ".venv" / "bin" / "ruff",
                ]
                ruff_bin = next((str(p) for p in ruff_candidates if p.exists()), shutil.which("ruff"))
                ruff_conf = worktree / "ruff.toml" if (worktree / "ruff.toml").exists() else ROOT / "ruff.toml"
                if not (ruff_bin and ruff_conf.exists()):
                    raise RuntimeError("Ruff linter not found. Please ensure ruff is installed in .venv.")
                executor.run(
                    [
                        ruff_bin,
                        "check",
                        "--config",
                        str(ruff_conf),
                        "backend/platform/app",
                        "backend/airflow/dags",
                    ],
                    cwd=worktree,
                )
                executor.run(
                    [
                        ruff_bin,
                        "format",
                        "--check",
                        "--config",
                        str(ruff_conf),
                        "backend/platform/app",
                        "backend/airflow/dags",
                    ],
                    cwd=worktree,
                )
                executor.run(["npm", "--prefix", str(worktree / "frontend"), "run", "lint"])
            elif name == "gitleaks":
                executor.run(command)
                tree_command = [
                    "docker", "run", "--rm",
                    "-v", f"{worktree}:/candidate:ro",
                    *gitleaks_report_mount,
                    images.get("gitleaks", "zricethezav/gitleaks:latest"),
                    "dir",
                    *(["--config", "/candidate/.gitleaks.toml"] if (worktree / ".gitleaks.toml").exists() else []),
                    "--redact=100",
                    "--report-format", "sarif",
                    *gitleaks_tree_report_args,
                    "/candidate",
                ]
                executor.run(tree_command)
            elif name == "semgrep":
                executor.run(command)
                validate_command = [
                    "docker", "run", "--rm",
                    "-v", f"{worktree}:/src:ro",
                    images.get("semgrep", "semgrep/semgrep:latest"),
                    "semgrep", "scan",
                    "--validate",
                    "--config", "/src/.quality/semgrep/rules.yml",
                    "--metrics=off",
                    "--no-git-ignore",
                    "/src",
                ]
                executor.run(validate_command)
            elif name == "shellcheck":
                result = executor.run(command, capture_output=True, text=True, check=False)
                if artifacts_dir is not None:
                    Path(artifacts_dir, "shellcheck.json").write_text(result.stdout or "[]", encoding="utf-8")
                if result.returncode:
                    raise subprocess.CalledProcessError(
                        result.returncode,
                        command,
                        output=result.stdout,
                        stderr=result.stderr,
                    )
            elif name == "npm-audit":
                result = executor.run(command, capture_output=True, text=True, check=False)
                if artifacts_dir is not None:
                    Path(artifacts_dir, "npm-audit.json").write_text(result.stdout or "{}", encoding="utf-8")
                try:
                    npm_data = json.loads(result.stdout or "{}")
                    phase_details = f"{npm_data.get('metadata', {}).get('vulnerabilities', {}).get('total', 0)} vulnerabilities"
                except (AttributeError, ValueError):
                    raise RuntimeError("npm audit did not return valid JSON") from None
                if result.returncode:
                    raise subprocess.CalledProcessError(
                        result.returncode,
                        command,
                        output=result.stdout,
                        stderr=result.stderr,
                    )
            elif name == "pip-audit":
                result = executor.run(command, capture_output=True, text=True, check=False)
                if artifacts_dir is not None:
                    Path(artifacts_dir, "pip-audit.json").write_text(result.stdout or "{}", encoding="utf-8")
                if result.returncode not in (0, 1):
                    raise subprocess.CalledProcessError(
                        result.returncode,
                        command,
                        output=result.stdout,
                        stderr=result.stderr,
                    )
                try:
                    audit_data = json.loads(result.stdout or "{}")
                    if not isinstance(audit_data, dict) or not isinstance(audit_data.get("dependencies"), list):
                        raise ValueError("missing dependencies list")
                    findings = {
                        vuln.get("id")
                        for dependency in audit_data.get("dependencies", [])
                        for vuln in dependency.get("vulns", [])
                        if vuln.get("id")
                    }
                except (AttributeError, ValueError) as err:
                    raise RuntimeError("pip-audit did not return valid JSON") from err
                unexpected = sorted(findings - pip_ignore_ids)
                if unexpected:
                    raise RuntimeError(
                        "pip-audit found non-allowlisted vulnerabilities: " + ", ".join(unexpected)
                    )
                stale_allowlist = sorted(pip_ignore_ids - findings)
                if stale_allowlist:
                    raise RuntimeError(
                        "pip-audit allowlist contains IDs not reported by the current audit: "
                        + ", ".join(stale_allowlist)
                    )
                phase_details = f"{len(findings)} findings across {len(pip_ignore_ids)} allowlisted transitive IDs"
            elif name == "type-check":
                executor.run(["npm", "--prefix", str(worktree / "frontend"), "run", "typecheck"])
                executor.run([
                    mypy_bin,
                    str(worktree / "backend" / "platform" / "app"),
                    "--ignore-missing-imports",
                    "--check-untyped-defs",
                ])
            elif name == "sql-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "sql_quality.py"),
                    "--root",
                    str(worktree),
                ])
            elif name == "data-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "data_quality.py"),
                    "--root",
                    str(worktree),
                ])
            elif name == "api-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "api_quality.py"),
                    "--root",
                    str(worktree),
                ])
            elif name == "docker-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "docker_quality.py"),
                    "--root",
                    str(worktree),
                ])
            elif name == "supply-chain":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "supply_chain.py"),
                    "--root",
                    str(worktree),
                ])
            elif name == "performance-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "performance_quality.py"),
                    "--root",
                    str(worktree),
                ])
            elif name == "observability-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "observability_quality.py"),
                    "--root",
                    str(worktree),
                ])
            elif name == "error-handling":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "error_handling_quality.py"),
                    "--root",
                    str(worktree),
                ])
            elif name == "idempotency-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "idempotency_quality.py"),
                    "--dir",
                    str(worktree),
                ])
            elif name == "security-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "security_quality.py"),
                    "--dir",
                    str(worktree),
                ])
            elif name == "schema-contract-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "schema_contract_quality.py"),
                    "--dir",
                    str(worktree),
                ])
            elif name == "maintainability-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "maintainability_quality.py"),
                    "--dir",
                    str(worktree),
                ])
            elif name == "architecture-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "architecture_quality.py"),
                    "--dir",
                    str(worktree / "backend" / "platform" / "app"),
                ])
            elif name == "configuration-quality":
                executor.run([
                    python_bin,
                    str(worktree / ".quality" / "configuration_quality.py"),
                    "--dir",
                    str(worktree),
                ])
            elif name == "backend-unit":
                env = dict(os.environ)
                env["PYTHONPATH"] = f"app:.:{worktree / 'backend' / 'airflow' / 'dags'}"
                kwargs["env"] = env
                kwargs["cwd"] = str(worktree / "backend" / "platform")
                tests_dir = worktree / "backend" / "platform" / "tests"
                db_integration_tests = {
                    "test_access_360_profile.py",
                    "test_access_copilot.py",
                    "test_access_governance.py",
                    "test_adhoc_run_api.py",
                    "test_api_access_governance.py",
                    "test_catalog.py",
                    "test_postgres_rls_security.py",
                    "test_source_schema_contract.py",
                    "test_vector_bundle_contract.py",
                    "test_vector_search_api.py",
                    "test_workspace_e2e_harness.py",
                }
                unit_test_files = sorted([
                    str(p) for p in tests_dir.glob("test_*.py")
                    if p.name not in db_integration_tests
                ])
                executor.run([python_bin, "-m", "pytest", *unit_test_files, "-q"], **kwargs)
            elif name == "frontend-check":
                executor.run(["npm", "--prefix", str(worktree / "frontend"), "run", "test:unit"])
                executor.run(["npm", "--prefix", str(worktree / "frontend"), "run", "build", "--", "--webpack"])
            else:
                executor.run(command)
            duration = time.perf_counter() - start_time
            result_data = {"name": name, "status": "passed", "duration": round(duration, 3)}
            if phase_details is not None:
                result_data["details"] = phase_details
            results.append(result_data)
        except Exception as err:
            duration = time.perf_counter() - start_time
            results.append({"name": name, "status": "failed", "duration": round(duration, 3), "error": str(err)})
    return results


def run_candidate_checks(candidate, executor=None, artifacts_dir=None, only_phases=None):
    """Run candidate static and runtime validation checks."""
    executor = executor or CommandExecutor()
    worktree = Path(candidate.worktree)
    short_sha = candidate.sha[:12].lower()
    lock_file = ROOT / ".quality" / "images.lock"
    images = load_images_lock(lock_file) if lock_file.exists() else {}
    integration_tests = (
        "test_access_360_profile.py",
        "test_access_copilot.py",
        "test_access_governance.py",
        "test_adhoc_run_api.py",
        "test_api_access_governance.py",
        "test_catalog.py",
        "test_postgres_rls_security.py",
        "test_source_schema_contract.py",
        "test_vector_bundle_contract.py",
        "test_vector_search_api.py",
        "test_workspace_e2e_harness.py",
    )
    unit_test_args = [f"--ignore=tests/{name}" for name in integration_tests]

    checks = [
        (
            "unit",
            [
                "docker", "run", "--rm",
                "-e", "PLATFORM_DBT_PARSE=off",
                "-e", "PYTHONPATH=/srv/app:/srv/dags",
                "-v", f"{candidate.worktree / 'backend' / 'platform' / 'tests'}:/srv/tests:ro",
                "-v", f"{candidate.worktree / 'backend' / 'airflow' / 'dags'}:/srv/dags:ro",
                f"quality-platform-api:{short_sha}",
                "python", "-m", "pytest", "tests/", *unit_test_args, "-q",
            ],
        ),
        (
            "dbt-parse",
            [
                "docker", "run", "--rm",
                f"quality-platform-api:{short_sha}",
                "dbt", "parse", "--no-partial-parse",
            ],
        ),
        (
            "airflow-import",
            [
                "docker", "run", "--rm",
                f"quality-airflow-control:{short_sha}",
                "airflow", "dags", "list-import-errors", "--output=json",
            ],
        ),
        (
            "image-scan",
            [
                "docker", "run", "--rm",
                "-v", "/var/run/docker.sock:/var/run/docker.sock",
                "-v", "trivy_cache:/root/.cache",
                "-v", f"{worktree / '.quality' / 'trivyignore'}:/trivyignore:ro",
                images.get("trivy", "aquasec/trivy:latest"),
                "image", "--ignore-unfixed", "--ignorefile", "/trivyignore",
                "--exit-code", "1", "--severity", "HIGH,CRITICAL",
                "--format", "json",
                f"quality-platform-api:{short_sha}",
            ],
        ),
    ]

    if only_phases is not None:
        checks = [c for c in checks if c[0] in only_phases]

    results = []
    for name, command in checks:
        start_time = time.perf_counter()
        try:
            executor.run(command)
            duration = time.perf_counter() - start_time
            results.append({"name": name, "status": "passed", "duration": round(duration, 3)})
        except Exception as err:
            duration = time.perf_counter() - start_time
            results.append({"name": name, "status": "failed", "duration": round(duration, 3), "error": str(err)})
    return results


def _parse_phases(phases):
    if phases == "all":
        return ALL_PHASES
    selected = tuple(phase for phase in phases.split(",") if phase)
    unknown = set(selected) - set(ALL_PHASES)
    if unknown:
        raise ValueError(f"unknown phase(s): {', '.join(sorted(unknown))}")
    return selected


def _print_summary_table(manifest):
    phases = manifest.get("phases", [])
    total_dur = manifest.get("total_duration", 0)

    print("\n" + "-" * 72)
    print(f"{'Phase':<24} | {'Status':<10} | {'Duration':<10} | {'Details'}")
    print("-" * 72)
    failed_count = 0
    for p in phases:
        name = p.get("name", "")
        status = p.get("status", "")
        dur = f"{p.get('duration', 0):.2f}s"
        notes = p.get("details") or ("OK" if status == "passed" else p.get("error", "Failed")[:28])
        if isinstance(notes, list):
            notes = f"{len(notes)} services"
        icon_status = "✅ PASS" if status == "passed" else "❌ FAIL"
        if status != "passed":
            failed_count += 1
        print(f"{name:<24} | {icon_status:<10} | {dur:<10} | {notes}")
    print("-" * 72)
    if failed_count == 0:
        print(f"🎉 RESULT: ALL {len(phases)} PHASES PASSED (Total: {total_dur:.2f}s)")
    else:
        print(f"💥 RESULT: {failed_count}/{len(phases)} PHASES FAILED (Total: {total_dur:.2f}s)")
    print(f"📄 Manifest : {manifest.get('candidate', {}).get('sha', '')[:12]}/manifest.json")
    print("=" * 72 + "\n")


def _write_markdown_report(manifest, report_path):
    phases = manifest.get("phases", [])
    commit = manifest.get("commit", "")
    short_sha = commit[:12]
    total_dur = manifest.get("total_duration", 0)
    failed_count = sum(1 for p in phases if p.get("status") != "passed")
    overall = "PASSED ✅" if failed_count == 0 else "FAILED ❌"

    lines = [
        f"# 🛡️ Local Quality Gate Report",
        f"",
        f"- **Candidate Commit:** `{short_sha}` (`{commit}`)",
        f"- **Overall Result:** **{overall}**",
        f"- **Total Duration:** `{total_dur:.2f}s`",
        f"- **Phases Count:** `{len(phases)}` (Passed: `{len(phases) - failed_count}`, Failed: `{failed_count}`)",
        f"",
        f"## Phase Breakdown",
        f"",
        f"| Phase | Status | Duration | Details |",
        f"| :--- | :--- | :--- | :--- |",
    ]
    for p in phases:
        status_icon = "✅ Pass" if p.get("status") == "passed" else "❌ Fail"
        dur = f"{p.get('duration', 0):.2f}s"
        details = str(p.get("details") or p.get("error") or "Clean").replace("\n", " ")
        lines.append(f"| `{p.get('name')}` | {status_icon} | `{dur}` | {details[:80]} |")

    lines.append("")
    report_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def run_gate(
    commit,
    phases,
    artifacts,
    executor=None,
    verbose=True,
    working_tree=False,
    auto_runtime=False,
    reuse_runtime=False,
    rebuild=False,
):
    """Run the gate against a commit worktree or the current checkout when explicitly requested."""
    selected = _parse_phases(phases)
    executor = executor or CommandExecutor()
    artifacts = Path(artifacts)
    artifacts.mkdir(parents=True, exist_ok=True)
    manifest_path = artifacts / "manifest.json"
    report_path = artifacts / "report.md"
    log_path = artifacts / "quality.log"
    cleanup = {"worktree_removed": False}
    gate_start = time.perf_counter()

    with ExitStack() as stack:
        candidate = create_working_tree_candidate(executor) if working_tree else create_candidate(commit, executor)
        if not working_tree:
            stack.callback(lambda: cleanup.__setitem__("worktree_removed", remove_candidate(candidate, executor)))
        compose_project = None
        if auto_runtime:
            if verbose:
                sys.stdout.write("🐳 Preparing isolated quality runtime (postgres, airflow, platform-api)...\n")
                sys.stdout.flush()
            start_quality_runtime(candidate, executor, reuse_runtime=reuse_runtime, rebuild=rebuild)
            compose_project = "quality-gate-local" if reuse_runtime else f"quality-gate-{candidate.sha[:12].lower()}"
            if not reuse_runtime:
                stack.callback(stop_quality_runtime, candidate, executor, reuse_runtime)
        resources = create_run_resources(candidate.sha, str(secrets.randbelow(1_000_000_000)))

        # Initialize clean quality.log
        with log_path.open("w", encoding="utf-8") as lf:
            lf.write("=" * 72 + "\n")
            lf.write("🛡️   LOCAL QUALITY GATE EXECUTION LOG\n")
            lf.write(f"Candidate Commit : {candidate.sha}\n")
            lf.write(f"Sandbox Worktree : {candidate.worktree.name}\n")
            lf.write(f"Timestamp        : {datetime.now().isoformat()}\n")
            lf.write(f"Phases ({len(selected):02d})     : {', '.join(selected)}\n")
            lf.write("=" * 72 + "\n\n")

        progress = TerminalProgress()

        if verbose:
            sys.stdout.write("\n" + "=" * 72 + "\n")
            sys.stdout.write(f"🛡️   LOCAL QUALITY GATE: Inspecting candidate commit {candidate.sha[:12]}\n")
            sys.stdout.write(f"📁  Sandbox Worktree : {candidate.worktree.name}\n")
            sys.stdout.write(f"⚙️   Selected Phases  : {len(selected)} phases\n")
            sys.stdout.write("=" * 72 + "\n")
            sys.stdout.flush()

        source_control_names = {
            "code-style", "type-check", "sql-quality", "data-quality", "api-quality", "docker-quality", "supply-chain", "performance-quality", "observability-quality", "error-handling", "idempotency-quality", "security-quality", "schema-contract-quality", "maintainability-quality", "architecture-quality", "configuration-quality", "compose-config", "gitleaks", "semgrep", "frontend-check",
            "dbt-parse", "airflow-import", "backend-unit",
            "trivy-fs", "shellcheck", "npm-audit", "pip-audit",
        }
        candidate_check_names = {"unit", "image-scan"}

        phase_results = []
        total_steps = len(selected)

        for idx, phase in enumerate(selected, 1):
            if verbose:
                progress.start_phase(idx, total_steps, phase)
            if hasattr(executor, "start_capture"):
                executor.start_capture()
            step_start = time.perf_counter()

            if phase == "context":
                duration = time.perf_counter() - step_start
                context_details = "Current working tree" if working_tree else "Clean detached worktree"
                res = {"name": "context", "status": "passed", "duration": round(duration, 3), "details": context_details}
                phase_results.append(res)

            elif phase in source_control_names:
                sc_results = run_source_controls(
                    candidate, executor, artifacts, only_phases=[phase], compose_project=compose_project
                )
                res = sc_results[0] if sc_results else {"name": phase, "status": "passed", "duration": round(time.perf_counter() - step_start, 3)}
                phase_results.append(res)

            elif phase == "build":
                build_results = build_candidate_images(candidate, executor)
                build_status = "failed" if any(r.get("status") == "failed" for r in build_results) else "passed"
                duration = time.perf_counter() - step_start
                res = {"name": "build", "status": build_status, "duration": round(duration, 2), "details": build_results}
                phase_results.append(res)

            elif phase in candidate_check_names:
                check_results = run_candidate_checks(candidate, executor, artifacts, only_phases=[phase])
                res = check_results[0] if check_results else {"name": phase, "status": "passed", "duration": round(time.perf_counter() - step_start, 3)}
                phase_results.append(res)

            elif phase == "dataflow-integration":
                try:
                    bootstrap_quality_integration(candidate, executor, reuse_runtime=reuse_runtime)
                    integration_files = [
                        "tests/test_catalog.py",
                        "tests/test_config_pg.py",
                        "tests/test_access_360_profile.py",
                        "tests/test_access_copilot.py",
                        "tests/test_access_governance.py",
                        "tests/test_adhoc_run_api.py",
                        "tests/test_api_access_governance.py",
                        "tests/test_source_schema_contract.py",
                        "tests/test_vector_bundle_contract.py",
                        "tests/test_vector_search_api.py",
                        "tests/test_postgres_rls_security.py",
                        "tests/test_workspace_edit_api.py",
                    ]
                    compose_cmd = quality_runtime_base_command(candidate, reuse_runtime=reuse_runtime)
                    cid_proc = executor.run([*compose_cmd, "ps", "-q", "platform-api"], capture_output=True, text=True, check=False)
                    cid = cid_proc.stdout.strip() if cid_proc.stdout else ""
                    if not cid:
                        raise RuntimeError(
                            "Container 'platform-api' is not running in the isolated quality project."
                        )
                    executor.run(["docker", "exec", cid, "python", "-m", "pytest", *integration_files, "-q"])
                    duration = time.perf_counter() - step_start
                    res = {"name": "dataflow-integration", "status": "passed", "duration": round(duration, 3)}
                    phase_results.append(res)
                except Exception as err:
                    duration = time.perf_counter() - step_start
                    res = {
                        "name": "dataflow-integration",
                        "status": "failed",
                        "duration": round(duration, 3),
                        "error": str(err),
                    }
                    phase_results.append(res)

            captured_output = executor.stop_capture() if hasattr(executor, "stop_capture") else ""
            stats = extract_phase_stats(phase, res.get("status", ""), captured_output, details=res.get("details"))

            if verbose:
                progress.complete_phase(
                    res.get("status", ""),
                    res.get("duration", 0),
                    stats_str=stats,
                    error_str=res.get("error"),
                )

            # Append phase to clean quality.log
            with log_path.open("a", encoding="utf-8") as lf:
                stats_display = f" [{stats}]" if stats else ""
                status_code = res.get("status", "")
                if status_code == "passed":
                    lf.write(f"[PASS] [{idx:02d}/{total_steps:02d}] {phase:<28} ({res.get('duration', 0):.2f}s){stats_display}\n")
                elif status_code == "skipped":
                    lf.write(f"[SKIP] [{idx:02d}/{total_steps:02d}] {phase:<28} ({res.get('duration', 0):.2f}s)\n")
                else:
                    lf.write("\n" + "!" * 72 + "\n")
                    lf.write(f"[FAIL] [{idx:02d}/{total_steps:02d}] {phase} ({res.get('duration', 0):.2f}s){stats_display}\n")
                    if res.get("error"):
                        lf.write(f"Error: {res['error']}\n")
                    if captured_output:
                        lf.write("-" * 72 + "\n")
                        lf.write("Captured Phase Output:\n")
                        lf.write(captured_output.strip() + "\n")
                    lf.write("!" * 72 + "\n\n")

        total_duration = time.perf_counter() - gate_start
        manifest = {
            "commit": commit,
            "candidate": {"sha": candidate.sha, "worktree": str(candidate.worktree)},
            "phases": phase_results,
            "resources": asdict(resources),
            "cleanup": cleanup,
            "total_duration": round(total_duration, 3),
        }
        manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        _write_markdown_report(manifest, report_path)

        # Write summary block to quality.log
        failed_count = sum(1 for p in phase_results if p.get("status") != "passed")
        with log_path.open("a", encoding="utf-8") as lf:
            lf.write("\n" + "=" * 72 + "\n")
            lf.write(f"SUMMARY: Total={len(selected)}, Passed={len(selected) - failed_count}, Failed={failed_count}\n")
            lf.write(f"Total Duration: {total_duration:.2f}s\n")
            lf.write("=" * 72 + "\n")

        if verbose:
            _print_summary_table(manifest)

    return manifest_path


def run_pre_push(stdin, artifacts, executor=None):
    """Run the same candidate contract for every non-deletion pushed SHA."""
    executor = executor or CommandExecutor()
    shas = parse_pre_push(stdin)
    if not shas:
        return []
    results = []
    for sha in shas:
        manifest_path = run_gate(
            sha,
            ",".join(ALL_PHASES),
            Path(artifacts) / sha,
            executor,
            verbose=True,
            auto_runtime=True,
        )
        results.append(manifest_path)
        manifest = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
        summary = summarize(manifest.get("phases", []))
        if summary.exit_code != 0:
            raise RuntimeError(f"Quality gate rejected commit {sha[:12]}")
    return results



def apply_protected_acl(admin_psql):
    """Apply the reviewed, idempotent protected-database policy."""
    return admin_psql(POLICY_SQL.read_text(encoding="utf-8"))


def verify_protected_acl(query):
    """Return ACL failures from a database/role/CONNECT query callback."""
    matrix = {}
    for line in query(_privilege_matrix_sql()).splitlines():
        database, role, can_connect = line.split("|", 2)
        matrix[database, role] = can_connect.strip().lower() in {"t", "true", "1", "connect"}

    failures = []
    for database in ACL_DATABASES:
        for role in MATRIX_ROLES:
            if (database, role) not in matrix:
                failures.append(f"{database}: {role} CONNECT result is missing")
    for database in ACL_DATABASES:
        if matrix.get((database, "PUBLIC")):
            failures.append(f"{database}: PUBLIC still has CONNECT")
    for database, roles in REQUIRED_CONNECT.items():
        for role in sorted(roles):
            if (database, role) in matrix and not matrix[database, role]:
                failures.append(f"{database}: {role} lacks CONNECT")
    for database in ACL_DATABASES:
        if matrix.get((database, QUALITY_PROBE_ROLE)):
            failures.append(f"{database}: {QUALITY_PROBE_ROLE} still has CONNECT")
    return failures


def _acl_evidence_sql():
    databases = ", ".join(repr(database) for database in ACL_DATABASES)
    return f"""
SELECT d.datname || '|' || COALESCE(r.rolname, 'PUBLIC') || '|' || a.privilege_type
FROM pg_database AS d
CROSS JOIN LATERAL aclexplode(COALESCE(d.datacl, acldefault('d', d.datdba))) AS a
LEFT JOIN pg_roles AS r ON r.oid = a.grantee
WHERE d.datname IN ({databases})
  AND a.privilege_type IN ('CONNECT', 'TEMPORARY')
ORDER BY d.datname, COALESCE(r.rolname, 'PUBLIC'), a.privilege_type;
"""


def _privilege_matrix_sql():
    databases = ", ".join(f"({database!r})" for database in ACL_DATABASES)
    database_names = ", ".join(repr(database) for database in ACL_DATABASES)
    roles = ", ".join(f"({role!r})" for role in (*APPLICATION_ROLES, QUALITY_PROBE_ROLE))
    return f"""
WITH databases(datname) AS (VALUES {databases}),
     roles(rolname) AS (VALUES {roles})
SELECT matrix.line
FROM (
    SELECT databases.datname || '|' || roles.rolname || '|' ||
           has_database_privilege(roles.rolname, databases.datname, 'CONNECT')
    FROM databases CROSS JOIN roles
    UNION ALL
    SELECT d.datname || '|PUBLIC|' || EXISTS (
        SELECT 1
        FROM aclexplode(COALESCE(d.datacl, acldefault('d', d.datdba))) AS a
        WHERE a.grantee = 0 AND a.privilege_type = 'CONNECT'
    )
    FROM pg_database AS d
    WHERE d.datname IN ({database_names})
) AS matrix(line)
ORDER BY matrix.line;
"""


def _postgres_service_is_running():
    result = subprocess.run(
        ["docker", "compose", "ps", "--status", "running", "--services", "postgres"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    return "postgres" in result.stdout.split()


def _admin_psql(sql):
    result = subprocess.run(
        [
            "docker",
            "compose",
            "exec",
            "-T",
            "postgres",
            "psql",
            "-v",
            "ON_ERROR_STOP=1",
            "--username",
            "postgres",
            "--dbname",
            "postgres",
            "--tuples-only",
            "--no-align",
            "--field-separator=|",
            "--command",
            sql,
        ],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    return result.stdout


def _create_quality_probe(admin_psql):
    existing = admin_psql(
        "SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'quality_probe');"
    ).strip()
    if existing.lower() in {"t", "true", "1"}:
        raise RuntimeError("refusing to reuse pre-existing quality_probe role")
    admin_psql(
        "CREATE ROLE quality_probe NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE "
        "NOINHERIT NOBYPASSRLS;"
    )


def bootstrap_postgres(admin_psql=_admin_psql):
    if not _postgres_service_is_running():
        raise RuntimeError("postgres service is not running; start it before bootstrap-postgres")

    _create_quality_probe(admin_psql)
    try:
        print("Before protected database ACLs:")
        print(admin_psql(_acl_evidence_sql()).rstrip())
        apply_protected_acl(admin_psql)
        print("After protected database ACLs:")
        print(admin_psql(_acl_evidence_sql()).rstrip())
        failures = verify_protected_acl(admin_psql)
    finally:
        admin_psql("DROP ROLE quality_probe;")
    if failures:
        raise RuntimeError("ACL verification failed:\n" + "\n".join(failures))


def main(argv=None):
    parser = argparse.ArgumentParser(description="Local quality gate")
    subcommands = parser.add_subparsers(dest="command", required=True)
    subcommands.add_parser("bootstrap-postgres", help="apply and verify protected PostgreSQL ACLs")
    subcommands.add_parser("clean", help="stop and remove isolated quality containers and volumes")
    run_parser = subcommands.add_parser("run", help="run the gate for one commit")
    run_parser.add_argument("--commit", required=True, help="commit SHA or revision to test")
    run_parser.add_argument("--phases", default=DEFAULT_QUALITY_PHASES, help="comma-separated gate phases")
    run_parser.add_argument(
        "--artifacts",
        default=str(ROOT / ".quality" / "artifacts"),
        help="directory for this run's manifest",
    )
    run_parser.add_argument(
        "--working-tree",
        action="store_true",
        help="check the current working tree, including uncommitted edits (manual dev runs only)",
    )
    run_parser.add_argument(
        "--auto-runtime",
        action="store_true",
        help="start an isolated quality Compose project and clean it up after the run",
    )
    run_parser.add_argument(
        "--reuse-runtime",
        action="store_true",
        help="reuse existing quality runtime containers across runs for faster execution",
    )
    run_parser.add_argument(
        "--rebuild",
        action="store_true",
        help="force rebuild quality runtime images when starting containers",
    )
    pre_push_parser = subcommands.add_parser("pre-push", help="run the gate for pushed refs from stdin")
    pre_push_parser.add_argument("remote_name")
    pre_push_parser.add_argument("remote_url")
    args = parser.parse_args(argv)
    try:
        if args.command == "bootstrap-postgres":
            bootstrap_postgres()
        elif args.command == "clean":
            clean_quality_runtime()
        elif args.command == "run":
            manifest_path = run_gate(
                args.commit,
                args.phases,
                args.artifacts,
                working_tree=args.working_tree,
                auto_runtime=args.auto_runtime,
                reuse_runtime=args.reuse_runtime,
                rebuild=args.rebuild,
            )
            manifest = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
            summary = summarize(manifest.get("phases", []))
            if summary.exit_code != 0:
                return summary.exit_code
        elif args.command == "pre-push":
            run_pre_push(sys.stdin.read(), ROOT / ".quality" / "artifacts")
    except (RuntimeError, ValueError, subprocess.CalledProcessError) as error:
        print(f"{args.command} failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
