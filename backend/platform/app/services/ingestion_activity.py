"""Bounded, server-owned ingestion activity read model."""

from __future__ import annotations

import math
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel

from app.services.airflow_client import list_recent_dag_runs
from app.services.ingestion_status import get_ingestion_runtime_status

MAX_RECENT_RUNS = 50
MAX_SOURCE_HISTORY = 8
ACTIVE_RUN_STATES = {"queued", "running"}


class ActivityRun(BaseModel):
    dag_id: str
    dag_run_id: str
    source_name: str
    state: str
    started_at: str | None = None
    duration_seconds: float | None = None


class StatusRunItem(BaseModel):
    dag_run_id: str
    state: str
    started_at: str | None = None
    duration_seconds: float | None = None


class SourceActivity(BaseModel):
    name: str
    connection: dict[str, str]
    task_state: str


class ExecutionPolicy(BaseModel):
    can_run: bool = True
    retry_after_seconds: int = 0
    reason: str | None = None


class IngestionActivity(BaseModel):
    sources: list[SourceActivity]
    recent_runs: list[ActivityRun]
    source_status_history: dict[str, list[StatusRunItem]]
    selected_source_runs: list[ActivityRun]
    execution_policy: ExecutionPolicy
    generated_at: str


def _policy_for_runs(runs: list[ActivityRun]) -> ExecutionPolicy:
    active = next((run for run in runs if run.state.lower() in ACTIVE_RUN_STATES), None)
    if active:
        return ExecutionPolicy(
            can_run=False,
            retry_after_seconds=15,
            reason="A run for this source is already queued or running.",
        )
    return ExecutionPolicy()


def get_execution_policy(source_name: str) -> ExecutionPolicy:
    response = build_ingestion_activity(source_name, 50)
    return _policy_for_runs(response.selected_source_runs)


def resolve_run_source(run: dict[str, Any], sources_by_name: dict[str, dict[str, Any]]) -> str | None:
    if run.get("dag_id") == "adhoc_ingest":
        name = str((run.get("conf") or {}).get("source") or "")
        return name if name in sources_by_name else None
    return next(
        (name for name, source in sources_by_name.items() if run.get("dag_id") == source.get("dag_id")),
        None,
    )


def _timestamp(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
    except ValueError:
        return None


def _duration_seconds(run: dict[str, Any]) -> float | None:
    if run.get("duration") is not None:
        try:
            duration = float(run["duration"])
        except (TypeError, ValueError):
            return None
        return duration if math.isfinite(duration) else None
    started = run.get("start_date") or run.get("started_at")
    ended = run.get("end_date") or run.get("ended_at")
    if not started or not ended:
        return None
    started_at = _timestamp(started)
    ended_at = _timestamp(ended)
    if started_at is None or ended_at is None:
        return None
    return (ended_at - started_at).total_seconds()


def _normalize_run(run: dict[str, Any], source_name: str) -> ActivityRun:
    raw_started_at = run.get("start_date") or run.get("started_at")
    return ActivityRun(
        dag_id=str(run.get("dag_id") or ""),
        dag_run_id=str(run.get("dag_run_id") or run.get("run_id") or ""),
        source_name=source_name,
        state=str(run.get("state") or "unknown"),
        started_at=raw_started_at if _timestamp(raw_started_at) is not None else None,
        duration_seconds=_duration_seconds(run),
    )


def _source_activity(source: dict[str, Any]) -> SourceActivity:
    raw_connection = source.get("connection")
    if isinstance(raw_connection, dict):
        connection_name = str(raw_connection.get("name") or "unassigned")
    else:
        connection_name = str(raw_connection or "unassigned")
    return SourceActivity(
        name=str(source.get("name") or ""),
        connection={"name": connection_name, "display_name": connection_name.upper()},
        task_state=str(source.get("task_state") or "unknown"),
    )


def build_ingestion_activity(
    selected_source: str | None = None, recent_limit: int = MAX_RECENT_RUNS
) -> IngestionActivity:
    runtime_status = get_ingestion_runtime_status()
    runtime_sources = runtime_status.get("sources") or []
    sources_by_name = {str(source.get("name")): source for source in runtime_sources if source.get("name")}

    normalized: list[ActivityRun] = []
    for run in list_recent_dag_runs(MAX_RECENT_RUNS):
        source_name = resolve_run_source(run, sources_by_name)
        if source_name is not None:
            normalized.append(_normalize_run(run, source_name))
    normalized.sort(
        key=lambda item: _timestamp(item.started_at) or datetime.min.replace(tzinfo=UTC),
        reverse=True,
    )

    bounded_limit = min(max(1, recent_limit), MAX_RECENT_RUNS)
    history: dict[str, list[StatusRunItem]] = {name: [] for name in sources_by_name}
    for item in normalized:
        if len(history[item.source_name]) < MAX_SOURCE_HISTORY:
            history[item.source_name].append(
                StatusRunItem(
                    dag_run_id=item.dag_run_id,
                    state=item.state,
                    started_at=item.started_at,
                    duration_seconds=item.duration_seconds,
                )
            )

    selected_source_runs = [
        item for item in normalized if selected_source is not None and item.source_name == selected_source
    ][:MAX_RECENT_RUNS]

    return IngestionActivity(
        sources=[_source_activity(source) for source in runtime_sources if source.get("name")],
        recent_runs=normalized[:bounded_limit],
        source_status_history=history,
        selected_source_runs=selected_source_runs,
        execution_policy=_policy_for_runs(selected_source_runs),
        generated_at=datetime.now().astimezone().isoformat(),
    )
