"""Runtime dùng chung cho MỌI DAG của platform — compiled lẫn static.

Vì sao tồn tại: `dag_compiler.py` trước đây nhúng toàn bộ các hàm dưới đây vào một chuỗi
f-string (170/272 dòng của file là code bị đóng ngoặc kép). Hệ quả:
  - escape kép `{{ }}` khắp nơi, không đọc được, dễ vỡ;
  - không unit-test trực tiếp được — muốn test phải compile DAG rồi exec;
  - mỗi version đã apply đóng băng một BẢN SAO, nên sửa bug ở đây phải re-apply toàn bộ
    bundle mới ăn fix.
Đưa về module thật thì cả ba vấn đề biến mất, và hai DAG ad-hoc (adhoc_ingest/adhoc_dbt)
dùng lại được thay vì copy lần thứ ba.

QUAN TRỌNG — version pinning: `build_dir` LUÔN là tham số, module này không bao giờ tự
đoán. DAG compiled truyền `Path(__file__).resolve().parent.parent` (đã resolve xuyên
symlink `current` lúc parse) nên một dag run giữ nguyên code version của nó kể cả khi có
Apply mới giữa chừng. DAG ad-hoc thì cố ý dùng `current_build_dir()` — chạy thử luôn phải
là "cái tôi vừa Apply".

Module này nằm trong DAGS_FOLDER nên PHẢI được liệt kê trong `.airflowignore`, nếu không
dag-processor sẽ parse nó như một DAG file (safe mode chỉ bỏ qua file không chứa chuỗi
"dag"/"airflow", mà file này có cả hai).
"""

from __future__ import annotations

import logging
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

# run_id của Airflow chứa ':' và '+' (vd scheduled__2026-08-18T16:00:00+00:00) nên không
# dùng trực tiếp làm tên thư mục.
# NGUỒN THẬT của luật này phải khớp app/store.py:RUN_DIR_SANITIZE_PATTERN — platform-api
# dùng nó để đọc lại đúng thư mục mà task đã ghi. Hai bên nằm ở 2 container khác nhau nên
# không import chéo được; test_run_dir_pattern_contract.py khoá chúng bằng nhau ở CI.
RUN_DIR_SANITIZE_PATTERN = r"[^A-Za-z0-9_.-]"

# Số thư mục dbt target giữ lại mỗi DAG (cron 5 phút => 288 thư mục/ngày nếu không dọn)
DBT_RUN_DIRS_KEEP = 50

WORKSPACE_ENV = "PLATFORM_WORKSPACE_DIR"
DEFAULT_WORKSPACE = "/opt/platform/workspace"


# --------------------------------------------------------------------------- paths


def workspace_dir() -> Path:
    return Path(os.environ.get(WORKSPACE_ENV, DEFAULT_WORKSPACE))


def current_build_dir() -> Path:
    """`workspace/current/build` đã resolve — chỉ dùng cho DAG ad-hoc (không pin version)."""
    return (workspace_dir() / "current" / "build").resolve()


def sanitize_run_id(run_id) -> str:
    return re.sub(RUN_DIR_SANITIZE_PATTERN, "_", str(run_id))


