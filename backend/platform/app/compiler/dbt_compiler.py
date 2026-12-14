"""Compiler: dbt_model spec -> SQL + schema.yml; scaffold project (macro + sources.yml)."""

# ruff: noqa: S608 — emits SQL artifacts from validated identifiers; does not execute SQL.

from __future__ import annotations

from typing import Any

from app.bundle.schema import ModelSpec, SeedSpec, SourceSpec
from app.bundle.validator import require_valid_name
from app.bundle.yaml_util import safe_dump_yaml

_LAYER_SCHEMA = {"staging": "staging", "dwh": "dwh", "mart": "mart"}


def compile_dbt_model(spec: ModelSpec, name: str) -> tuple[str, str]:
    require_valid_name(name, "dbt_model name")

    sql = spec.sql or f"-- TODO: implement {name}\nselect 1 as id"
    # materialized chỉ ghi khi bundle set tường minh (model_fields_set) — nếu không,
    # model-level config sẽ luôn thắng +materialized của layer trong dbt_project.yml
    # (vd dimensions/facts/marts mặc định table sẽ không bao giờ áp dụng — Important 3).
    config: dict = {}
    if "materialized" in spec.model_fields_set:
        config["materialized"] = spec.materialized
    if spec.unique_key:
        if isinstance(spec.unique_key, str) and "," in spec.unique_key:
            config["unique_key"] = [k.strip() for k in spec.unique_key.split(",") if k.strip()]
        else:
            config["unique_key"] = spec.unique_key
    if spec.incremental_strategy:
        config["incremental_strategy"] = spec.incremental_strategy
    if spec.on_schema_change:
        config["on_schema_change"] = spec.on_schema_change
    config["schema"] = _LAYER_SCHEMA[spec.layer]
    if spec.tags:
        config["tags"] = list(spec.tags)
    if spec.indexes:
        config["indexes"] = [{k: v for k, v in idx.model_dump(exclude_none=True).items()} for idx in spec.indexes]
    if spec.rls and spec.layer in ("dwh", "mart"):
        relation = f"{_LAYER_SCHEMA[spec.layer]}.{name}"
        config["post-hook"] = [
            # A schema-qualified static relation avoids dbt's two-pass YAML hook
            # rendering, which otherwise turns `{{ this }}` into an empty string.
            f"ALTER TABLE {relation} ENABLE ROW LEVEL SECURITY",
            f"ALTER TABLE {relation} FORCE ROW LEVEL SECURITY",
            f"DROP POLICY IF EXISTS p_entity_isolation ON {relation}",
            (
                f"CREATE POLICY p_entity_isolation ON {relation} "
                "FOR SELECT TO bi_user "
                "USING (entity_code IN (SELECT entity_code FROM dwh.get_current_user_entities()))"
            ),
        ]

    all_col_names = list(dict.fromkeys(list(spec.columns.keys()) + list(spec.tests.keys())))
    cols_data = []
    for col in all_col_names:
        c_item: dict = {"name": col}
        if col in spec.columns:
            col_cfg = spec.columns[col]
            if isinstance(col_cfg, dict):
                for k, v in col_cfg.items():
                    c_item.update({k: v})
            elif isinstance(col_cfg, str):
                c_item["description"] = col_cfg
        if col in spec.tests:
            formatted_tests = []
            for t in spec.tests[col]:
                if isinstance(t, dict):
                    new_t = {}
                    for test_name, test_args in t.items():
                        if isinstance(test_args, dict) and "arguments" not in test_args:
                            new_t[test_name] = {"arguments": test_args}
                        else:
                            new_t[test_name] = test_args
                    formatted_tests.append(new_t)
                else:
                    formatted_tests.append(t)
            c_item["data_tests"] = formatted_tests
        cols_data.append(c_item)

    model_def: dict = {
        "name": name,
        "config": config,
    }
    desc = getattr(spec, "description", None)
    if desc:
        model_def["description"] = desc
    if cols_data:
        model_def["columns"] = cols_data

    schema_yml = safe_dump_yaml(
        {
            "version": 2,
            "models": [model_def],
        },
        sort_keys=False,
    )
    return sql, schema_yml


def compile_dbt_seed(spec: SeedSpec, name: str) -> tuple[str, str]:
    require_valid_name(name, "dbt_seed name")
    csv = spec.csv_content or "id,name\n1,sample"
    schema_yml_data: dict = {
        "version": 2,
        "seeds": [
            {
                "name": name,
                "config": {
                    "schema": spec.schema_name or "dwh",
                },
            }
        ],
    }
    schema_yml = safe_dump_yaml(schema_yml_data, sort_keys=False)
    return csv, schema_yml


