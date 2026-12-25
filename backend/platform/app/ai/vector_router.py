"""Vector Search API Endpoints: Collections, Similarity Search, Sync Runs."""

from __future__ import annotations

import logging

import yaml
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.services import store
from app.ai.vector_service import (
    EmbeddingSyncService,
    VectorCollectionRepository,
    VectorSearchService,
)
from app.core.security import check_token
from app.services.catalog import _list_columns, get_connection, list_relations, list_schemas

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/vectors", tags=["Vector Search"])


class VectorSearchRequest(BaseModel):
    collection_slug: str = Field(..., description="Unique slug of registered vector collection")
    query: str = Field(..., min_length=1, max_length=2000, description="Natural language search prompt")
    top_k: int = Field(5, ge=1, le=50, description="Maximum nearest neighbors to retrieve")
    user_id: str | None = Field(None, description="Optional user ID for RLS simulation")


class VectorSyncRequest(BaseModel):
    collection_slug: str = Field("schema-metadata", description="Collection slug to synchronize")


class VectorRelationSearchRequest(BaseModel):
    relation_schema: str
    relation_name: str
    embedding_column: str
    id_column: str
    content_columns: list[str] = Field(..., min_length=1, max_length=8)
    query: str = Field(..., min_length=1, max_length=2000)
    top_k: int = Field(5, ge=1, le=50)
    distance_metric: str = Field("cosine", pattern="^(cosine|l2|inner_product)$")


class VectorProfileWizardRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=64, pattern="^[a-z_][a-z0-9_]*$")
    description: str | None = None
    relation: str = Field(..., description="Target table in schema.table format")
    primary_key: str = Field("id")
    embedding_column: str = Field("embedding")
    vector_type: str = Field("vector", pattern="^(vector|halfvec)$")
    content_columns: list[str] = Field(..., min_length=1)
    result_columns: list[str] = Field(default_factory=list)
    embedding_model: str = "text-embedding-3-small"
    dimensions: int = 1536
    distance_metric: str = "cosine"
    index_method: str = "hnsw"
    sync_strategy: str = "incremental"
    content_hash_column: str = "embedding_content_hash"
    add_column_if_missing: bool = True
    create_index: bool = True


@router.get("/profiles", dependencies=[Depends(check_token)])
def list_vector_profiles():
    """Returns all active declarative vector profiles defined in the workspace bundle."""
    try:
        docs = store.get_workspace_docs()
        profiles = []
        for r in docs:
            if getattr(r, "kind", "") == "vector_profile":
                spec_dict = (
                    r.spec
                    if isinstance(r.spec, dict)
                    else (r.spec.model_dump() if hasattr(r.spec, "model_dump") else {})
                )
                meta_dict = (
                    r.metadata
                    if isinstance(r.metadata, dict)
                    else (r.metadata.model_dump() if hasattr(r.metadata, "model_dump") else {})
                )
                profiles.append(
                    {
                        "name": meta_dict.get("name") or getattr(r, "name", ""),
                        "description": meta_dict.get("description", ""),
                        "path": getattr(r, "path", f"vectors/{meta_dict.get('name')}.yaml"),
                        "spec": spec_dict,
                    }
                )
        return {"items": profiles, "total": len(profiles)}
    except Exception as e:
        logger.exception("Failed to list vector profiles: %s", e)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.get("/profiles/{slug}", dependencies=[Depends(check_token)])
def get_vector_profile(slug: str):
    """Returns details, specification, and live database status for a specific vector profile."""
    docs = store.get_workspace_docs()
    target = None
    for d in docs:
        if getattr(d, "kind", "") == "vector_profile":
            meta = (
                d.metadata
                if isinstance(d.metadata, dict)
                else (d.metadata.model_dump() if hasattr(d.metadata, "model_dump") else {})
            )
            if meta.get("name") == slug or getattr(d, "name", "") == slug:
                target = d
                break

    if not target:
        raise HTTPException(status_code=404, detail=f"Vector profile '{slug}' not found in workspace.")

    spec = (
        target.spec
        if isinstance(target.spec, dict)
        else (target.spec.model_dump() if hasattr(target.spec, "model_dump") else {})
    )
    meta = (
        target.metadata
        if isinstance(target.metadata, dict)
        else (target.metadata.model_dump() if hasattr(target.metadata, "model_dump") else {})
    )

    status_data = {}
    try:
        with get_connection() as conn:
            status_data = EmbeddingSyncService.get_profile_status(conn, slug, spec)
    except Exception as e:
        logger.warning("Could not load profile status for '%s': %s", slug, e)

    return {
        "slug": slug,
        "name": meta.get("name", slug),
        "description": meta.get("description", ""),
        "path": getattr(target, "path", f"vectors/{slug}.yaml"),
        "spec": spec,
        "status": status_data,
    }


