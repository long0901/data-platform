"""compile_workspace: gộp 3 compiler thành dict {path: content} tương đối build/.

spec trong ResourceDoc là dict thô (để diff hash); tại đây parse sang typed model
(SourceSpec/ModelSpec/DagSpec) để validate + compile."""

from __future__ import annotations

import json

from app.bundle.schema import (
    BiDashboardSpec,
    DagSpec,
    MetabaseCollectionSpec,
    MetabaseDashboardSpec,
    MetabaseModelSpec,
    MetabaseQuestionSpec,
    ModelSpec,
    SeedSpec,
    SourceSpec,
    VectorProfileSpec,
    WorkspaceDoc,
)
from app.bundle.validator import require_valid_name

from .bi_compiler import (
    compile_bi_dashboard,
    compile_metabase_collection,
    compile_metabase_dashboard,
    compile_metabase_model,
    compile_metabase_question,
)
from .dag_compiler import compile_dag
from .dbt_compiler import (
    DBT_PROJECT_YML,
    GENERATE_SCHEMA_NAME_MACRO,
    PII_MASKING_MACROS,
    compile_dbt_model,
    compile_dbt_seed,
    compile_sources_yml,
)
from .dlt_compiler import compile_dlt_source

__all__ = ["compile_workspace"]


def extract_metabase_collection_slug(doc_path: str, spec_collection: str | None = None) -> str:
    if spec_collection:
        return spec_collection
    parts = doc_path.replace("\\", "/").strip("/").split("/")
    if len(parts) >= 2 and parts[0] in ("metabase", "bi"):
        if parts[1] in ("collections", "models", "questions", "dashboards"):
            if parts[1] == "collections":
                fname = parts[-1]
                return fname.rsplit(".", 1)[0]
            return "default"
        return parts[1]
    return "default"


