"""Vector Search & Collection Management Service (pgvector + HNSW).

Handles Vector Collections registry, Cosine Similarity search, and idempotent
metadata embedding synchronization with full telemetry.
"""

from __future__ import annotations

import hashlib
import json
import logging
import time
from typing import Any, NamedTuple

from psycopg2 import sql
from psycopg2.extras import RealDictCursor

from app.ai.providers import BaseLLMProvider, get_ai_provider
from app.services.catalog import _list_columns

logger = logging.getLogger(__name__)


class SearchResultItem(NamedTuple):
    record_id: str | int
    score: float  # Cosine similarity [0.0, 1.0]
    distance: float
    content: str
    metadata: dict[str, Any]
    source_relation: str


class VectorCollectionRepository:
    """Read-only and management repository for ai.vector_collections."""

    @staticmethod
    def list_collections(conn) -> list[dict[str, Any]]:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("""
                SELECT
                    c.id, c.slug, c.display_name, c.description,
                    c.relation_schema, c.relation_name, c.embedding_column,
                    c.id_column, c.content_column, c.metadata_columns,
                    c.embedding_provider, c.embedding_model, c.dimensions,
                    c.distance_metric, c.index_name, c.rls_mode, c.is_enabled,
                    c.created_at, c.updated_at,
                    (SELECT COUNT(*) FROM ai.schema_metadata_embeddings WHERE collection_slug = c.slug) AS vector_count,
                    (SELECT finished_at FROM ai.embedding_sync_runs WHERE collection_slug = c.slug AND status = 'success' ORDER BY id DESC LIMIT 1) AS last_synced_at
                FROM ai.vector_collections c
                WHERE c.is_enabled = TRUE
                ORDER BY c.created_at ASC;
            """)
            rows = cur.fetchall()
            return [dict(r) for r in rows]

    @staticmethod
    def get_collection(conn, slug: str) -> dict[str, Any] | None:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    c.id, c.slug, c.display_name, c.description,
                    c.relation_schema, c.relation_name, c.embedding_column,
                    c.id_column, c.content_column, c.metadata_columns,
                    c.embedding_provider, c.embedding_model, c.dimensions,
                    c.distance_metric, c.index_name, c.rls_mode, c.is_enabled,
                    c.created_at, c.updated_at,
                    (SELECT COUNT(*) FROM ai.schema_metadata_embeddings WHERE collection_slug = c.slug) AS vector_count,
                    (SELECT finished_at FROM ai.embedding_sync_runs WHERE collection_slug = c.slug AND status = 'success' ORDER BY id DESC LIMIT 1) AS last_synced_at
                FROM ai.vector_collections c
                WHERE c.slug = %s AND c.is_enabled = TRUE;
            """,
                (slug,),
            )
            row = cur.fetchone()
            return dict(row) if row else None


class VectorSearchService:
    """Executes safe, parameterized cosine similarity search using pgvector."""

    def __init__(self, provider: BaseLLMProvider | None = None):
        self.provider = provider or get_ai_provider()

    def search(
        self,
        conn,
        collection_slug: str,
        query: str,
        top_k: int = 5,
        user_id: str | None = None,
    ) -> dict[str, Any]:
        start_time = time.time()
        top_k = max(1, min(top_k, 50))

        collection = VectorCollectionRepository.get_collection(conn, collection_slug)
        if not collection:
            raise ValueError(f"Vector collection '{collection_slug}' does not exist or is disabled.")

        expected_dim = int(collection.get("dimensions", 1536))

        # 1. Generate query embedding
        query_embedding = self.provider.generate_embedding(query)
        if len(query_embedding) != expected_dim:
            raise ValueError(
                f"Embedding dimension mismatch: provider returned {len(query_embedding)} dims, but collection requires {expected_dim}."
            )

        emb_str = "[" + ",".join(str(x) for x in query_embedding) + "]"

        rel_schema = collection["relation_schema"]
        rel_name = collection["relation_name"]
        emb_col = collection["embedding_column"]
        id_col = collection["id_column"]
        content_col = collection.get("content_column") or "content"

        results: list[dict[str, Any]] = []

        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            # Set statement timeout to prevent runaway table scans
            cur.execute("SET LOCAL statement_timeout = '5s';")
            cur.execute("SET search_path = ai, dwh, mart, pg_catalog;")

            if user_id and collection.get("rls_mode") == "inherit_relation":
                cur.execute("SET LOCAL app.user_id = %s;", (user_id,))

            query_sql = sql.SQL("""
                SELECT
                    {id_col} AS record_id,
                    {content_col} AS content,
                    metadata,
                    ({emb_col} OPERATOR(ai.<=>) %s::ai.vector) AS distance
                FROM {schema}.{table}
                WHERE collection_slug = %s AND {emb_col} IS NOT NULL
                ORDER BY distance ASC
                LIMIT %s;
            """).format(
                id_col=sql.Identifier(id_col),
                content_col=sql.Identifier(content_col),
                emb_col=sql.Identifier(emb_col),
                schema=sql.Identifier(rel_schema),
                table=sql.Identifier(rel_name),
            )

            cur.execute(query_sql, (emb_str, collection_slug, top_k))
            rows = cur.fetchall()

            for r in rows:
                dist = float(r["distance"]) if r["distance"] is not None else 1.0
                # Cosine similarity score in range [0, 1]
                score = max(0.0, min(1.0, 1.0 - dist))
                results.append(
                    {
                        "record_id": str(r["record_id"]),
                        "score": round(score, 4),
                        "distance": round(dist, 4),
                        "content": r["content"] or "",
                        "metadata": r.get("metadata") or {},
                        "source_relation": f"{rel_schema}.{rel_name}",
                    }
                )

        execution_time_ms = int((time.time() - start_time) * 1000)
        return {
            "collection_slug": collection_slug,
            "query": query,
            "top_k": top_k,
            "embedding_model": collection.get("embedding_model", "text-embedding-3-small"),
            "dimensions": expected_dim,
            "metric": collection.get("distance_metric", "cosine"),
            "execution_time_ms": execution_time_ms,
            "results": results,
            "total_matches": len(results),
        }

    def search_relation(
        self,
        conn,
        relation_schema: str,
        relation_name: str,
        embedding_column: str,
        id_column: str,
        content_columns: list[str],
        query: str,
        top_k: int = 5,
        distance_metric: str = "cosine",
    ) -> dict[str, Any]:
        """Search a catalog-discovered vector relation without a hard-coded registry.

        Identifiers are verified against the live catalog before being composed,
        so a user can configure any table while still never supplying SQL.
        """
        start_time = time.time()
        available = {column["name"]: column for column in _list_columns(conn, relation_schema, relation_name)}
        vector_column = available.get(embedding_column)
        if not vector_column or "vector" not in vector_column["data_type"].lower():
            raise ValueError("The selected embedding column is not a pgvector column.")
        if id_column not in available:
            raise ValueError("The selected ID column does not exist on this relation.")
        if not content_columns or content_columns == ["*"]:
            selected_content = [
                c["name"]
                for c in available.values()
                if "vector" not in c["data_type"].lower() and c["name"] != embedding_column
            ]
            if not selected_content and id_column in available:
                selected_content = [id_column]
        else:
            selected_content = [
                column for column in content_columns if column in available and column != embedding_column
            ]
        if not selected_content:
            if id_column in available:
                selected_content = [id_column]
            else:
                raise ValueError("Choose at least one existing non-vector column to display in search results.")
        if distance_metric == "ip":
            distance_metric = "inner_product"
        if distance_metric not in {"cosine", "l2", "inner_product"}:
            raise ValueError("Unsupported distance metric.")

        # Check index acceleration
        index_accelerated = False
        index_warning = None
        expected_opclass = (
            "vector_cosine_ops"
            if distance_metric == "cosine"
            else ("vector_l2_ops" if distance_metric == "l2" else "vector_ip_ops")
        )
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT i.relname, am.amname, pg_get_indexdef(idx.indexrelid)
                FROM pg_index idx
                JOIN pg_class i ON i.oid = idx.indexrelid
                JOIN pg_am am ON am.oid = i.relam
                JOIN pg_class t ON t.oid = idx.indrelid
                JOIN pg_namespace n ON n.oid = t.relnamespace
                WHERE n.nspname = %s AND t.relname = %s
                  AND am.amname IN ('hnsw', 'ivfflat');
            """,
                (relation_schema, relation_name),
            )
            for idx_row in cur.fetchall():
                idx_def = idx_row[2] or ""
                if embedding_column in idx_def:
                    if expected_opclass in idx_def or expected_opclass.replace("vector_", "halfvec_") in idx_def:
                        index_accelerated = True
                        break
                    else:
                        index_warning = f"Index {idx_row[0]} opclass does not match '{distance_metric}'. Falling back to exact scan."
        if not index_accelerated and not index_warning:
            index_warning = (
                f"No pgvector index found on {relation_schema}.{relation_name}.{embedding_column} — exact scan used."
            )

        match = __import__("re").search(r"vector\((\d+)\)", vector_column["data_type"], __import__("re").I)
        if not match:
            raise ValueError("The vector column must have fixed dimensions, for example vector(1536).")
        dimensions = int(match.group(1))
        query_embedding = self.provider.generate_embedding(query)
        if len(query_embedding) != dimensions:
            raise ValueError(
                f"Embedding dimension mismatch: configured provider returned {len(query_embedding)} dimensions, relation requires {dimensions}."
            )
        operator = {"cosine": "<=>", "l2": "<->", "inner_product": "<#>"}[distance_metric]
        emb_string = "[" + ",".join(str(value) for value in query_embedding) + "]"
        content_exprs = [
            sql.SQL("{}.{}::text").format(sql.Identifier("r"), sql.Identifier(column)) for column in selected_content
        ]
        query_sql = sql.SQL("""
            SELECT {id_column} AS record_id,
                   concat_ws(' · ', {content_columns}) AS content,
                   ({embedding_column} OPERATOR(ai.{operator}) %s::ai.vector) AS distance
            FROM {schema}.{table} AS r
            WHERE {embedding_column} IS NOT NULL
            ORDER BY distance ASC
            LIMIT %s;
        """).format(
            id_column=sql.SQL("r.{}").format(sql.Identifier(id_column)),
            content_columns=sql.SQL(", ").join(content_exprs),
            embedding_column=sql.SQL("r.{}").format(sql.Identifier(embedding_column)),
            operator=sql.SQL(operator),
            schema=sql.Identifier(relation_schema),
            table=sql.Identifier(relation_name),
        )
        top_k = max(1, min(top_k, 50))
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SET LOCAL statement_timeout = '5s';")
            cur.execute(query_sql, (emb_string, top_k))
            rows = cur.fetchall()
        results: list[dict[str, Any]] = []
        for row in rows:
            distance = float(row["distance"])
            # A percentage is only meaningful for cosine similarity. L2/IP retain distance.
            score = max(0.0, min(1.0, 1.0 - distance)) if distance_metric == "cosine" else None
            results.append(
                {
                    "record_id": str(row["record_id"]),
                    "score": round(score, 4) if score is not None else None,
                    "distance": round(distance, 4),
                    "content": row["content"] or "",
                    "metadata": {},
                    "source_relation": f"{relation_schema}.{relation_name}",
                }
            )
        return {
            "collection_slug": None,
            "query": query,
            "top_k": top_k,
            "embedding_model": getattr(self.provider, "embedding_model", "configured provider"),
            "dimensions": dimensions,
            "metric": distance_metric,
            "index_accelerated": index_accelerated,
            "index_warning": index_warning,
            "execution_time_ms": int((time.time() - start_time) * 1000),
            "results": results,
            "total_matches": len(results),
        }


