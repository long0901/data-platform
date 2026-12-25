from __future__ import annotations

import json
import logging
from pathlib import Path

import psycopg2
from fastapi import APIRouter, Depends, HTTPException

from app.core.config import Settings, get_settings, require_pg_creds
from app.services import store

logger = logging.getLogger(__name__)
router = APIRouter(tags=["health"])


@router.get("/health")
def health(settings: Settings = Depends(get_settings)):
    return {
        "status": "ok",
        "active_apply_id": store.get_active_apply_id(),
        "instance_marker": settings.instance_marker,
    }


@router.get("/ready")
def ready(settings: Settings = Depends(get_settings)):
    try:
        creds = require_pg_creds(settings)
        with psycopg2.connect(
            host=creds.host,
            port=creds.port,
            dbname=creds.database,
            user=creds.username,
            password=creds.password,
            connect_timeout=3,
        ) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
    except Exception as e:
        logger.warning("Readiness probe: Database unreachable — %s", e)
        raise HTTPException(status_code=503, detail=f"Database not ready: {e}") from None

    return {
        "status": "ready",
        "database": "connected",
        "active_apply_id": store.get_active_apply_id(),
        "workspace_dir": str(store.workspace_dir()),
    }


@router.get("/demo/status")
def demo_status(settings: Settings = Depends(get_settings)):
    marker = Path(settings.workspace_dir) / ".system" / "demo_seed_state.json"
    if not marker.is_file():
        return {"is_demo": False, "status": "none"}
    try:
        data = json.loads(marker.read_text(encoding="utf-8"))
        return {"is_demo": data.get("workspace_mode") == "demo", **data}
    except (OSError, json.JSONDecodeError):
        return {"is_demo": True, "status": "failed", "error": "invalid demo marker"}
