import datetime
import json
import logging
import os
import pathlib
import shutil
import subprocess
import tempfile
import uuid

from psycopg2 import sql

from app.services import store
from app.bundle.schema import WorkspaceDoc
from app.bundle.validator import validate_workspace
from app.bundle.zipper import unzip_entries
from app.compiler import compile_workspace
from app.compiler.dbt_manifest_lineage import extract_dbt_lineage
from app.core.config import get_settings
from app.services.plan_store import load_plan

logger = logging.getLogger(__name__)


def _run_dbt_parse(compiled: dict[str, str], parse_mode: str = "strict") -> tuple[dict | None, list[str], list[str]]:
    """Chạy dbt parse trên compiled dbt files để validate syntax và trích xuất lineage.
    Trả về (lineage_data, errors, warnings)."""
    dbt_files = {k: v for k, v in compiled.items() if k.startswith("dbt/")}
    if not dbt_files:
        return None, [], []

    if parse_mode == "off":
        return None, [], ["dbt validation disabled (PLATFORM_DBT_PARSE=off)"]

    dbt_bin = shutil.which("dbt")
    if not dbt_bin:
        if parse_mode == "strict":
            return None, ["dbt binary không tìm thấy trong PATH — cài dbt hoặc set PLATFORM_DBT_PARSE=warn/off"], []
        return None, [], ["dbt validation skipped: dbt binary không tìm thấy trong PATH"]

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_path = pathlib.Path(tmpdir)
        for rel_path, content in dbt_files.items():
            dest = tmp_path / rel_path[4:]  # remove "dbt/" prefix
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(content, encoding="utf-8")

        target_path = tmp_path / "target"
        target_path.mkdir(parents=True, exist_ok=True)
        log_path = tmp_path / "logs"

        profiles_dir = "/opt/dbt-parse" if pathlib.Path("/opt/dbt-parse/profiles.yml").is_file() else str(tmp_path)
        if not pathlib.Path(f"{profiles_dir}/profiles.yml").is_file():
            (tmp_path / "profiles.yml").write_text(
                "archetype:\n  target: dev\n  outputs:\n    dev:\n      type: postgres\n      host: postgres\n      user: dbt_user\n      password: parse-only\n      port: 5432\n      dbname: dwh\n      schema: raw\n"
            )
            profiles_dir = str(tmp_path)

        cmd = [
            dbt_bin,
            "parse",
            "--profiles-dir",
            profiles_dir,
            "--target-path",
            str(target_path),
            "--log-path",
            str(log_path),
        ]
        env = {
            **os.environ,
            "DBT_PG_PASSWORD": "parse-only",
            "DBT_SEND_ANONYMOUS_USAGE_STATS": "false",
        }

        try:
            res = subprocess.run(  # noqa: S603 - dbt_bin and paths are server-controlled
                cmd,
                cwd=str(tmp_path),
                env=env,
                capture_output=True,
                text=True,
                timeout=120,
            )
        except Exception as e:
            if parse_mode == "strict":
                return None, [f"dbt parse failed: {e}"], []
            return None, [], [f"dbt parse execution error (ignored): {e}"]

        if res.returncode != 0:
            combined = (res.stdout or "") + "\n" + (res.stderr or "")
            lines = [l.strip() for l in combined.splitlines() if l.strip()]
            tail = "\n".join(lines[-20:]) if lines else "dbt parse failed with non-zero exit code"
            if parse_mode == "strict":
                return None, [tail], []
            return None, [], [f"dbt parse non-zero exit (mode=warn, ignored):\n{tail}"]

        manifest_file = target_path / "manifest.json"
        if not manifest_file.is_file():
            if parse_mode == "strict":
                return None, ["dbt parse succeeded but target/manifest.json was not generated"], []
            return None, [], ["dbt parse succeeded but target/manifest.json was missing"]

        try:
            manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
            lineage = extract_dbt_lineage(manifest)
            return lineage, [], []
        except Exception as e:
            if parse_mode == "strict":
                return None, [f"Không trích xuất được lineage từ manifest: {e}"], []
            return None, [], [f"Lineage extraction warning: {e}"]


