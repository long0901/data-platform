import { apiGet, apiPost, type PlanResult } from "@/lib/api";
import type { WorkspaceFileDetailResponse, WorkspaceTreeResponse } from "../model/workspaceTypes";

export const getWorkspaceTree = (signal?: AbortSignal) =>
  apiGet<WorkspaceTreeResponse>("/api/workspace/tree", signal);

export const getWorkspaceFile = (path: string, signal?: AbortSignal) =>
  apiGet<WorkspaceFileDetailResponse>(`/api/workspace/file?path=${encodeURIComponent(path)}`, signal);

export const createWorkspaceFilePlan = (path: string, content: string) =>
  apiPost<PlanResult>("/api/workspace/file/save-plan", { path, content });
