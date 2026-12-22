"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, Sparkles } from "lucide-react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { grantRlsMapping, PgRole, EntityItem, RlsMapping } from "@/lib/accessGovernanceApi";
import { type AIRlsPrefillPayload } from "../lib/accessCopilotEvents";

const RLS_ACCESS_ROLES = [
  { value: "viewer", label: "Viewer", description: "Read-only reports" },
  { value: "analyst", label: "Analyst", description: "Analytical queries" },
  { value: "manager", label: "Manager", description: "Entity administration" },
] as const;

interface GrantEntityDialogProps {
  isOpen: boolean;
  onClose: () => void;
  roles: PgRole[];
  entities: EntityItem[];
  initialData?: AIRlsPrefillPayload | null;
  onSuccess: (newMapping: RlsMapping) => void;
}

export function GrantEntityDialog({ isOpen, onClose, roles, entities, initialData, onSuccess }: GrantEntityDialogProps) {
  const [selectedUser, setSelectedUser] = useState("");
  const [selectedEntity, setSelectedEntity] = useState("");
  const [accessRole, setAccessRole] = useState<(typeof RLS_ACCESS_ROLES)[number]["value"]>("viewer");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isAiFilled, setIsAiFilled] = useState(false);

  useEffect(() => {
    if (isOpen && initialData) {
      setSelectedUser(initialData.username || "");
      setSelectedEntity(initialData.entity_code || "");
      setAccessRole(initialData.access_role || "viewer");
      setNotes(initialData.notes || "");
      setIsAiFilled(true);
    } else if (isOpen && !initialData) {
      setIsAiFilled(false);
    }
  }, [isOpen, initialData]);

  const grantableRoles = roles.filter((role) => !role.is_system && role.can_login);
  const selectedEntityItem = entities.find((entity) => entity.entity_code === selectedEntity);
  const selectedAccessRole = RLS_ACCESS_ROLES.find((role) => role.value === accessRole);

  const reset = () => {
    setSelectedUser("");
    setSelectedEntity("");
    setAccessRole("viewer");
    setNotes("");
    setError("");
    setIsAiFilled(false);
  };

  const handleClose = () => {
    if (loading) return;
    reset();
    onClose();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    if (!selectedUser) return setError("Please select an eligible database user.");
    if (!selectedEntity) return setError("Please select a legal entity.");

    setLoading(true);
    try {
      const mapping = await grantRlsMapping({
        username: selectedUser,
        entity_code: selectedEntity,
        access_role: accessRole,
        notes: notes.trim() || undefined,
      });
      onSuccess(mapping);
      handleClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to grant entity access.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Grant Entity Access (Row-Level Security)" size="md">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {isAiFilled && (
          <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs text-primary">
            <Sparkles size={14} className="shrink-0" />
            <span>
              Configuration details were pre-filled by <strong>AI Copilot</strong>. Please review and confirm.
            </span>
          </div>
        )}

        {error && <div className="rounded-md border border-error/30 bg-error/10 p-3 text-xs text-error" role="alert">{error}</div>}

        <FormField label="Database User / Identity" required>
          <select
            value={selectedUser}
            onChange={(event) => setSelectedUser(event.target.value)}
            disabled={loading}
            aria-label="Database User / Identity"
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option value="">-- Select eligible user --</option>
            {selectedUser && !grantableRoles.some((r) => r.name === selectedUser) && (
              <option value={selectedUser}>{selectedUser} (AI Suggested)</option>
            )}
            {grantableRoles.map((role) => <option key={role.name} value={role.name}>{role.name}</option>)}
          </select>
          <span className="text-2xs text-text-secondary">System/protected roles are excluded from entity grants.</span>
        </FormField>

        <FormField label="Legal Entity" required>
          <select
            value={selectedEntity}
            onChange={(event) => setSelectedEntity(event.target.value)}
            disabled={loading}
            aria-label="Legal Entity"
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option value="">-- Select legal entity --</option>
            {selectedEntity && !entities.some((e) => e.entity_code === selectedEntity) && (
              <option value={selectedEntity}>{selectedEntity} (AI Suggested)</option>
            )}
            {entities.map((entity) => <option key={entity.entity_code} value={entity.entity_code}>{entity.entity_code} — {entity.entity_name || entity.entity_code}</option>)}
          </select>
        </FormField>

        <FormField label="RLS Access Role">
          <select
            value={accessRole}
            onChange={(event) => setAccessRole(event.target.value as typeof accessRole)}
            disabled={loading}
            aria-label="RLS Access Role"
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          >
            {RLS_ACCESS_ROLES.map((role) => <option key={role.value} value={role.value}>{role.label} ({role.description})</option>)}
          </select>
        </FormField>

        {selectedUser && selectedEntity && (
          <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-text-primary" aria-live="polite">
            <div className="flex items-center gap-2 font-semibold"><ShieldCheck size={15} className="text-primary" aria-hidden="true" /> Effective access preview</div>
            <p className="mt-1">{selectedUser} will receive <strong>{selectedAccessRole?.label.toLowerCase()}</strong> access to <strong>{selectedEntity}</strong>{selectedEntityItem?.entity_name ? ` (${selectedEntityItem.entity_name})` : ""}.</p>
          </div>
        )}

        <FormField label="Justification / Notes">
          <Input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Approved per ticket SEC-102..." disabled={loading} aria-label="Justification / Notes" />
        </FormField>

        <div className="mt-2 flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="secondary" onClick={handleClose} disabled={loading}>Cancel</Button>
          <Button type="submit" disabled={loading || (!selectedUser && grantableRoles.length === 0)}>{loading ? "Granting..." : "Grant Access"}</Button>
        </div>
      </form>
    </Modal>
  );
}