def apply_vector_profile_migrations(ws: WorkspaceDoc, conn, strict: bool = False) -> list[str]:
    """Thực thi DDL migration (ADD COLUMN, CREATE INDEX) an toàn cho các vector_profile trong workspace."""
    ddl_executed = []
    with conn.cursor() as cur:
        for doc in ws.resources:
            if doc.kind != "vector_profile":
                continue
            spec_dict = (
                doc.spec
                if isinstance(doc.spec, dict)
                else (doc.spec.model_dump() if hasattr(doc.spec, "model_dump") else {})
            )
            relation = spec_dict.get("relation")
            if not relation or "." not in relation:
                continue
            parts = relation.split(".", 1)
            schema_name, table_name = parts[0], parts[1]
            emb_col = spec_dict.get("embedding_column", "embedding")
            dims = spec_dict.get("dimensions", 1536)
            v_type = spec_dict.get("vector_type", "vector")
            metric = spec_dict.get("distance_metric", "cosine")
            sync_spec = spec_dict.get("sync") or {}
            hash_col = (
                sync_spec.get("content_hash_column", "embedding_content_hash")
                if isinstance(sync_spec, dict)
                else "embedding_content_hash"
            )
            idx_spec = spec_dict.get("index") or {}
            idx_method = idx_spec.get("method", "hnsw") if isinstance(idx_spec, dict) else "hnsw"

            # Check if table exists and who owns it
            cur.execute(
                """
                SELECT tableowner FROM pg_tables
                WHERE schemaname = %s AND tablename = %s;
            """,
                (schema_name, table_name),
            )
            owner_row = cur.fetchone()
            if not owner_row:
                continue
            table_owner = owner_row[0]

            # Check existing columns
            cur.execute(
                """
                SELECT column_name FROM information_schema.columns
                WHERE table_schema = %s AND table_name = %s;
            """,
                (schema_name, table_name),
            )
            existing_cols = {row[0] for row in cur.fetchall()}

            try:
                # Switch role to table owner if platform_user is granted that role (e.g. dbt_user, dlt_user)
                if table_owner in ("dbt_user", "dlt_user"):
                    cur.execute(sql.SQL("SET LOCAL ROLE {}").format(sql.Identifier(table_owner)))

                # 1. Add embedding column if not present
                if emb_col not in existing_cols:
                    stmt = sql.SQL("ALTER TABLE {}.{} ADD COLUMN IF NOT EXISTS {} ai.{}({});").format(
                        sql.Identifier(schema_name),
                        sql.Identifier(table_name),
                        sql.Identifier(emb_col),
                        sql.SQL(v_type),
                        sql.Literal(dims),
                    )
                    cur.execute(stmt)
                    cur.execute(
                        sql.SQL("COMMENT ON COLUMN {}.{}.{} IS %s;").format(
                            sql.Identifier(schema_name),
                            sql.Identifier(table_name),
                            sql.Identifier(emb_col),
                        ),
                        (f"Vector embeddings ({dims} dims, {metric})",),
                    )
                    ddl_executed.append(str(stmt))

                # 2. Add content hash column if not present
                if hash_col and hash_col not in existing_cols:
                    stmt = sql.SQL("ALTER TABLE {}.{} ADD COLUMN IF NOT EXISTS {} text;").format(
                        sql.Identifier(schema_name),
                        sql.Identifier(table_name),
                        sql.Identifier(hash_col),
                    )
                    cur.execute(stmt)
                    ddl_executed.append(str(stmt))

                # 3. Create HNSW index if requested
                if idx_method == "hnsw":
                    opclass = (
                        "vector_cosine_ops"
                        if metric == "cosine"
                        else ("vector_l2_ops" if metric == "l2" else "vector_ip_ops")
                    )
                    if v_type == "halfvec":
                        opclass = opclass.replace("vector_", "halfvec_")
                    idx_name = (
                        idx_spec.get("name") or f"{table_name}_{emb_col}_hnsw_idx"
                        if isinstance(idx_spec, dict)
                        else f"{table_name}_{emb_col}_hnsw_idx"
                    )
                    options = idx_spec.get("options") or {} if isinstance(idx_spec, dict) else {}
                    m = options.get("m", 16)
                    ef = options.get("ef_construction", 64)
                    stmt = f"CREATE INDEX IF NOT EXISTS {idx_name} ON {schema_name}.{table_name} USING hnsw ({emb_col} ai.{opclass}) WITH (m = {m}, ef_construction = {ef});"
                    cur.execute(stmt)
                    ddl_executed.append(stmt)

                cur.execute("RESET ROLE;")
            except Exception as err:
                logger.warning(f"Could not apply DDL migration on {schema_name}.{table_name}: {err}")
                try:
                    cur.execute("RESET ROLE;")
                except Exception as exc:
                    logger.debug("Best-effort operation failed", exc_info=exc)
                if strict:
                    raise

        conn.commit()
    return ddl_executed


def _utcnow() -> str:
    return datetime.datetime.now(datetime.UTC).isoformat()