@router.get("/discovered", dependencies=[Depends(check_token)])
def list_discovered_relations():
    """Scans live PostgreSQL catalog across all accessible schemas and checks for vector readiness."""
    try:
        docs = store.get_workspace_docs()
        configured_relations: dict[str, str] = {}
        for r in docs:
            if getattr(r, "kind", "") == "vector_profile":
                spec = (
                    r.spec
                    if isinstance(r.spec, dict)
                    else (r.spec.model_dump() if hasattr(r.spec, "model_dump") else {})
                )
                rel = spec.get("relation")
                if rel:
                    meta = (
                        r.metadata
                        if isinstance(r.metadata, dict)
                        else (r.metadata.model_dump() if hasattr(r.metadata, "model_dump") else {})
                    )
                    configured_relations[rel] = meta.get("name", "")

        items = []
        schemas = list_schemas()
        with get_connection() as conn:
            for s in schemas:
                schema_name = s["name"]
                relations = list_relations(schema_name)
                for rel_dict in relations:
                    table_name = rel_dict["name"]
                    full_rel = f"{schema_name}.{table_name}"
                    columns = _list_columns(conn, schema_name, table_name)
                    vector_cols = [c for c in columns if "vector" in c.get("data_type", "").lower()]

                    items.append(
                        {
                            "schema": schema_name,
                            "table": table_name,
                            "relation": full_rel,
                            "type": rel_dict.get("type", "table"),
                            "row_count": rel_dict.get("row_count"),
                            "description": rel_dict.get("description"),
                            "columns": columns,
                            "vector_columns": vector_cols,
                            "has_vector_column": len(vector_cols) > 0,
                            "configured_profile": configured_relations.get(full_rel),
                            "is_configured": full_rel in configured_relations,
                        }
                    )

        return {"items": items, "total": len(items)}
    except Exception as e:
        logger.exception("Failed to discover vector relations: %s", e)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.post("/profiles/wizard-plan", dependencies=[Depends(check_token)])
