import { apiGet, apiPost, apiPut, apiPatch, apiDelete } from "./api";

export interface PgRole {
  name: string;
  can_login: boolean;
  is_superuser: boolean;
  is_create_role: boolean;
  is_system: boolean;
  valid_until: string | null;
  member_of: string[];
  connection_count: number;
  layer_summary?: string[];
  rls_entity_count?: number;
}

export interface CreateUserPayload {
  username: string;
  password: string;
  valid_until?: string | null;
  base_role?: string;
}

export interface ProvisionUserPayload {
  username: string;
  valid_until?: string | null;
  base_role?: string;
}

export interface ProvisionUserResponse {
  role: PgRole;
  password: string;
  one_time: true;
}

export interface UpdateUserPayload {
  can_login?: boolean | null;
  password?: string | null;
  valid_until?: string | null;
}

export interface RolePrivilegeEntry {
  role_name: string;
  is_system: boolean;
  schemas: Record<string, string[]>;
}

export interface PermissionsMatrixResponse {
  schemas: string[];
  roles: RolePrivilegeEntry[];
}

export interface ActiveSession {
  pid: number;
  usename: string;
  client_addr: string | null;
  application_name: string | null;
  state: string | null;
  query_start: string | null;
  duration_seconds: number;
  query: string | null;
}

export interface EntityItem {
  entity_code: string;
  entity_name: string | null;
}

export interface RlsMapping {
  username: string;
  entity_code: string;
  entity_name: string | null;
  access_role: string;
  is_active: boolean;
  created_at: string | null;
  valid_to?: string | null;
  notes?: string | null;
}

export interface GrantRlsPayload {
  username: string;
  entity_code: string;
  access_role?: string;
  valid_to?: string | null;
  notes?: string | null;
}

export interface ProtectedTableItem {
  schema_name: string;
  table_name: string;
  policy_name: string;
  rowsecurity: boolean;
}

export interface UserProfileResponse {
  role: PgRole;
  layer_permissions: Record<string, string[]>;
  rls_mappings: RlsMapping[];
  protected_tables: ProtectedTableItem[];
  active_sessions: ActiveSession[];
}

export interface ToggleLayerPrivilegePayload {
  schema_name: string;
  privilege: string;
  grant: boolean;
}

export interface InitialRlsGrant {
  entity_code: string;
  entity_name?: string | null;
  access_role?: string;
  valid_to?: string | null;
  notes?: string | null;
}

export interface FullProvisionPayload {
  username: string;
  password?: string | null;
  valid_until?: string | null;
  base_role?: string;
  schemas?: string[];
  entities?: InitialRlsGrant[];
}

export interface QuerySimulateResponse {
  username: string;
  effective_entities: string[];
  table_sampled: string;
  simulated_sql: string;
  sample_rows: Record<string, any>[];
  total_rows_visible: number;
}

export async function fetchPgRoles(signal?: AbortSignal): Promise<PgRole[]> {
  return apiGet<PgRole[]>("/api/postgres/roles", signal);
}

export async function createPgUser(payload: CreateUserPayload): Promise<PgRole> {
  return apiPost<PgRole>("/api/postgres/roles", payload);
}

export async function provisionPgUser(payload: ProvisionUserPayload): Promise<ProvisionUserResponse> {
  return apiPost<ProvisionUserResponse>("/api/postgres/roles/provision", payload);
}

export async function updatePgUser(roleName: string, payload: UpdateUserPayload): Promise<PgRole> {
  return apiPatch<PgRole>(`/api/postgres/roles/${encodeURIComponent(roleName)}`, payload);
}

export async function deletePgUser(roleName: string): Promise<{ success: boolean; message: string }> {
  return apiDelete<{ success: boolean; message: string }>(`/api/postgres/roles/${encodeURIComponent(roleName)}`);
}

export async function fetchPermissionsMatrix(signal?: AbortSignal): Promise<PermissionsMatrixResponse> {
  return apiGet<PermissionsMatrixResponse>("/api/postgres/permissions-matrix", signal);
}

export async function fetchActiveSessions(signal?: AbortSignal): Promise<ActiveSession[]> {
  return apiGet<ActiveSession[]>("/api/postgres/activity", signal);
}

export async function terminateSession(pid: number): Promise<{ success: boolean; pid: number }> {
  return apiPost<{ success: boolean; pid: number }>(`/api/postgres/activity/${pid}/terminate`);
}

export async function fetchEntities(signal?: AbortSignal): Promise<EntityItem[]> {
  return apiGet<EntityItem[]>("/api/postgres/entities", signal);
}

export async function fetchRlsMappings(signal?: AbortSignal): Promise<RlsMapping[]> {
  return apiGet<RlsMapping[]>("/api/postgres/rls-mappings", signal);
}

export async function grantRlsMapping(payload: GrantRlsPayload): Promise<RlsMapping> {
  return apiPost<RlsMapping>("/api/postgres/rls-mappings", payload);
}

export async function revokeRlsMapping(
  username: string,
  entityCode: string
): Promise<{ success: boolean; message: string }> {
  return apiDelete<{ success: boolean; message: string }>(
    `/api/postgres/rls-mappings/${encodeURIComponent(username)}/${encodeURIComponent(entityCode)}`
  );
}

export async function fetchUserProfile(username: string, signal?: AbortSignal): Promise<UserProfileResponse> {
  return apiGet<UserProfileResponse>(`/api/postgres/users/${encodeURIComponent(username)}/profile`, signal);
}

export async function toggleUserLayerPrivilege(
  username: string,
  payload: ToggleLayerPrivilegePayload
): Promise<{ username: string; schema: string; privilege: string; granted: boolean }> {
  return apiPut<{ username: string; schema: string; privilege: string; granted: boolean }>(
    `/api/postgres/users/${encodeURIComponent(username)}/layer-privilege`,
    payload
  );
}

export async function provisionUserFull(payload: FullProvisionPayload): Promise<any> {
  return apiPost<any>("/api/postgres/users/provision-full", payload);
}

export async function ensureEntity(entityCode: string, entityName?: string): Promise<EntityItem> {
  return apiPost<EntityItem>("/api/postgres/entities/ensure", { entity_code: entityCode, entity_name: entityName });
}

export async function fetchProtectedTables(signal?: AbortSignal): Promise<ProtectedTableItem[]> {
  return apiGet<ProtectedTableItem[]>("/api/postgres/protected-tables", signal);
}

export async function simulateUserQuery(
  username: string,
  tableName?: string,
  signal?: AbortSignal
): Promise<QuerySimulateResponse> {
  return apiPost<QuerySimulateResponse>(
    `/api/postgres/users/${encodeURIComponent(username)}/simulate${tableName ? `?table_name=${encodeURIComponent(tableName)}` : ""}`,
    {},
    signal
  );
}
