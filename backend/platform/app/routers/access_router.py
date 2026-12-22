"""Access Governance & Database User Management endpoints (/api/postgres/*)."""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, Response

logger = logging.getLogger(__name__)
router = APIRouter()


# ---------------------------------------------------------------------------
# Access Governance & Database User Management Endpoints
# ---------------------------------------------------------------------------

from app.services.access_governance import (
    AccessGovernanceService,
    AccessOverview,
    ActiveSession,
    CreateUserRequest,
    EntityItem,
    FullProvisionRequest,
    GrantRlsRequest,
    PermissionsMatrixResponse,
    ProtectedTableItem,
    ProvisionUserRequest,
    ProvisionUserResponse,
    QuerySimulateResponse,
    RlsMapping,
    RoleSummary,
    ToggleLayerPrivilegeRequest,
    UpdateUserRequest,
    UserProfileResponse,
)


@router.get("/postgres/roles", response_model=list[RoleSummary], tags=["Access Governance"])
def list_postgres_roles():
    """Liệt kê danh sách database roles/users trong PostgreSQL DWH."""
    try:
        service = AccessGovernanceService()
        return service.list_roles()
    except Exception:
        logger.exception("Failed to list database roles")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.post("/postgres/roles", response_model=RoleSummary, status_code=201, tags=["Access Governance"])
def create_postgres_user(payload: CreateUserRequest):
    """Tạo mới database user kèm password, hạn dùng và gán role an toàn."""
    try:
        service = AccessGovernanceService()
        return service.create_user(payload)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception:
        logger.exception("Failed to create database user")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.post(
    "/postgres/roles/provision",
    response_model=ProvisionUserResponse,
    status_code=201,
    tags=["Access Governance"],
)
def provision_postgres_user(payload: ProvisionUserRequest, response: Response):
    """Provision a database user and return its generated password exactly once."""
    try:
        service = AccessGovernanceService()
        result = service.provision_user(payload)
        response.headers["Cache-Control"] = "no-store"
        return result
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception:
        logger.exception("Failed to provision database user")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.patch("/postgres/roles/{role_name}", response_model=RoleSummary, tags=["Access Governance"])
def update_postgres_user(role_name: str, payload: UpdateUserRequest):
    """Cập nhật trạng thái database user (khoá/mở khoá, đổi password, gia hạn)."""
    try:
        service = AccessGovernanceService()
        return service.update_user(role_name, payload)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception:
        logger.exception("Failed to update database user")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.delete("/postgres/roles/{role_name}", tags=["Access Governance"])
def delete_postgres_user(role_name: str):
    """Xoá database user an toàn sau khi đã ngắt kết nối."""
    try:
        service = AccessGovernanceService()
        service.delete_user(role_name)
        return {"success": True, "message": f"Role '{role_name}' deleted successfully"}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception:
        logger.exception("Failed to delete database user")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get(
    "/postgres/permissions-matrix",
    response_model=PermissionsMatrixResponse,
    tags=["Access Governance"],
)
def get_permissions_matrix():
    """Lấy ma trận quyền của tất cả roles trên 4 layers (raw, staging, dwh, mart)."""
    try:
        service = AccessGovernanceService()
        return service.get_permissions_matrix()
    except Exception:
        logger.exception("Failed to fetch permissions matrix")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get("/postgres/access-overview", response_model=AccessOverview, tags=["Access Governance"])
def get_access_overview():
    """Return the server-derived access posture and policy findings."""
    try:
        service = AccessGovernanceService()
        return service.get_access_overview()
    except Exception:
        logger.exception("Failed to fetch access overview")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get("/postgres/activity", response_model=list[ActiveSession], tags=["Access Governance"])
def list_active_activity():
    """Lấy danh sách các session đang kết nối trong PostgreSQL DWH."""
    try:
        service = AccessGovernanceService()
        return service.list_active_sessions()
    except Exception:
        logger.exception("Failed to list active sessions")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.post("/postgres/activity/{pid}/terminate", tags=["Access Governance"])
def terminate_postgres_session(pid: int):
    """Huỷ session / query đang chạy bởi PID."""
    try:
        service = AccessGovernanceService()
        terminated = service.terminate_session(pid)
        return {"success": terminated, "pid": pid}
    except Exception:
        logger.exception("Failed to terminate session")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get("/postgres/entities", response_model=list[EntityItem], tags=["Access Governance"])
