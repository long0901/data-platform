"""Database Connection Registry CRUD & live test endpoints (/api/connections/*)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.services import store
from app.services.connections import (
    create_connection,
    delete_connection,
    list_connection_names,
    list_connections,
    test_connection,
    update_connection,
)

router = APIRouter()


class ConnectionCreateBody(BaseModel):
    name: str
    db_type: str
    host: str
    port: int
    database: str
    username: str
    password: str
    ssl: bool = False


class ConnectionUpdateBody(BaseModel):
    db_type: str
    host: str
    port: int
    database: str
    username: str
    password: str | None = None
    ssl: bool = False


class ConnectionTestBody(BaseModel):
    db_type: str
    host: str
    port: int
    database: str
    username: str
    password: str | None = None
    ssl: bool = False
    existing_name: str | None = None


def _count_sources_by_connection() -> dict[str, int]:
    counts: dict[str, int] = {}
    for doc in store.get_workspace_docs():
        if doc.kind != "dlt_source":
            continue
        spec = doc.spec if isinstance(doc.spec, dict) else {}
        conn = spec.get("connection")
        if isinstance(conn, str) and conn.strip():
            key = conn.strip().lower()
            counts[key] = counts.get(key, 0) + 1
        entities = spec.get("entities")
        if isinstance(entities, list):
            for ent in entities:
                if isinstance(ent, dict) and isinstance(ent.get("connection"), str):
                    ekey = ent["connection"].strip().lower()
                    counts[ekey] = counts.get(ekey, 0) + 1
    return counts


@router.get("/connections")
def connections():
    counts = _count_sources_by_connection()
    return {
        "connections": list_connection_names(),
        "items": list_connections(source_counts=counts),
    }


@router.post("/connections", status_code=201)
def api_create_connection(body: ConnectionCreateBody):
    try:
        item = create_connection(
            name=body.name,
            db_type=body.db_type,
            host=body.host,
            port=body.port,
            database=body.database,
            username=body.username,
            password=body.password,
            ssl=body.ssl,
        )
        return item
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None


@router.put("/connections/{name}")
def api_update_connection(name: str, body: ConnectionUpdateBody):
    try:
        item = update_connection(
            name,
            db_type=body.db_type,
            host=body.host,
            port=body.port,
            database=body.database,
            username=body.username,
            password=body.password,
            ssl=body.ssl,
        )
        return item
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None


@router.delete("/connections/{name}")
def api_delete_connection(name: str):
    clean = name.strip().lower()
    referencing: list[str] = []
    for doc in store.get_workspace_docs():
        if doc.kind != "dlt_source":
            continue
        spec = doc.spec if isinstance(doc.spec, dict) else {}
        if str(spec.get("connection") or "").strip().lower() == clean:
            referencing.append(doc.metadata.name)
            continue
        entities = spec.get("entities")
        if isinstance(entities, list) and any(
            isinstance(ent, dict) and str(ent.get("connection") or "").strip().lower() == clean
            for ent in entities
        ):
            referencing.append(doc.metadata.name)
    if referencing:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot delete connection '{clean}' because it is still referenced by source(s): {', '.join(sorted(referencing))}. Delete or update those sources first.",
        )
    try:
        delete_connection(clean)
        return {"deleted": clean}
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None


@router.post("/connections/test")
def api_test_connection(body: ConnectionTestBody):
    return test_connection(
        db_type=body.db_type,
        host=body.host,
        port=body.port,
        database=body.database,
        username=body.username,
        password=body.password,
        ssl=body.ssl,
        existing_name=body.existing_name,
    )

