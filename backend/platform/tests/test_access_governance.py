import pytest
from app.access_governance import (
    AccessGovernanceService,
    CreateUserRequest,
    UpdateUserRequest,
    PROTECTED_ROLES,
    ALLOWED_BASE_ROLES,
)


def test_protected_system_roles():
    assert "postgres" in PROTECTED_ROLES
    assert "platform_user" in PROTECTED_ROLES
    assert "airflow_user" in PROTECTED_ROLES
    assert "dlt_user" in PROTECTED_ROLES
    assert "dbt_user" in PROTECTED_ROLES
    assert "bi_user" in PROTECTED_ROLES


def test_only_read_only_base_role_is_grantable():
    assert ALLOWED_BASE_ROLES == frozenset({"bi_user"})

    service = AccessGovernanceService()
    service.validate_base_role("bi_user")
    for role_name in ("platform_user", "dbt_user", "dlt_user", "unknown_role"):
        with pytest.raises(ValueError, match="Unsupported base role"):
            service.validate_base_role(role_name)


def test_validate_username_regex():
    service = AccessGovernanceService()
    # Hợp lệ
    service.validate_username("analyst_nam")
    service.validate_username("bi_reporter1")
    service.validate_username("user_123")

    # Bất hợp lệ
    with pytest.raises(ValueError, match="Invalid username format"):
        service.validate_username("1bad_name")

    with pytest.raises(ValueError, match="Invalid username format"):
        service.validate_username("user;DROP TABLE")

    with pytest.raises(ValueError, match="Invalid username format"):
        service.validate_username("us")

    with pytest.raises(ValueError, match="Protected system role"):
        service.validate_username("postgres")


def test_role_summary_mapping():
    service = AccessGovernanceService()
    # List roles from test DB
    roles = service.list_roles()
    assert len(roles) > 0
    role_names = [r.name for r in roles]
    assert "postgres" in role_names
    assert "platform_user" in role_names
    assert "bi_user" in role_names

    platform_role = next(r for r in roles if r.name == "platform_user")
    assert platform_role.can_login is True
    assert platform_role.is_system is True


def test_user_lifecycle():
    service = AccessGovernanceService()
    test_user = "test_qa_analyst"

    # Cleanup nếu còn sót từ lần trước
    try:
        service.delete_user(test_user)
    except Exception:
        pass

    # 1. Create User
    created = service.create_user(
        CreateUserRequest(
            username=test_user,
            password="SecurePassword123!",
            valid_until="2030-01-01",
            base_role="bi_user",
        )
    )
    assert created.name == test_user
    assert created.can_login is True
    assert "bi_user" in created.member_of

    # 2. Update User (Lock)
    updated = service.update_user(test_user, UpdateUserRequest(can_login=False))
    assert updated.can_login is False

    # 3. Update User (Unlock)
    updated_again = service.update_user(test_user, UpdateUserRequest(can_login=True))
    assert updated_again.can_login is True

    # 4. Delete User
    service.delete_user(test_user)
    roles_after = service.list_roles()
    assert test_user not in [r.name for r in roles_after]


def test_permissions_matrix():
    service = AccessGovernanceService()
    matrix = service.get_permissions_matrix()
    assert "raw" in matrix.schemas
    assert "staging" in matrix.schemas
    assert "dwh" in matrix.schemas
    assert "mart" in matrix.schemas
    assert len(matrix.roles) > 0


def test_active_sessions():
    service = AccessGovernanceService()
    sessions = service.list_active_sessions()
    assert isinstance(sessions, list)
    for s in sessions:
        assert s.pid > 0


def test_rls_mappings_lifecycle():
    service = AccessGovernanceService()
    test_user = "test_rls_user"
    entity = "VN_NORTH"

    # 1. Grant
    granted = service.grant_rls_mapping(test_user, entity, notes="Test QA note")
    assert granted.username == test_user
    assert granted.entity_code == entity
    assert granted.notes == "Test QA note"

    # 2. List
    mappings = service.list_rls_mappings()
    listed = next(m for m in mappings if m.username == test_user and m.entity_code == entity)
    assert listed.notes == "Test QA note"

    # 3. Revoke
    revoked = service.revoke_rls_mapping(test_user, entity)
    assert revoked is True
    mappings_after = service.list_rls_mappings()
    assert not any(m.username == test_user and m.entity_code == entity for m in mappings_after)
