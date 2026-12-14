"""Unit tests for Database Access 360° Profile & Dynamic RLS Hub APIs."""
import pytest
from app.access_governance import AccessGovernanceService, FullProvisionRequest, InitialRlsGrant


@pytest.fixture
def service():
    return AccessGovernanceService()


def test_list_protected_tables(service):
    tables = service.list_protected_tables()
    assert len(tables) >= 5
    table_names = [t.table_name for t in tables]
    assert "mart_regional_sales" in table_names
    assert "mart_sales_target_attainment" in table_names


def test_ensure_entity(service):
    res = service.ensure_entity("TEST_UNIT_HQ", "Test Unit Headquarters")
    assert res.entity_code == "TEST_UNIT_HQ"
    assert res.entity_name == "Test Unit Headquarters"

    # Call again to verify idempotent update
    res2 = service.ensure_entity("TEST_UNIT_HQ", "Test Unit Updated Name")
    assert res2.entity_code == "TEST_UNIT_HQ"
    assert res2.entity_name == "Test Unit Updated Name"


def test_get_user_profile(service):
    profile = service.get_user_profile("bi_user")
    assert profile.role.name == "bi_user"
    assert "dwh" in profile.layer_permissions
    assert "mart" in profile.layer_permissions
    assert len(profile.protected_tables) >= 5


def test_simulate_user_query_executive(service):
    res = service.simulate_user_query("executive", "mart_regional_sales")
    assert res.username == "executive"
    assert "VN_NORTH" in res.effective_entities
    assert res.total_rows_visible > 0
    assert len(res.sample_rows) <= 5
    assert "LIMIT 5" in res.simulated_sql


def test_simulate_user_query_isolated(service):
    res = service.simulate_user_query("bi_user", "mart_regional_sales")
    assert res.username == "bi_user"
    assert len(res.effective_entities) == 0
    assert res.total_rows_visible == 0
    assert len(res.sample_rows) == 0


def test_provision_user_full_flow(service):
    import uuid
    test_user = f"test_u_{uuid.uuid4().hex[:6]}"
    try:
        req = FullProvisionRequest(
            username=test_user,
            valid_until="2027-01-01T00:00:00Z",
            base_role="bi_user",
            schemas=["dwh", "mart"],
            entities=[
                InitialRlsGrant(
                    entity_code="TEST_CORP_E2E",
                    entity_name="Test E2E Corp",
                    access_role="analyst",
                    notes="Automated test provision",
                )
            ],
        )
        res = service.provision_user_full(req)
        assert res["role"].name == test_user
        assert "password" in res
        assert "dwh" in res["schemas_granted"]
        assert len(res["entities_assigned"]) == 1
        assert res["entities_assigned"][0].entity_code == "TEST_CORP_E2E"

        # Verify profile of created user
        prof = service.get_user_profile(test_user)
        assert prof.role.name == test_user
        assert prof.role.rls_entity_count == 1
        assert len(prof.rls_mappings) == 1
        assert prof.rls_mappings[0].entity_code == "TEST_CORP_E2E"

        # Test toggle layer privilege
        toggle_res = service.toggle_user_layer_privilege(test_user, "dwh", "SELECT", grant=False)
        assert toggle_res["granted"] is False

    finally:
        # Cleanup test user
        try:
            service.delete_user(test_user)
        except Exception:
            pass
