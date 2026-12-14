"""Unit tests for .quality/api_quality.py."""
import sys
import pathlib
import pytest
from fastapi import FastAPI
from pydantic import BaseModel

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from api_quality import (
    resolve_json_pointer,
    collect_all_refs,
    inspect_openapi_schema,
    verify_dynamic_api_contracts,
)


def test_resolve_json_pointer():
    doc = {
        "components": {
            "schemas": {
                "User": {"type": "object", "properties": {"name": {"type": "string"}}}
            }
        },
        "items": ["first", "second"],
    }
    assert resolve_json_pointer(doc, "#/components/schemas/User") is True
    assert resolve_json_pointer(doc, "#/items/0") is True
    assert resolve_json_pointer(doc, "#/components/schemas/NonExistent") is False
    assert resolve_json_pointer(doc, "#/items/99") is False
    assert resolve_json_pointer(doc, "invalid_pointer_without_hash") is False


def test_collect_all_refs():
    tree = {
        "schema": {"$ref": "#/components/schemas/A"},
        "nested": {
            "list": [
                {"$ref": "#/components/schemas/B"},
                {"no_ref": 123},
            ]
        },
    }
    refs = []
    collect_all_refs(tree, refs)
    assert sorted(refs) == ["#/components/schemas/A", "#/components/schemas/B"]


def test_inspect_openapi_schema_clean_app():
    test_app = FastAPI(title="Test App", version="1.0.0")

    class Item(BaseModel):
        name: str
        price: float

    @test_app.get("/items", summary="List items", response_model=list[Item])
    def list_items(limit: int = 10):
        return []

    @test_app.post("/items", summary="Create item", response_model=Item, status_code=201)
    def create_item(item: Item):
        return item

    errors, warnings, stats = inspect_openapi_schema(test_app)
    assert errors == []
    assert stats["total_paths"] == 1
    assert stats["total_operations"] == 2
    assert stats["methods"]["GET"] == 1
    assert stats["methods"]["POST"] == 1
    assert stats["operations_with_summary"] == 2
    assert stats["broken_refs"] == 0
    assert stats["pagination_endpoints"] == 1


def test_inspect_openapi_schema_broken_ref_detected():
    test_app = FastAPI(title="Broken App")

    @test_app.get("/test", summary="Test endpoint")
    def get_test():
        return {}

    # Giả lập broken ref thủ công vào openapi generator
    orig_openapi = test_app.openapi

    def mock_openapi():
        schema = orig_openapi()
        schema["paths"]["/test"]["get"]["responses"]["200"]["content"] = {
            "application/json": {"schema": {"$ref": "#/components/schemas/GhostModel"}}
        }
        return schema

    test_app.openapi = mock_openapi

    errors, warnings, stats = inspect_openapi_schema(test_app)
    assert len(errors) >= 1
    assert any("broken reference" in e and "GhostModel" in e for e in errors)
    assert stats["broken_refs"] >= 1


def test_inspect_openapi_schema_duplicate_operation_id_detected():
    test_app = FastAPI(title="Duplicate OpId App")

    @test_app.get("/route1", operation_id="same_op_id", summary="Route 1")
    def route1():
        return {}

    @test_app.get("/route2", operation_id="same_op_id", summary="Route 2")
    def route2():
        return {}

    errors, warnings, stats = inspect_openapi_schema(test_app)
    assert len(errors) == 1
    assert "Duplicate operationId 'same_op_id'" in errors[0]


def test_verify_dynamic_api_contracts_404_and_422():
    test_app = FastAPI(title="Contract App")

    from starlette.responses import JSONResponse
    from starlette.exceptions import HTTPException as StarletteHTTPException
    from fastapi.exceptions import RequestValidationError

    @test_app.exception_handler(Exception)
    async def _handle(req, exc):
        if isinstance(exc, (StarletteHTTPException, RequestValidationError)):
            raise exc
        return JSONResponse(status_code=500, content={"detail": "Internal server error"})

    class Payload(BaseModel):
        required_field: str

    @test_app.post("/test-body")
    def handle_body(p: Payload):
        return {"ok": True}

    errors, warnings = verify_dynamic_api_contracts(test_app)
    assert errors == []