class EmbeddingSyncService:
    """Performs idempotent, fingerprint-tracked metadata synchronization into pgvector."""

    def __init__(self, provider: BaseLLMProvider | None = None):
        self.provider = provider or get_ai_provider()

    @staticmethod
    def compute_fingerprint(item: dict[str, Any]) -> str:
        """Computes deterministic hash from metadata content."""
        canonical_json = json.dumps(item, sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(canonical_json.encode("utf-8")).hexdigest()

    def sync_collection(
        self,
        conn,
        collection_slug: str,
        items: list[dict[str, Any]],
    ) -> dict[str, Any]:
        started_at_ts = time.time()
        sync_run_id = f"sync_{int(started_at_ts)}_{hashlib.md5(str(started_at_ts).encode(), usedforsecurity=False).hexdigest()[:6]}"

        collection = VectorCollectionRepository.get_collection(conn, collection_slug)
        if not collection:
            raise ValueError(f"Collection '{collection_slug}' not found in registry.")

        expected_dim = int(collection.get("dimensions", 1536))
        model_name = collection.get("embedding_model", "text-embedding-3-small")

        scanned = len(items)
        upserted = 0
        skipped = 0
        failed = 0
        error_msg = None

        with conn.cursor() as cur:
            # Create initial sync run record
            cur.execute(
                """
                INSERT INTO ai.embedding_sync_runs
                (collection_slug, status, started_at, scanned_count, sync_run_id)
                VALUES (%s, 'running', NOW(), %s, %s)
                RETURNING id;
            """,
                (collection_slug, scanned, sync_run_id),
            )
            run_id_row = cur.fetchone()
            run_db_id = run_id_row[0] if run_id_row else None

        try:
            with conn.cursor() as cur:
                for item in items:
                    res_name = item.get("name", "")
                    res_type = item.get("type", "dbt_model")
                    layer = item.get("layer", "dwh")
                    columns = item.get("columns", [])
                    description = item.get("description", "")

                    col_text_items = []
                    for c in columns:
                        if isinstance(c, dict):
                            if c.get("description"):
                                col_text_items.append(f"{c['name']}: {c['description']}")
                            else:
                                col_text_items.append(f"{c['name']} ({c.get('type', 'text')})")
                    col_text = ", ".join(col_text_items) or "all standard attributes"
                    content = (
                        f"Table: {res_name} (Layer: {layer}). Description: {description or 'N/A'}. Columns: {col_text}"
                    )

                    fingerprint = self.compute_fingerprint(item)

                    # Check if unchanged
                    cur.execute(
                        """
                        SELECT id, source_fingerprint
                        FROM ai.schema_metadata_embeddings
                        WHERE collection_slug = %s AND resource_type = %s AND resource_name = %s;
                    """,
                        (collection_slug, res_type, res_name),
                    )
                    existing = cur.fetchone()

                    if existing and existing[1] == fingerprint:
                        skipped += 1
                        continue

                    embedding = self.provider.generate_embedding(content)
                    if len(embedding) != expected_dim:
                        raise ValueError(
                            f"Dimension mismatch for {res_name}: {len(embedding)} vs expected {expected_dim}"
                        )

                    emb_str = "[" + ",".join(str(x) for x in embedding) + "]"

                    cur.execute(
                        """
                        INSERT INTO ai.schema_metadata_embeddings
                        (collection_slug, resource_type, resource_name, layer, content, embedding, metadata, source_fingerprint, embedding_model, embedding_dimensions, sync_run_id, last_embedded_at, updated_at)
                        VALUES (%s, %s, %s, %s, %s, %s::ai.vector, %s, %s, %s, %s, %s, NOW(), NOW())
                        ON CONFLICT (collection_slug, resource_type, resource_name)
                        DO UPDATE SET
                            layer = EXCLUDED.layer,
                            content = EXCLUDED.content,
                            embedding = EXCLUDED.embedding,
                            metadata = EXCLUDED.metadata,
                            source_fingerprint = EXCLUDED.source_fingerprint,
                            embedding_model = EXCLUDED.embedding_model,
                            embedding_dimensions = EXCLUDED.embedding_dimensions,
                            sync_run_id = EXCLUDED.sync_run_id,
                            last_embedded_at = NOW(),
                            updated_at = NOW();
                    """,
                        (
                            collection_slug,
                            res_type,
                            res_name,
                            layer,
                            content,
                            emb_str,
                            json.dumps(item),
                            fingerprint,
                            model_name,
                            expected_dim,
                            sync_run_id,
                        ),
                    )
                    upserted += 1

                # Update sync run record as success
                cur.execute(
                    """
                    UPDATE ai.embedding_sync_runs
                    SET status = 'success',
                        finished_at = NOW(),
                        scanned_count = %s,
                        upserted_count = %s,
                        skipped_count = %s,
                        failed_count = 0
                    WHERE id = %s;
                """,
                    (scanned, upserted, skipped, run_db_id),
                )

        except Exception as e:
            failed = scanned - upserted - skipped
            error_msg = str(e)
            logger.exception("Sync run %s failed: %s", sync_run_id, e)
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE ai.embedding_sync_runs
                    SET status = 'failed',
                        finished_at = NOW(),
                        upserted_count = %s,
                        skipped_count = %s,
                        failed_count = %s,
                        error_message = %s
                    WHERE id = %s;
                """,
                    (upserted, skipped, failed, error_msg[:500], run_db_id),
                )
            raise

        return {
            "sync_run_id": sync_run_id,
            "status": "success",
            "scanned": scanned,
            "upserted": upserted,
            "skipped": skipped,
            "failed": failed,
            "duration_ms": int((time.time() - started_at_ts) * 1000),
        }

    def sync_schema_metadata_embeddings(self, conn) -> dict[str, Any]:
        """Automatically scans PostgreSQL catalog comments and updates ai.schema_metadata_embeddings."""
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("""
                SELECT
                    n.nspname AS schema_name,
                    c.relname AS table_name,
                    c.relkind AS relkind,
                    COALESCE(pg_catalog.obj_description(c.oid, 'pg_class'), '') AS table_description,
                    COALESCE(
                        json_agg(
                            json_build_object(
                                'name', a.attname,
                                'type', format_type(a.atttypid, a.atttypmod),
                                'description', COALESCE(pg_catalog.col_description(c.oid, a.attnum), '')
                            ) ORDER BY a.attnum
                        ) FILTER (WHERE a.attnum > 0 AND NOT a.attisdropped),
                        '[]'::json
                    ) AS columns
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                LEFT JOIN pg_attribute a ON a.attrelid = c.oid
                WHERE n.nspname IN ('raw', 'staging', 'dwh', 'mart')
                  AND c.relkind IN ('r', 'v', 'm', 'p')
                  AND NOT c.relname LIKE 'pg_%'
                  AND NOT c.relname LIKE '_dlt_%'
                GROUP BY n.nspname, c.relname, c.relkind, c.oid
                ORDER BY n.nspname, c.relname;
            """)
            rows = cur.fetchall()

        items = []
        for r in rows:
            schema_name = r["schema_name"]
            table_name = r["table_name"]
            res_type = "dlt_source" if schema_name == "raw" else "dbt_model"
            cols = r["columns"] if isinstance(r["columns"], list) else json.loads(r["columns"])
            items.append(
                {
                    "name": table_name,
                    "type": res_type,
                    "layer": schema_name,
                    "description": r["table_description"],
                    "columns": cols,
                }
            )

        return self.sync_collection(conn, "schema-metadata", items)

    def sync_profile(
        self,
        conn,
        profile_slug: str,
        profile_spec: dict[str, Any],
        batch_size: int = 100,
        force_full: bool = False,
        sync_mode: str = "changed",
        max_batches: int = 50,
    ) -> dict[str, Any]:
        """Dynamically syncs vector embeddings with keyset pagination and SHA-256 hash comparison."""
        started_at_ts = time.time()
        sync_run_id = f"sync_{int(started_at_ts)}_{hashlib.md5(str(started_at_ts).encode(), usedforsecurity=False).hexdigest()[:6]}"

        if force_full:
            sync_mode = "full"

        relation = profile_spec.get("relation")
        if not relation or "." not in relation:
            raise ValueError("Invalid relation in vector profile.")
        schema_name, table_name = relation.split(".", 1)

        primary_key = profile_spec.get("primary_key", "id")
        embedding_col = profile_spec.get("embedding_column", "embedding")
        content_cols = profile_spec.get("content_columns", [])
        expected_dim = int(profile_spec.get("dimensions", 1536))
        v_type = profile_spec.get("vector_type", "vector")
        profile_spec.get("embedding_model", "text-embedding-3-small")

        if not content_cols:
            raise ValueError("Vector profile has no content columns configured.")

        # 1. Verify columns exist on relation
        available_cols = {c["name"]: c for c in _list_columns(conn, schema_name, table_name)}
        if primary_key not in available_cols:
            raise ValueError(f"Primary key '{primary_key}' does not exist on table {relation}.")
        if embedding_col not in available_cols:
            raise ValueError(
                f"Embedding column '{embedding_col}' does not exist on table {relation}. Run DDL migration to add it first."
            )

        valid_content_cols = [c for c in content_cols if c in available_cols]
        if not valid_content_cols:
            raise ValueError("None of the configured content columns exist on the table.")

        has_hash_col = "embedding_content_hash" in available_cols

        # Check table owner for role switching if needed
        table_owner = None
        with conn.cursor() as cur:
            cur.execute(
                "SELECT tableowner FROM pg_tables WHERE schemaname = %s AND tablename = %s;", (schema_name, table_name)
            )
            owner_row = cur.fetchone()
            if owner_row:
                table_owner = owner_row[0]

        content_exprs = [
            sql.SQL("{}.{}::text").format(sql.Identifier("r"), sql.Identifier(c)) for c in valid_content_cols
        ]

        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO ai.embedding_sync_runs
                (collection_slug, status, started_at, scanned_count, sync_run_id)
                VALUES (%s, 'running', NOW(), 0, %s)
                RETURNING id;
            """,
                (profile_slug, sync_run_id),
            )
            run_id_row = cur.fetchone()
            run_db_id = run_id_row[0] if run_id_row else None
            conn.commit()

        scanned = 0
        upserted = 0
        skipped = 0
        failed = 0
        last_pk = None
        batches_processed = 0

        try:
            while batches_processed < max_batches:
                batches_processed += 1
                where_clauses = []
                params = []

                if sync_mode == "pending":
                    where_clauses.append(
                        sql.SQL("{}.{} IS NULL").format(sql.Identifier("r"), sql.Identifier(embedding_col))
                    )
                elif sync_mode == "changed" and not has_hash_col:
                    where_clauses.append(
                        sql.SQL("{}.{} IS NULL").format(sql.Identifier("r"), sql.Identifier(embedding_col))
                    )

                if last_pk is not None:
                    where_clauses.append(sql.SQL("{}.{} > %s").format(sql.Identifier("r"), sql.Identifier(primary_key)))
                    params.append(last_pk)

                where_sql = sql.SQL(" AND ").join(where_clauses) if where_clauses else sql.SQL("1=1")
                hash_expr = sql.Identifier("r", "embedding_content_hash") if has_hash_col else sql.SQL("NULL")

                select_sql = sql.SQL("""
                    SELECT {pk} AS record_id,
                           concat_ws(' · ', {content_cols}) AS content,
                           {hash_expr} AS existing_hash,
                           ({emb_col} IS NULL) AS is_emb_null
                    FROM {schema}.{table} AS r
                    WHERE {where_clause}
                    ORDER BY {pk} ASC
                    LIMIT %s
                """).format(
                    pk=sql.Identifier("r", primary_key),
                    content_cols=sql.SQL(", ").join(content_exprs),
                    hash_expr=hash_expr,
                    emb_col=sql.Identifier("r", embedding_col),
                    schema=sql.Identifier(schema_name),
                    table=sql.Identifier(table_name),
                    where_clause=where_sql,
                )
                params.append(batch_size)

                with conn.cursor(cursor_factory=RealDictCursor) as cur:
                    cur.execute(select_sql, tuple(params))
                    rows = cur.fetchall()

                if not rows:
                    break

                scanned += len(rows)

                with conn.cursor() as cur:
                    if table_owner in ("dbt_user", "dlt_user"):
                        try:
                            cur.execute(sql.SQL("SET LOCAL ROLE {}").format(sql.Identifier(table_owner)))
                        except Exception as exc:
                            logger.debug("Best-effort operation failed", exc_info=exc)

                    for row in rows:
                        rec_id = row["record_id"]
                        last_pk = rec_id
                        content_str = (row["content"] or "").strip()
                        if not content_str:
                            skipped += 1
                            continue

                        content_hash = hashlib.sha256(content_str.encode("utf-8")).hexdigest()

                        # If changed mode and content hash matches and not null, skip
                        if sync_mode == "changed" and not row["is_emb_null"] and row["existing_hash"] == content_hash:
                            skipped += 1
                            continue

                        embedding = self.provider.generate_embedding(content_str)
                        if len(embedding) != expected_dim:
                            raise ValueError(
                                f"Dimension mismatch for row {rec_id}: got {len(embedding)}, expected {expected_dim}"
                            )

                        emb_str = "[" + ",".join(str(x) for x in embedding) + "]"

                        if has_hash_col:
                            update_sql = sql.SQL("""
                                UPDATE {schema}.{table}
                                SET {emb_col} = %s::ai.{v_type},
                                    embedding_content_hash = %s
                                WHERE {pk} = %s
                            """).format(
                                schema=sql.Identifier(schema_name),
                                table=sql.Identifier(table_name),
                                emb_col=sql.Identifier(embedding_col),
                                v_type=sql.SQL(v_type),
                                pk=sql.Identifier(primary_key),
                            )
                            cur.execute(update_sql, (emb_str, content_hash, rec_id))
                        else:
                            update_sql = sql.SQL("""
                                UPDATE {schema}.{table}
                                SET {emb_col} = %s::ai.{v_type}
                                WHERE {pk} = %s
                            """).format(
                                schema=sql.Identifier(schema_name),
                                table=sql.Identifier(table_name),
                                emb_col=sql.Identifier(embedding_col),
                                v_type=sql.SQL(v_type),
                                pk=sql.Identifier(primary_key),
                            )
                            cur.execute(update_sql, (emb_str, rec_id))

                        upserted += 1

                    cur.execute("RESET ROLE;")
                    conn.commit()

                if len(rows) < batch_size:
                    break

            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE ai.embedding_sync_runs
                    SET status = 'success',
                        finished_at = NOW(),
                        scanned_count = %s,
                        upserted_count = %s,
                        skipped_count = %s,
                        failed_count = 0
                    WHERE id = %s;
                """,
                    (scanned, upserted, skipped, run_db_id),
                )
                conn.commit()

        except Exception as e:
            failed = max(0, scanned - upserted - skipped)
            error_msg = str(e)
            logger.exception("Dynamic profile sync run %s failed: %s", sync_run_id, e)
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE ai.embedding_sync_runs
                    SET status = 'failed',
                        finished_at = NOW(),
                        scanned_count = %s,
                        upserted_count = %s,
                        skipped_count = %s,
                        failed_count = %s,
                        error_message = %s
                    WHERE id = %s;
                """,
                    (scanned, upserted, skipped, failed, error_msg[:500], run_db_id),
                )
                conn.commit()
            raise

        return {
            "sync_run_id": sync_run_id,
            "status": "success",
            "profile_slug": profile_slug,
            "relation": relation,
            "sync_mode": sync_mode,
            "scanned": scanned,
            "upserted": upserted,
            "skipped": skipped,
            "failed": failed,
            "batches_processed": batches_processed,
            "duration_ms": int((time.time() - started_at_ts) * 1000),
        }

    @staticmethod
    def get_profile_status(conn, profile_slug: str, profile_spec: dict[str, Any]) -> dict[str, Any]:
        """Calculates embedding coverage and sync health for a vector profile."""
        relation = profile_spec.get("relation", "")
        embedding_col = profile_spec.get("embedding_column", "embedding")

        if not relation or "." not in relation:
            return {
                "profile_slug": profile_slug,
                "relation": relation,
                "embedding_column": embedding_col,
                "total_rows": 0,
                "embedded_rows": 0,
                "pending_rows": 0,
                "coverage_pct": 0.0,
                "has_embedding_column": False,
            }

        schema_name, table_name = relation.split(".", 1)

        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            available_cols = {c["name"]: c for c in _list_columns(conn, schema_name, table_name)}
            if embedding_col not in available_cols:
                return {
                    "profile_slug": profile_slug,
                    "relation": relation,
                    "embedding_column": embedding_col,
                    "total_rows": 0,
                    "embedded_rows": 0,
                    "pending_rows": 0,
                    "coverage_pct": 0.0,
                    "has_embedding_column": False,
                }

            query_sql = sql.SQL("""
                SELECT
                    COUNT(*) AS total_rows,
                    COUNT({emb_col}) AS embedded_rows,
                    COUNT(*) - COUNT({emb_col}) AS pending_rows
                FROM {schema}.{table};
            """).format(
                emb_col=sql.Identifier(embedding_col),
                schema=sql.Identifier(schema_name),
                table=sql.Identifier(table_name),
            )
            cur.execute(query_sql)
            row = cur.fetchone()
            total = int(row["total_rows"]) if row else 0
            embedded = int(row["embedded_rows"]) if row else 0
            pending = int(row["pending_rows"]) if row else 0
            coverage_pct = round((embedded / total * 100.0), 1) if total > 0 else 100.0

            cur.execute(
                """
                SELECT finished_at, status, upserted_count
                FROM ai.embedding_sync_runs
                WHERE collection_slug = %s AND status = 'success'
                ORDER BY id DESC LIMIT 1;
            """,
                (profile_slug,),
            )
            last_run = cur.fetchone()

            return {
                "profile_slug": profile_slug,
                "relation": relation,
                "embedding_column": embedding_col,
                "total_rows": total,
                "embedded_rows": embedded,
                "pending_rows": pending,
                "coverage_pct": coverage_pct,
                "has_embedding_column": True,
                "last_synced_at": last_run["finished_at"] if last_run else None,
            }

    @staticmethod
    def list_sync_runs(conn, collection_slug: str, limit: int = 30) -> list[dict[str, Any]]:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    id, collection_slug, status, started_at, finished_at,
                    scanned_count, upserted_count, skipped_count, failed_count,
                    error_message, sync_run_id
                FROM ai.embedding_sync_runs
                WHERE collection_slug = %s
                ORDER BY id DESC
                LIMIT %s;
            """,
                (collection_slug, min(limit, 100)),
            )
            rows = cur.fetchall()
            return [dict(r) for r in rows]