def list_available_entities():
    """Lấy danh sách entities từ dwh.dim_entity phục vụ dropdown phân quyền RLS."""
    try:
        service = AccessGovernanceService()
        return service.list_entities()
    except Exception:
        logger.exception("Failed to list entities")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get("/postgres/rls-mappings", response_model=list[RlsMapping], tags=["Access Governance"])
def list_rls_mappings():
    """Lấy danh sách phân quyền RLS entity access."""
    try:
        service = AccessGovernanceService()
        return service.list_rls_mappings()
    except Exception:
        logger.exception("Failed to list RLS mappings")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.post("/postgres/rls-mappings", response_model=RlsMapping, status_code=201, tags=["Access Governance"])
def grant_rls_mapping(payload: GrantRlsRequest):
    """Gán quyền truy cập entity cho database user."""
    try:
        service = AccessGovernanceService()
        return service.grant_rls_mapping(
            username=payload.username,
            entity_code=payload.entity_code,
            access_role=payload.access_role,
            notes=payload.notes,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Failed to grant RLS mapping")
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.delete("/postgres/rls-mappings/{username}/{entity_code}", tags=["Access Governance"])
def revoke_rls_mapping(username: str, entity_code: str):
    """Thu hồi quyền truy cập entity của database user."""
    try:
        service = AccessGovernanceService()
        revoked = service.revoke_rls_mapping(username, entity_code)
        return {"success": revoked, "message": f"Revoked entity {entity_code} for user {username}"}
    except Exception:
        logger.exception("Failed to revoke RLS mapping")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get("/postgres/users/{username}/profile", response_model=UserProfileResponse, tags=["Access Governance"])
def get_user_profile(username: str):
    """Lấy hồ sơ 360° toàn diện của người dùng (tài khoản, quyền layer, RLS mappings, bảng bảo vệ, sessions)."""
    try:
        service = AccessGovernanceService()
        return service.get_user_profile(username)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    except Exception:
        logger.exception("Failed to fetch user profile for %s", username)
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.put("/postgres/users/{username}/layer-privilege", tags=["Access Governance"])
def toggle_user_layer_privilege(username: str, payload: ToggleLayerPrivilegeRequest):
    """Cấp hoặc thu hồi quyền layer (USAGE, SELECT, CREATE...) cho user."""
    try:
        service = AccessGovernanceService()
        res = service.toggle_user_layer_privilege(
            username=username,
            schema_name=payload.schema_name,
            privilege=payload.privilege,
            grant=payload.grant,
        )
        return res
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Failed to toggle layer privilege for %s", username)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.post("/postgres/users/provision-full", status_code=201, tags=["Access Governance"])
def provision_user_full(payload: FullProvisionRequest):
    """Tạo user trọn gói: tạo tài khoản + cấp quyền layer + gán RLS entities trong 1 transaction."""
    try:
        service = AccessGovernanceService()
        return service.provision_user_full(payload)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Failed to run full user provisioning")
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.post("/postgres/entities/ensure", response_model=EntityItem, tags=["Access Governance"])
def ensure_entity_exists(payload: EntityItem):
    """Đảm bảo pháp nhân tồn tại trong danh mục dwh.dim_entity (Just-In-Time creation)."""
    try:
        service = AccessGovernanceService()
        return service.ensure_entity(payload.entity_code, payload.entity_name)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Failed to ensure entity")
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.get("/postgres/protected-tables", response_model=list[ProtectedTableItem], tags=["Access Governance"])
def list_protected_tables():
    """Lấy danh sách các bảng đang được bảo vệ bởi Row-Level Security (RLS)."""
    try:
        service = AccessGovernanceService()
        return service.list_protected_tables()
    except Exception:
        logger.exception("Failed to list protected tables")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.post("/postgres/users/{username}/simulate", response_model=QuerySimulateResponse, tags=["Access Governance"])
def simulate_user_query(username: str, table_name: str = "mart_regional_sales"):
    """Chạy thử truy vấn SQL mô phỏng dưới quyền user để kiểm tra bộ lọc RLS."""
    try:
        service = AccessGovernanceService()
        return service.simulate_user_query(username, table_name)
    except Exception as e:
        logger.exception("Failed to simulate user query")
        raise HTTPException(status_code=500, detail=str(e)) from None