def generate_vector_profile_plan(req: VectorProfileWizardRequest):
    """Generates declarative YAML, computes DDL migrations, and generates Plan diff for review before Apply."""
    try:
        parts = req.relation.split(".")
        if len(parts) != 2:
            raise ValueError("Target relation must be in 'schema.table' format.")
        schema_name, table_name = parts[0], parts[1]

        # 1. Declarative Vector Profile YAML
        doc_dict = {
            "kind": "vector_profile",
            "version": 1,
            "metadata": {
                "name": req.name,
                "description": req.description or f"Semantic Vector Profile for {req.relation}",
            },
            "spec": {
                "mode": "inline",
                "relation": req.relation,
                "primary_key": req.primary_key,
                "embedding_column": req.embedding_column,
                "vector_type": req.vector_type,
                "content_columns": req.content_columns,
                "result_columns": req.result_columns or req.content_columns,
                "provider": "openai_compatible",
                "embedding_model": req.embedding_model,
                "dimensions": req.dimensions,
                "distance_metric": req.distance_metric,
                "index": {
                    "method": req.index_method,
                    "options": {
                        "m": 16,
                        "ef_construction": 64,
                    },
                },
                "sync": {
                    "strategy": req.sync_strategy,
                    "content_hash_column": req.content_hash_column,
                    "batch_size": 100,
                },
                "access": {
                    "rls_mode": "inherit_relation",
                },
            },
        }

        yaml_content = yaml.dump(doc_dict, sort_keys=False, allow_unicode=True)
        target_path = f"vectors/{req.name}.yaml"

        # 2. Compute DDL statements if needed
        ddl_statements = []
        with get_connection() as conn:
            columns = _list_columns(conn, schema_name, table_name)
            existing_col_names = {c["name"] for c in columns}

            if req.embedding_column not in existing_col_names and req.add_column_if_missing:
                ddl_statements.append(
                    f"ALTER TABLE {schema_name}.{table_name} ADD COLUMN IF NOT EXISTS {req.embedding_column} ai.{req.vector_type}({req.dimensions});"
                )
                ddl_statements.append(
                    f"COMMENT ON COLUMN {schema_name}.{table_name}.{req.embedding_column} IS 'Vector embeddings ({req.dimensions} dims, {req.distance_metric})';"
                )

            if (
                req.content_hash_column
                and req.content_hash_column not in existing_col_names
                and req.add_column_if_missing
            ):
                ddl_statements.append(
                    f"ALTER TABLE {schema_name}.{table_name} ADD COLUMN IF NOT EXISTS {req.content_hash_column} text;"
                )

            if req.create_index and req.index_method == "hnsw":
                opclass = (
                    "vector_cosine_ops"
                    if req.distance_metric == "cosine"
                    else ("vector_l2_ops" if req.distance_metric == "l2" else "vector_ip_ops")
                )
                if req.vector_type == "halfvec":
                    opclass = opclass.replace("vector_", "halfvec_")
                idx_name = f"{table_name}_{req.embedding_column}_hnsw_idx"
                ddl_statements.append(
                    f"CREATE INDEX IF NOT EXISTS {idx_name} ON {schema_name}.{table_name} USING hnsw ({req.embedding_column} ai.{opclass}) WITH (m = 16, ef_construction = 64);"
                )

        # 3. Generate workspace plan diff so Apply is ready
        plan_id = None
        plan_summary = {}
        plan_details = []
        plan_errors = []
        plan_warnings = []
        try:
            bundle_dir = store.current_link() / "bundle"
            if bundle_dir.exists():
                entries = {str(p.relative_to(bundle_dir)): p.read_bytes() for p in bundle_dir.rglob("*") if p.is_file()}
                entries[target_path] = yaml_content.encode("utf-8")
                from app.routers.workspace_router import plan_from_edited_entries

                plan_res = plan_from_edited_entries(entries)
                plan_id = plan_res.get("plan_id")
                plan_summary = plan_res.get("summary", {})
                plan_details = plan_res.get("details", [])
                plan_errors = plan_res.get("errors", [])
                plan_warnings = plan_res.get("warnings", [])
        except Exception as e:
            logger.warning("Failed to generate workspace plan for vector profile: %s", e)

        return {
            "status": "ready",
            "profile_name": req.name,
            "target_path": target_path,
            "yaml_content": yaml_content,
            "ddl_statements": ddl_statements,
            "plan_id": plan_id,
            "plan_summary": plan_summary,
            "plan_details": plan_details,
            "errors": plan_errors,
            "warnings": plan_warnings,
            "summary": {
                "relation": req.relation,
                "embedding_column": req.embedding_column,
                "dimensions": req.dimensions,
                "metric": req.distance_metric,
                "content_columns": req.content_columns,
            },
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Failed to generate vector profile plan: %s", e)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.delete("/profiles/{slug}", dependencies=[Depends(check_token)])
def delete_vector_profile_plan(
    slug: str, policy: str = Query("bundle_only", pattern="^(bundle_only|drop_index|drop_all)$")
):
    """Generates a plan to remove a vector profile from workspace bundle with optional DDL migration."""
    bundle_dir = store.current_link() / "bundle"
    if not bundle_dir.exists():
        raise HTTPException(status_code=404, detail="No active workspace found")

    entries = {str(p.relative_to(bundle_dir)): p.read_bytes() for p in bundle_dir.rglob("*") if p.is_file()}

    target_path = f"vectors/{slug}.yaml"
    if target_path not in entries and f"vectors/{slug}.yml" in entries:
        target_path = f"vectors/{slug}.yml"

    if target_path not in entries:
        raise HTTPException(status_code=404, detail=f"Profile bundle file '{target_path}' not found in workspace")

    ddl_statements = []
    try:
        cur_doc = yaml.safe_load(entries[target_path].decode("utf-8"))
        spec = cur_doc.get("spec", {})
        rel = spec.get("relation", "")
        if "." in rel:
            schema, table = rel.split(".", 1)
            emb_col = spec.get("embedding_column", "embedding")
            idx_name = (spec.get("index") or {}).get("name") or f"{table}_{emb_col}_hnsw_idx"
            if policy in ("drop_index", "drop_all"):
                ddl_statements.append(f"DROP INDEX IF EXISTS {schema}.{idx_name};")
            if policy == "drop_all":
                ddl_statements.append(f"ALTER TABLE {schema}.{table} DROP COLUMN IF EXISTS {emb_col};")
    except Exception as e:
        logger.warning("Failed to calculate DDL for profile deletion: %s", e)

    del entries[target_path]
    from app.routers.workspace_router import plan_from_edited_entries

    plan_res = plan_from_edited_entries(entries)

    return {
        "status": "ready",
        "slug": slug,
        "target_path": target_path,
        "policy": policy,
        "plan_id": plan_res.get("plan_id"),
        "ddl_statements": ddl_statements,
        "summary": plan_res.get("summary", {}),
        "details": plan_res.get("details", []),
        "errors": plan_res.get("errors", []),
        "warnings": plan_res.get("warnings", []),
    }


@router.get("/collections", dependencies=[Depends(check_token)])
def list_vector_collections():
    """Returns list of enabled vector collections with metrics and sync status."""
    try:
        with get_connection() as conn:
            collections = VectorCollectionRepository.list_collections(conn)
            return {"items": collections, "total": len(collections)}
    except Exception as e:
        logger.exception("Failed to list vector collections: %s", e)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.get("/collections/{slug}", dependencies=[Depends(check_token)])
def get_vector_collection(slug: str):
    """Returns details and health status for a specific vector collection."""
    try:
        with get_connection() as conn:
            collection = VectorCollectionRepository.get_collection(conn, slug)
            if not collection:
                raise HTTPException(status_code=404, detail=f"Collection '{slug}' not found.")
            return collection
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to get vector collection '%s': %s", slug, e)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.post("/search", dependencies=[Depends(check_token)])
def search_vectors(req: VectorSearchRequest):
    """Performs cosine similarity vector search over the specified collection."""
    try:
        with get_connection() as conn:
            service = VectorSearchService()
            res = service.search(
                conn=conn,
                collection_slug=req.collection_slug,
                query=req.query,
                top_k=req.top_k,
                user_id=req.user_id,
            )
            return res
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Vector search failed: %s", e)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.post("/search-relation", dependencies=[Depends(check_token)])
def search_vector_relation(req: VectorRelationSearchRequest):
    """Search any live catalog-discovered vector relation selected by the user."""
    try:
        with get_connection() as conn:
            return VectorSearchService().search_relation(conn=conn, **req.model_dump())
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Dynamic vector relation search failed: %s", e)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.get("/collections/{slug}/sync-runs", dependencies=[Depends(check_token)])
def get_collection_sync_runs(slug: str, limit: int = Query(30, ge=1, le=100)):
    """Returns recent sync run history and telemetry for a collection."""
    try:
        with get_connection() as conn:
            runs = EmbeddingSyncService.list_sync_runs(conn, slug, limit=limit)
            return {"items": runs, "total": len(runs)}
    except Exception as e:
        logger.exception("Failed to list sync runs for '%s': %s", slug, e)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.post("/sync", dependencies=[Depends(check_token)])
def trigger_vector_sync(req: VectorSyncRequest):
    """Extracts metadata from active workspace and performs idempotent sync."""
    try:
        docs = store.get_workspace_docs()
        schemas_info = []
        for r in docs:
            if getattr(r, "kind", "") == "dbt_model":
                spec = (
                    r.spec
                    if isinstance(r.spec, dict)
                    else (r.spec.model_dump() if hasattr(r.spec, "model_dump") else {})
                )
                meta = (
                    r.metadata
                    if isinstance(r.metadata, dict)
                    else (r.metadata.model_dump() if hasattr(r.metadata, "model_dump") else {})
                )
                schemas_info.append(
                    {
                        "name": meta.get("name") or getattr(r, "name", ""),
                        "type": "dbt_model",
                        "layer": spec.get("layer", "dwh"),
                        "description": meta.get("description", ""),
                        "columns": spec.get("columns", []),
                    }
                )
            elif getattr(r, "kind", "") == "dlt_source":
                spec = (
                    r.spec
                    if isinstance(r.spec, dict)
                    else (r.spec.model_dump() if hasattr(r.spec, "model_dump") else {})
                )
                meta = (
                    r.metadata
                    if isinstance(r.metadata, dict)
                    else (r.metadata.model_dump() if hasattr(r.metadata, "model_dump") else {})
                )
                schemas_info.append(
                    {
                        "name": spec.get("dest_table") or meta.get("name", ""),
                        "type": "raw_source",
                        "layer": "raw",
                        "description": meta.get("description", ""),
                        "columns": [],
                    }
                )

        with get_connection() as conn:
            sync_service = EmbeddingSyncService()
            if req.collection_slug == "schema-metadata":
                result = sync_service.sync_schema_metadata_embeddings(conn)
            else:
                result = sync_service.sync_collection(conn, req.collection_slug, schemas_info)
            return result
    except Exception as e:
        logger.exception("Failed to sync vector collection '%s': %s", req.collection_slug, e)
        raise HTTPException(status_code=500, detail=str(e)) from None


class ProfileSyncRequest(BaseModel):
    batch_size: int = 100
    force_full: bool = False
    sync_mode: str = "changed"


@router.post("/profiles/{slug}/sync", dependencies=[Depends(check_token)])
def sync_vector_profile(slug: str, req: ProfileSyncRequest = ProfileSyncRequest()):
    """Triggers dynamic embedding synchronization for a specific vector profile."""
    try:
        docs = store.get_workspace_docs()
        profile_doc = None
        for d in docs:
            if getattr(d, "kind", "") == "vector_profile":
                meta = (
                    d.metadata
                    if isinstance(d.metadata, dict)
                    else (d.metadata.model_dump() if hasattr(d.metadata, "model_dump") else {})
                )
                if meta.get("name") == slug or getattr(d, "name", "") == slug:
                    profile_doc = d
                    break

        if not profile_doc:
            raise HTTPException(status_code=404, detail=f"Vector profile '{slug}' not found in workspace.")

        spec = (
            profile_doc.spec
            if isinstance(profile_doc.spec, dict)
            else (profile_doc.spec.model_dump() if hasattr(profile_doc.spec, "model_dump") else {})
        )

        with get_connection() as conn:
            service = EmbeddingSyncService()
            res = service.sync_profile(
                conn=conn,
                profile_slug=slug,
                profile_spec=spec,
                batch_size=req.batch_size,
                force_full=req.force_full,
                sync_mode=req.sync_mode,
            )
            return res
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Dynamic vector profile sync failed for '%s': %s", slug, e)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.get("/profiles/{slug}/status", dependencies=[Depends(check_token)])
def get_vector_profile_status(slug: str):
    """Returns embedding coverage, row counts, and health status for a vector profile."""
    try:
        docs = store.get_workspace_docs()
        profile_doc = None
        for d in docs:
            if getattr(d, "kind", "") == "vector_profile":
                meta = (
                    d.metadata
                    if isinstance(d.metadata, dict)
                    else (d.metadata.model_dump() if hasattr(d.metadata, "model_dump") else {})
                )
                if meta.get("name") == slug or getattr(d, "name", "") == slug:
                    profile_doc = d
                    break

        if not profile_doc:
            raise HTTPException(status_code=404, detail=f"Vector profile '{slug}' not found in workspace.")

        spec = (
            profile_doc.spec
            if isinstance(profile_doc.spec, dict)
            else (profile_doc.spec.model_dump() if hasattr(profile_doc.spec, "model_dump") else {})
        )

        with get_connection() as conn:
            return EmbeddingSyncService.get_profile_status(conn, slug, spec)
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to get status for vector profile '%s': %s", slug, e)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.get("/profiles/{slug}/sync-runs", dependencies=[Depends(check_token)])
def get_vector_profile_sync_runs(slug: str, limit: int = Query(30, ge=1, le=100)):
    """Returns sync run history and telemetry for a vector profile."""
    try:
        with get_connection() as conn:
            runs = EmbeddingSyncService.list_sync_runs(conn, slug, limit=limit)
            return {"items": runs, "total": len(runs)}
    except Exception as e:
        logger.exception("Failed to list sync runs for vector profile '%s': %s", slug, e)
        raise HTTPException(status_code=500, detail=str(e)) from None
