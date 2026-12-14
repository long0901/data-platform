import { ApiError } from "@/shared/api/errors";
import { apiGet } from "@/lib/api";
import { AccessContractUnavailableError, type AccessOverview } from "@/features/access/model/accessTypes";
import { normalizeAccessOverview } from "@/features/access/api/accessKeys";
import {
  fetchEntities,
  fetchPermissionsMatrix,
  fetchPgRoles,
  fetchRlsMappings,
  type EntityItem,
  type PermissionsMatrixResponse,
  type PgRole,
  type RlsMapping,
} from "@/lib/accessGovernanceApi";

const ACCESS_OVERVIEW_PATH = "/api/postgres/access-overview";

export async function fetchAccessOverview(signal?: AbortSignal): Promise<AccessOverview> {
  try {
    const response = await apiGet<unknown>(ACCESS_OVERVIEW_PATH, signal);
    return normalizeAccessOverview(response);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      throw new AccessContractUnavailableError();
    }
    throw error;
  }
}

export function fetchAccessIdentities(signal?: AbortSignal): Promise<PgRole[]> {
  return fetchPgRoles(signal);
}

export function fetchAccessPrivileges(signal?: AbortSignal): Promise<PermissionsMatrixResponse> {
  return fetchPermissionsMatrix(signal);
}

export async function fetchAccessEntityScope(signal?: AbortSignal): Promise<{
  mappings: RlsMapping[];
  entities: EntityItem[];
}> {
  const [mappings, entities] = await Promise.all([
    fetchRlsMappings(signal),
    fetchEntities(signal),
  ]);
  return { mappings, entities };
}