def compile_workspace(ws: WorkspaceDoc, entries: dict[str, bytes] | None = None) -> dict[str, str]:
    out: dict[str, str] = {
        "dbt/dbt_project.yml": DBT_PROJECT_YML,
        "dbt/macros/generate_schema_name.sql": GENERATE_SCHEMA_NAME_MACRO,
        "dbt/macros/pii_masking.sql": PII_MASKING_MACROS,
    }
    source_specs: list[tuple[str, SourceSpec]] = []
    # path output -> path resource đã chiếm chỗ trước (Important 4): 2 resource khác
    # nhau map ra cùng 1 output path (vd 2 model cùng đặt tên stg_orders, hoặc
    # 2 dag cùng không set dag_id) phải raise, không được "last writer wins".
    claimed: dict[str, str] = {}

    def claim(path: str, doc_path: str) -> None:
        if path in claimed:
            raise ValueError(
                f"trùng output path '{path}': '{claimed[path]}' và '{doc_path}' cùng compile "
                f"ra 1 file — đổi tên resource hoặc set dag_id tường minh"
            )
        claimed[path] = doc_path

    if entries:
        for rel_path, content in entries.items():
            norm = rel_path.replace("\\", "/").strip("/")
            if norm.startswith("tests/") and norm.endswith(".sql"):
                test_name = norm.split("/")[-1]
                dest = f"dbt/tests/{test_name}"
                claim(dest, rel_path)
                try:
                    out[dest] = content.decode("utf-8")
                except UnicodeDecodeError:
                    raise ValueError(f"File singular test '{rel_path}' không phải UTF-8 hợp lệ") from None

    # Thu thập trước mapping {source_name: dest_table} từ mọi dlt_source
    source_dest_all: dict[str, str] = {}
    # Thu thập mapping {model_name: layer} từ mọi dbt_model
    model_layer_map: dict[str, str] = {}
    for doc in ws.resources:
        if doc.kind == "dlt_source":
            s_spec = SourceSpec(**doc.spec)
            dest = getattr(s_spec, "dest_table", None) or getattr(s_spec, "table", None) or doc.metadata.name
            source_dest_all[doc.metadata.name] = dest
        elif doc.kind == "dbt_model":
            layer = doc.spec.get("layer") if isinstance(doc.spec, dict) else getattr(doc.spec, "layer", "mart")
            model_layer_map[doc.metadata.name] = layer or "mart"

    for doc in ws.resources:
        # backstop path-traversal / injection sớm nhất có thể, trước khi build bất kỳ
        # path string nào — nguồn thật của rule ở app/bundle/validator.py (Plan stage).
        require_valid_name(doc.metadata.name, f"{doc.path}: metadata.name")

        if doc.kind == "dlt_source":
            dlt_spec = SourceSpec(**doc.spec)
            source_specs.append((doc.metadata.name, dlt_spec))
            path = f"sources/{doc.metadata.name}.py"
            claim(path, doc.path)
            out[path] = compile_dlt_source(dlt_spec, doc.metadata.name)
            out.setdefault("sources/__init__.py", "")
        elif doc.kind == "dbt_model":
            spec_dict = dict(doc.spec)
            if not spec_dict.get("description") and doc.metadata.description:
                spec_dict["description"] = doc.metadata.description
            model_spec = ModelSpec(**spec_dict)
            sql, schema_yml = compile_dbt_model(model_spec, doc.metadata.name)
            sql_path = f"dbt/models/{model_spec.layer}/{doc.metadata.name}.sql"
            yml_path = f"dbt/models/{model_spec.layer}/{doc.metadata.name}.yml"
            claim(sql_path, doc.path)
            claim(yml_path, doc.path)
            out[sql_path] = sql
            out[yml_path] = schema_yml
        elif doc.kind == "dbt_seed":
            seed_spec = SeedSpec(**doc.spec)
            csv, schema_yml = compile_dbt_seed(seed_spec, doc.metadata.name)
            csv_path = f"dbt/seeds/{doc.metadata.name}.csv"
            yml_path = f"dbt/seeds/{doc.metadata.name}.yml"
            claim(csv_path, doc.path)
            claim(yml_path, doc.path)
            out[csv_path] = csv
            out[yml_path] = schema_yml
        elif doc.kind == "dag":
            dag_spec = DagSpec(**doc.spec)
            dag_id = dag_spec.dag_id or doc.metadata.name
            require_valid_name(dag_id, f"{doc.path}: dag_id")
            dag_path = f"dags/{dag_id}.py"
            claim(dag_path, doc.path)
            dag_source_dest = {s: source_dest_all[s] for s in dag_spec.dlt_sources if s in source_dest_all}
            out[dag_path] = compile_dag(dag_spec, dag_id, source_dest=dag_source_dest)
        elif doc.kind == "bi_dashboard":
            bi_spec = BiDashboardSpec(**doc.spec)
            dash_path = f"bi/dashboards/{doc.metadata.name}.json"
            claim(dash_path, doc.path)
            out[dash_path] = compile_bi_dashboard(bi_spec, doc.metadata.name, model_layer_map=model_layer_map)
        elif doc.kind in ("metabase_collection", "bi_collection"):
            coll_spec = MetabaseCollectionSpec(**doc.spec)
            coll_slug = extract_metabase_collection_slug(doc.path, doc.metadata.name)
            out_path = f"metabase/{coll_slug}/collection.json"
            claim(out_path, doc.path)
            out[out_path] = compile_metabase_collection(coll_spec, doc.metadata.name, title=doc.metadata.title)
        elif doc.kind in ("metabase_model", "bi_model"):
            mb_model_spec = MetabaseModelSpec(**doc.spec)
            coll_slug = extract_metabase_collection_slug(doc.path, getattr(doc.metadata, "collection", None))
            out_path = f"metabase/{coll_slug}/models/{doc.metadata.name}.json"
            claim(out_path, doc.path)
            out[out_path] = compile_metabase_model(
                mb_model_spec, doc.metadata.name, title=doc.metadata.title, model_layer_map=model_layer_map
            )
        elif doc.kind in ("metabase_question", "bi_question"):
            mb_q_spec = MetabaseQuestionSpec(**doc.spec)
            coll_slug = extract_metabase_collection_slug(doc.path, getattr(doc.metadata, "collection", None))
            out_path = f"metabase/{coll_slug}/questions/{doc.metadata.name}.json"
            claim(out_path, doc.path)
            out[out_path] = compile_metabase_question(
                mb_q_spec, doc.metadata.name, title=doc.metadata.title, model_layer_map=model_layer_map
            )
        elif doc.kind in ("metabase_dashboard",):
            mb_dash_spec = MetabaseDashboardSpec(**doc.spec)
            coll_slug = extract_metabase_collection_slug(doc.path, getattr(doc.metadata, "collection", None))
            out_path = f"metabase/{coll_slug}/dashboards/{doc.metadata.name}.json"
            claim(out_path, doc.path)
            out[out_path] = compile_metabase_dashboard(
                mb_dash_spec, doc.metadata.name, title=doc.metadata.title, model_layer_map=model_layer_map
            )
        elif doc.kind == "vector_profile":
            vec_spec = VectorProfileSpec(**doc.spec)
            prof_path = f"vectors/{doc.metadata.name}.json"
            claim(prof_path, doc.path)
            parts = vec_spec.relation.split(".")
            schema_name, table_name = parts[0], parts[1]
            idx_name = vec_spec.index.name or f"{table_name}_{vec_spec.embedding_column}_{vec_spec.index.method}_idx"
            out[prof_path] = json.dumps(
                {
                    "slug": doc.metadata.name,
                    "description": doc.metadata.description,
                    "spec": vec_spec.model_dump(),
                    "migration_intent": {
                        "schema": schema_name,
                        "table": table_name,
                        "mode": vec_spec.mode,
                        "embedding_column": vec_spec.embedding_column,
                        "vector_type": vec_spec.vector_type,
                        "dimensions": vec_spec.dimensions,
                        "distance_metric": vec_spec.distance_metric,
                        "index_method": vec_spec.index.method,
                        "index_name": idx_name,
                        "index_options": vec_spec.index.options,
                        "content_hash_column": vec_spec.sync.content_hash_column
                        if vec_spec.sync.strategy in ("incremental", "changed")
                        else None,
                    },
                },
                indent=2,
                ensure_ascii=False,
            )

    # dbt/models/sources.yml sinh từ TỔNG HỢP mọi dlt_source (mục 9).
    # Không claim() vì đây là file tổng hợp của toàn workspace, không thuộc riêng doc nào.
    out["dbt/models/sources.yml"] = compile_sources_yml(source_specs)

    return out
