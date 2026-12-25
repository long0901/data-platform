"""Access Governance & Database User Management Service.

Quản trị roles, quyền hạn, ma trận phân quyền 4 layers,
Row-Level Security (RLS) Multi-Entity mapping và active sessions trong PostgreSQL DWH.
"""

from __future__ import annotations

import json
import logging
import re
import secrets
import string
from collections.abc import Generator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any

import psycopg2
from psycopg2 import sql
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, Field

from app.core.config import get_settings, require_pg_creds

logger = logging.getLogger(__name__)

# Danh sách role hệ thống cốt lõi không được phép xoá hoặc khoá qua UI/API
PROTECTED_ROLES = frozenset(
    {
        "postgres",
        "platform_user",
        "airflow_user",
        "dlt_user",
        "dbt_user",
        "bi_user",
    }
)
ALLOWED_BASE_ROLES = frozenset({"bi_user"})
ALLOWED_RLS_ACCESS_ROLES = frozenset({"viewer", "analyst", "manager"})

USERNAME_REGEX = re.compile(r"^[a-zA-Z][a-zA-Z0-9_]{2,62}$")


class RoleSummary(BaseModel):
    name: str
    can_login: bool
    is_superuser: bool
    is_create_role: bool
    is_system: bool
    valid_until: str | None = None
    member_of: list[str] = Field(default_factory=list)
    connection_count: int = 0
    layer_summary: list[str] = Field(default_factory=list)
    rls_entity_count: int = 0


class CreateUserRequest(BaseModel):
    username: str
    password: str
    valid_until: str | None = None
    base_role: str = "bi_user"


class ProvisionUserRequest(BaseModel):
    username: str
    valid_until: str | None = None
    base_role: str = "bi_user"


class ProvisionUserResponse(BaseModel):
    role: RoleSummary
    password: str
    one_time: bool = True


class UpdateUserRequest(BaseModel):
    can_login: bool | None = None
    password: str | None = None
    valid_until: str | None = None


class RolePrivilegeEntry(BaseModel):
    role_name: str
    is_system: bool
    schemas: dict[str, list[str]] = Field(default_factory=dict)


class PermissionsMatrixResponse(BaseModel):
    schemas: list[str]
    roles: list[RolePrivilegeEntry]


class ActiveSession(BaseModel):
    pid: int
    usename: str
    client_addr: str | None = None
    application_name: str | None = None
    state: str | None = None
    query_start: str | None = None
    duration_seconds: float = 0.0
    query: str | None = None


class RlsMapping(BaseModel):
    username: str
    entity_code: str
    entity_name: str | None = None
    access_role: str = "viewer"
    is_active: bool = True
    created_at: str | None = None
    notes: str | None = None


class GrantRlsRequest(BaseModel):
    username: str
    entity_code: str
    access_role: str = "viewer"
    notes: str | None = None


class EntityItem(BaseModel):
    entity_code: str
    entity_name: str | None = None


class AccessPolicyFinding(BaseModel):
    id: str
    severity: str
    principal: str
    scope: dict[str, str] | None = None
    title: str
    detail: str
    rule_id: str


class AccessOverviewCounts(BaseModel):
    roles: int
    active_roles: int
    custom_roles: int
    system_roles: int
    live_sessions: int
    expiring_credentials: int
    critical_findings: int
    warning_findings: int


class AccessOverview(BaseModel):
    generated_at: str
    counts: AccessOverviewCounts
    findings: list[AccessPolicyFinding] = Field(default_factory=list)
    evaluated_checks: list[str] = Field(default_factory=list)


class ProtectedTableItem(BaseModel):
    schema_name: str
    table_name: str
    policy_name: str
    rowsecurity: bool


class ToggleLayerPrivilegeRequest(BaseModel):
    schema_name: str
    privilege: str
    grant: bool


class InitialRlsGrant(BaseModel):
    entity_code: str
    entity_name: str | None = None
    access_role: str = "viewer"
    valid_to: str | None = None
    notes: str | None = None


class FullProvisionRequest(BaseModel):
    username: str
    password: str | None = None
    valid_until: str | None = None
    base_role: str = "bi_user"
    schemas: list[str] = Field(default_factory=lambda: ["dwh", "mart"])
    entities: list[InitialRlsGrant] = Field(default_factory=list)


