/**
 * Event-driven Co-pilot Form & Navigation Dispatcher for Postgres Access Page.
 *
 * Allows Global Assistant Drawer to propose and pre-populate user creation forms,
 * spotlight permission matrix rows, and check dirty states before navigation.
 */

import {
  emitAIUserPrefill as busEmitAIUserPrefill,
  onAIUserPrefill as busOnAIUserPrefill,
  emitAIRlsPrefill as busEmitAIRlsPrefill,
  onAIRlsPrefill as busOnAIRlsPrefill,
  emitOpenActiveSessions as busEmitOpenActiveSessions,
  onOpenActiveSessions as busOnOpenActiveSessions,
  emitSpotlightRole as busEmitSpotlightRole,
  onSpotlightRole as busOnSpotlightRole,
  type AIUserPrefillPayload,
  type AIRlsPrefillPayload,
} from "@/lib/platformCopilotBus";

export type { AIUserPrefillPayload, AIRlsPrefillPayload };

export const EVENT_PREFILL_USER_FORM = "dp:prefill-user-form";
export const EVENT_PREFILL_RLS_GRANT = "dp:prefill-rls-grant";
export const EVENT_SPOTLIGHT_ROLE = "dp:spotlight-role";
export const EVENT_OPEN_ACTIVE_SESSIONS = "dp:open-active-sessions";

export const emitAIUserPrefill = busEmitAIUserPrefill;
export const onAIUserPrefill = busOnAIUserPrefill;
export const emitAIRlsPrefill = busEmitAIRlsPrefill;
export const onAIRlsPrefill = busOnAIRlsPrefill;
export const emitOpenActiveSessions = busEmitOpenActiveSessions;
export const onOpenActiveSessions = busOnOpenActiveSessions;
export const emitSpotlightRole = busEmitSpotlightRole;
export const onSpotlightRole = busOnSpotlightRole;

export type AccessDirtyState = {
  isDirty: boolean;
  message?: string;
  onConfirmDiscard?: () => void;
};

export type AccessDirtyChecker = () => AccessDirtyState;

let globalDirtyChecker: AccessDirtyChecker | null = null;

export function registerAccessDirtyChecker(checker: AccessDirtyChecker | null): void {
  globalDirtyChecker = checker;
}

export function checkAccessDirty(): AccessDirtyState {
  if (globalDirtyChecker) {
    return globalDirtyChecker();
  }
  return { isDirty: false };
}
