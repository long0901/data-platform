"use client";

import { useState, useEffect, useCallback } from "react";
import { AlertTriangle, Calendar, KeyRound, ShieldCheck, Sparkles } from "lucide-react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { provisionPgUser, PgRole, ProvisionUserResponse } from "@/lib/accessGovernanceApi";
import { OneTimeCredential } from "./OneTimeCredential";
import {
  type AIUserPrefillPayload,
  registerAccessDirtyChecker,
} from "../lib/accessCopilotEvents";

interface CreateUserDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (newRole: PgRole) => void;
  initialData?: AIUserPrefillPayload | null;
}

export function CreateUserDialog({ isOpen, onClose, onSuccess, initialData }: CreateUserDialogProps) {
  const [username, setUsername] = useState("");
  const [hasExpiry, setHasExpiry] = useState(false);
  const [validUntil, setValidUntil] = useState("");
  const [baseRole, setBaseRole] = useState("bi_user");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [credential, setCredential] = useState<ProvisionUserResponse | null>(null);
  const [isAiFilled, setIsAiFilled] = useState(false);
  const [showConfirmDiscard, setShowConfirmDiscard] = useState(false);

  useEffect(() => {
    if (isOpen && initialData) {
      setUsername(initialData.username || "");
      setBaseRole(initialData.base_role || "bi_user");
      setHasExpiry(Boolean(initialData.has_expiry));
      setValidUntil(initialData.valid_until || "");
      setIsAiFilled(true);
    } else if (isOpen && !initialData) {
      setIsAiFilled(false);
    }
  }, [isOpen, initialData]);

  const reset = useCallback(() => {
    setUsername("");
    setHasExpiry(false);
    setValidUntil("");
    setBaseRole("bi_user");
    setError("");
    setCredential(null);
    setIsAiFilled(false);
    setShowConfirmDiscard(false);
  }, []);

  const forceClose = useCallback(() => {
    setShowConfirmDiscard(false);
    reset();
    onClose();
  }, [onClose, reset]);

  const handleCloseAttempt = () => {
    if (loading) return;
    if (credential !== null || username.trim().length > 0) {
      setShowConfirmDiscard(true);
      return;
    }
    forceClose();
  };

  // Register form dirty checker with page-level guardrail
  useEffect(() => {
    if (!isOpen) {
      registerAccessDirtyChecker(null);
      return;
    }
    const isDirty = Boolean(credential !== null || username.trim().length > 0);
    if (isDirty) {
      registerAccessDirtyChecker(() => ({
        isDirty: true,
        message:
          credential !== null
            ? "One-time password has not been copied. If you navigate away, this password will be lost forever!"
            : "User creation form has unsaved data. Are you sure you want to discard and exit?",
        onConfirmDiscard: () => {
          forceClose();
        },
      }));
    } else {
      registerAccessDirtyChecker(null);
    }
    return () => {
      registerAccessDirtyChecker(null);
    };
  }, [isOpen, credential, username, forceClose]);

  // Browser beforeunload prevention when dirty
  useEffect(() => {
    if (!isOpen) return;
    const isDirty = Boolean(credential !== null || username.trim().length > 0);
    if (!isDirty) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isOpen, credential, username]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setError("Username cannot be empty.");
      return;
    }
    if (!/^[a-zA-Z][a-zA-Z0-9_]{2,62}$/.test(trimmedUsername)) {
      setError("Username must start with a letter, be 3-63 characters, and contain only letters, numbers, and underscores.");
      return;
    }
    if (hasExpiry && !validUntil) {
      setError("Choose an expiry date or turn off expiry.");
      return;
    }

    setLoading(true);
    try {
      const result = await provisionPgUser({
        username: trimmedUsername,
        valid_until: hasExpiry ? validUntil : null,
        base_role: baseRole || "bi_user",
      });
      onSuccess(result.role);
      setCredential(result);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to provision database user.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={handleCloseAttempt}
        title={credential ? "Save one-time credential" : "Create Database User"}
        size="md"
      >
        {credential ? (
          <OneTimeCredential
            username={credential.role.name}
            password={credential.password}
            onDone={forceClose}
          />
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {error && (
              <div className="rounded-md border border-error/30 bg-error/10 p-3 text-xs text-error" role="alert">
                {error}
              </div>
            )}

            {isAiFilled && (
              <div id="banner-ai-prefilled" className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-2xs text-primary shadow-2xs">
                <Sparkles size={14} className="shrink-0 animate-pulse text-primary" />
                <span>
                  Form pre-filled by <strong>AI Assistant</strong>. Please review parameters before submitting.
                </span>
              </div>
            )}

            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-text-secondary">
              <div className="flex items-center gap-2 font-medium text-text-primary">
                <ShieldCheck size={16} className="text-primary" aria-hidden="true" />
                Server-generated credential
              </div>
              <p className="mt-1">A cryptographically secure password will be shown once after the user is created.</p>
            </div>

            <FormField label="Database Role / Username" required>
              <Input
                id="input-username"
                value={username}
                onChange={(event) => {
                  setUsername(event.target.value);
                  setIsAiFilled(false);
                }}
                placeholder="analyst_user"
                disabled={loading}
                aria-label="Database Role / Username"
                aria-describedby="username-help"
                className={isAiFilled ? "ring-2 ring-primary/40 border-primary" : ""}
              />
              <span id="username-help" className="text-2xs text-text-secondary">Letters, numbers, and underscore only.</span>
            </FormField>

            <FormField label="Inherited Base Role">
              <select
                id="select-base-role"
                value={baseRole}
                onChange={(event) => {
                  setBaseRole(event.target.value);
                  setIsAiFilled(false);
                }}
                disabled={loading}
                className={`w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary ${
                  isAiFilled ? "ring-2 ring-primary/40 border-primary" : ""
                }`}
              >
                <option value="bi_user">bi_user (Read-only mart access)</option>
                <option value="">None (Basic connect only)</option>
              </select>
            </FormField>

            <div className="rounded-lg border border-border bg-surface-light p-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar size={16} className="text-text-secondary" aria-hidden="true" />
                  <span className="text-xs font-medium text-text-primary">Set Expiry Date</span>
                </div>
                <input
                  type="checkbox"
                  id="expiry-toggle"
                  checked={hasExpiry}
                  onChange={(event) => setHasExpiry(event.target.checked)}
                  disabled={loading}
                  className="size-4 rounded border-border text-primary focus:ring-primary"
                />
              </div>
              {hasExpiry && (
                <div className="mt-3">
                  <Input
                    id="input-valid-until"
                    type="date"
                    value={validUntil}
                    onChange={(event) => setValidUntil(event.target.value)}
                    disabled={loading}
                    aria-label="Credential expiry date"
                  />
                </div>
              )}
            </div>

            <div className="mt-2 flex justify-end gap-2 border-t border-border pt-4">
              <Button type="button" variant="secondary" onClick={handleCloseAttempt} disabled={loading}>
                Cancel
              </Button>
              <Button type="submit" id="btn-submit-create-user" disabled={loading} className="gap-1.5">
                <KeyRound size={14} /> {loading ? "Creating..." : "Create Database User"}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Unsaved Changes Confirmation Modal */}
      {showConfirmDiscard && (
        <Modal
          isOpen={true}
          onClose={() => setShowConfirmDiscard(false)}
          title="Unsaved Changes Confirmation"
          size="md"
        >
          <div className="p-6 space-y-4" id="unsaved-changes-dialog">
            <div className="flex items-start gap-3">
              <div className="rounded-full bg-warning/10 p-2 text-warning shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-text-primary">
                  {credential
                    ? "One-time credential not copied!"
                    : "Form information not saved!"}
                </h4>
                <p className="text-xs text-text-secondary leading-relaxed">
                  {credential
                    ? "The generated connection password is only shown once. If you close this dialog now, the password will be permanently lost and cannot be recovered."
                    : "The user creation form contains unsubmitted values. If closed now, all entered parameters will be discarded."}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="secondary"
                id="btn-keep-editing"
                onClick={() => setShowConfirmDiscard(false)}
              >
                Keep Editing
              </Button>
              <Button
                type="button"
                variant="danger"
                id="btn-confirm-discard"
                onClick={forceClose}
              >
                Discard Changes &amp; Close
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