class UserProfileResponse(BaseModel):
    role: RoleSummary
    layer_permissions: dict[str, list[str]] = Field(default_factory=dict)
    rls_mappings: list[RlsMapping] = Field(default_factory=list)
    protected_tables: list[ProtectedTableItem] = Field(default_factory=list)
    active_sessions: list[ActiveSession] = Field(default_factory=list)


class QuerySimulateResponse(BaseModel):
    username: str
    effective_entities: list[str] = Field(default_factory=list)
    table_sampled: str
    simulated_sql: str
    sample_rows: list[dict[str, Any]] = Field(default_factory=list)
    total_rows_visible: int = 0


class AccessGovernanceService:
    """Service xử lý các tác vụ quản trị quyền truy cập PostgreSQL."""

    def __init__(self) -> None:
        self.settings = get_settings()

    @contextmanager
    def _get_connection(self) -> Generator[psycopg2.extensions.connection, None, None]:
        host, port, dbname, username, password = require_pg_creds(self.settings)
        conn = psycopg2.connect(
            host=host,
            port=port,
            dbname=dbname,
            user=username,
            password=password,
            connect_timeout=10,
        )
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def validate_username(self, username: str) -> None:
        """Kiểm tra hợp lệ tên user và đảm bảo không chạm vào protected roles."""
        if not username or not USERNAME_REGEX.match(username):
            raise ValueError(
                f"Invalid username format '{username}'. "
                "Must start with a letter and contain only alphanumeric and underscores (3-63 chars)."
            )
        if username.lower() in PROTECTED_ROLES:
            raise ValueError(f"Protected system role '{username}' cannot be modified or dropped.")

    @staticmethod
    def validate_base_role(base_role: str) -> None:
        if base_role not in ALLOWED_BASE_ROLES:
            raise ValueError(f"Unsupported base role '{base_role}'. Only read-only access can be granted.")

    def list_roles(self) -> list[RoleSummary]:
        """Liệt kê danh sách tất cả các roles/users trong PostgreSQL kèm memberships, connection count, layer summary và RLS scopes."""
        query = """
            WITH role_memberships AS (
                SELECT
                    m.member::regrole::text AS role_name,
                    array_agg(m.roleid::regrole::text) AS member_of
                FROM pg_auth_members m
                GROUP BY m.member
            ),
            active_conns AS (
                SELECT usename, count(*) AS conn_count
                FROM pg_stat_activity
                WHERE datname = current_database()
                GROUP BY usename
            ),
            rls_counts AS (
                SELECT user_id, count(*) AS rls_count
                FROM dwh.dim_user_entity_access
                WHERE is_active = true
                GROUP BY user_id
            )
            SELECT
                r.rolname,
                r.rolcanlogin,
                r.rolsuper,
                r.rolcreaterole,
                r.rolvaliduntil::text,
                COALESCE(m.member_of, ARRAY[]::text[]) AS member_of,
                COALESCE(c.conn_count, 0) AS connection_count,
                COALESCE(rc.rls_count, 0) AS rls_entity_count,
                has_schema_privilege(r.rolname, 'raw', 'USAGE') AS raw_usage,
                has_schema_privilege(r.rolname, 'staging', 'USAGE') AS staging_usage,
                has_schema_privilege(r.rolname, 'dwh', 'USAGE') AS dwh_usage,
                has_schema_privilege(r.rolname, 'mart', 'USAGE') AS mart_usage
            FROM pg_roles r
            LEFT JOIN role_memberships m ON m.role_name = r.rolname
            LEFT JOIN active_conns c ON c.usename = r.rolname
            LEFT JOIN rls_counts rc ON rc.user_id = r.rolname
            WHERE r.rolname NOT LIKE 'pg_%'
            ORDER BY r.rolsuper DESC, r.rolcanlogin DESC, r.rolname ASC;
        """
        with self._get_connection() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(query)
                rows = cur.fetchall()

        results: list[RoleSummary] = []
        for r in rows:
            rolname = r["rolname"]
            is_sys = rolname in PROTECTED_ROLES
            layers: list[str] = []
            if r["raw_usage"]:
                layers.append("raw")
            if r["staging_usage"]:
                layers.append("staging")
            if r["dwh_usage"]:
                layers.append("dwh")
            if r["mart_usage"]:
                layers.append("mart")

            results.append(
                RoleSummary(
                    name=rolname,
                    can_login=bool(r["rolcanlogin"]),
                    is_superuser=bool(r["rolsuper"]),
                    is_create_role=bool(r["rolcreaterole"]),
                    is_system=is_sys,
                    valid_until=r["rolvaliduntil"],
                    member_of=list(r["member_of"]) if r["member_of"] else [],
                    connection_count=int(r["connection_count"]),
                    layer_summary=layers,
                    rls_entity_count=int(r["rls_entity_count"]),
                )
            )
        return results

    @staticmethod
    def _credential_findings(roles: list[RoleSummary]) -> list[AccessPolicyFinding]:
        """Derive credential-expiry findings from server-side role metadata."""
        now = datetime.now(UTC)
        threshold = now.timestamp() + 30 * 24 * 60 * 60
        findings: list[AccessPolicyFinding] = []

        for role in roles:
            if not role.can_login or not role.valid_until:
                continue
            try:
                expiry = datetime.fromisoformat(role.valid_until.replace("Z", "+00:00"))
                if expiry.tzinfo is None:
                    expiry = expiry.replace(tzinfo=UTC)
            except ValueError:
                logger.warning("Unable to parse valid_until for role %s", role.name)
                continue

            if expiry.timestamp() <= now.timestamp():
                findings.append(
                    AccessPolicyFinding(
                        id=f"credential-expired:{role.name}",
                        severity="critical",
                        principal=role.name,
                        title="Credential has expired",
                        detail="Disable or rotate this login credential before granting access.",
                        rule_id="credential-expired",
                    )
                )
            elif expiry.timestamp() <= threshold:
                findings.append(
                    AccessPolicyFinding(
                        id=f"credential-expiring:{role.name}",
                        severity="warning",
                        principal=role.name,
                        title="Credential expires soon",
                        detail="Rotate this login credential within the next 30 days.",
                        rule_id="credential-expiry-window",
                    )
                )

        for role in roles:
            if not role.is_system and (role.is_superuser or role.is_create_role):
                priv = "SUPERUSER" if role.is_superuser else "CREATEROLE"
                findings.append(
                    AccessPolicyFinding(
                        id=f"excessive-privilege:{role.name}",
                        severity="critical",
                        principal=role.name,
                        title="Excessive administrative privileges",
                        detail=f"Custom database user has elevated {priv} privileges, violating least-privilege policy.",
                        rule_id="excessive-administrative-privilege",
                    )
                )

        return findings

    def get_access_overview(self) -> AccessOverview:
        """Return the server-side access posture used by the control-plane UI."""
        roles = self.list_roles()
        sessions = self.list_active_sessions()
        findings = self._credential_findings(roles)
        critical_count = sum(f.severity == "critical" for f in findings)
        warning_count = sum(f.severity == "warning" for f in findings)

        return AccessOverview(
            generated_at=datetime.now(UTC).isoformat(),
            counts=AccessOverviewCounts(
                roles=len(roles),
                active_roles=sum(role.can_login for role in roles),
                custom_roles=sum(not role.is_system for role in roles),
                system_roles=sum(role.is_system for role in roles),
                live_sessions=len(sessions),
                expiring_credentials=warning_count,
                critical_findings=critical_count,
                warning_findings=warning_count,
            ),
            findings=findings,
            evaluated_checks=["credential_expiry", "least_privilege"],
        )

    def create_user(self, data: CreateUserRequest) -> RoleSummary:
        """Tạo mới database user kèm password, expiration và gán base role an toàn."""
        self.validate_username(data.username)
        self.validate_base_role(data.base_role)

        with self._get_connection() as conn:
            with conn.cursor() as cur:
                # 1. Tạo role
                sql_parts = [
                    sql.SQL("CREATE ROLE"),
                    sql.Identifier(data.username),
                    sql.SQL("WITH LOGIN PASSWORD"),
                    sql.Literal(data.password),
                ]
                if data.valid_until:
                    sql_parts.extend([sql.SQL("VALID UNTIL"), sql.Literal(data.valid_until)])

                cur.execute(sql.SQL(" ").join(sql_parts))

                # 2. Gán base_role (chỉ role read-only đã được allowlist)
                if data.base_role:
                    cur.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (data.base_role,))
                    if not cur.fetchone():
                        raise ValueError(f"Base role '{data.base_role}' does not exist.")
                    cur.execute(
                        sql.SQL("GRANT {role} TO {user}").format(
                            role=sql.Identifier(data.base_role),
                            user=sql.Identifier(data.username),
                        )
                    )
                    self._record_audit(
                        conn,
                        action="role.create",
                        target=data.username,
                        metadata={"base_role": data.base_role},
                    )

        return next(r for r in self.list_roles() if r.name == data.username)

    @staticmethod
    def generate_one_time_password(length: int = 32) -> str:
        """Generate a connection secret with a cryptographically secure RNG."""
        alphabet = string.ascii_letters + string.digits + "-_"
        return "".join(secrets.choice(alphabet) for _ in range(length))

    def provision_user(self, data: ProvisionUserRequest) -> ProvisionUserResponse:
        """Create a user without accepting a client-generated password."""
        password = self.generate_one_time_password()
        role = self.create_user(
            CreateUserRequest(
                username=data.username,
                password=password,
                valid_until=data.valid_until,
                base_role=data.base_role,
            )
        )
        return ProvisionUserResponse(role=role, password=password)

    def update_user(self, role_name: str, data: UpdateUserRequest) -> RoleSummary:
        """Cập nhật thông tin user: khoá/mở khoá (NOLOGIN/LOGIN), đổi password, đổi valid_until."""
        if role_name.lower() in PROTECTED_ROLES:
            raise ValueError(f"Protected system role '{role_name}' cannot be modified.")

        clauses = []
        if data.can_login is not None:
            clauses.append(sql.SQL("LOGIN") if data.can_login else sql.SQL("NOLOGIN"))
        if data.password:
            clauses.append(sql.SQL("PASSWORD ") + sql.Literal(data.password))
        if data.valid_until is not None:
            if data.valid_until == "" or data.valid_until.lower() == "infinity":
                clauses.append(sql.SQL("VALID UNTIL 'infinity'"))
            else:
                clauses.append(sql.SQL("VALID UNTIL ") + sql.Literal(data.valid_until))

        if not clauses:
            return next(r for r in self.list_roles() if r.name == role_name)

        query = sql.SQL("ALTER ROLE {user} WITH ").format(user=sql.Identifier(role_name)) + sql.SQL(" ").join(clauses)

        with self._get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(query)
                self._record_audit(
                    conn,
                    action="role.update",
                    target=role_name,
                    metadata={"can_login": data.can_login, "valid_until": data.valid_until},
                )

        return next(r for r in self.list_roles() if r.name == role_name)

    def delete_user(self, role_name: str) -> None:
        """Xoá database user một cách an toàn sau khi đã ngắt các kết nối active."""
        if role_name.lower() in PROTECTED_ROLES:
            raise ValueError(f"Protected system role '{role_name}' cannot be dropped.")

        with self._get_connection() as conn:
            with conn.cursor() as cur:
                # 1. Terminate các session đang kết nối nếu có
                cur.execute(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = %s",
                    (role_name,),
                )
                # 2. Xoá RLS access mappings liên quan nếu có
                cur.execute("DELETE FROM dwh.dim_user_entity_access WHERE user_id = %s", (role_name,))
                # 3. Drop role
                cur.execute(sql.SQL("DROP ROLE IF EXISTS {user}").format(user=sql.Identifier(role_name)))
                self._record_audit(
                    conn,
                    action="role.delete",
                    target=role_name,
                    metadata={},
                )

    def get_permissions_matrix(self) -> PermissionsMatrixResponse:
        """Truy vấn ma trận quyền của tất cả roles trên 4 tầng schemas (raw, staging, dwh, mart)."""
        target_schemas = ["raw", "staging", "dwh", "mart"]
        roles = self.list_roles()

        matrix_entries: list[RolePrivilegeEntry] = []

        with self._get_connection() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                for r in roles:
                    schema_perms: dict[str, list[str]] = {}
                    for schema in target_schemas:
                        perms: list[str] = []
                        # Schema USAGE
                        cur.execute(
                            "SELECT has_schema_privilege(%s, %s, 'USAGE') as has_usage, "
                            "has_schema_privilege(%s, %s, 'CREATE') as has_create",
                            (r.name, schema, r.name, schema),
                        )
                        s_res = cur.fetchone()
                        if s_res and s_res["has_usage"]:
                            perms.append("USAGE")
                        if s_res and s_res["has_create"]:
                            perms.append("CREATE")

                        # Table privileges across tables in this schema
                        cur.execute(
                            """
                            SELECT
                                bool_or(has_table_privilege(%s, c.oid, 'SELECT')) as can_select,
                                bool_or(has_table_privilege(%s, c.oid, 'INSERT')) as can_insert,
                                bool_or(has_table_privilege(%s, c.oid, 'UPDATE')) as can_update,
                                bool_or(has_table_privilege(%s, c.oid, 'DELETE')) as can_delete
                            FROM pg_class c
                            JOIN pg_namespace n ON n.oid = c.relnamespace
                            WHERE n.nspname = %s AND c.relkind IN ('r', 'v', 'm');
                            """,
                            (r.name, r.name, r.name, r.name, schema),
                        )
                        t_res = cur.fetchone()
                        if t_res:
                            if t_res["can_select"]:
                                perms.append("SELECT")
                            if t_res["can_insert"]:
                                perms.append("INSERT")
                            if t_res["can_update"]:
                                perms.append("UPDATE")
                            if t_res["can_delete"]:
                                perms.append("DELETE")

                        schema_perms[schema] = perms

                    matrix_entries.append(
                        RolePrivilegeEntry(
                            role_name=r.name,
                            is_system=r.is_system,
                            schemas=schema_perms,
                        )
                    )

        return PermissionsMatrixResponse(schemas=target_schemas, roles=matrix_entries)

    def list_active_sessions(self) -> list[ActiveSession]:
        """Liệt kê danh sách các kết nối hiện tại vào database dwh."""
        query = """
            SELECT
                pid,
                usename,
                client_addr::text,
                application_name,
                state,
                query_start::text,
                COALESCE(EXTRACT(EPOCH FROM (now() - query_start)), 0.0) as duration_seconds,
                query
            FROM pg_stat_activity
            WHERE datname = current_database()
              AND pid <> pg_backend_pid()
            ORDER BY duration_seconds DESC;
        """
        with self._get_connection() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(query)
                rows = cur.fetchall()

        results = [
            ActiveSession(
                pid=r["pid"],
                usename=r["usename"] or "system",
                client_addr=r["client_addr"],
                application_name=r["application_name"],
                state=r["state"],
                query_start=r["query_start"],
                duration_seconds=round(float(r["duration_seconds"]), 2),
                query=r["query"],
            )
            for r in rows
        ]
        return results

    def terminate_session(self, pid: int) -> bool:
        """Huỷ session / query đang chạy bởi PID."""
        with self._get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT pg_terminate_backend(%s)", (pid,))
                row = cur.fetchone()
                return bool(row and row[0])

    def list_entities(self) -> list[EntityItem]:
        """Danh sách các entities từ dwh.dim_entity phục vụ dropdown."""
        query = "SELECT entity_code, entity_name FROM dwh.dim_entity ORDER BY entity_code;"
        with self._get_connection() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(query)
                rows = cur.fetchall()
        return [EntityItem(entity_code=r["entity_code"], entity_name=r["entity_name"]) for r in rows]

    def list_rls_mappings(self) -> list[RlsMapping]:
        """Danh sách phân quyền RLS entity access."""
        query = """
            SELECT
                a.user_id as username,
                a.entity_code,
                e.entity_name,
                COALESCE(a.access_role, 'viewer') as access_role,
                COALESCE(a.is_active, true) as is_active,
                a.created_at::text as created_at,
                a.notes
            FROM dwh.dim_user_entity_access a
            LEFT JOIN dwh.dim_entity e ON e.entity_code = a.entity_code
            ORDER BY a.user_id, a.entity_code;
        """
        with self._get_connection() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(query)
                rows = cur.fetchall()

        return [
            RlsMapping(
                username=r["username"],
                entity_code=r["entity_code"],
                entity_name=r["entity_name"],
                access_role=r["access_role"],
                is_active=r["is_active"],
                created_at=r["created_at"],
                notes=r["notes"],
            )
            for r in rows
        ]

    def grant_rls_mapping(
        self, username: str, entity_code: str, access_role: str = "viewer", notes: str | None = None
    ) -> RlsMapping:
        """Gán quyền truy cập entity cho user trong dwh.dim_user_entity_access."""
        if access_role not in ALLOWED_RLS_ACCESS_ROLES:
            raise ValueError(f"Unsupported RLS access role '{access_role}'.")
        self.ensure_entity(entity_code)
        query = """
            INSERT INTO dwh.dim_user_entity_access (user_id, entity_code, access_role, is_active, notes)
            VALUES (%s, %s, %s, true, %s)
            ON CONFLICT (user_id, entity_code)
            DO UPDATE SET is_active = true, access_role = EXCLUDED.access_role, notes = EXCLUDED.notes
            RETURNING user_id, entity_code, access_role, is_active, created_at::text, notes;
        """
        with self._get_connection() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(query, (username, entity_code, access_role, notes))
                r = cur.fetchone()
                self._record_audit(
                    conn,
                    action="rls.grant",
                    target=f"{username}:{entity_code}",
                    metadata={"access_role": access_role, "has_notes": bool(notes)},
                )

        return RlsMapping(
            username=r["user_id"],
            entity_code=r["entity_code"],
            access_role=r["access_role"],
            is_active=r["is_active"],
            created_at=r["created_at"],
            notes=r["notes"],
        )

    def revoke_rls_mapping(self, username: str, entity_code: str) -> bool:
        """Thu hồi quyền truy cập entity của user."""
        query = "DELETE FROM dwh.dim_user_entity_access WHERE user_id = %s AND entity_code = %s"
        with self._get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(query, (username, entity_code))
                deleted = cur.rowcount > 0
                if deleted:
                    self._record_audit(
                        conn,
                        action="rls.revoke",
                        target=f"{username}:{entity_code}",
                        metadata={},
                    )
                return deleted

    @staticmethod
    def _record_audit(
        conn: psycopg2.extensions.connection,
        *,
        action: str,
        target: str,
        metadata: dict[str, Any],
    ) -> None:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO dwh.access_audit_events (action, actor, target, metadata, result)
                VALUES (%s, current_user, %s, %s::jsonb, 'success')
                """,
                (action, target, json.dumps(metadata, separators=(",", ":"))),
            )

    def ensure_entity(self, entity_code: str, entity_name: str | None = None) -> EntityItem:
        """Đảm bảo pháp nhân tồn tại trong dwh.dim_entity (Just-In-Time creation)."""
        clean_code = entity_code.strip().upper()
        if not clean_code or not re.match(r"^[A-Z0-9_-]{2,64}$", clean_code):
            raise ValueError(f"Invalid entity code '{clean_code}'. Must be 2-64 alphanumeric, dash or underscore.")
        clean_name = (entity_name or clean_code).strip()
        query = """
            INSERT INTO dwh.dim_entity (entity_code, entity_name, source_system, is_active)
            VALUES (%s, %s, 'manual_admin', true)
            ON CONFLICT (entity_code)
            DO UPDATE SET entity_name = EXCLUDED.entity_name, is_active = true
            RETURNING entity_code, entity_name;
        """
        with self._get_connection() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(query, (clean_code, clean_name))
                row = cur.fetchone()
        return EntityItem(entity_code=row["entity_code"], entity_name=row["entity_name"])

    def get_user_profile(self, username: str) -> UserProfileResponse:
        """Lấy hồ sơ toàn diện 360° của một người dùng cụ thể."""
        roles = [r for r in self.list_roles() if r.name == username]
        if not roles:
            raise ValueError(f"Role/User '{username}' not found.")
        role = roles[0]

        target_schemas = ["raw", "staging", "dwh", "mart"]
        layer_permissions: dict[str, list[str]] = {}

        with self._get_connection() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                for schema in target_schemas:
                    perms: list[str] = []
                    cur.execute(
                        "SELECT has_schema_privilege(%s, %s, 'USAGE') as has_usage, "
                        "has_schema_privilege(%s, %s, 'CREATE') as has_create",
                        (username, schema, username, schema),
                    )
                    s_res = cur.fetchone()
                    if s_res and s_res["has_usage"]:
                        perms.append("USAGE")
                    if s_res and s_res["has_create"]:
                        perms.append("CREATE")

                    cur.execute(
                        """
                        SELECT
                            bool_or(has_table_privilege(%s, c.oid, 'SELECT')) as can_select,
                            bool_or(has_table_privilege(%s, c.oid, 'INSERT')) as can_insert,
                            bool_or(has_table_privilege(%s, c.oid, 'UPDATE')) as can_update,
                            bool_or(has_table_privilege(%s, c.oid, 'DELETE')) as can_delete
                        FROM pg_class c
                        JOIN pg_namespace n ON n.oid = c.relnamespace
                        WHERE n.nspname = %s AND c.relkind IN ('r', 'v', 'm');
                        """,
                        (username, username, username, username, schema),
                    )
                    t_res = cur.fetchone()
                    if t_res:
                        if t_res["can_select"]:
                            perms.append("SELECT")
                        if t_res["can_insert"]:
                            perms.append("INSERT")
                        if t_res["can_update"]:
                            perms.append("UPDATE")
                        if t_res["can_delete"]:
                            perms.append("DELETE")

                    layer_permissions[schema] = perms

        all_rls = self.list_rls_mappings()
        user_rls = [m for m in all_rls if m.username == username]
        protected_tables = self.list_protected_tables()
        active_sessions = [s for s in self.list_active_sessions() if s.usename == username]

        return UserProfileResponse(
            role=role,
            layer_permissions=layer_permissions,
            rls_mappings=user_rls,
            protected_tables=protected_tables,
            active_sessions=active_sessions,
        )

    def toggle_user_layer_privilege(
        self, username: str, schema_name: str, privilege: str, grant: bool
    ) -> dict[str, Any]:
        """Cấp hoặc thu hồi quyền trên schema cho role cụ thể."""
        if username in PROTECTED_ROLES and username != "bi_user":
            raise ValueError(f"Cannot modify privileges for protected system role '{username}'.")

        schema_clean = schema_name.strip().lower()
        valid_schemas = {"raw", "staging", "dwh", "mart"}
        if schema_clean not in valid_schemas:
            raise ValueError(f"Invalid schema '{schema_name}'. Must be one of {valid_schemas}")

        privilege_upper = privilege.strip().upper()
        valid_privileges = {"USAGE", "CREATE", "SELECT", "INSERT", "UPDATE", "DELETE"}
        if privilege_upper not in valid_privileges:
            raise ValueError(f"Invalid privilege '{privilege_upper}'.")

        with self._get_connection() as conn:
            with conn.cursor() as cur:
                if privilege_upper in ("USAGE", "CREATE"):
                    if grant:
                        cur.execute(
                            sql.SQL("GRANT {} ON SCHEMA {} TO {}").format(
                                sql.SQL(privilege_upper),
                                sql.Identifier(schema_clean),
                                sql.Identifier(username),
                            )
                        )
                    else:
                        cur.execute(
                            sql.SQL("REVOKE {} ON SCHEMA {} FROM {} CASCADE").format(
                                sql.SQL(privilege_upper),
                                sql.Identifier(schema_clean),
                                sql.Identifier(username),
                            )
                        )
                else:
                    if grant:
                        cur.execute(
                            sql.SQL("GRANT USAGE ON SCHEMA {} TO {}").format(
                                sql.Identifier(schema_clean),
                                sql.Identifier(username),
                            )
                        )
                        cur.execute(
                            sql.SQL("GRANT {} ON ALL TABLES IN SCHEMA {} TO {}").format(
                                sql.SQL(privilege_upper),
                                sql.Identifier(schema_clean),
                                sql.Identifier(username),
                            )
                        )
                        cur.execute(
                            sql.SQL("ALTER DEFAULT PRIVILEGES IN SCHEMA {} GRANT {} ON TABLES TO {}").format(
                                sql.Identifier(schema_clean),
                                sql.SQL(privilege_upper),
                                sql.Identifier(username),
                            )
                        )
                    else:
                        cur.execute(
                            sql.SQL("REVOKE {} ON ALL TABLES IN SCHEMA {} FROM {} CASCADE").format(
                                sql.SQL(privilege_upper),
                                sql.Identifier(schema_clean),
                                sql.Identifier(username),
                            )
                        )
                        cur.execute(
                            sql.SQL("ALTER DEFAULT PRIVILEGES IN SCHEMA {} REVOKE {} ON TABLES FROM {}").format(
                                sql.Identifier(schema_clean),
                                sql.SQL(privilege_upper),
                                sql.Identifier(username),
                            )
                        )

                self._record_audit(
                    conn,
                    action=f"privilege.{'grant' if grant else 'revoke'}",
                    target=f"{username}:{schema_clean}:{privilege_upper}",
                    metadata={"grant": grant, "schema": schema_clean, "privilege": privilege_upper},
                )

        return {"username": username, "schema": schema_clean, "privilege": privilege_upper, "granted": grant}

    def provision_user_full(self, req: FullProvisionRequest) -> dict[str, Any]:
        """Tạo user trọn gói: cấp tài khoản + gán quyền Layer + phân quyền RLS entities."""
        prov_req = ProvisionUserRequest(
            username=req.username,
            valid_until=req.valid_until,
            base_role=req.base_role,
        )
        prov_resp = self.provision_user(prov_req)

        for schema in req.schemas:
            if schema in ("dwh", "mart"):
                try:
                    self.toggle_user_layer_privilege(req.username, schema, "SELECT", grant=True)
                except Exception as e:
                    logger.warning("Could not grant SELECT on %s to %s: %s", schema, req.username, e)

        assigned_entities: list[RlsMapping] = []
        for ent in req.entities:
            try:
                self.ensure_entity(ent.entity_code, ent.entity_name)
                m = self.grant_rls_mapping(
                    username=req.username,
                    entity_code=ent.entity_code,
                    access_role=ent.access_role or "viewer",
                    notes=ent.notes,
                )
                assigned_entities.append(m)
            except Exception as e:
                logger.warning("Could not assign RLS entity %s to %s: %s", ent.entity_code, req.username, e)

        return {
            "role": prov_resp.role,
            "password": prov_resp.password,
            "schemas_granted": req.schemas,
            "entities_assigned": assigned_entities,
        }

    def list_protected_tables(self) -> list[ProtectedTableItem]:
        """Danh sách các bảng PostgreSQL đang được bảo vệ bởi Row-Level Security."""
        query = """
            SELECT
                c.relname as table_name,
                n.nspname as schema_name,
                c.relrowsecurity as rowsecurity,
                COALESCE(p.polname, 'p_entity_isolation') as policy_name
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            LEFT JOIN pg_policy p ON p.polrelid = c.oid
            WHERE n.nspname IN ('dwh', 'mart')
              AND c.relkind IN ('r', 'v', 'm')
              AND c.relrowsecurity = true
            ORDER BY n.nspname, c.relname;
        """
        with self._get_connection() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(query)
                rows = cur.fetchall()
        return [
            ProtectedTableItem(
                schema_name=r["schema_name"],
                table_name=r["table_name"],
                policy_name=r["policy_name"],
                rowsecurity=bool(r["rowsecurity"]),
            )
            for r in rows
        ]

    def simulate_user_query(self, username: str, table_name: str = "mart_regional_sales") -> QuerySimulateResponse:
        """Mô phỏng truy vấn SQL thực tế dưới góc nhìn của một user để kiểm tra bộ lọc RLS."""
        valid_tables = {
            "mart_sales_target_attainment",
            "mart_product_performance",
            "mart_customer_retention",
            "mart_regional_sales",
            "mart_executive_daily_kpis",
        }
        clean_table = table_name if table_name in valid_tables else "mart_regional_sales"

        all_rls = self.list_rls_mappings()
        user_entities = [m.entity_code for m in all_rls if m.username == username and m.is_active]

        sample_rows: list[dict[str, Any]] = []
        total_count = 0

        with self._get_connection() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute("SELECT set_config('app.current_user', %s, true);", (username,))
                cur.execute("SELECT set_config('app.user_id', %s, true);", (username,))
                cur.execute("SELECT set_config('app.user_email', %s, true);", (f"{username}@retail.example.com",))
                cur.execute(sql.SQL("SELECT count(*) as cnt FROM mart.{}").format(sql.Identifier(clean_table)))
                cnt_res = cur.fetchone()
                if cnt_res:
                    total_count = int(cnt_res["cnt"])

                cur.execute(sql.SQL("SELECT * FROM mart.{} LIMIT 5").format(sql.Identifier(clean_table)))
                for row in cur.fetchall():
                    item: dict[str, Any] = {}
                    for k, v in dict(row).items():
                        if isinstance(v, (datetime,)):
                            item[k] = v.isoformat()
                        else:
                            item[k] = v
                    sample_rows.append(item)

        return QuerySimulateResponse(
            username=username,
            effective_entities=user_entities,
            table_sampled=f"mart.{clean_table}",
            simulated_sql=f"SELECT * FROM mart.{clean_table} LIMIT 5; -- (RLS filtered for user '{username}')",  # noqa: S608 - clean_table is identifier-validated
            sample_rows=sample_rows,
            total_rows_visible=total_count,
        )
