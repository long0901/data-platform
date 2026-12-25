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

export const emitAIUserPrefill = busEmitAIUserPrefill;
export const onAIUserPrefill = busOnAIUserPrefill;
export const emitAIRlsPrefill = busEmitAIRlsPrefill;
export const onAIRlsPrefill = busOnAIRlsPrefill;
export const emitOpenActiveSessions = busEmitOpenActiveSessions;
export const onOpenActiveSessions = busOnOpenActiveSessions;
export const emitSpotlightRole = busEmitSpotlightRole;
export const onSpotlightRole = busOnSpotlightRole;
