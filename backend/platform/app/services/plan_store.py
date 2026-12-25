"""Plan artifact store (Terraform-style): Plan lưu bundle + diff, Apply chỉ áp plan_id.

Layout: {workspace}/plans/<plan_id>/{bundle.zip, plan.json}. GC giữ 20 plan gần nhất."""

from __future__ import annotations

import datetime
import hashlib
import json
import shutil
import uuid
from pathlib import Path

from app.core.config import get_settings


def plans_dir() -> Path:
    return Path(get_settings().workspace_dir) / "plans"


def save_plan(zip_bytes: bytes, plan: dict, base_apply_id: str | None) -> str:
    """Lưu plan artifact. Caller (api.py / apply_engine.py) PHẢI giữ store.workspace_lock()
    để đảm bảo tính serialized và loại bỏ TOCTOU race condition."""
    ts = datetime.datetime.now(datetime.UTC).strftime("%Y%m%d_%H%M%S_%f")
    plan_id = f"plan_{ts}_{uuid.uuid4().hex[:6]}"
    pdir = plans_dir() / plan_id
    pdir.mkdir(parents=True, exist_ok=True)
    (pdir / "bundle.zip").write_bytes(zip_bytes)
    (pdir / "plan.json").write_text(
        json.dumps(
            {
                "plan_id": plan_id,
                "created_at": datetime.datetime.now(datetime.UTC).isoformat(),
                "bundle_sha256": hashlib.sha256(zip_bytes).hexdigest(),
                "base_apply_id": base_apply_id,  # version active lúc plan — apply verify chưa đổi
                "plan": plan,
            },
            indent=2,
            ensure_ascii=False,
        )
    )
    _gc(keep=20)
    return plan_id


def load_plan(plan_id: str) -> dict | None:
    pdir = plans_dir() / plan_id
    if not (pdir / "plan.json").exists():
        return None
    try:
        meta = json.loads((pdir / "plan.json").read_text())
        zip_bytes = (pdir / "bundle.zip").read_bytes()
        if hashlib.sha256(zip_bytes).hexdigest() != meta["bundle_sha256"]:
            return None  # artifact bị sửa tay — coi như không hợp lệ
        return {
            "plan": meta["plan"],
            "zip_bytes": zip_bytes,
            "base_apply_id": meta["base_apply_id"],
            "created_at": meta["created_at"],
        }
    except (json.JSONDecodeError, OSError, KeyError):
        return None  # corrupted or partially-written artifact


def _gc(keep: int = 20) -> None:
    p_dir = plans_dir()
    if not p_dir.exists():
        return
    dirs = sorted((p for p in p_dir.iterdir() if p.is_dir()), key=lambda p: p.stat().st_mtime)
    for old in dirs[:-keep] if keep else []:
        shutil.rmtree(old, ignore_errors=True)
