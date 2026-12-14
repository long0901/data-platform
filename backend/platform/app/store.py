"""Version store — versions/<apply_id>/{bundle/, build/, manifest.json}; current = symlink.

bundle/ = source of truth (nội dung zip — diff/export đọc đây)
build/  = compiled artifact (dags/, sources/, dbt/ — Airflow đọc đây)
Tách 2 tầng như dbt target/ hay terraform .terraform/ — v1 trộn chung root nên
export lẫn compiled code và diff phải lọc bằng heuristics."""

from __future__ import annotations

import fcntl
import json
import logging
import os
import re
import shutil
import tempfile
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

from app.bundle.schema import ResourceDoc, WorkspaceDoc
from app.config import get_settings

_DOCS_CACHE: dict[tuple[str, str | None], list[ResourceDoc]] = {}
_CACHE_LOCK = threading.Lock()


def workspace_dir() -> Path:
    return Path(get_settings().workspace_dir)


# run_id của Airflow chứa ':' và '+' (vd scheduled__2026-08-18T16:00:00+00:00) nên không
# dùng trực tiếp làm tên thư mục. Bản sao thứ hai của luật này nằm ở
# backend/airflow/dags/platform_runtime (task ghi) — platform-api và task runtime chạy ở 2
# container khác nhau nên không import chéo được. Lệch nhau thì task ghi run_results.json
# vào một đường mà API đọc ở đường khác, UI im lặng báo "chưa có kết quả".
# test_dbt_selector.py::test_dbt_run_dir_matches_sanitize_rule_used_in_generated_dag khoá
# hai bên bằng nhau ở CI.
RUN_DIR_SANITIZE_PATTERN = r"[^A-Za-z0-9_.-]"


def dbt_run_dir(dag_id: str, run_id: str) -> Path:
    """Thư mục dbt --target-path của một dag run, nằm trong volume workspace.

    Volume ./workspace được mount ở CẢ airflow-worker lẫn platform-api cùng path, nên API
    đọc thẳng run_results.json thay vì bắt task in marker ra stdout rồi quét ngược log.
    """
    safe = re.sub(RUN_DIR_SANITIZE_PATTERN, "_", str(run_id))
    return workspace_dir() / "runs" / dag_id / safe


def versions_dir() -> Path:
    return workspace_dir() / "versions"


def current_link() -> Path:
    return workspace_dir() / "current"


def history_file() -> Path:
    return workspace_dir() / "history.json"


def rollbackable_apply_ids() -> set[str]:
    vdir = versions_dir()
    if not vdir.exists():
        return set()
    return {p.name for p in vdir.iterdir() if p.is_dir() and (p / "manifest.json").is_file()}


@contextmanager
def workspace_lock():
    """File lock cho apply/rollback/history — 2 apply đồng thời không giẫm nhau."""
    workspace_dir().mkdir(parents=True, exist_ok=True)
    lock_path = workspace_dir() / ".lock"
    with open(lock_path, "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def create_version(
    bundle_entries: dict[str, bytes], build_files: dict[str, str], apply_id: str, manifest: dict
) -> Path:
    vdir = versions_dir() / apply_id
    bundle_root = (vdir / "bundle").resolve()
    for rel, content in bundle_entries.items():
        norm_rel = rel.replace("\\", "/")
        if norm_rel.startswith(("__MACOSX/", ".")):
            continue
        target = (vdir / "bundle" / norm_rel).resolve()
        # backstop chống zip-slip (nguồn thật của rule ở unzip_entries — Plan/Apply đều
        # đi qua đó): rel tuyệt đối hoặc chứa '..' thoát khỏi bundle_root phải bị từ chối
        # triệt để, không chỉ heuristic startswith(".") — vd 'pipelines/../../../../etc/x'
        # không bắt đầu bằng '.' nhưng vẫn thoát ra ngoài workspace khi resolve.
        if not target.is_relative_to(bundle_root):
            raise ValueError(f"bundle entry không hợp lệ (path traversal/zip-slip): {rel!r}")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    for rel, build_content in build_files.items():
        norm_rel = rel.replace("\\", "/")
        target = vdir / "build" / norm_rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(build_content)
    # manifest.json ghi SAU CÙNG có chủ đích: đây là marker "version ghi xong hoàn chỉnh"
    # mà activate_version() và gc_versions() dựa vào — nếu tiến trình chết giữa vòng lặp
    # bundle/build ở trên (ENOSPC/kill/EPERM), version dở dang sẽ KHÔNG có manifest.json.
    (vdir / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False))
    return vdir


