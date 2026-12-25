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

export const emitSpotlightWorkspaceFile = busEmitSpotlightWorkspaceFile;
export const onSpotlightWorkspaceFile = busOnSpotlightWorkspaceFile;
export const emitOpenCreateResourceModal = busEmitOpenCreateResourceModal;
export const onOpenCreateResourceModal = busOnOpenCreateResourceModal;
