"use client";

import { useState, useMemo, useEffect } from "react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { Copy, Check, Building2, Search, X } from "lucide-react";
import {
  provisionUserFull,
  EntityItem,
  PgRole,
  InitialRlsGrant,
} from "@/lib/accessGovernanceApi";

interface CreateUserUnifiedModalProps {
  isOpen: boolean;
  onClose: () => void;
  entities: EntityItem[];
  onSuccess: (role: PgRole) => void;
  initialUsername?: string;
  initialValidUntil?: string | null;
  initialBaseRole?: string;
}

export function CreateUserUnifiedModal({
  isOpen,
  onClose,
  entities,
  onSuccess,
  initialUsername,
  initialValidUntil,
  initialBaseRole,
}: CreateUserUnifiedModalProps) {
  const [username, setUsername] = useState(initialUsername || "");
  const [validUntil, setValidUntil] = useState(initialValidUntil || "");
  const [baseRole, setBaseRole] = useState(initialBaseRole || "bi_user");
  const [grantRaw, setGrantRaw] = useState(false);
  const [grantStaging, setGrantStaging] = useState(false);
  const [grantDwh, setGrantDwh] = useState(true);
  const [grantMart, setGrantMart] = useState(true);

  useEffect(() => {
    if (isOpen) {
      if (initialUsername) setUsername(initialUsername);
      if (initialValidUntil) setValidUntil(initialValidUntil);
      if (initialBaseRole) setBaseRole(initialBaseRole);
    }
  }, [isOpen, initialUsername, initialValidUntil, initialBaseRole]);

  // Selected entities for RLS
  const [selectedCodes, setSelectedCodes] = useState<Set<string>>(new Set());
  const [customEntityMap, setCustomEntityMap] = useState<Map<string, string>>(new Map());
  const [entitySearch, setEntitySearch] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Result state after creation
  const [result, setResult] = useState<{ role: PgRole; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const resetForm = () => {
    setUsername("");
    setValidUntil("");
    setBaseRole(initialBaseRole || "bi_user");
    setGrantRaw(false);
    setGrantStaging(false);
    setGrantDwh(true);
    setGrantMart(true);
    setSelectedCodes(new Set());
    setCustomEntityMap(new Map());
    setEntitySearch("");
    setError("");
    setResult(null);
    setCopied(false);
  };

  const handleClose = () => {
    if (loading) return;
    resetForm();
    onClose();
  };

  const toggleEntity = (code: string, name?: string) => {
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) return;

    setSelectedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(cleanCode)) {
        next.delete(cleanCode);
      } else {
        next.add(cleanCode);
      }
      return next;
    });

    if (name && !entities.some((e) => e.entity_code === cleanCode)) {
      setCustomEntityMap((prev) => new Map(prev).set(cleanCode, name));
    }
  };

  const handleAddCustomEntity = () => {
    const code = entitySearch.trim().toUpperCase();
    if (!code) return;
    toggleEntity(code, code);
    setEntitySearch("");
  };

  const filteredEntities = useMemo(() => {
    const q = entitySearch.trim().toLowerCase();
    if (!q) return entities;
    return entities.filter(
      (e) =>
        e.entity_code.toLowerCase().includes(q) ||
        (e.entity_name && e.entity_name.toLowerCase().includes(q))
    );
  }, [entities, entitySearch]);

  const isExactMatch = useMemo(() => {
    const q = entitySearch.trim().toUpperCase();
    if (!q) return true;
    return (
      entities.some((e) => e.entity_code === q) || selectedCodes.has(q)
    );
  }, [entities, entitySearch, selectedCodes]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = username.trim().toLowerCase();

    if (!cleanUsername) {
      setError("Username is required.");
      return;
    }
    if (!/^[a-z][a-z0-9_]{1,62}$/.test(cleanUsername)) {
      setError(
        "Username must start with a lowercase letter, and contain only lowercase letters, numbers, and underscores (2-63 chars)."
      );
      return;
    }

    setLoading(true);
    setError("");

    try {
      const schemasToGrant: string[] = [];
      if (grantRaw) schemasToGrant.push("raw");
      if (grantStaging) schemasToGrant.push("staging");
      if (grantDwh) schemasToGrant.push("dwh");
      if (grantMart) schemasToGrant.push("mart");

      const rlsGrants: InitialRlsGrant[] = Array.from(selectedCodes).map((code) => {
        const found = entities.find((e) => e.entity_code === code);
        return {
          entity_code: code,
          entity_name: found?.entity_name || customEntityMap.get(code) || code,
          access_role: "viewer",
          notes: "Initial provisioning",
        };
      });

      const res = await provisionUserFull({
        username: cleanUsername,
        valid_until: validUntil ? new Date(validUntil).toISOString() : null,
        base_role: baseRole,
        schemas: schemasToGrant,
        entities: rlsGrants,
      });

      setResult({
        role: res.role,
        password: res.password,
      });
      onSuccess(res.role);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to provision user.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyPassword = async () => {
    if (!result?.password) return;
    await navigator.clipboard.writeText(result.password);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={result ? "User Provisioned Successfully" : "Create Database User"}
      size="md"
    >
      {result ? (
        <div className="flex flex-col gap-4 p-1">
          <div className="rounded-lg border border-border bg-surface-light p-4 text-xs space-y-2">
            <div className="flex items-center gap-2 font-semibold text-text-primary">
              <Check size={16} className="text-emerald-500" />
              <span>Identity &amp; Privileges Created</span>
            </div>
            <p className="text-text-secondary leading-relaxed">
              Account <strong className="text-text-primary font-mono">{result.role.name}</strong> has been provisioned with schema layer privileges and RLS scoping policies. Store the one-time password below securely:
            </p>
          </div>

          <FormField label="One-Time Generated Password">
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={result.password}
                className="h-9 w-full rounded-md border border-border bg-surface px-3 font-mono text-sm font-semibold text-text-primary outline-none"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleCopyPassword}
                className="gap-1.5 shrink-0"
              >
                {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </Button>
            </div>
          </FormField>

          <div className="flex justify-end pt-2">
            <Button onClick={handleClose}>Done</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 p-1">
          {error && (
            <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400">
              {error}
            </div>
          )}

          {/* 1. Account Credentials */}
          <div className="space-y-3">
            <h4 className="text-2xs font-bold uppercase tracking-wider text-text-muted">
              1. Identity Credentials
            </h4>
            <FormField label="Username" required>
              <Input
                id="input-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. analyst_lead, regional_sales"
                disabled={loading}
              />
            </FormField>

            <FormField label="Expiration Date (Optional)">
              <Input
                id="input-valid-until"
                type="datetime-local"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                disabled={loading}
              />
            </FormField>

            <FormField label="Base Role Template">
              <select
                id="select-base-role"
                value={baseRole}
                onChange={(e) => setBaseRole(e.target.value)}
                disabled={loading}
                className="w-full h-9 px-3 rounded-lg border border-border bg-surface text-text-primary text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="bi_user">bi_user (Read-Only Mart & BI Analytics)</option>
                <option value="dbt_user">dbt_user (Data Transformation & DWH Engineer)</option>
                <option value="dlt_user">dlt_user (Ingestion & Raw Pipeline Service)</option>
              </select>
            </FormField>
          </div>

          {/* 2. Layer Permissions */}
          <div className="space-y-2 border-t border-border pt-3">
            <h4 className="text-2xs font-bold uppercase tracking-wider text-text-muted">
              2. Schema Layer Access
            </h4>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label htmlFor="grant-raw" aria-label="Grant raw schema access" className="flex items-center gap-2 rounded-lg border border-border bg-surface p-2.5 cursor-pointer hover:bg-surface-hover/50">
                <input
                  id="grant-raw"
                  type="checkbox"
                  checked={grantRaw}
                  onChange={(e) => setGrantRaw(e.target.checked)}
                  className="rounded border-border text-primary focus:ring-0"
                />
                <div>
                  <span className="font-mono font-semibold text-text-primary">raw</span>
                  <p className="text-3xs text-text-muted">Ingestion tables</p>
                </div>
              </label>

              <label htmlFor="grant-staging" aria-label="Grant staging schema access" className="flex items-center gap-2 rounded-lg border border-border bg-surface p-2.5 cursor-pointer hover:bg-surface-hover/50">
                <input
                  id="grant-staging"
                  type="checkbox"
                  checked={grantStaging}
                  onChange={(e) => setGrantStaging(e.target.checked)}
                  className="rounded border-border text-primary focus:ring-0"
                />
                <div>
                  <span className="font-mono font-semibold text-text-primary">staging</span>
                  <p className="text-3xs text-text-muted">Cleaning models</p>
                </div>
              </label>

              <label htmlFor="grant-dwh" aria-label="Grant dwh schema access" className="flex items-center gap-2 rounded-lg border border-border bg-surface p-2.5 cursor-pointer hover:bg-surface-hover/50">
                <input
                  id="grant-dwh"
                  type="checkbox"
                  checked={grantDwh}
                  onChange={(e) => setGrantDwh(e.target.checked)}
                  className="rounded border-border text-primary focus:ring-0"
                />
                <div>
                  <span className="font-mono font-semibold text-text-primary">dwh</span>
                  <p className="text-3xs text-text-muted">Dimensional core</p>
                </div>
              </label>

              <label htmlFor="grant-mart" aria-label="Grant mart schema access" className="flex items-center gap-2 rounded-lg border border-border bg-surface p-2.5 cursor-pointer hover:bg-surface-hover/50">
                <input
                  id="grant-mart"
                  type="checkbox"
                  checked={grantMart}
                  onChange={(e) => setGrantMart(e.target.checked)}
                  className="rounded border-border text-primary focus:ring-0"
                />
                <div>
                  <span className="font-mono font-semibold text-text-primary">mart</span>
                  <p className="text-3xs text-text-muted">BI reporting</p>
                </div>
              </label>
            </div>
          </div>

          {/* 3. RLS Scope Entitlements */}
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between">
              <h4 className="text-2xs font-bold uppercase tracking-wider text-text-muted">
                3. Row-Level Security Scope (RLS)
              </h4>
              <span className="text-3xs text-text-muted font-mono">
                {selectedCodes.size} selected
              </span>
            </div>

            {/* Selected Chips */}
            {selectedCodes.size > 0 && (
              <div className="flex flex-wrap gap-1.5 p-2 rounded-lg border border-border bg-surface-light max-h-24 overflow-y-auto">
                {Array.from(selectedCodes).map((code) => {
                  const found = entities.find((e) => e.entity_code === code);
                  return (
                    <span
                      key={code}
                      className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 font-mono text-2xs text-text-secondary"
                    >
                      <Building2 size={11} className="text-text-muted" />
                      <span className="font-semibold text-text-primary">{code}</span>
                      {found?.entity_name && found.entity_name !== code && (
                        <span className="text-text-muted text-3xs max-w-24 truncate">
                          ({found.entity_name})
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleEntity(code)}
                        className="hover:text-red-400 ml-0.5 text-text-muted"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {/* Entity Search & Custom input */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={entitySearch}
                onChange={(e) => setEntitySearch(e.target.value)}
                placeholder="Filter entities or type custom code (Press Enter)..."
                className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-2.5 text-xs font-mono text-text-primary outline-none focus:border-border focus:ring-1 focus:ring-border"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (!isExactMatch && entitySearch.trim()) {
                      handleAddCustomEntity();
                    }
                  }
                }}
              />
            </div>

            {/* If custom code typed and not existing, show quick-add banner */}
            {!isExactMatch && entitySearch.trim() && (
              <button
                type="button"
                onClick={handleAddCustomEntity}
                className="w-full text-left rounded-md border border-border bg-surface-light px-3 py-1.5 text-xs text-text-secondary hover:text-text-primary hover:bg-surface-hover/60 transition-colors flex items-center justify-between"
              >
                <span>
                  Add custom code: <strong className="font-mono text-text-primary">{entitySearch.trim().toUpperCase()}</strong>
                </span>
                <span className="font-mono text-3xs text-text-muted">Press Enter ↵</span>
              </button>
            )}

            {/* Scrollable Entity Checkbox List */}
            <div className="max-h-36 overflow-y-auto rounded-md border border-border divide-y divide-border/60 bg-surface">
              {filteredEntities.length === 0 ? (
                <div className="p-3 text-center text-xs text-text-muted">
                  No existing entities match. Press Enter to add as custom code.
                </div>
              ) : (
                filteredEntities.map((ent) => {
                  const isChecked = selectedCodes.has(ent.entity_code);
                  return (
                    <label
                      key={ent.entity_code}
                      className="flex items-center justify-between px-3 py-1.5 text-xs cursor-pointer hover:bg-surface-hover/40 transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleEntity(ent.entity_code, ent.entity_name || ent.entity_code)}
                          className="rounded border-border text-primary focus:ring-0"
                        />
                        <span className="font-mono font-semibold text-text-primary">
                          {ent.entity_code}
                        </span>
                      </div>
                      <span className="text-2xs text-text-muted truncate max-w-44">
                        {ent.entity_name || ent.entity_code}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-4 mt-2">
            <Button type="button" variant="secondary" onClick={handleClose} disabled={loading}>
              Cancel
            </Button>
            <Button id="btn-submit-create-user" type="submit" disabled={loading}>
              {loading ? "Provisioning..." : "Create & Provision User"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