def gc_run_dirs(dag_runs_dir: Path, keep: int = DBT_RUN_DIRS_KEEP) -> None:
    """Giữ `keep` thư mục run gần nhất, xoá phần cũ hơn.

    DAG chạy mỗi 5 phút => 288 thư mục target dbt mỗi ngày, mỗi thư mục có manifest.json
    vài trăm KB. Không dọn thì đầy đĩa.
    """
    try:
        subdirs = sorted(
            (p for p in dag_runs_dir.iterdir() if p.is_dir()),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
    except OSError:
        return
    for stale in subdirs[keep:]:
        shutil.rmtree(stale, ignore_errors=True)


def dbt_target_dir(dag_id: str, run_id, keep: int = DBT_RUN_DIRS_KEEP) -> Path:
    """--target-path của một dag run, nằm trong volume workspace.

    Volume ./workspace mount ở CẢ task runtime lẫn platform-api cùng path, nên API đọc
    thẳng run_results.json thay vì bắt task in marker ra stdout rồi quét ngược log.
    """
    dag_runs_dir = workspace_dir() / "runs" / dag_id
    target_dir = dag_runs_dir / sanitize_run_id(run_id)
    target_dir.mkdir(parents=True, exist_ok=True)
    gc_run_dirs(dag_runs_dir, keep)
    return target_dir


# --------------------------------------------------------------------------- airflow


def skip(reason: str):
    try:
        from airflow.sdk.exceptions import AirflowSkipException
    except ImportError:
        from airflow.exceptions import AirflowSkipException
    raise AirflowSkipException(reason)


def conf_of(context: dict) -> dict:
    return (context.get("dag_run") and context["dag_run"].conf) or {}


# --------------------------------------------------------------------------- bundle


def load_bundle_docs(kind: str) -> dict[str, dict]:
    """Đọc bundle active, trả {metadata.name: spec} cho mọi doc có `kind` đã cho.

    Đây là ALLOWLIST của các DAG ad-hoc, và nó cố ý đọc TỪ BUNDLE chứ không từ spec của
    một DAG nào: một dlt_source vừa tạo, chưa gắn vào pipeline nào, vẫn phải chạy thử
    được. Buộc source phải thuộc một DAG mới chạy được chính là thứ đang bị gỡ bỏ.
    """
    import yaml

    bundle_dir = workspace_dir() / "current" / "bundle"
    out: dict[str, dict] = {}
    if not bundle_dir.exists():
        return out
    for path in sorted(bundle_dir.rglob("*")):
        if not path.is_file() or path.suffix not in (".yaml", ".yml"):
            continue
        try:
            doc = yaml.safe_load(path.read_text(encoding="utf-8"))
        except (OSError, yaml.YAMLError):
            continue
        if not isinstance(doc, dict) or doc.get("kind") != kind:
            continue
        name = (doc.get("metadata") or {}).get("name")
        if isinstance(name, str) and name:
            out[name] = doc.get("spec") or {}
    return out


def dest_table_of(source_name: str, spec: dict) -> str:
    return spec.get("dest_table") or spec.get("table") or source_name


# --------------------------------------------------------------------------- dlt


def import_source_module(source: str, build_dir: Path, fresh: bool = False):
    """Import `sources.<source>` từ `build_dir`.

    `fresh=True` (DAG ad-hoc): xoá cache sys.modules trước khi import. DAG compiled không
    cần vì build_dir của nó được pin theo version ngay trong tên file DAG; DAG ad-hoc thì
    trỏ vào `current`, nên sau một lần Apply, module `sources.x` còn nằm trong sys.modules
    sẽ vẫn là code của VERSION CŨ — chạy thử xong tưởng đã fix mà thực ra chưa.
    """
    root = str(build_dir)
    if root not in sys.path:
        # namespace `sources/` (KHÔNG phải `dlt/`) để không shadow package dlt thật
        sys.path.insert(0, root)
    if fresh:
        import importlib

        for mod in [m for m in sys.modules if m == "sources" or m.startswith("sources.")]:
            sys.modules.pop(mod, None)
        importlib.invalidate_caches()
    return __import__(f"sources.{source}", fromlist=[source])


def _decrypt_connection_secret(stored: str) -> str:
    if not stored or not stored.startswith("enc:v1:"):
        return stored
    import base64
    import hashlib
    import hmac

    raw_key = (
        os.environ.get("PLATFORM_CONNECTION_KEY")
        or os.environ.get("AIRFLOW__CORE__FERNET_KEY")
        or os.environ.get("PLATFORM_API_TOKEN")
        or "data-platform-local-conn-key-v1"
    ).encode("utf-8")
    raw = base64.urlsafe_b64decode(stored[len("enc:v1:") :].encode("ascii"))
    if len(raw) < 64:
        raise ValueError("Corrupted encrypted connection secret")
    salt, nonce, tag, ct = raw[:16], raw[16:32], raw[32:64], raw[64:]
    material = hashlib.pbkdf2_hmac("sha256", raw_key, salt, 60_000, dklen=64)
    enc_key, mac_key = material[:32], material[32:]
    expected = hmac.new(mac_key, salt + nonce + ct, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected):
        raise ValueError("Invalid connection secret signature — check PLATFORM_CONNECTION_KEY")
    blocks = bytearray()
    counter = 0
    while len(blocks) < len(ct):
        blocks.extend(hashlib.sha256(enc_key + nonce + counter.to_bytes(4, "big")).digest())
        counter += 1
    return bytes(a ^ b for a, b in zip(ct, blocks[: len(ct)], strict=True)).decode("utf-8")


def _load_dynamic_connection_urls() -> dict[str, str]:
    """Read UI-managed connections from <WORKSPACE_DIR>/.connections.json and build SQLAlchemy URLs."""
    import json
    from urllib.parse import quote_plus

    conn_file = Path(os.environ.get("PLATFORM_WORKSPACE_DIR", "/opt/platform/workspace")) / ".connections.json"
    if not conn_file.is_file():
        return {}
    try:
        data = json.loads(conn_file.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"[WARN] Failed to read {conn_file}: {exc}")
        return {}
    if not isinstance(data, dict):
        return {}

    driver_map = {
        "postgres": "postgresql+psycopg2",
        "mysql": "mysql+pymysql",
        "mssql": "mssql+pymssql",
    }
    urls: dict[str, str] = {}
    for name, rec in data.items():
        if not isinstance(name, str) or not isinstance(rec, dict):
            continue
        driver = driver_map.get(str(rec.get("db_type") or ""))
        if not driver:
            continue
        password = _decrypt_connection_secret(str(rec.get("password_enc") or ""))
        user_enc = quote_plus(str(rec.get("username") or ""))
        pass_enc = quote_plus(password)
        db_enc = quote_plus(str(rec.get("database") or ""))
        host = str(rec.get("host") or "")
        port = int(rec.get("port") or 5432)
        db_type = str(rec.get("db_type") or "")
        base_url = f"{driver}://{user_enc}:{pass_enc}@{host}:{port}/{db_enc}"
        if rec.get("ssl"):
            if db_type == "postgres":
                base_url += "?sslmode=require"
            elif db_type == "mysql":
                base_url += f"?ssl_ca={quote_plus('/etc/ssl/certs/ca-certificates.crt')}"
        urls[name.strip().lower()] = base_url
    return urls


def hydrate_connection_env() -> None:
    """Inject UI-managed connection URLs into os.environ['PLATFORM_CONN_<NAME>'] for dlt tasks."""
    for name, url in _load_dynamic_connection_urls().items():
        os.environ[f"PLATFORM_CONN_{name.upper()}"] = url


def resolve_connection_url(name: str) -> str | None:
    """Resolve a connection URL from .connections.json first, falling back to env var."""
    clean = name.strip().lower()
    urls = _load_dynamic_connection_urls()
    if clean in urls:
        return urls[clean]
    return os.environ.get(f"PLATFORM_CONN_{clean.upper()}")


def make_dlt_callable(source: str, build_dir: Path):
    """Task nạp một dlt source trong DAG batch. Lazy import — parse DAG không cần lib dlt.

    KHÔNG còn nhánh `conf["sources"]` + AirflowSkipException: chạy lẻ một source giờ đi qua
    DAG `adhoc_ingest`. Trước đây trigger một source phải đánh thức CẢ DAG rồi để 29 task
    khác thức dậy chỉ để ném SkipException — tốn process pool và chiếm slot max_active_runs.
    """

    def callable_func(**context) -> None:
        hydrate_connection_env()
        conf = conf_of(context)
        mod = import_source_module(source, build_dir)
        mod.ingest(test_mode=bool(conf.get("test")))

    return callable_func


# --------------------------------------------------------------------------- dbt

# Mỗi action map sang MỘT lệnh dbt cố định. Đây là enum đóng có chủ đích: `action` đến từ
# dag_run.conf (người dùng bấm nút trên UI), không được phép trở thành chuỗi lệnh tự do.
#
# `preview` dùng `dbt show`: compile + chạy SELECT thật rồi in vài dòng ra log, KHÔNG
# materialize gì. Đây là mức mặc định cho nút "chạy thử model".
#
# CỐ Ý KHÔNG có `--empty`: nghe thì giống "dry run" nhưng nó VẪN execute model SQL vào
# warehouse thật (schema-only dry run). Với +materialized: table ở dimensions/facts/marts,
# chạy --empty trên một model đang có dữ liệu sẽ THAY nó bằng bảng rỗng. Và không né được
# bằng --target khác: macro generate_schema_name của dự án trả custom_schema_name khi model
# có +schema, nên đổi target không đổi schema đích.
DBT_ACTIONS = {
    "preview": ("show", ("--limit", "5")),
    "compile": ("compile", ()),
    "build": ("build", ()),
    "run": ("run", ()),
    "test": ("test", ()),
    "seed": ("seed", ()),
}


def run_dbt(
    action: str,
    selector: str,
    build_dir: Path,
    target_dir: Path,
    extra_flags: tuple[str, ...] = (),
    profiles_dir: str = "/opt/dbt",
) -> None:
    """Chạy dbt CLI. Raise RuntimeError nếu exit code khác 0."""
    log_dir = Path(tempfile.gettempdir()) / "dbt-logs"
    log_dir.mkdir(parents=True, exist_ok=True)

    cmd = [
        "dbt",
        action,
        "--profiles-dir",
        profiles_dir,
        "--target-path",
        str(target_dir),
        "--log-path",
        str(log_dir),
    ]
    if selector:
        cmd += ["--select", *selector.split()]
    cmd += list(extra_flags)
    print(f"[dbt] {' '.join(cmd)}")

    proc = subprocess.run(  # noqa: S603 - command is fixed dbt executable plus validated flags
        cmd,
        cwd=str(build_dir / "dbt"),
        env={**os.environ, "DBT_LOG_PATH": str(log_dir)},
    )
    if proc.returncode != 0:
        raise RuntimeError(f"dbt {action} failed (exit {proc.returncode}) — see logs above")


def sync_vector_embeddings_hook(build_dir: Path, target_model: str | None = None) -> None:
    """Tự động đồng bộ vector embeddings cho mọi vector_profile sau khi dbt hoàn thành.

    Quét build_dir/vectors/*.json, kiểm tra các table/relation và thực hiện incremental sync.
    Nếu target_model được truyền vào (adhoc_build), chỉ sync profile cho model đó.
    """
    vectors_dir = build_dir / "vectors"
    if not vectors_dir.exists():
        return

    profile_files = list(vectors_dir.glob("*.json"))
    if not profile_files:
        return

    import hashlib
    import json
    import math
    import os
    import time

    import psycopg2
    from psycopg2 import sql
    from psycopg2.extras import RealDictCursor

    host = os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__HOST", os.environ.get("POSTGRES_HOST", "postgres"))
    port = os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__PORT", os.environ.get("POSTGRES_PORT", "5432"))
    dbname = os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__DATABASE", os.environ.get("POSTGRES_DB", "dwh"))
    user = os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__USERNAME", os.environ.get("POSTGRES_USER", "postgres"))
    password = os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__PASSWORD") or os.environ.get("POSTGRES_PASSWORD")
    if not password:
        print("[vector_hook] Missing database password in environment. Skipping vector hook.")
        return

    try:
        conn = psycopg2.connect(host=host, port=port, dbname=dbname, user=user, password=password, connect_timeout=10)
        conn.autocommit = True
    except Exception as e:
        print(f"[vector_hook] Database connection failed: {e}. Skipping vector hook.")
        return

    def get_embedding(text: str, dim: int = 1536) -> list[float]:
        openai_key = os.environ.get("OPENAI_API_KEY")
        if openai_key:
            try:
                import urllib.request

                req_data = json.dumps(
                    {
                        "input": text,
                        "model": "text-embedding-3-small",
                    }
                ).encode("utf-8")
                req = urllib.request.Request(
                    "https://api.openai.com/v1/embeddings",
                    data=req_data,
                    headers={
                        "Content-Type": "application/json",
                        "Authorization": f"Bearer {openai_key}",
                    },
                )
                with urllib.request.urlopen(req, timeout=10) as resp:  # noqa: S310 - fixed https://api.openai.com endpoint
                    res_json = json.loads(resp.read().decode())
                    return res_json["data"][0]["embedding"]
            except Exception as e:
                print(f"[vector_hook] OpenAI API call error: {e}. Using deterministic embedding.")

        raw_hash = hashlib.sha256(text.encode("utf-8")).digest()
        vec = []
        for i in range(dim):
            byte_val = raw_hash[i % len(raw_hash)]
            vec.append((float(byte_val) / 127.5) - 1.0)
        norm = math.sqrt(sum(x * x for x in vec)) or 1.0
        return [x / norm for x in vec]

    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            for p_file in profile_files:
                try:
                    spec = json.loads(p_file.read_text(encoding="utf-8"))
                    profile_name = p_file.stem
                    relation = spec.get("relation", "")
                    if not relation or "." not in relation:
                        continue
                    schema_name, table_name = relation.split(".", 1)

                    if target_model and table_name != target_model and relation != target_model:
                        continue

                    primary_key = spec.get("primary_key", "id")
                    embedding_col = spec.get("embedding_column", "embedding")
                    content_cols = spec.get("content_columns", [])
                    expected_dim = int(spec.get("dimensions", 1536))

                    if not content_cols:
                        continue

                    # Verify columns
                    cur.execute(
                        """
                        SELECT column_name
                        FROM information_schema.columns
                        WHERE table_schema = %s AND table_name = %s;
                    """,
                        (schema_name, table_name),
                    )
                    cols = {r["column_name"] for r in cur.fetchall()}
                    if not cols or embedding_col not in cols or primary_key not in cols:
                        continue

                    valid_content = [c for c in content_cols if c in cols]
                    if not valid_content:
                        continue

                    content_fields = sql.SQL(", ").join(
                        sql.SQL("{col}::text").format(col=sql.Identifier(c)) for c in valid_content
                    )
                    select_query = sql.SQL("""
                        SELECT {pk} AS pk_val, concat_ws(' · ', {content_expr}) AS content_val
                        FROM {schema}.{table}
                        WHERE {emb_col} IS NULL
                        LIMIT 100;
                    """).format(
                        pk=sql.Identifier(primary_key),
                        content_expr=content_fields,
                        schema=sql.Identifier(schema_name),
                        table=sql.Identifier(table_name),
                        emb_col=sql.Identifier(embedding_col),
                    )
                    cur.execute(select_query)
                    pending_rows = cur.fetchall()
                    if not pending_rows:
                        print(f"[vector_hook] Profile '{profile_name}' ({relation}): 100% up to date.")
                        continue

                    upserted = 0
                    start_time = time.time()
                    for r in pending_rows:
                        pk_val = r["pk_val"]
                        c_val = (r["content_val"] or "").strip()
                        if not c_val:
                            continue
                        emb = get_embedding(c_val, expected_dim)
                        emb_str = "[" + ",".join(str(x) for x in emb) + "]"
                        update_query = sql.SQL("""
                            UPDATE {schema}.{table}
                            SET {emb_col} = %s::ai.vector
                            WHERE {pk} = %s;
                        """).format(
                            schema=sql.Identifier(schema_name),
                            table=sql.Identifier(table_name),
                            emb_col=sql.Identifier(embedding_col),
                            pk=sql.Identifier(primary_key),
                        )
                        cur.execute(update_query, (emb_str, pk_val))
                        upserted += 1

                    cur.execute(
                        """
                        INSERT INTO ai.embedding_sync_runs
                        (collection_slug, status, started_at, finished_at, scanned_count, upserted_count, skipped_count, failed_count, sync_run_id)
                        VALUES (%s, 'success', NOW(), NOW(), %s, %s, %s, 0, %s);
                    """,
                        (
                            profile_name,
                            len(pending_rows),
                            upserted,
                            len(pending_rows) - upserted,
                            f"airflow_dbt_hook_{int(start_time)}",
                        ),
                    )

                    print(
                        f"[vector_hook] Profile '{profile_name}' ({relation}): synchronized {upserted} embeddings ({int((time.time() - start_time) * 1000)}ms)."
                    )
                except Exception as e:
                    print(f"[vector_hook] Error syncing profile {p_file.name}: {e}")
    finally:
        conn.close()


def make_vector_sync_callable(build_dir: Path):
    """Task độc lập đồng bộ vector embeddings cho mọi vector_profile."""

    def callable_func(**context) -> None:
        conf = conf_of(context)
        if conf.get("test"):
            skip("smoke mode (conf.test) — không chạy vector sync")
        sync_vector_embeddings_hook(build_dir)

    return callable_func


def make_dbt_callable(
    action: str, static_selector: str, source_dest: dict, build_dir: Path, keep: int = DBT_RUN_DIRS_KEEP
):
    """Task dbt của DAG batch: selector luôn là static_selector từ DAG spec.

    Giao thức `conf` của DAG batch nay rút còn đúng một field `test`. Hai nhánh cũ
    (`conf["sources"]` để dựng selector targeted, `conf["skip_dbt"]`) đã bỏ — chạy lẻ đi
    qua adhoc_ingest, nó tự dựng `source:raw.<dest>+` từ chính source được chọn.

    `source_dest` GIỮ LẠI dù không còn dùng: DAG đã compile ở các version cũ gọi hàm này
    với 4 tham số vị trí, và platform_runtime là code dùng chung — bỏ tham số thì rollback
    về một apply_id cũ sẽ làm DAG đó vỡ ngay lúc import.
    """

    def callable_func(**context) -> None:
        conf = conf_of(context)
        if conf.get("test"):
            skip("smoke mode (conf.test) — không chạy dbt")

        selector = static_selector
        if not selector and source_dest:
            selector = " ".join(f"source:raw.{tbl}+" for tbl in source_dest.values())

        dag_id = context["dag"].dag_id
        target_dir = dbt_target_dir(dag_id, context["run_id"], keep)
        run_dbt(action, selector, build_dir, target_dir)
        if action in ("build", "run"):
            sync_vector_embeddings_hook(build_dir)

    return callable_func


# --------------------------------------------------------------------------- notify


def make_notify_callable(notify: dict):
    """Thông báo sau khi chạy xong — KHÔNG qua shell.

    URL/payload là dữ liệu truyền cho requests.post, không phải chuỗi lệnh, nên không có
    đường nào để bundle chạy binary tuỳ ý trên máy chạy task.
    """

    def callable_func(**context) -> None:
        kind = notify.get("type", "log")
        if kind == "none":
            return

        dag_run = context.get("dag_run")
        failed_tasks: list[str] = []
        if dag_run and hasattr(dag_run, "get_task_instances"):
            try:
                tis = dag_run.get_task_instances()
                failed_tasks = [
                    ti.task_id
                    for ti in tis
                    if getattr(ti, "task_id", None) != "refresh_notify"
                    and getattr(ti, "state", None) in ("failed", "upstream_failed")
                ]
            except Exception as exc:
                logger.debug("Best-effort operation failed", exc_info=exc)

        is_failed = len(failed_tasks) > 0
        status_label = "FAILED" if is_failed else "SUCCESS"
        user_message = notify.get("message") or ("refresh ok" if not is_failed else "pipeline failed")

        if not is_failed:
            try:
                from app.ai.vector_service import EmbeddingSyncService
                from app.db import get_connection

                with get_connection() as conn:
                    service = EmbeddingSyncService()
                    service.sync_schema_metadata_embeddings(conn)
                print("[notify] AI schema metadata embeddings auto-synced successfully.")
            except Exception as e:
                print(f"[notify] AI schema embedding auto-sync notice: {e}")

        if kind == "log":
            if is_failed:
                print(f"[notify] [{status_label}] Tasks failed: {', '.join(failed_tasks)} - {user_message}")
            else:
                print(f"[notify] [{status_label}] {user_message}")
            return

        if kind == "webhook":
            import requests

            url = notify.get("url") or ""
            if not url.startswith("https://"):
                raise ValueError(f"notify.url must start with https://, got: {url!r}")
            body = dict(notify.get("payload") or {})
            body.setdefault("status", "failed" if is_failed else "success")
            if is_failed:
                body.setdefault("failed_tasks", failed_tasks)
            dag_obj = context.get("dag")
            if dag_obj and hasattr(dag_obj, "dag_id"):
                body.setdefault("dag_id", dag_obj.dag_id)
            if "run_id" in context:
                body.setdefault("run_id", str(context["run_id"]))
            resp = requests.post(url, json=body, timeout=int(notify.get("timeout_seconds") or 10))
            resp.raise_for_status()
            print(f"[notify] webhook {url} -> {resp.status_code} ({status_label})")

    return callable_func


# ============================================================================ ad-hoc
#
# Chạy LẺ một dlt source hoặc một dbt model, KHÔNG cần nó thuộc pipeline nào.
#
# Vì sao cần: trước đây đơn vị thực thi bị buộc vào DAG — muốn thử một source vừa tạo thì
# bắt buộc phải gắn nó vào pipeline -> Apply -> chạy cả pipeline. Sai thứ tự làm việc tự
# nhiên (thử trước, gắn sau), và biến pipeline từ *lịch biểu* thành *điều kiện để được
# chạy*. Ba đường trigger cũ đều không giải quyết được:
#   - /trigger/preflight: chỉ check connection/table/column, KHÔNG nạp dòng nào, và chỉ
#     dùng được cho SQL source (sqlalchemy) — filesystem/python thì chịu;
#   - /trigger/test-run: chạy MỌI source trong DAG, không chọn được một;
#   - /trigger/run: 409 nếu source chưa được gán vào DAG nào.
#
# Allowlist ở đây lấy từ BUNDLE (load_bundle_docs) chứ không từ dlt_sources của một DAG —
# đó chính là chỗ gỡ ràng buộc trên.
#
# Khác DAG batch ở một điểm có chủ đích: build_dir resolve lúc CHẠY (current_build_dir),
# không pin version. "Chạy thử" thì luôn phải là cái vừa Apply.


def resolve_adhoc_source(conf: dict) -> tuple[str, dict]:
    """Lấy (name, spec) của source từ conf, sau khi đối chiếu allowlist trong bundle."""
    name = conf.get("source")
    if not isinstance(name, str) or not name:
        raise ValueError('conf.source is required — e.g. {"source": "orders_navision"}')
    sources = load_bundle_docs("dlt_source")
    if name not in sources:
        raise ValueError(
            f"source {name!r} not found in active bundle (available: {sorted(sources) or 'no bundle applied'})"
        )
    return name, sources[name]


def _adhoc_file_import(conf: dict[str, Any]) -> None:
    """Nạp file trực tiếp từ Landing Zone vào schema raw của Postgres."""
    import json
    from datetime import UTC, datetime
    from pathlib import Path

    import psycopg2
    from psycopg2 import sql
    from psycopg2.extras import execute_values

    file_path = conf.get("file_path")
    dest_table = conf.get("dest_table")
    if not file_path or not dest_table:
        raise ValueError("conf.file_path and conf.dest_table are required for file_import")

    landing_dir = os.environ.get("LANDING_DIR", "/opt/landing")
    target = (Path(landing_dir) / file_path).resolve()
    if not target.exists():
        raise ValueError(f"File '{file_path}' not found in landing zone ({landing_dir})")

    write_disposition = str(conf.get("write_disposition", "merge")).lower()
    primary_key = conf.get("primary_key")
    columns_map = conf.get("columns_map") or {}
    entity_code = conf.get("entity_code")
    entity_column = conf.get("entity_column") or "_entity_code"
    test_mode = bool(conf.get("test", False))
    target_schema = "raw_smoke" if test_mode else "raw"

    ext = target.suffix.lower()
    rows: list[dict[str, Any]] = []

    if ext == ".parquet":
        import datetime
        import json

        import pyarrow.parquet as pq

        table = pq.read_table(target)
        raw_rows = table.to_pylist()
        for r in raw_rows:
            item = {}
            for k, v in r.items():
                if isinstance(v, (datetime.date, datetime.datetime)):
                    item[k] = v.isoformat()
                elif isinstance(v, (dict, list)):
                    item[k] = json.dumps(v, ensure_ascii=False)
                else:
                    item[k] = v
            rows.append(item)
    elif ext in [".jsonl", ".ndjson", ".json"]:
        import json

        with target.open("r", encoding="utf-8-sig", errors="replace") as f:
            content = f.read().strip()
            if content.startswith("[") and content.endswith("]"):
                try:
                    parsed = json.loads(content)
                    if isinstance(parsed, list):
                        raw_list = [r for r in parsed if isinstance(r, dict)]
                except Exception:
                    raw_list = []
            elif content.startswith("{") and content.endswith("}") and "\n" not in content:
                try:
                    parsed = json.loads(content)
                    raw_list = [parsed] if isinstance(parsed, dict) else []
                except Exception:
                    raw_list = []
            else:
                raw_list = []
                for line in content.splitlines():
                    line = line.strip()
                    if line:
                        try:
                            item = json.loads(line)
                            if isinstance(item, dict):
                                raw_list.append(item)
                        except Exception as exc:
                            logger.debug("Best-effort operation failed", exc_info=exc)
            for r in raw_list:
                item = {}
                for k, v in r.items():
                    if isinstance(v, (dict, list)):
                        item[k] = json.dumps(v, ensure_ascii=False)
                    else:
                        item[k] = v
                rows.append(item)
    else:  # CSV (dùng utf-8-sig để tự động loại bỏ BOM nếu có)
        import csv

        with target.open("r", encoding="utf-8-sig", errors="replace") as f:
            reader = csv.DictReader(f)
            for r in reader:
                item = {}
                for k, v in r.items():
                    if k is None or v is None:
                        continue
                    v_str = str(v).strip()
                    item[k] = None if v_str == "" else v_str
                rows.append(item)

    if not rows:
        print(f"[adhoc file import] File '{file_path}' contains 0 rows. Skipping.")
        return

    if test_mode:
        rows = rows[:100]

    # Áp dụng rename cột và tag entity_code
    mapped_rows: list[dict[str, Any]] = []
    for r in rows:
        mapped = {columns_map.get(k, k): v for k, v in r.items()}
        if entity_code:
            mapped[entity_column] = entity_code
        mapped_rows.append(mapped)

    sample_keys = list(mapped_rows[0].keys())

    # Xác định danh sách primary key (Chỉ tạo PK khi người dùng chỉ định rõ ràng trên UI)
    if entity_code:
        if isinstance(primary_key, list):
            pk_list = primary_key if entity_column in primary_key else [*primary_key, entity_column]
        elif primary_key:
            pk_list = (
                [k.strip() for k in primary_key.split(",") if k.strip()]
                if isinstance(primary_key, str)
                else [primary_key]
            )
            if entity_column not in pk_list:
                pk_list.append(entity_column)
        else:
            pk_list = [entity_column]
    else:
        if isinstance(primary_key, str) and "," in primary_key:
            pk_list = [k.strip() for k in primary_key.split(",") if k.strip()]
        elif primary_key:
            pk_list = primary_key if isinstance(primary_key, list) else [primary_key]
        else:
            pk_list = []

    # Khử trùng lặp nội bộ trong file khi dùng mode merge (tránh lỗi 'MERGE command cannot affect row a second time')
    processed_rows: list[dict[str, Any]] = []
    if write_disposition == "merge" and pk_list:
        seen_pks = set()
        for r in reversed(mapped_rows):
            pk_tuple = tuple(r.get(p) for p in pk_list)
            if pk_tuple not in seen_pks:
                seen_pks.add(pk_tuple)
                processed_rows.append(r)
        processed_rows.reverse()
    else:
        processed_rows = mapped_rows

    # Kết nối trực tiếp vào Postgres DWH
    host = os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__HOST", "postgres")
    port = os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__PORT", "5432")
    dbname = os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__DATABASE", "dwh")
    user = os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__USERNAME", "dlt_user")
    password = os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__PASSWORD")

    conn = psycopg2.connect(host=host, port=port, dbname=dbname, user=user, password=password, connect_timeout=10)
    conn.autocommit = False

    try:
        with conn.cursor() as cur:
            # 1. Kiểm tra cấu trúc bảng trong schema đích qua pg_catalog
            cur.execute(
                """
                SELECT a.attname, t.typname
                FROM pg_catalog.pg_attribute a
                JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
                JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
                WHERE n.nspname = %s AND c.relname = %s AND a.attnum > 0 AND NOT a.attisdropped;
            """,
                (target_schema, dest_table),
            )
            existing_cols = cur.fetchall()
            schema_ident = sql.Identifier(target_schema)

            if write_disposition == "replace":
                cur.execute(
                    sql.SQL("DROP TABLE IF EXISTS {schema}.{table} CASCADE;").format(
                        schema=schema_ident,
                        table=sql.Identifier(dest_table),
                    )
                )
                col_defs = sql.SQL(", ").join(sql.SQL("{} VARCHAR").format(sql.Identifier(k)) for k in sample_keys)
                if pk_list:
                    pk_clause = sql.SQL(", PRIMARY KEY ({})").format(
                        sql.SQL(", ").join(sql.Identifier(p) for p in pk_list)
                    )
                    create_query = sql.SQL("CREATE TABLE {schema}.{table} ({cols} {pk});").format(
                        schema=schema_ident,
                        table=sql.Identifier(dest_table),
                        cols=col_defs,
                        pk=pk_clause,
                    )
                else:
                    create_query = sql.SQL("CREATE TABLE {schema}.{table} ({cols});").format(
                        schema=schema_ident,
                        table=sql.Identifier(dest_table),
                        cols=col_defs,
                    )
                cur.execute(create_query)
                conn.commit()
                type_map = {k: "varchar" for k in sample_keys}
            elif not existing_cols:
                # Nếu bảng chưa tồn tại (merge/append), tạo mới với PK trích xuất an toàn
                col_defs = sql.SQL(", ").join(sql.SQL("{} VARCHAR").format(sql.Identifier(k)) for k in sample_keys)
                if pk_list:
                    pk_clause = sql.SQL(", PRIMARY KEY ({})").format(
                        sql.SQL(", ").join(sql.Identifier(p) for p in pk_list)
                    )
                    create_query = sql.SQL("CREATE TABLE IF NOT EXISTS {schema}.{table} ({cols} {pk});").format(
                        schema=schema_ident,
                        table=sql.Identifier(dest_table),
                        cols=col_defs,
                        pk=pk_clause,
                    )
                else:
                    create_query = sql.SQL("CREATE TABLE IF NOT EXISTS {schema}.{table} ({cols});").format(
                        schema=schema_ident,
                        table=sql.Identifier(dest_table),
                        cols=col_defs,
                    )
                cur.execute(create_query)
                conn.commit()
                cur.execute(
                    """
                    SELECT a.attname, t.typname
                    FROM pg_catalog.pg_attribute a
                    JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
                    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
                    WHERE n.nspname = %s AND c.relname = %s AND a.attnum > 0 AND NOT a.attisdropped;
                """,
                    (target_schema, dest_table),
                )
                existing_cols = cur.fetchall()
                type_map = {row[0]: row[1] for row in existing_cols}
            else:
                type_map = {row[0]: row[1] for row in existing_cols}
                # Tự động hỗ trợ Schema Evolution (thêm cột mới vào bảng nếu file có cột chưa tồn tại)
                missing_cols = [k for k in sample_keys if k not in type_map]
                for mc in missing_cols:
                    cur.execute(
                        sql.SQL("ALTER TABLE {schema}.{table} ADD COLUMN IF NOT EXISTS {col} VARCHAR;").format(
                            schema=schema_ident,
                            table=sql.Identifier(dest_table),
                            col=sql.Identifier(mc),
                        )
                    )
                if missing_cols:
                    conn.commit()
                    cur.execute(
                        """
                        SELECT a.attname, t.typname
                        FROM pg_catalog.pg_attribute a
                        JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
                        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                        JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
                        WHERE n.nspname = %s AND c.relname = %s AND a.attnum > 0 AND NOT a.attisdropped;
                    """,
                        (target_schema, dest_table),
                    )
                    existing_cols = cur.fetchall()
                    type_map = {row[0]: row[1] for row in existing_cols}

            all_cols = [k for k in sample_keys if k in type_map]

            row_tuples = [tuple(r.get(c) for c in all_cols) for r in processed_rows]
            cols_identifiers = sql.SQL(", ").join(sql.Identifier(c) for c in all_cols)

            # 2. Tạo staging table tạm thời an toàn
            cur.execute("DROP TABLE IF EXISTS _staging_file_import;")
            create_temp_query = sql.SQL(
                "CREATE TEMP TABLE _staging_file_import AS SELECT {cols} FROM {schema}.{table} WHERE false;"
            ).format(
                cols=cols_identifiers,
                schema=schema_ident,
                table=sql.Identifier(dest_table),
            )
            cur.execute(create_temp_query)
            insert_staging_sql = sql.SQL("INSERT INTO _staging_file_import ({cols}) VALUES %s").format(
                cols=cols_identifiers
            )
            execute_values(cur, insert_staging_sql, row_tuples)

            # 3. Ghi vào bảng đích theo write_disposition
            if write_disposition == "replace":
                cur.execute(
                    sql.SQL("INSERT INTO {schema}.{table} ({cols}) SELECT {cols} FROM _staging_file_import;").format(
                        schema=schema_ident,
                        table=sql.Identifier(dest_table),
                        cols=cols_identifiers,
                    )
                )
            elif write_disposition == "merge" and pk_list:
                pk_conditions = sql.SQL(" AND ").join(
                    sql.SQL("target.{p} = source.{p}").format(p=sql.Identifier(p)) for p in pk_list if p in all_cols
                )
                update_items = [c for c in all_cols if c not in pk_list]
                if update_items:
                    update_assignments = sql.SQL(", ").join(
                        sql.SQL("{c} = source.{c}").format(c=sql.Identifier(c)) for c in update_items
                    )
                    matched_clause = sql.SQL("WHEN MATCHED THEN UPDATE SET {}").format(update_assignments)
                else:
                    matched_clause = sql.SQL("")
                insert_cols = cols_identifiers
                insert_vals = sql.SQL(", ").join(sql.SQL("source.{}").format(sql.Identifier(c)) for c in all_cols)

                merge_sql = sql.SQL("""
                    MERGE INTO {schema}.{table} AS target
                    USING _staging_file_import AS source
                    ON {pk_conditions}
                    {matched_clause}
                    WHEN NOT MATCHED THEN
                      INSERT ({insert_cols})
                      VALUES ({insert_vals});
                """).format(
                    schema=schema_ident,
                    table=sql.Identifier(dest_table),
                    pk_conditions=pk_conditions,
                    matched_clause=matched_clause,
                    insert_cols=insert_cols,
                    insert_vals=insert_vals,
                )
                cur.execute(merge_sql)
            else:  # append
                cur.execute(
                    sql.SQL("INSERT INTO {schema}.{table} ({cols}) SELECT {cols} FROM _staging_file_import;").format(
                        schema=schema_ident,
                        table=sql.Identifier(dest_table),
                        cols=cols_identifiers,
                    )
                )

            conn.commit()
            print(
                f"[adhoc file import] ✅ Loaded {len(processed_rows)} rows into {target_schema}.{dest_table} (mode={write_disposition}, test_mode={test_mode})"
            )
    except Exception as err:
        conn.rollback()
        if not test_mode:
            # Cập nhật status failed vào .import_logs.json
            try:
                logs_file = Path(landing_dir) / ".import_logs.json"
                if logs_file.exists():
                    logs_data = json.loads(logs_file.read_text(encoding="utf-8"))
                    for entry in logs_data:
                        if entry.get("file_path") == file_path or entry.get("filename") == target.name:
                            entry["status"] = "failed"
                            entry["error_message"] = str(err)
                            entry["last_run_at"] = datetime.now(UTC).isoformat()
                    logs_file.write_text(json.dumps(logs_data, indent=2, ensure_ascii=False), encoding="utf-8")
            except Exception as log_err:
                print(f"[WARN] Failed to write error to import logs: {log_err}")
        raise err
    finally:
        conn.close()

    if not test_mode:
        # Cập nhật status success vào .import_logs.json trong landing zone
        try:
            logs_file = Path(landing_dir) / ".import_logs.json"
            if logs_file.exists():
                logs_data = json.loads(logs_file.read_text(encoding="utf-8"))
                file_stat = target.stat() if target.exists() else None
                for entry in logs_data:
                    if entry.get("file_path") == file_path or entry.get("filename") == target.name:
                        entry["status"] = "success"
                        entry["error_message"] = None
                        entry["dest_table"] = dest_table
                        entry["rows_loaded"] = len(processed_rows)
                        if file_stat:
                            entry["size_bytes"] = file_stat.st_size
                        entry["last_run_at"] = datetime.now(UTC).isoformat()
                logs_file.write_text(json.dumps(logs_data, indent=2, ensure_ascii=False), encoding="utf-8")
        except Exception as err:
            print(f"[WARN] Failed to update import logs: {err}")


def adhoc_ingest_callable(**context) -> None:
    """Nạp đúng một dlt source hoặc một file import direct."""
    conf = conf_of(context)
    if conf.get("file_import"):
        _adhoc_file_import(conf)
        return

    hydrate_connection_env()
    name, _spec = resolve_adhoc_source(conf)
    test_mode = bool(conf.get("test", True))
    build = current_build_dir()
    print(f"[adhoc] ingest source={name} test_mode={test_mode} build_dir={build}")
    # fresh=True: build_dir trỏ qua `current`, nên module sources.<name> còn trong
    # sys.modules từ lần chạy trước sẽ là code của VERSION CŨ sau khi Apply.
    mod = import_source_module(name, build, fresh=True)
    mod.ingest(test_mode=test_mode)


def adhoc_ingest_dbt_callable(**context) -> None:
    """Transform downstream của source vừa nạp — chỉ chạy khi conf.with_dbt."""
    conf = conf_of(context)
    if not conf.get("with_dbt"):
        skip("conf.with_dbt=false — chỉ nạp, không transform")
    if conf.get("test"):
        # dữ liệu nằm ở raw_smoke, model dbt đọc source('raw', ...) nên transform vô nghĩa
        skip("chế độ thử ghi vào raw_smoke — không transform")

    if conf.get("file_import"):
        dest_table = conf.get("dest_table")
        selector = f"source:raw.{dest_table}+"
    else:
        name, spec = resolve_adhoc_source(conf)
        selector = f"source:raw.{dest_table_of(name, spec)}+"

    target_dir = dbt_target_dir(context["dag"].dag_id, context["run_id"])
    run_dbt("build", selector, current_build_dir(), target_dir)
    sync_vector_embeddings_hook(current_build_dir())


def adhoc_dbt_callable(**context) -> None:
    """Chạy dbt model/selector theo chế độ only, all, hoặc custom.

    conf:
      select  (tùy chọn / bắt buộc) tên model, danh sách models, selector expression hoặc "ALL"
      action  (mặc định "preview") preview | compile | build | test — enum ĐÓNG.
    """
    conf = conf_of(context)
    select = conf.get("select")
    action = conf.get("action") or "preview"
    if action not in DBT_ACTIONS:
        raise ValueError(f"Invalid action {action!r} — allowed: {sorted(DBT_ACTIONS)}")

    models = load_bundle_docs("dbt_model")
    seeds = load_bundle_docs("dbt_seed")
    valid_targets = set(models) | set(seeds)
    if select and select != "ALL":
        if select not in valid_targets:
            raise ValueError(f"select {select!r} not found in bundle: {sorted(valid_targets)}")

    cmd, flags = DBT_ACTIONS[action]
    target_dir = dbt_target_dir(context["dag"].dag_id, context["run_id"])
    print(f"[adhoc] dbt {action} select={select}")
    dbt_select = None if not select or select == "ALL" else select
    run_dbt(cmd, dbt_select, current_build_dir(), target_dir, extra_flags=flags)
    if action in ("build", "run"):
        sync_vector_embeddings_hook(current_build_dir(), target_model=select if select and select != "ALL" else None)
