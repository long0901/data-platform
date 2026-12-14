/**
 * Event-driven Co-pilot Dispatcher for Workspace Page.
 *
 * Facilitates:
 * 1. Spotlight Focus on Monaco Editor & Workspace Tree (emitSpotlightWorkspaceFile / onSpotlightWorkspaceFile).
 * 2. Open & Pre-populate Create Resource Modal (emitOpenCreateResourceModal / onOpenCreateResourceModal).
 * 3. Centralized Workspace Dirty State Guardrail (registerWorkspaceDirtyChecker / checkWorkspaceDirty).
 */

import {
  emitSpotlightWorkspaceFile as busEmitSpotlightWorkspaceFile,
  onSpotlightWorkspaceFile as busOnSpotlightWorkspaceFile,
  emitOpenCreateResourceModal as busEmitOpenCreateResourceModal,
  onOpenCreateResourceModal as busOnOpenCreateResourceModal,
  type CreateResourcePrefill,
} from "@/lib/platformCopilotBus";

export type { CreateResourcePrefill };

export const EVENT_SPOTLIGHT_WORKSPACE_FILE = "dp:spotlight-workspace-file";
export const EVENT_OPEN_CREATE_RESOURCE = "dp:open-create-resource";

export const emitSpotlightWorkspaceFile = busEmitSpotlightWorkspaceFile;
export const onSpotlightWorkspaceFile = busOnSpotlightWorkspaceFile;
export const emitOpenCreateResourceModal = busEmitOpenCreateResourceModal;
export const onOpenCreateResourceModal = busOnOpenCreateResourceModal;

export type WorkspaceDirtyState = {
  isDirty: boolean;
  filePath?: string | null;
  message?: string;
  onSaveAndProceed?: () => Promise<void>;
  onDiscardAndProceed?: () => void;
};

export type WorkspaceDirtyChecker = () => WorkspaceDirtyState;

let globalWorkspaceDirtyChecker: WorkspaceDirtyChecker | null = null;

export function registerWorkspaceDirtyChecker(
  checker: WorkspaceDirtyChecker | null
): void {
  globalWorkspaceDirtyChecker = checker;
}

export function checkWorkspaceDirty(): WorkspaceDirtyState {
  if (globalWorkspaceDirtyChecker) {
    return globalWorkspaceDirtyChecker();
  }
  return { isDirty: false };
}
