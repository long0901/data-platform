from fastapi.testclient import TestClient
from app.main import app
from app.api import check_token

import pytest

@pytest.fixture(autouse=True)
def override_auth():
    app.dependency_overrides[check_token] = lambda: None
    yield
    app.dependency_overrides.pop(check_token, None)

client = TestClient(app)


def test_api_list_roles():
    response = client.get("/api/postgres/roles")
    assert response.status_code == 200
    data = response.json()
    assert isinstance(data, list)
    role_names = [r["name"] for r in data]
    assert "postgres" in role_names
    assert "platform_user" in role_names


def test_api_create_and_delete_user():
    test_user = "api_qa_user"
    # Dọn dẹp trước nếu có
    client.delete(f"/api/postgres/roles/{test_user}")

    # 1. Create
    res = client.post(
        "/api/postgres/roles",
        json={
            "username": test_user,
            "password": "Password123!",
            "valid_until": "2030-12-31",
            "base_role": "bi_user",
        },
    )
    assert res.status_code == 201
    created = res.json()
    assert created["name"] == test_user
    assert created["can_login"] is True

    # 2. Patch (Lock)
    patch_res = client.patch(
        f"/api/postgres/roles/{test_user}",
        json={"can_login": False},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["can_login"] is False

    # 3. Delete
    del_res = client.delete(f"/api/postgres/roles/{test_user}")
    assert del_res.status_code == 200
    assert del_res.json()["success"] is True


def test_api_provision_user_returns_one_time_credential():
    test_user = "api_provision_user"
    client.delete(f"/api/postgres/roles/{test_user}")

    res = client.post(
        "/api/postgres/roles/provision",
        json={"username": test_user, "base_role": "bi_user"},
    )
    assert res.status_code == 201
    payload = res.json()
    assert payload["role"]["name"] == test_user
    assert payload["one_time"] is True
    assert len(payload["password"]) >= 24
    assert "password" not in payload["role"]
    assert res.headers["cache-control"] == "no-store"

    client.delete(f"/api/postgres/roles/{test_user}")


def test_api_delete_system_role_forbidden():
    res = client.delete("/api/postgres/roles/postgres")
    assert res.status_code == 400
    assert "Protected system role" in res.json()["detail"]


def test_api_permissions_matrix():
    res = client.get("/api/postgres/permissions-matrix")
    assert res.status_code == 200
    matrix = res.json()
    assert "raw" in matrix["schemas"]
    assert "mart" in matrix["schemas"]
    assert len(matrix["roles"]) > 0


def test_api_access_overview():
    res = client.get("/api/postgres/access-overview")
    assert res.status_code == 200
    overview = res.json()
    assert isinstance(overview["generated_at"], str)
    assert overview["counts"]["roles"] >= 1
    assert overview["counts"]["system_roles"] >= 1
    assert isinstance(overview["findings"], list)
    assert "credential_expiry" in overview["evaluated_checks"]
    assert "rls_integrity" not in overview["evaluated_checks"]


def test_api_rejects_privileged_base_role():
    res = client.post(
        "/api/postgres/roles/provision",
        json={"username": "api_privileged_base_role", "base_role": "platform_user"},
    )
    assert res.status_code == 400
    assert "Unsupported base role" in res.json()["detail"]


def test_api_activity():
    res = client.get("/api/postgres/activity")
    assert res.status_code == 200
    sessions = res.json()
    assert isinstance(sessions, list)


def test_api_entities_and_rls_mappings():
    # 1. Entities
    res_ent = client.get("/api/postgres/entities")
    assert res_ent.status_code == 200
    entities = res_ent.json()
    assert len(entities) > 0

    # 2. Grant RLS mapping
    test_user = "api_rls_analyst"
    entity_code = entities[0]["entity_code"]
    res_grant = client.post(
        "/api/postgres/rls-mappings",
        json={
            "username": test_user,
            "entity_code": entity_code,
            "access_role": "viewer",
            "notes": "E2E API Test",
        },
    )
    assert res_grant.status_code == 201
    mapping = res_grant.json()
    assert mapping["username"] == test_user
    assert mapping["entity_code"] == entity_code

    # 3. List RLS mappings
    res_list = client.get("/api/postgres/rls-mappings")
    assert res_list.status_code == 200
    mappings = res_list.json()
    assert any(m["username"] == test_user and m["entity_code"] == entity_code for m in mappings)

    # 4. Revoke RLS mapping
    res_del = client.delete(f"/api/postgres/rls-mappings/{test_user}/{entity_code}")
    assert res_del.status_code == 200
    assert res_del.json()["success"] is True


def test_api_rejects_unknown_rls_access_role():
    entities = client.get("/api/postgres/entities").json()
    res = client.post(
        "/api/postgres/rls-mappings",
        json={"username": "api_rls_invalid", "entity_code": entities[0]["entity_code"], "access_role": "owner"},
    )
    assert res.status_code == 400