def _guard_active_runs() -> tuple[bool, list[str]]:
    """Trả (có_run_active, warnings) — xem có DAG platform nào đang chạy (mixed-version
    risk, xem Task 4). Best-effort: Airflow unreachable (dev chưa bật stack) -> chỉ
    warning, KHÔNG coi là có run active nên không chặn apply.

    Vì sao trả cờ bool riêng thay vì để caller đọc text: bản cũ trả về list[str] và
    caller quyết định chặn/không bằng `any("đang có" in w for w in warnings)` — tức số
    phận của một deployment phụ thuộc vào một cụm từ tiếng Việt trong thông báo. Sửa câu
    chữ là hoặc không bao giờ chặn, hoặc chặn mọi apply. Chính module này đã ghi rõ
    nguyên tắc đó ở docstring apply_plan ("discriminator không phụ thuộc ngôn ngữ") nên
    đây là áp dụng lại cho đúng.
    """
    warnings: list[str] = []
    has_active = False
    try:
        from app.services.airflow_client import count_active_runs  # lazy — cần creds mới import

        for dag_id in store.get_active_dag_ids():
            n = count_active_runs(dag_id)
            if n:
                has_active = True
                warnings.append(f"DAG {dag_id} đang có {n} run active — apply sẽ đổi code giữa run")
    except Exception as e:
        warnings.append(f"không kiểm tra được DAG run active ({e.__class__.__name__})")
    return has_active, warnings


