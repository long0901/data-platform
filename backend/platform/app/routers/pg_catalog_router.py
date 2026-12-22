"""PostgreSQL DWH Catalog & DDL endpoints (/api/pg/*)."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

logger = logging.getLogger(__name__)
router = APIRouter()


# ==============================================================================


class CreateSchemaBody(BaseModel):
    name: str


class ColumnDef(BaseModel):
    name: str
    data_type: str
    nullable: bool = True
    primary_key: bool = False
    description: str | None = None


class CreateTableBody(BaseModel):
    name: str
    columns: list[ColumnDef]
    description: str | None = None


class CreateViewBody(BaseModel):
    name: str
    sql: str


class InsertRowBody(BaseModel):
    values: dict[str, Any]


class AddColumnBody(BaseModel):
    name: str
    data_type: str
    nullable: bool = True
    default: str | None = None
    description: str | None = None


class CreateIndexBody(BaseModel):
    index_name: str
    columns: list[str]
    method: str = "btree"
    is_unique: bool = False
    opclass: str | None = None


class AlterColumnBody(BaseModel):
    new_name: str | None = None
    data_type: str | None = None
    nullable: bool | None = None
    default: str | None = None
    description: str | None = None


class UpdateTableDescriptionBody(BaseModel):
    description: str | None = None


def _map_pg_error(e: Exception) -> HTTPException:
    import psycopg2
    import psycopg2.errors

    if isinstance(e, ValueError):
        msg = str(e)
        if "Không được phép xóa" in msg:
            return HTTPException(status_code=403, detail=msg)
        return HTTPException(status_code=400, detail=msg)

    if isinstance(e, psycopg2.OperationalError):
        logger.error("Postgres connection error: %s", e)
        return HTTPException(
            status_code=502, detail="PostgreSQL is unreachable — check that the postgres container is running"
        )

    if isinstance(e, psycopg2.errors.InsufficientPrivilege):
        return HTTPException(status_code=403, detail="Không đủ quyền thực thi thao tác trên database")

    if isinstance(e, (psycopg2.errors.DuplicateSchema, psycopg2.errors.DuplicateTable)):
        first_line = str(e).split("\n")[0]
        return HTTPException(status_code=409, detail=first_line)

    if isinstance(e, (psycopg2.errors.UndefinedTable, psycopg2.errors.InvalidSchemaName)):
        first_line = str(e).split("\n")[0]
        return HTTPException(status_code=404, detail=first_line)

    if isinstance(e, psycopg2.Error):
        first_line = (getattr(e, "pgerror", None) or str(e)).split("\n")[0]
        return HTTPException(status_code=400, detail=first_line)

    logger.exception("Unexpected error while querying Postgres catalog: %s", e)
    return HTTPException(status_code=500, detail="Internal error while processing Postgres catalog")


@router.get("/pg/schemas")
def get_schemas(include_hidden: bool = False):
    import app.services.catalog as catalog

    try:
        return {"schemas": catalog.list_schemas(include_hidden=include_hidden)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas", status_code=201)
def post_schema(body: CreateSchemaBody):
    import app.services.catalog as catalog

    try:
        catalog.create_schema(body.name)
        return {"name": body.name}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}")
def delete_schema(schema: str, cascade: bool = False):
    import app.services.catalog as catalog

    try:
        catalog.drop_schema(schema, cascade=cascade)
        return {"status": "dropped", "schema": schema}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables")
def get_tables(schema: str):
    import app.services.catalog as catalog

    try:
        return {"tables": catalog.list_relations(schema)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/vector-relations")
def get_vector_relations():
    """Catalog-discover vector columns available for the Vector Search UI."""
    import app.services.catalog as catalog

    try:
        return {"items": catalog.list_vector_relations()}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/tables", status_code=201)
def post_table(schema: str, body: CreateTableBody):
    import app.services.catalog as catalog

    try:
        columns = [c.model_dump() for c in body.columns]
        if columns:
            columns[0]["_table_description"] = body.description
        catalog.create_table(schema, body.name, columns)
        return {"schema": schema, "name": body.name}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/tables/{table}")
def delete_table(schema: str, table: str):
    import app.services.catalog as catalog

    try:
        catalog.drop_table(schema, table)
        return {"status": "dropped", "schema": schema, "table": table}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.patch("/pg/schemas/{schema}/tables/{table}/description")
def patch_table_description(schema: str, table: str, body: UpdateTableDescriptionBody):
    import app.services.catalog as catalog

    try:
        catalog.update_table_description(schema, table, body.description)
        return {"status": "updated", "schema": schema, "table": table, "description": body.description}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/columns")
def get_columns(schema: str, table: str):
    import app.services.catalog as catalog

    try:
        return {"columns": catalog.list_columns(schema, table)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/tables/{table}/columns", status_code=201)
def post_column(schema: str, table: str, body: AddColumnBody):
    import app.services.catalog as catalog

    try:
        catalog.add_column(schema, table, body.model_dump())
        return {"status": "created", "schema": schema, "table": table, "column": body.name}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.patch("/pg/schemas/{schema}/tables/{table}/columns/{column}")
def patch_column(schema: str, table: str, column: str, body: AlterColumnBody):
    import app.services.catalog as catalog

    try:
        catalog.alter_column(schema, table, column, body.model_dump(exclude_unset=True))
        return {"status": "altered", "schema": schema, "table": table, "column": column}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/tables/{table}/columns/{column}")
def delete_column(schema: str, table: str, column: str, cascade: bool = False):
    import app.services.catalog as catalog

    try:
        catalog.drop_column(schema, table, column, cascade=cascade)
        return {"status": "dropped", "schema": schema, "table": table, "column": column}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/preview")
def get_preview(schema: str, table: str, limit: int = 100):
    import app.services.catalog as catalog

    limit = min(max(1, limit), 500)
    try:
        return catalog.preview(schema, table, limit=limit)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/overview")
def get_overview(schema: str, table: str, exact: bool = False):
    import app.services.catalog as catalog

    try:
        return catalog.overview(schema, table, exact=exact)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/ddl")
def get_ddl(schema: str, table: str):
    import app.services.catalog as catalog

    try:
        return {"ddl": catalog.build_ddl(schema, table)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/indexes")
def get_indexes(schema: str, table: str):
    import app.services.catalog as catalog

    try:
        return {"indexes": catalog.list_indexes(schema, table)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/tables/{table}/indexes", status_code=201)
def post_index(schema: str, table: str, body: CreateIndexBody):
    import app.services.catalog as catalog

    try:
        return catalog.create_index(
            schema=schema,
            table=table,
            index_name=body.index_name,
            columns=body.columns,
            method=body.method,
            is_unique=body.is_unique,
            opclass=body.opclass,
        )
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/indexes/{index_name}")
def delete_index(schema: str, index_name: str):
    import app.services.catalog as catalog

    try:
        return catalog.drop_index(schema, index_name)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/columns/{column}/vector-summary")
def get_column_vector_summary(schema: str, table: str, column: str):
    import app.services.catalog as catalog

    try:
        return catalog.get_vector_summary(schema, table, column)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/views", status_code=201)
def post_view(schema: str, body: CreateViewBody):
    import app.services.catalog as catalog

    try:
        catalog.create_view(schema, body.name, body.sql)
        return {"schema": schema, "name": body.name}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/views/{view}")
def delete_view(schema: str, view: str):
    import app.services.catalog as catalog

    try:
        catalog.drop_view(schema, view)
        return {"status": "dropped", "schema": schema, "view": view}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/materialized-views/{table}/refresh")
def post_refresh_materialized_view(schema: str, table: str, concurrently: bool = False):
    import app.services.catalog as catalog

    try:
        return catalog.refresh_materialized_view(schema, table, concurrently=concurrently)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/tables/{table}/rows", status_code=201)
def post_row(schema: str, table: str, body: InsertRowBody):
    import app.services.catalog as catalog

    try:
        catalog.insert_row(schema, table, body.values)
        return {"status": "inserted"}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/tables/{table}/rows")
def delete_all_rows(schema: str, table: str, cascade: bool = False):
    import app.services.catalog as catalog

    try:
        catalog.truncate_table(schema, table, cascade=cascade)
        return {"status": "truncated", "schema": schema, "table": table}
    except Exception as e:
        raise _map_pg_error(e) from e


