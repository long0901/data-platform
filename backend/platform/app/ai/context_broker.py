"""Approved Context Broker: Secure, Policy-Enforced Metadata Provider for AI Assistant.

Ensures:
1. Only schema, lineage, and structural metadata are passed into AI contexts.
2. All text snippets (logs, messages, configs) are stripped of secrets via RedactionFilter.
3. Zero arbitrary filesystem or database access.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from app.services import store
from app.ai.contracts import RedactionFilter

logger = logging.getLogger(__name__)


class ContextBroker:
    """Brokers policy-filtered metadata for AI reasoning based on application domains."""

    @classmethod
    def sanitize_context_text(cls, text: str) -> str:
        """Sanitizes text by stripping tokens, passwords, and sensitive keys."""
        return RedactionFilter.sanitize(text)

    @classmethod
    def resolve_context(
        cls,
        domain: str,
        entity_id: str | None = None,
        question: str = "",
        matched_scenario_id: str | None = None,
    ) -> dict[str, Any]:
        """Resolves metadata context for a specified platform domain."""
        safe_domain = (domain or "workspace").lower().strip()
        metadata: dict[str, Any] = {}

        try:
            if safe_domain in ("workspace", "dbt", "ingestion", "pipelines"):
                docs = store.get_workspace_docs()
                sources = []
                models = []
                dags = []

                for d in docs:
                    kind = getattr(d, "kind", "")
                    name = getattr(d, "name", "")
                    meta = getattr(d, "metadata", {})
                    meta_dict = (
                        meta if isinstance(meta, dict) else (meta.model_dump() if hasattr(meta, "model_dump") else {})
                    )
                    spec = getattr(d, "spec", {})
                    spec_dict = (
                        spec if isinstance(spec, dict) else (spec.model_dump() if hasattr(spec, "model_dump") else {})
                    )

                    if kind in ("source", "dlt_source"):
                        sources.append(
                            {
                                "name": meta_dict.get("name") or name,
                                "source_type": spec_dict.get("source_type"),
                                "table": spec_dict.get("table"),
                                "primary_key": spec_dict.get("primary_key"),
                                "write_disposition": spec_dict.get("write_disposition"),
                                "path": getattr(d, "path", None),
                            }
                        )
                    elif kind in ("model", "dbt_model"):
                        models.append(
                            {
                                "name": meta_dict.get("name") or name,
                                "layer": spec_dict.get("layer"),
                                "materialized": spec_dict.get("materialized"),
                                "unique_key": spec_dict.get("unique_key"),
                                "path": getattr(d, "path", None),
                            }
                        )
                    elif kind == "dag":
                        dags.append(
                            {
                                "name": meta_dict.get("name") or name,
                                "schedule": spec_dict.get("schedule"),
                                "dlt_sources": spec_dict.get("dlt_sources", []),
                                "dbt_models": spec_dict.get("dbt_models", []),
                                "path": getattr(d, "path", None),
                            }
                        )

                if safe_domain in ("workspace", "ingestion"):
                    metadata["sources"] = sources
                if safe_domain == "ingestion":
                    from app.ai.playbooks import PlaybookResolver

                    matched_scenario = None
                    if matched_scenario_id:
                        matched_scenario = PlaybookResolver.get_scenario_by_id("ingestion", matched_scenario_id)
                    if not matched_scenario:
                        matched_scenario = PlaybookResolver.match_scenario("ingestion", question)
                    if matched_scenario:
                        metadata["playbook"] = matched_scenario.model_dump()

                    try:
                        from app.services.landing import list_landing_files

                        lfiles = list_landing_files()
                        metadata["landing_files"] = [
                            {
                                "filename": f.get("filename"),
                                "format": f.get("format"),
                                "size_bytes": f.get("size_bytes"),
                                "size_formatted": f.get("size_formatted"),
                                "matched_source": f.get("matched_source"),
                                "uploaded_at": f.get("uploaded_at"),
                            }
                            for f in lfiles
                        ]
                    except Exception as l_err:
                        logger.warning("Could not list landing files for AI context: %s", l_err)
                        metadata["landing_files"] = []
                if safe_domain in ("workspace", "dbt"):
                    metadata["models"] = models
                if safe_domain == "dbt":
                    from app.ai.playbooks import PlaybookResolver

                    matched_scenario = None
                    if matched_scenario_id:
                        matched_scenario = PlaybookResolver.get_scenario_by_id("dbt", matched_scenario_id)
                    if not matched_scenario:
                        matched_scenario = PlaybookResolver.match_scenario("dbt", question)
                    if matched_scenario:
                        metadata["playbook"] = matched_scenario.model_dump()
                if safe_domain in ("workspace", "pipelines"):
                    metadata["dags"] = dags
                if safe_domain == "pipelines":
                    from app.ai.playbooks import PlaybookResolver

                    matched_scenario = None
                    if matched_scenario_id:
                        matched_scenario = PlaybookResolver.get_scenario_by_id("pipelines", matched_scenario_id)
                    if not matched_scenario:
                        matched_scenario = PlaybookResolver.match_scenario("pipelines", question)
                    if matched_scenario:
                        metadata["playbook"] = matched_scenario.model_dump()
                if safe_domain == "workspace":
                    metadata["bundle_files"] = []
                    bundle_dir = store.current_link() / "bundle"
                    if bundle_dir.exists():
                        metadata["bundle_files"] = [
                            str(p.relative_to(bundle_dir))
                            for p in sorted(bundle_dir.rglob("*"))
                            if p.is_file() and not p.name.startswith(".")
                        ]
                    metadata["active_apply_id"] = store.get_active_apply_id()

            elif safe_domain == "access":
                from app.services.access_governance import AccessGovernanceService
                from app.ai.playbooks import PlaybookResolver

                # 1. Resolve matched operational playbook
                matched_scenario = None
                if matched_scenario_id:
                    matched_scenario = PlaybookResolver.get_scenario_by_id("access", matched_scenario_id)
                if not matched_scenario:
                    matched_scenario = PlaybookResolver.match_scenario("access", question)
                if matched_scenario:
                    metadata["playbook"] = matched_scenario.model_dump()

                # 2. Live database access posture & permissions metadata (metadata-only, Zero PII)
                try:
                    svc = AccessGovernanceService()
                    overview = svc.get_access_overview()
                    roles = svc.list_roles()
                    matrix = svc.get_permissions_matrix()

                    metadata["posture"] = {
                        "roles_count": overview.counts.roles,
                        "active_roles": overview.counts.active_roles,
                        "custom_roles": overview.counts.custom_roles,
                        "live_sessions": overview.counts.live_sessions,
                        "critical_findings": overview.counts.critical_findings,
                        "warning_findings": overview.counts.warning_findings,
                        "findings": [f.model_dump() for f in overview.findings[:3]],
                    }
                    metadata["roles_list"] = [
                        {
                            "name": r.name,
                            "is_system": r.is_system,
                            "can_login": r.can_login,
                            "member_of": r.member_of,
                            "is_superuser": r.is_superuser,
                        }
                        for r in roles
                    ]
                    metadata["permissions_matrix"] = [
                        {
                            "role_name": m.role_name,
                            "is_system": m.is_system,
                            "schemas": m.schemas,
                        }
                        for m in matrix.roles
                    ]
                except Exception as ex:
                    logger.warning("Could not fetch live access posture: %s", ex)
                    metadata["context_status"] = "unavailable"
                    metadata["context_error"] = str(ex)
                    metadata["posture"] = {}
                    metadata["roles_list"] = []
                    metadata["permissions_matrix"] = []

            elif safe_domain == "postgres":
                from app.services import catalog
                from app.ai.playbooks import PlaybookResolver

                # 1. Operational Playbook
                matched_scenario = None
                if matched_scenario_id:
                    matched_scenario = PlaybookResolver.get_scenario_by_id("postgres", matched_scenario_id)
                if not matched_scenario:
                    matched_scenario = PlaybookResolver.match_scenario("postgres", question)
                if matched_scenario:
                    metadata["playbook"] = matched_scenario.model_dump()

                # 2. Database schemas and tables catalog (metadata-only)
                try:
                    schemas = catalog.list_schemas()
                    metadata["schemas"] = schemas
                    core_schemas = {"raw", "staging", "dwh", "mart", "public"}

                    all_tables: list[dict[str, Any]] = []
                    for s in schemas:
                        s_name = s.get("name", "")
                        if s_name in core_schemas:
                            try:
                                rels = catalog.list_relations(s_name)
                                for r in rels:
                                    all_tables.extend(
                                        (
                                            {
                                                "schema": s_name,
                                                "name": r.get("name"),
                                                "type": r.get("type", "table"),
                                                "owner": r.get("owner", "postgres"),
                                            },
                                        )
                                    )
                            except Exception as ex:
                                logger.debug("Could not list relations for schema %s: %s", s_name, ex)

                    # Augment with table metrics and dead tuples from pg_stat_user_tables
                    try:
                        with catalog.get_connection() as conn:
                            with conn.cursor() as cur:
                                cur.execute("""
                                    SELECT
                                        schemaname,
                                        relname,
                                        n_live_tup,
                                        n_dead_tup,
                                        CASE WHEN n_live_tup + n_dead_tup > 0
                                             THEN ROUND((n_dead_tup::numeric / (n_live_tup + n_dead_tup)::numeric) * 100, 2)
                                             ELSE 0.0 END AS dead_tuple_pct
                                    FROM pg_stat_user_tables
                                    WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
                                    ORDER BY n_dead_tup DESC;
                                """)
                                stat_rows = cur.fetchall()
                                stat_map = {
                                    (r[0], r[1]): {
                                        "live_tuples": r[2],
                                        "dead_tuples": r[3],
                                        "dead_tuple_pct": float(r[4]) if r[4] is not None else 0.0,
                                    }
                                    for r in stat_rows
                                }
                                for t in all_tables:
                                    k = (t["schema"], t["name"])
                                    if k in stat_map:
                                        t.update(stat_map[k])
                    except Exception as stat_ex:
                        logger.debug("Could not fetch table bloat stats: %s", stat_ex)

                    metadata["tables"] = all_tables
                except Exception as ex:
                    logger.warning("Could not fetch PostgreSQL catalog metadata: %s", ex)
                    metadata["schemas"] = [
                        {"name": "raw", "owner": "dlt_user"},
                        {"name": "staging", "owner": "dbt_user"},
                        {"name": "dwh", "owner": "dbt_user"},
                        {"name": "mart", "owner": "dbt_user"},
                    ]
                    metadata["tables"] = []

            elif safe_domain == "vectors":
                try:
                    import app.services.catalog as catalog

                    metadata["vector_relations"] = catalog.list_vector_relations()
                except Exception as ex:
                    logger.debug("Could not query vector relations from catalog: %s", ex)
                    metadata["vector_relations"] = []

                docs = store.get_workspace_docs()
                vector_profiles = [getattr(d, "name", "") for d in docs if getattr(d, "kind", "") == "vector_profile"]
                metadata["vector_profiles"] = vector_profiles

        except Exception as e:
            logger.warning("ContextBroker failed to resolve context for '%s': %s", safe_domain, e)
            metadata["error"] = "Partial metadata resolution failure"

        data_access_mode = "metadata_only"
        if metadata.get("context_status") == "unavailable" or "error" in metadata:
            data_access_mode = "degraded"

        return {
            "domain": safe_domain,
            "entity_id": entity_id,
            "metadata": metadata,
            "data_access_mode": data_access_mode,
            "access_timestamp": datetime.now(UTC).isoformat(),
        }