def apply_plan(plan_id: str, force: bool = False) -> dict:
    """status="failed" luôn kèm "reason" (discriminator không phụ thuộc ngôn ngữ thông
    báo lỗi): "not_found" (plan_id không tồn tại -> HTTP 404) hoặc "invalid_bundle"
    (bundle/compile lỗi -> HTTP 400). Tầng HTTP (api.py) PHẢI branch theo "reason", không
    được match substring tiếng Việt trong "errors" — validate_workspace cũng emit lỗi
    chứa cụm "không tồn tại" (vd dag tham chiếu dlt_source không tồn tại) nên match text
    dễ nhầm 400 thành 404 một khi câu chữ lỗi đổi."""
    loaded = load_plan(plan_id)
    if loaded is None:
        return {"status": "failed", "reason": "not_found", "errors": [f"plan {plan_id} không tồn tại/không hợp lệ"]}

    with store.workspace_lock():
        # Terraform-style stale check: workspace đổi sau khi plan -> phải plan lại
        active = store.get_active_apply_id()
        if not force and loaded["base_apply_id"] != active:
            return {
                "status": "stale",
                "errors": [
                    f"plan dựa trên version '{loaded['base_apply_id']}' "
                    f"nhưng active là '{active}' — chạy Plan lại (hoặc force)"
                ],
            }

        # unzip_entries có thể raise ValueError khi bundle chứa zip-slip/path-traversal
        # entry (Critical 1) — bắt tại đây để trả 4xx sạch thay vì 500, và để KHÔNG version
        # nào được create_version() nếu bundle không an toàn.
        try:
            entries = unzip_entries(loaded["zip_bytes"])
        except ValueError as e:
            return {"status": "failed", "reason": "invalid_bundle", "errors": [str(e)]}
        from app.services.connections import list_connection_names

        ws = WorkspaceDoc.load_from_entries(entries)
        errors = validate_workspace(ws, set(list_connection_names()))
        if errors:
            return {"status": "failed", "reason": "invalid_bundle", "errors": errors}

        has_active_run, warnings = _guard_active_runs()
        # Chỉ chặn khi THỰC SỰ có run active; Airflow unreachable/chưa cấu hình vẫn cho
        # apply (chỉ kèm warning). Cờ bool đến từ _guard_active_runs, KHÔNG suy ra từ nội
        # dung thông báo — xem docstring hàm đó.
        if has_active_run and not force:
            return {"status": "blocked", "errors": warnings}

        # compile_workspace có thể raise ValueError (2 resource cùng compile ra 1 output
        # path, hoặc metadata.name/pipeline không phải identifier hợp lệ) — validate_workspace
        # không bắt hết trường hợp này (vd 2 dag cùng pipeline không set dag_id đều pass
        # validation nhưng đụng nhau ở path compile). Bắt tại đây để trả 4xx thay vì 500.
        try:
            compiled = compile_workspace(ws, entries=entries)
        except ValueError as e:
            return {"status": "failed", "reason": "invalid_bundle", "errors": [str(e)]}

        # Chạy dbt parse static validation & trích xuất lineage
        lineage, parse_errors, parse_warnings = _run_dbt_parse(compiled, parse_mode=get_settings().dbt_parse)
        warnings.extend(parse_warnings)
        if parse_errors:
            return {"status": "failed", "reason": "invalid_bundle", "errors": parse_errors}
        if lineage:
            compiled["dbt/lineage.json"] = json.dumps(lineage, indent=2, ensure_ascii=False)

        # %f (microsecond) bắt buộc: nhiều apply có thể xảy ra trong cùng 1 giây (test,
        # hoặc apply liên tiếp nhanh) — gc_versions sort theo TÊN, nếu chỉ có độ phân giải
        # giây thì random hex suffix phá thứ tự thời gian thật, "giữ N gần nhất" sẽ sai.
        apply_id = (
            "apply_" + datetime.datetime.now(datetime.UTC).strftime("%Y%m%d_%H%M%S_%f") + "_" + uuid.uuid4().hex[:6]
        )
        # create_version() cũng tự chặn zip-slip (backstop thứ 2, phòng khi entries không
        # đi qua unzip_entries) — bắt ValueError ở đây luôn cho đồng nhất.
        try:
            store.create_version(
                entries,
                compiled,
                apply_id,
                manifest={
                    "apply_id": apply_id,
                    "plan_id": plan_id,
                    "created_at": _utcnow(),
                    "summary": loaded["plan"].get("summary", {}),
                    "compiled_files": sorted(compiled),
                },
            )
        except ValueError as e:
            return {"status": "failed", "reason": "invalid_bundle", "errors": [str(e)]}
        # Vector DDL is part of the declared runtime contract. Run it before the
        # active symlink swap so a failed migration cannot advertise a version that
        # its database schema does not support. Metadata comments/sync stay best-effort.
        vector_migrations: list[str] = []
        if any(doc.kind == "vector_profile" for doc in ws.resources):
            try:
                from app.services.catalog import get_connection

                with get_connection() as conn:
                    vector_migrations = apply_vector_profile_migrations(ws, conn, strict=True)
            except Exception as e:
                return {
                    "status": "failed",
                    "reason": "invalid_bundle",
                    "errors": [f"Database migration failed before activation: {e}"],
                }

        store.activate_version(apply_id)

        # Metadata hooks are intentionally non-blocking: they do not determine
        # whether a compiled workspace version can execute correctly.
        try:
            from app.services.catalog import get_connection

            with get_connection() as conn:
                # 1. Persist table comments for dlt sources in PostgreSQL schema raw if tables exist
                with conn.cursor() as cur:
                    dlt_sources = getattr(ws, "sources", None) or [d for d in ws.resources if d.kind == "dlt_source"]
                    for doc in dlt_sources:
                        desc = doc.metadata.description or (
                            doc.spec.get("description")
                            if isinstance(doc.spec, dict)
                            else getattr(doc.spec, "description", None)
                        )
                        if desc:
                            dest_tables = []
                            spec_dict = (
                                doc.spec
                                if isinstance(doc.spec, dict)
                                else (doc.spec.model_dump() if hasattr(doc.spec, "model_dump") else {})
                            )
                            if spec_dict.get("dest_tables"):
                                dest_tables = spec_dict["dest_tables"]
                            else:
                                dest_tables = [
                                    spec_dict.get("dest_table") or spec_dict.get("table") or doc.metadata.name
                                ]
                            for tbl in dest_tables:
                                cur.execute(
                                    sql.SQL("COMMENT ON TABLE raw.{} IS %s;").format(sql.Identifier(tbl)),
                                    (desc,),
                                )
                conn.commit()
                # 2. Trigger AI schema metadata embedding sync in background/best-effort
                try:
                    from app.ai.vector_service import EmbeddingSyncService

                    service = EmbeddingSyncService()
                    service.sync_schema_metadata_embeddings(conn)
                except Exception as e:
                    logger.warning(f"Schema metadata embedding sync error (ignored): {e}")

        except Exception as e:
            logger.warning(f"Database migration execution error during apply (ignored): {e}")

        store.save_history(
            {
                "action": "apply",
                "apply_id": apply_id,
                "plan_id": plan_id,
                "created_at": _utcnow(),
                "summary": loaded["plan"].get("summary", {}),
                "warnings": warnings,
                "vector_migrations": vector_migrations,
            }
        )
        gc_removed = store.gc_versions(keep=20)
        return {
            "status": "applied",
            "apply_id": apply_id,
            "summary": loaded["plan"].get("summary", {}),
            "details": loaded["plan"].get("details", []),
            "compiled_files": sorted(compiled),
            "vector_migrations": vector_migrations,
            "warnings": warnings,
            "gc_removed": gc_removed,
        }


def rollback(apply_id: str, force: bool = False) -> dict:
    with store.workspace_lock():
        has_active_run, warnings = _guard_active_runs()
        if has_active_run and not force:
            return {"status": "blocked", "errors": warnings}
        try:
            store.activate_version(apply_id)
        except FileNotFoundError:
            return {"status": "failed", "error": f"version {apply_id} not found"}
        store.save_history({"action": "rollback", "to_apply_id": apply_id, "at": _utcnow()})
        return {"status": "rolled_back", "apply_id": apply_id}