def activate_version(apply_id: str) -> None:
    """Atomic swap: symlink tạm rồi os.replace — current không bao giờ 'biến mất'
    (v1 unlink trước, symlink sau -> dag-processor scan đúng khe hở thấy 0 DAG)."""
    vdir = versions_dir() / apply_id
    if not vdir.exists():
        raise FileNotFoundError(f"version {apply_id} not found")
    if not (vdir / "manifest.json").exists():
        # version ghi dở dang (create_version chết giữa chừng) — activate sẽ trỏ current
        # vào 1 cây build/dags thiếu file, dag-processor thấy DAG rỗng/hỏng. Từ chối thẳng
        # thay vì để rollback sau này vô tình activate rác.
        raise FileNotFoundError(f"version {apply_id} chưa ghi xong (thiếu manifest.json) — không thể activate")
    tmp = workspace_dir() / f".current_tmp_{os.getpid()}"
    if tmp.is_symlink() or tmp.exists():
        tmp.unlink()
    tmp.symlink_to(vdir, target_is_directory=True)
    os.replace(tmp, current_link())


def get_active_apply_id() -> str | None:
    link = current_link()
    if link.is_symlink():
        return Path(os.readlink(link)).name
    return None


def get_workspace_docs() -> list[ResourceDoc]:
    """Đọc CHỈ current/bundle — source of truth, cache theo (workspace_dir, active_apply_id)."""
    bundle_dir = current_link() / "bundle"
    if not bundle_dir.exists():
        return []
    active_id = get_active_apply_id()
    cache_key = (str(workspace_dir().resolve()), active_id)
    with _CACHE_LOCK:
        if cache_key in _DOCS_CACHE:
            return _DOCS_CACHE[cache_key]
        entries = {
            str(p.relative_to(bundle_dir)).replace("\\", "/"): p.read_bytes()
            for p in bundle_dir.rglob("*")
            if p.is_file()
        }
        docs = WorkspaceDoc.load_from_entries(entries).resources
        _DOCS_CACHE.clear()
        _DOCS_CACHE[cache_key] = docs
        return docs


def get_current_manifest() -> dict[str, Any] | None:
    """Đọc manifest.json từ current active version."""
    mpath = current_link() / "manifest.json"
    if mpath.exists():
        try:
            return json.loads(mpath.read_text(encoding="utf-8"))
        except Exception:
            return None
    return None


def get_current_dbt_lineage() -> dict[str, Any] | None:
    """Đọc lineage.json từ current active dbt build."""
    lpath = current_link() / "build" / "dbt" / "lineage.json"
    if lpath.exists():
        try:
            return json.loads(lpath.read_text(encoding="utf-8"))
        except Exception:
            return None
    return None


def get_active_dag_ids() -> list[str]:
    """Mọi dag_id compiled đang active (v1 lấy file đầu tiên — sai khi nhiều pipeline)."""
    dags_dir = current_link() / "build" / "dags"
    if not dags_dir.exists():
        return []
    return sorted(p.stem for p in dags_dir.glob("*.py"))


def save_history(record: dict) -> None:
    """Lưu lịch sử apply/rollback.
    LƯU Ý: Caller PHẢI giữ store.workspace_lock() vì fcntl flock không reentrant.
    Ghi atomic qua file tạm cùng thư mục + os.replace để tránh race khi đọc."""
    hist = list_history()
    hist.insert(0, record)
    hfile = history_file()
    hfile.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(dir=str(hfile.parent), prefix="history_", suffix=".tmp")
    try:
        with open(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps(hist, indent=2, ensure_ascii=False))
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, hfile)
    except Exception:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise


def list_history() -> list[dict]:
    if not history_file().exists():
        return []
    try:
        return json.loads(history_file().read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        logger.warning("history.json bị lỗi định dạng / corrupt: %s", e)
        return []


def gc_versions(keep: int = 20) -> list[str]:
    """Xóa version cũ, giữ `keep` gần nhất (theo tên = timestamp tạo) + version đang active.

    `keep=0` (hoặc falsy) nghĩa là "không giới hạn cửa sổ" -> giữ TẤT CẢ version hoàn chỉnh,
    không xóa gì (giữ nguyên hành vi v1: dirs[:-keep] khi keep=0 lặp rỗng -> không xóa).
    Đây là lựa chọn có chủ đích, không phải mặc định ngẫu nhiên: caller gọi keep=0 nhiều khả
    năng là chưa cấu hình / muốn tắt gc tạm thời, không phải ý định "xóa hết trừ active".

    Version thiếu manifest.json (ghi dở dang do crash giữa create_version — xem Important 2)
    luôn bị coi là rác và xóa ngay, không tính vào cửa sổ `keep`, trừ khi đang active — nhưng
    activate_version() đã từ chối activate version thiếu manifest nên trường hợp active mà
    thiếu manifest thực tế không xảy ra; check vẫn giữ ở đây làm an toàn kép.
    Trả list apply_id đã xóa."""
    active = get_active_apply_id()
    dirs = sorted(
        (p for p in versions_dir().iterdir() if p.is_dir()), key=lambda p: p.name
    )  # apply_id có timestamp -> sort được
    complete = [p for p in dirs if (p / "manifest.json").exists()]
    keep_names = {p.name for p in (complete[-keep:] if keep else complete)}
    removed = []
    for old in dirs:
        if old.name == active or old.name in keep_names:
            continue
        shutil.rmtree(old)
        removed.append(old.name)
    return removed