def compile_sources_yml(source_specs: list[tuple[str, SourceSpec]]) -> str:
    """sources.yml cho dbt: mọi bảng dlt đổ vào schema raw — model staging dùng source('raw', ...).

    Liệt kê theo TÊN BẢNG ĐÍCH (dest_table, dest_tables hoặc table), kèm primary key data tests và freshness."""
    dest_map: dict[str, list[SourceSpec]] = {}
    for name, spec in source_specs:
        if spec.dest_tables:
            for t in spec.dest_tables:
                dest_map.setdefault(t, []).append(spec)
        else:
            t = spec.dest_table or spec.table or name
            dest_map.setdefault(t, []).append(spec)

    tables_data = []
    for t_name in sorted(dest_map.keys()):
        t_entry: dict[str, Any] = {"name": t_name}
        specs = dest_map[t_name]
        pks: list[str] = []
        for s in specs:
            if s.primary_key:
                if isinstance(s.primary_key, list):
                    for k in s.primary_key:
                        if k not in pks:
                            pks.append(k)
                elif isinstance(s.primary_key, str):
                    for k in [p.strip() for p in s.primary_key.split(",") if p.strip()]:
                        if k not in pks:
                            pks.append(k)

        if pks:
            cols = []
            if len(pks) == 1:
                cols.append(
                    {
                        "name": pks[0],
                        "tests": ["unique", "not_null"],
                    }
                )
            else:
                for k in pks:
                    cols.extend(
                        (
                            {
                                "name": k,
                                "tests": ["not_null"],
                            },
                        )
                    )
            t_entry["columns"] = cols

        tables_data.append(t_entry)

    return safe_dump_yaml(
        {
            "version": 2,
            "sources": [
                {
                    "name": "raw",
                    "schema": "raw",
                    "loaded_at_field": "_ingested_at",
                    "freshness": {
                        "warn_after": {"count": 24, "period": "hour"},
                        "error_after": {"count": 48, "period": "hour"},
                    },
                    "tables": tables_data,
                }
            ],
        },
        sort_keys=False,
    )


# Copy Y HỆT dbt/macros/generate_schema_name.sql của repo — thiếu macro này dbt sẽ
# prefix schema thành "<target_schema>_staging"..., lệch hoàn toàn convention Plan B.
GENERATE_SCHEMA_NAME_MACRO = """\
{% macro generate_schema_name(custom_schema_name, node) -%}
    {%- if custom_schema_name is none -%}
        {{ target.schema }}
    {%- else -%}
        {{ custom_schema_name | trim }}
    {%- endif -%}
{%- endmacro %}
"""

PII_MASKING_MACROS = """\
{% macro mask_email(col) -%}
CASE
  WHEN {{ col }} IS NULL THEN NULL
  WHEN POSITION('@' IN {{ col }}::text) > 2 THEN
    CONCAT(SUBSTRING({{ col }}::text, 1, 2), '***@', SPLIT_PART({{ col }}::text, '@', 2))
  ELSE '***@domain.com'
END
{%- endmacro %}

{% macro mask_phone(col) -%}
CASE
  WHEN {{ col }} IS NULL THEN NULL
  WHEN LENGTH({{ col }}::text) >= 7 THEN
    CONCAT(LEFT({{ col }}::text, 3), '****', RIGHT({{ col }}::text, 3))
  ELSE '***'
END
{%- endmacro %}

{% macro mask_national_id(col) -%}
CASE
  WHEN {{ col }} IS NULL THEN NULL
  WHEN LENGTH({{ col }}::text) >= 8 THEN
    CONCAT(LEFT({{ col }}::text, 3), '******', RIGHT({{ col }}::text, 3))
  ELSE '******'
END
{%- endmacro %}

{% macro mask_credit_card(col) -%}
CASE
  WHEN {{ col }} IS NULL THEN NULL
  WHEN LENGTH({{ col }}::text) >= 12 THEN
    CONCAT('****-****-****-', RIGHT({{ col }}::text, 4))
  ELSE '****'
END
{%- endmacro %}

{% macro mask_hash(col, salt='archetype_salt') -%}
CASE
  WHEN {{ col }} IS NULL THEN NULL
  ELSE MD5(CONCAT({{ col }}::text, '{{ salt }}'))
END
{%- endmacro %}
"""

# profile "archetype" = profiles.yml sẵn có trên worker (/opt/dbt, DBT_PG_* env, dbt_user)
DBT_PROJECT_YML = """\
name: platform_dwh
version: "1.0.0"

model-paths: ["models"]
macro-paths: ["macros"]
test-paths: ["tests"]
seed-paths: ["seeds"]

profile: archetype

seeds:
  platform_dwh:
    +schema: dwh
    +quote_columns: false

models:
  platform_dwh:
    +persist_docs:
      relation: true
      columns: true
    staging:
      +schema: staging
      +materialized: view
    dwh:
      +schema: dwh
      +materialized: table
    mart:
      +schema: mart
      +materialized: table
"""
