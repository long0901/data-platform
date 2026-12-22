"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Terminal,
  Trash2,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import {
  fetchUserProfile,
  toggleUserLayerPrivilege,
  grantRlsMapping,
  revokeRlsMapping,
  simulateUserQuery,
  fetchEntities,
  UserProfileResponse,
  QuerySimulateResponse,
  EntityItem,
} from "@/lib/accessGovernanceApi";

interface PageProps {
  params: Promise<{ username: string }>;
}

export default function UserProfilePage({ params }: PageProps) {
  const resolvedParams = use(params);
  const username = decodeURIComponent(resolvedParams.username);

  const [profile, setProfile] = useState<UserProfileResponse | null>(null);
  const [entities, setEntities] = useState<EntityItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [entityToRevoke, setEntityToRevoke] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Layer privilege toggling state: `${schema}:${privilege}`
  const [togglingCell, setTogglingCell] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // New RLS Grant State
  const [showAddRls, setShowAddRls] = useState(false);
  const [selectedEntityCode, setSelectedEntityCode] = useState("");
  const [customEntityCode, setCustomEntityCode] = useState("");
  const [rlsRole, setRlsRole] = useState("viewer");
  const [rlsNotes, setRlsNotes] = useState("");
  const [isGrantingRls, setIsGrantingRls] = useState(false);

  // Simulator State
  const [simTable, setSimTable] = useState("mart_regional_sales");
  const [simResult, setSimResult] = useState<QuerySimulateResponse | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);

  const showToast = (text: string, type: "success" | "error") => {
    setFeedbackMsg({ text, type });
    setTimeout(() => setFeedbackMsg(null), 3000);
  };

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [profData, entData] = await Promise.all([
        fetchUserProfile(username),
        fetchEntities(),
      ]);
      setProfile(profData);
      setEntities(entData);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load user profile.");
    } finally {
      setIsLoading(false);
    }
  }, [username]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleTogglePrivilege = async (schema: string, privilege: string, currentGranted: boolean) => {
    const key = `${schema}:${privilege}`;
    setTogglingCell(key);
    try {
      await toggleUserLayerPrivilege(username, {
        schema_name: schema,
        privilege,
        grant: !currentGranted,
      });
      showToast(
        `${!currentGranted ? "Granted" : "Revoked"} ${privilege} on schema ${schema} successfully.`,
        "success"
      );
      const updated = await fetchUserProfile(username);
      setProfile(updated);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Privilege update failed.", "error");
    } finally {
      setTogglingCell(null);
    }
  };

  const handleGrantEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalCode = (customEntityCode.trim() || selectedEntityCode).trim().toUpperCase();
    if (!finalCode) {
      showToast("Please specify or select an entity code.", "error");
      return;
    }

    setIsGrantingRls(true);
    try {
      await grantRlsMapping({
        username,
        entity_code: finalCode,
        access_role: rlsRole,
        notes: rlsNotes || "Manual grant from 360 profile",
      });
      showToast(`Granted RLS access to entity ${finalCode}.`, "success");
      setShowAddRls(false);
      setCustomEntityCode("");
      setSelectedEntityCode("");
      setRlsNotes("");
      const updated = await fetchUserProfile(username);
      setProfile(updated);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to grant RLS scope.", "error");
    } finally {
      setIsGrantingRls(false);
    }
  };

  const handleConfirmRevokeEntity = async () => {
    if (!entityToRevoke) return;
    try {
      await revokeRlsMapping(username, entityToRevoke);
      showToast(`Revoked RLS access to ${entityToRevoke}.`, "success");
      const updated = await fetchUserProfile(username);
      setProfile(updated);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to revoke RLS scope.", "error");
    } finally {
      setEntityToRevoke(null);
    }
  };

  const handleSimulate = async () => {
    setIsSimulating(true);
    try {
      const res = await simulateUserQuery(username, simTable);
      setSimResult(res);
      showToast(`Simulation complete: ${res.total_rows_visible} rows visible.`, "success");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Query simulation failed.", "error");
    } finally {
      setIsSimulating(false);
    }
  };

  if (isLoading && !profile) {
    return (
      <div className="flex flex-1 items-center justify-center p-12">
        <div className="flex flex-col items-center gap-2 text-text-muted">
          <RefreshCw className="size-5 animate-spin" />
          <span className="text-xs">Loading identity security profile...</span>
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-12 text-center">
        <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-4 max-w-md">
          <h2 className="text-sm font-semibold text-text-primary">Unable to load user profile</h2>
          <p className="text-xs text-text-secondary mt-1">{error || "User not found"}</p>
        </div>
        <Link href="/postgres/access">
          <Button variant="secondary" size="sm" className="gap-1.5">
            <ArrowLeft size={14} />
            <span>Back to Access Governance</span>
          </Button>
        </Link>
      </div>
    );
  }

  const { role, layer_permissions, rls_mappings, protected_tables, active_sessions } = profile;
  const targetSchemas = [
    { name: "raw", desc: "Ingestion landing schema (Strict isolation for dlt_user)" },
    { name: "staging", desc: "Intermediate transformation & cleansing (dbt_user)" },
    { name: "dwh", desc: "Enterprise dimensional warehouse (Core facts & dimensions)" },
    { name: "mart", desc: "Curated business reporting layer (Metabase & Analytics)" },
  ];

  return (
    <div className="flex flex-1 flex-col overflow-y-auto bg-bg-app p-6 space-y-6">
      {/* Toast Notification */}
      {feedbackMsg && (
        <div
          className={`fixed top-4 right-4 z-50 rounded-md border px-3 py-2 text-xs shadow-lg transition-all ${
            feedbackMsg.type === "success"
              ? "border-emerald-500/30 bg-surface text-emerald-400"
              : "border-red-500/30 bg-surface text-red-400"
          }`}
        >
          {feedbackMsg.text}
        </div>
      )}

      {/* 1. Top Breadcrumb & Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <Link
            href="/postgres/access"
            className="flex size-8 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary transition-colors"
            title="Back to Users"
          >
            <ArrowLeft size={15} />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-text-primary font-mono">
                {role.name}
              </h1>
              {role.is_system ? (
                <span className="rounded bg-surface-light border border-border px-2 py-0.5 text-2xs font-mono text-text-muted">
                  SYSTEM ROLE
                </span>
              ) : (
                <span className="rounded bg-surface-light border border-border px-2 py-0.5 text-2xs font-mono text-text-secondary">
                  CUSTOM USER
                </span>
              )}
              {role.can_login ? (
                <StatusBadge status="success" label="Login Enabled" />
              ) : (
                <StatusBadge status="default" label="Login Disabled" />
              )}
            </div>
            <p className="mt-0.5 text-xs text-text-muted">
              360° Identity Profile: Schema Layer Privileges, Row-Level Security Scope, and Active Sessions.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={loadData} className="gap-1.5 text-xs">
            <RefreshCw size={13} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* 2. Overview Identity Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="rounded-xl border border-border bg-surface p-4 flex flex-col justify-between shadow-2xs">
          <span className="text-2xs font-medium uppercase tracking-wider text-text-muted">Base Role Group</span>
          <div className="mt-2 flex items-center gap-2">
            <Shield size={16} className="text-text-muted" />
            <span className="font-mono text-sm font-semibold text-text-primary">
              {role.member_of.length > 0 ? role.member_of.join(", ") : "Direct (None)"}
            </span>
          </div>
          <span className="text-3xs text-text-muted mt-2">Inherited group privileges</span>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4 flex flex-col justify-between shadow-2xs">
          <span className="text-2xs font-medium uppercase tracking-wider text-text-muted">Account Expiration</span>
          <div className="mt-2 flex items-center gap-2">
            <Clock size={16} className="text-text-muted" />
            <span className="font-mono text-sm font-semibold text-text-primary">
              {role.valid_until ? new Date(role.valid_until).toLocaleDateString("en-US") : "Never"}
            </span>
          </div>
          <span className="text-3xs text-text-muted mt-2">Password expiration date</span>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4 flex flex-col justify-between shadow-2xs">
          <span className="text-2xs font-medium uppercase tracking-wider text-text-muted">RLS Entity Scope</span>
          <div className="mt-2 flex items-center gap-2">
            <Building2 size={16} className="text-text-muted" />
            <span className="font-mono text-sm font-semibold text-text-primary">
              {rls_mappings.length} Entities
            </span>
          </div>
          <span className="text-3xs text-text-muted mt-2">Authorized operating entities</span>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4 flex flex-col justify-between shadow-2xs">
          <span className="text-2xs font-medium uppercase tracking-wider text-text-muted">Live Sessions</span>
          <div className="mt-2 flex items-center gap-2">
            <span className={`size-2 rounded-full ${active_sessions.length > 0 ? "bg-emerald-500 animate-pulse" : "bg-text-muted"}`} />
            <span className="font-mono text-sm font-semibold text-text-primary">
              {active_sessions.length} sessions
            </span>
          </div>
          <span className="text-3xs text-text-muted mt-2">Open PostgreSQL connections</span>
        </div>
      </div>

      {/* 3. Section: Database Layer Permissions */}
      <div className="rounded-xl border border-border bg-surface p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Layers size={17} className="text-text-muted" />
            <div>
              <h3 className="text-sm font-bold text-text-primary">
                1. Schema Layer Privileges
              </h3>
              <p className="text-xs text-text-muted">
                Click any cell to grant or revoke PostgreSQL native schema permissions directly.
              </p>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-left text-xs">
            <thead className="select-none bg-surface-light text-text-muted">
              <tr>
                <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider w-40">
                  SCHEMA / LAYER
                </th>
                <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider text-center w-28">
                  USAGE
                </th>
                <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider text-center w-28">
                  SELECT
                </th>
                <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider text-center w-28">
                  CREATE
                </th>
                <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider">
                  SECURITY POLICY &amp; PURPOSE
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 bg-surface">
              {targetSchemas.map((schema) => {
                const perms = layer_permissions[schema.name] || [];
                const hasUsage = perms.includes("USAGE");
                const canSelect = perms.includes("SELECT");
                const canCreate = perms.includes("CREATE");

                return (
                  <tr key={schema.name} className="hover:bg-surface-hover/30 transition-colors">
                    <td className="px-4 py-3 font-mono font-bold text-text-primary">
                      {schema.name}
                    </td>

                    {/* USAGE TOGGLE */}
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleTogglePrivilege(schema.name, "USAGE", hasUsage)}
                        disabled={togglingCell === `${schema.name}:USAGE` || role.is_system}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-2xs font-mono transition-all cursor-pointer border ${
                          hasUsage
                            ? "bg-surface-light text-text-primary border-border font-semibold hover:border-text-secondary"
                            : "bg-surface text-text-muted border-border hover:border-border"
                        } ${role.is_system ? "opacity-50 cursor-not-allowed" : ""}`}
                        title={role.is_system ? "Protected system role" : "Click to toggle"}
                      >
                        {hasUsage ? <CheckCircle2 size={12} className="text-emerald-500" /> : <XCircle size={12} className="text-text-muted" />}
                        <span>{hasUsage ? "Granted" : "Revoked"}</span>
                      </button>
                    </td>

                    {/* SELECT TOGGLE */}
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleTogglePrivilege(schema.name, "SELECT", canSelect)}
                        disabled={togglingCell === `${schema.name}:SELECT` || role.is_system}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-2xs font-mono transition-all cursor-pointer border ${
                          canSelect
                            ? "bg-surface-light text-text-primary border-border font-semibold hover:border-text-secondary"
                            : "bg-surface text-text-muted border-border hover:border-border"
                        } ${role.is_system ? "opacity-50 cursor-not-allowed" : ""}`}
                        title={role.is_system ? "Protected system role" : "Click to toggle"}
                      >
                        {canSelect ? <CheckCircle2 size={12} className="text-emerald-500" /> : <XCircle size={12} className="text-text-muted" />}
                        <span>{canSelect ? "Granted" : "Revoked"}</span>
                      </button>
                    </td>

                    {/* CREATE TOGGLE */}
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleTogglePrivilege(schema.name, "CREATE", canCreate)}
                        disabled={togglingCell === `${schema.name}:CREATE` || role.is_system}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-2xs font-mono transition-all cursor-pointer border ${
                          canCreate
                            ? "bg-surface-light text-text-primary border-border font-semibold hover:border-text-secondary"
                            : "bg-surface text-text-muted border-border hover:border-border"
                        } ${role.is_system ? "opacity-50 cursor-not-allowed" : ""}`}
                        title={role.is_system ? "Protected system role" : "Click to toggle"}
                      >
                        {canCreate ? <CheckCircle2 size={12} className="text-emerald-500" /> : <XCircle size={12} className="text-text-muted" />}
                        <span>{canCreate ? "Granted" : "Revoked"}</span>
                      </button>
                    </td>

                    <td className="px-4 py-3 text-2xs text-text-muted">
                      {schema.desc}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Section: Row-Level Security (RLS) Scopes */}
      <div className="rounded-xl border border-border bg-surface p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Building2 size={17} className="text-text-muted" />
            <div>
              <h3 className="text-sm font-bold text-text-primary">
                2. Row-Level Security (RLS Scope Entitlements)
              </h3>
              <p className="text-xs text-text-muted">
                User queries on protected mart tables are restricted to rows matching these entities.
              </p>
            </div>
          </div>

          <Button
            size="sm"
            onClick={() => setShowAddRls((prev) => !prev)}
            className="gap-1.5 text-xs h-8"
          >
            <Plus size={14} />
            <span>Grant Entity Scope</span>
          </Button>
        </div>

        {/* Add RLS Form Inline */}
        {showAddRls && (
          <form onSubmit={handleGrantEntity} className="rounded-lg border border-border bg-surface-light p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-primary">Grant New Entity Scope:</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowAddRls(false)}>Cancel</Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <span className="text-2xs font-semibold text-text-muted mb-1 block">Existing Directory Entity:</span>
                <select
                  value={selectedEntityCode}
                  onChange={(e) => {
                    setSelectedEntityCode(e.target.value);
                    if (e.target.value) setCustomEntityCode("");
                  }}
                  className="w-full h-8 rounded-md border border-border bg-surface px-2 text-xs font-mono text-text-primary outline-none focus:border-border"
                >
                  <option value="">-- Choose from directory ({entities.length}) --</option>
                  {entities.map((ent) => (
                    <option key={ent.entity_code} value={ent.entity_code}>
                      {ent.entity_code} - {ent.entity_name || ent.entity_code}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="custom-entity-code" className="text-2xs font-semibold text-text-muted mb-1 block">Or Custom Code (JIT Provisioning):</label>
                <Input
                  id="custom-entity-code"
                  value={customEntityCode}
                  onChange={(e) => {
                    setCustomEntityCode(e.target.value);
                    if (e.target.value) setSelectedEntityCode("");
                  }}
                  placeholder="e.g. STORE_DANANG_01..."
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div>
                <span className="text-2xs font-semibold text-text-muted mb-1 block">Access Role:</span>
                <select
                  value={rlsRole}
                  onChange={(e) => setRlsRole(e.target.value)}
                  className="w-full h-8 rounded-md border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-border"
                >
                  <option value="viewer">Viewer (Read-only)</option>
                  <option value="analyst">Analyst (Query &amp; Explore)</option>
                  <option value="manager">Manager (Entity Admin)</option>
                </select>
              </div>
            </div>

            <div className="flex gap-2 items-center">
              <Input
                value={rlsNotes}
                onChange={(e) => setRlsNotes(e.target.value)}
                placeholder="Approval notes / Ticket reference..."
                className="h-8 text-xs flex-1"
              />
              <Button type="submit" size="sm" disabled={isGrantingRls} className="h-8 text-xs shrink-0">
                {isGrantingRls ? "Saving..." : "Confirm Grant"}
              </Button>
            </div>
          </form>
        )}

        {/* RLS Table */}
        {rls_mappings.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-text-muted">
            No operating entities are mapped to this user. Queries against protected tables will return 0 rows.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <thead className="bg-surface-light text-text-muted">
                <tr>
                  <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider">ENTITY CODE</th>
                  <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider">ENTITY NAME</th>
                  <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider">ACCESS ROLE</th>
                  <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider">VALID UNTIL</th>
                  <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider">NOTES</th>
                  <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 bg-surface">
                {rls_mappings.map((m) => (
                  <tr key={m.entity_code} className="hover:bg-surface-hover/30 transition-colors">
                    <td className="px-4 py-2.5 font-mono font-semibold text-text-primary flex items-center gap-1.5">
                      <Building2 size={13} className="text-text-muted" />
                      <span>{m.entity_code}</span>
                    </td>
                    <td className="px-4 py-2.5 text-text-secondary">{m.entity_name || m.entity_code}</td>
                    <td className="px-4 py-2.5 font-mono text-2xs">
                      <span className="rounded border border-border bg-surface-light px-1.5 py-0.5 capitalize text-text-secondary">
                        {m.access_role}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-text-muted text-2xs font-mono">
                      {m.valid_to ? new Date(m.valid_to).toLocaleDateString("en-US") : "Never"}
                    </td>
                    <td className="px-4 py-2.5 text-text-muted text-2xs truncate max-w-xs">{m.notes || "—"}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setEntityToRevoke(m.entity_code)}
                        className="text-text-muted hover:text-red-400 p-1 rounded transition-colors"
                        title="Revoke entity scope"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Protected Tables Badge */}
        <div className="rounded-lg border border-border bg-surface-light/40 p-3 text-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-text-secondary flex items-center gap-1.5">
              <Database size={14} className="text-text-muted" />
              <span>5 Protected Mart Tables (governed by p_entity_isolation):</span>
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {protected_tables.map((t) => (
              <span
                key={t.table_name}
                className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 font-mono text-3xs text-text-secondary"
              >
                <span>{t.schema_name}.{t.table_name}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* 5. Section: Query Test Simulator (LIMIT 5) */}
      <div className="rounded-xl border border-border bg-surface p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Terminal size={17} className="text-text-muted" />
            <div>
              <h3 className="text-sm font-bold text-text-primary">
                3. RLS Test Simulator (Live Query Simulation)
              </h3>
              <p className="text-xs text-text-muted">
                Execute a live simulated query as <code className="font-mono text-text-primary font-semibold">{username}</code> to verify rows visible under PostgreSQL RLS.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={simTable}
              onChange={(e) => setSimTable(e.target.value)}
              className="h-8 rounded-md border border-border bg-surface px-2.5 text-xs font-mono text-text-primary outline-none focus:border-border"
            >
              <option value="mart_regional_sales">mart.mart_regional_sales</option>
              <option value="mart_sales_target_attainment">mart.mart_sales_target_attainment</option>
              <option value="mart_product_performance">mart.mart_product_performance</option>
              <option value="mart_customer_retention">mart.mart_customer_retention</option>
              <option value="mart_executive_daily_kpis">mart.mart_executive_daily_kpis</option>
            </select>
            <Button
              size="sm"
              onClick={handleSimulate}
              disabled={isSimulating}
              className="h-8 gap-1.5 text-xs"
            >
              <Play size={12} />
              <span>{isSimulating ? "Executing..." : "Run Simulation (LIMIT 5)"}</span>
            </Button>
          </div>
        </div>

        {simResult && (
          <div className="space-y-3 rounded-lg border border-border bg-surface-light p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
              <span className="font-mono text-2xs text-text-muted">{simResult.simulated_sql}</span>
              <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-xs font-semibold text-text-primary">
                Visible: {simResult.total_rows_visible} total rows in table
              </span>
            </div>

            {simResult.sample_rows.length === 0 ? (
              <p className="text-text-muted italic">0 rows visible under current RLS scope for user &apos;{username}&apos;.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-0 text-left font-mono text-2xs">
                  <thead className="bg-surface text-text-muted">
                    <tr>
                      {Object.keys(simResult.sample_rows[0]).map((col) => (
                        <th key={col} className="border-b border-border px-2.5 py-1.5 font-semibold">{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 bg-surface/60">
                    {simResult.sample_rows.map((row, idx) => (
                      <tr key={idx}>
                        {Object.values(row).map((val: any, cIdx) => (
                          <td key={cIdx} className="px-2.5 py-1.5 text-text-primary whitespace-nowrap">
                            {val !== null && val !== undefined ? String(val) : "null"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {entityToRevoke && (
        <ConfirmDangerDialog
          isOpen={Boolean(entityToRevoke)}
          onClose={() => setEntityToRevoke(null)}
          onConfirm={handleConfirmRevokeEntity}
          title={`Revoke RLS Access: ${entityToRevoke}`}
          description={`Are you sure you want to revoke RLS access to entity '${entityToRevoke}' for user '${username}'?`}
          confirmLabel="Revoke Scope"
          cancelLabel="Cancel"
        />
      )}
    </div>
  );
}
