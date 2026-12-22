"use client";

import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  Building2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Layers,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Table2,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { useTreePanelCollapse } from "@/shared/lib/persistence";
import { useResizableSidebar } from "@/shared/lib/useResizableSidebar";
import { SidebarResizeHandle } from "@/components/layout/SidebarResizeHandle";
import LineageGraph, { type LineageData, type LineageEdge, type LineageNode } from "@/components/LineageGraph";
import { Button } from "@/components/ui/Button";
import { DropdownMenu } from "@/components/ui/overlays/DropdownMenu";
import { Input } from "@/components/ui/Input";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { AccessState } from "@/features/access/components/AccessState";
import { ActiveSessionsDialog } from "@/features/access/components/ActiveSessionsDialog";
import { CreateUserUnifiedModal } from "@/features/access/components/CreateUserUnifiedModal";
import { accessKeys } from "@/features/access/api/accessKeys";
import { useAccessIdentities } from "@/features/access/hooks/useAccessIdentities";
import { useAccessOverview } from "@/features/access/hooks/useAccessOverview";
import { useAccessEntityScope } from "@/features/access/hooks/useAccessEntityScope";
import {
  onAIRlsPrefill,
  onAIUserPrefill,
  onOpenActiveSessions,
  onSpotlightRole,
  type AIRlsPrefillPayload,
  type AIUserPrefillPayload,
} from "@/features/access/lib/accessCopilotEvents";
import {
  deletePgUser,
  fetchUserProfile,
  grantRlsMapping,
  revokeRlsMapping,
  terminateSession,
  type PgRole,
} from "@/lib/accessGovernanceApi";

function AccessStudioContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  // Sidebar collapse persistence - exact same as dbt & pipelines
  const { isCollapsed: isSidebarCollapsed, toggleCollapse: toggleSidebarCollapse } =
    useTreePanelCollapse("dp_access_sidebar_collapsed");
  const { width: sidebarWidth, isResizing: isResizingSidebar, handleStartResize, handleResetWidth } =
    useResizableSidebar("dp_access_sidebar_width");

  // Dialog states
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showSessionsDialog, setShowSessionsDialog] = useState(false);
  const [roleToDelete, setRoleToDelete] = useState<PgRole | null>(null);
  const [entityToRevoke, setEntityToRevoke] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: "info" | "success" | "error" } | null>(null);

  // AI Copilot Prefill States
  const [aiPrefillUsername, setAiPrefillUsername] = useState<string>("");
  const [aiPrefillValidUntil, setAiPrefillValidUntil] = useState<string | null>(null);
  const [aiPrefillBaseRole, setAiPrefillBaseRole] = useState<string>("bi_user");

  // Active User Selection
  const initialUser = searchParams.get("user");
  const [selectedUsername, setSelectedUsername] = useState<string | null>(initialUser);

  // Lineage Graph State
  const [showLineage, setShowLineage] = useState(true);
  const [isLineageExpanded, setIsLineageExpanded] = useState(false);
  const [selectedLineageNodeId, setSelectedLineageNodeId] = useState<string | null>(null);

  // Active Tab (default to RLS Scope Entitlements)
  const [activeTab, setActiveTab] = useState<string>("rls");

  // Sidebar tree expansion states - collapsed by default, no auto-expansion
  const [isCustomExpanded, setIsCustomExpanded] = useState(false);
  const [isSystemExpanded, setIsSystemExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Inline RLS Grant Form state
  const [showAddRls, setShowAddRls] = useState(false);
  const [selectedEntityCode, setSelectedEntityCode] = useState("");
  const [customEntityCode, setCustomEntityCode] = useState("");
  const [rlsRole, setRlsRole] = useState("viewer");
  const [rlsNotes, setRlsNotes] = useState("");
  const [isGrantingRls, setIsGrantingRls] = useState(false);

  // Expandable RLS Entity rows
  const [expandedEntities, setExpandedEntities] = useState<Set<string>>(new Set());
  const toggleEntityExpanded = (code: string) => {
    setExpandedEntities((prev) => {
      const next = new Set(prev);
      if (next.has(code)) {
        next.delete(code);
      } else {
        next.add(code);
      }
      return next;
    });
  };

  // Session termination state
  const [terminatingPid, setTerminatingPid] = useState<number | null>(null);

  // Data Queries via standard hooks
  const identitiesQuery = useAccessIdentities(true);
  const overviewQuery = useAccessOverview();
  const entityScopeQuery = useAccessEntityScope(true);

  const roles = useMemo<PgRole[]>(() => identitiesQuery.data ?? [], [identitiesQuery.data]);
  const entities = useMemo(
    () => entityScopeQuery.data?.entities ?? [],
    [entityScopeQuery.data?.entities]
  );
  const activeSessionsCount = overviewQuery.data?.counts.live_sessions ?? 0;

  const showToast = (text: string, type: "info" | "success" | "error" = "info") => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3000);
  };

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: accessKeys.all });
    queryClient.invalidateQueries({ queryKey: ["access", "profile", selectedUsername] });
  };

  // AI Copilot Event Integration
  useEffect(() => {
    const unbindRls = onAIRlsPrefill((payload: AIRlsPrefillPayload) => {
      if (payload.username) {
        const userExists = roles.some((r) => r.name === payload.username);
        if (userExists) {
          setSelectedUsername(payload.username);
          const isSys = ["dbt_user", "dlt_user", "bi_user", "airflow_user", "postgres"].includes(payload.username);
          if (isSys) setIsSystemExpanded(true);
          else setIsCustomExpanded(true);
        } else {
          showToast(`Notice: User '${payload.username}' does not exist in the database. Please create the user first.`, "error");
          // Abort flow to prevent granting permissions to previously selected user
          return;
        }
      }
      setActiveTab("rls");
      setShowAddRls(true);
      if (payload.entity_code) {
        const code = payload.entity_code.trim().toUpperCase();
        const exists = entities.some((e) => e.entity_code === code);
        if (exists) {
          setSelectedEntityCode(code);
          setCustomEntityCode("");
        } else {
          setSelectedEntityCode("");
          setCustomEntityCode(code);
        }
      }
      if (payload.access_role) {
        setRlsRole(payload.access_role);
      }
      if (payload.notes) {
        setRlsNotes(payload.notes);
      }
      showToast(`Pre-filled RLS configuration from AI Copilot for user ${payload.username}`, "info");

      setTimeout(() => {
        const formEl = document.getElementById("inline-rls-form");
        if (formEl) {
          formEl.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 100);
    });

    const unbindUser = onAIUserPrefill((payload: AIUserPrefillPayload) => {
      setAiPrefillUsername(payload.username || "");
      setAiPrefillValidUntil(payload.valid_until || null);
      setAiPrefillBaseRole(payload.base_role || "bi_user");
      setShowCreateModal(true);
      showToast(`Opened user creation form with AI Copilot payload (${payload.username})`, "info");
    });

    const unbindSessions = onOpenActiveSessions(() => {
      setActiveTab("sessions");
      setShowSessionsDialog(true);
      showToast("Opened Active Sessions monitor from AI Copilot", "info");
    });

    const unbindSpotlight = onSpotlightRole((roleName: string) => {
      setSelectedUsername(roleName);
      const isSys = ["dbt_user", "dlt_user", "bi_user", "airflow_user", "postgres"].includes(roleName);
      if (isSys) setIsSystemExpanded(true);
      else setIsCustomExpanded(true);
      setActiveTab("rls");
      showToast(`Focused role ${roleName} in Access Studio`, "info");
    });

    return () => {
      unbindRls();
      unbindUser();
      unbindSessions();
      unbindSpotlight();
    };
  }, [entities, roles]);

  // Filtered Roles
  const filteredCustomUsers = useMemo(() => {
    return roles
      .filter((r) => !r.is_system)
      .filter((r) => {
        if (!searchQuery) return true;
        const q = searchQuery.toLowerCase();
        return r.name.toLowerCase().includes(q) || r.member_of.some((m) => m.toLowerCase().includes(q));
      });
  }, [roles, searchQuery]);

  const filteredSystemRoles = useMemo(() => {
    return roles
      .filter((r) => r.is_system)
      .filter((r) => {
        if (!searchQuery) return true;
        const q = searchQuery.toLowerCase();
        return r.name.toLowerCase().includes(q) || r.member_of.some((m) => m.toLowerCase().includes(q));
      });
  }, [roles, searchQuery]);

  // Default selection when roles load if none selected
  useEffect(() => {
    if (!selectedUsername && roles.length > 0) {
      const customUser = roles.find((r) => !r.is_system);
      setSelectedUsername(customUser ? customUser.name : roles[0].name);
    }
  }, [roles, selectedUsername]);

  // Query Selected User 360 Profile
  const profileQuery = useQuery({
    queryKey: ["access", "profile", selectedUsername],
    queryFn: () => (selectedUsername ? fetchUserProfile(selectedUsername) : null),
    enabled: Boolean(selectedUsername),
  });

  const profile = profileQuery.data ?? null;

  // Build LineageData for LineageGraph
  const lineageData: LineageData = useMemo(() => {
    if (!profile) {
      return { nodes: [], edges: [], origin: "manifest" };
    }

    const nodes: LineageNode[] = [];
    const edges: LineageEdge[] = [];

    // 1. Root Node: The selected role
    nodes.push({
      id: profile.role.name,
      label: profile.role.name,
      layer: profile.role.is_system ? "seed" : "staging",
      resource_type: profile.role.is_system ? "system_role" : "user",
      subtitle: profile.role.is_system ? "SYSTEM ROLE" : "CUSTOM USER",
    });

    // 2. Schema Layers
    const targetSchemas = ["raw", "staging", "dwh", "mart"];
    targetSchemas.forEach((sch) => {
      const perms = profile.layer_permissions[sch] || [];
      if (perms.length > 0) {
        const schId = `schema.${sch}`;
        nodes.push({
          id: schId,
          label: sch,
          layer: sch,
          resource_type: "schema",
          subtitle: perms.join(", "),
        });
        edges.push({
          source: profile.role.name,
          target: schId,
        });
      }
    });

    // 3. Schemas without RLS (raw, staging, dwh) connect to "* ALL TABLES"
    const SCHEMA_TABLE_COUNTS: Record<string, number> = {
      raw: 13,
      staging: 9,
      dwh: 12,
    };
    ["raw", "staging", "dwh"].forEach((sch) => {
      const schId = `schema.${sch}`;
      if (nodes.some((n) => n.id === schId)) {
        const allTablesId = `all_tables.${sch}`;
        const count = SCHEMA_TABLE_COUNTS[sch] || 10;
        nodes.push({
          id: allTablesId,
          label: "* ALL TABLES",
          layer: sch,
          resource_type: "all_tables",
          subtitle: `${count} TABLES (NO RLS)`,
        });
        edges.push({
          source: schId,
          target: allTablesId,
        });
      }
    });

    // 4. Mart Schema (RLS Governed) -> RLS Scope -> 1 Aggregated Table Count Node
    const hasMartAccess = nodes.some((n) => n.id === "schema.mart");
    const hasRlsMappings = profile.rls_mappings.length > 0;
    const canAccessProtectedTables = hasMartAccess || hasRlsMappings || profile.role.is_superuser;

    if (canAccessProtectedTables) {
      const martParent = hasMartAccess ? "schema.mart" : profile.role.name;
      const tableCount = profile.protected_tables.length;

      if (hasRlsMappings) {
        // User has explicit RLS scope mappings
        profile.rls_mappings.forEach((m) => {
          const entId = `entity.${m.entity_code}`;
          nodes.push({
            id: entId,
            label: m.entity_code,
            layer: "seed",
            resource_type: "entity_scope",
            subtitle: "RLS SCOPE",
          });
          edges.push({
            source: martParent,
            target: entId,
          });

          // Connect each RLS scope to 1 aggregated table count node
          const tablesNodeId = `tables.${m.entity_code}`;
          nodes.push({
            id: tablesNodeId,
            label: "* PROTECTED TABLES",
            layer: "mart",
            resource_type: "all_tables",
            subtitle: `${tableCount} TABLES (RLS)`,
          });
          edges.push({
            source: entId,
            target: tablesNodeId,
          });
        });
      } else if (profile.role.is_superuser) {
        // Superuser bypasses RLS
        const bypassId = "rls.bypass_all";
        nodes.push({
          id: bypassId,
          label: "Bypass RLS",
          layer: "seed",
          resource_type: "bypass",
          subtitle: "SUPERUSER",
        });
        edges.push({
          source: martParent,
          target: bypassId,
        });
        const tablesNodeId = "tables.bypass_all";
        nodes.push({
          id: tablesNodeId,
          label: "* PROTECTED TABLES",
          layer: "mart",
          resource_type: "all_tables",
          subtitle: `${tableCount} TABLES (FULL ACCESS)`,
        });
        edges.push({
          source: bypassId,
          target: tablesNodeId,
        });
      } else if (profile.role.name === "dbt_user") {
        // dbt_user is table owner / pipeline executor
        const ownerId = "rls.table_owner";
        nodes.push({
          id: ownerId,
          label: "Table Owner",
          layer: "seed",
          resource_type: "bypass",
          subtitle: "BYPASS RLS",
        });
        edges.push({
          source: martParent,
          target: ownerId,
        });
        const tablesNodeId = "tables.table_owner";
        nodes.push({
          id: tablesNodeId,
          label: "* PROTECTED TABLES",
          layer: "mart",
          resource_type: "all_tables",
          subtitle: `${tableCount} TABLES (OWNER)`,
        });
        edges.push({
          source: ownerId,
          target: tablesNodeId,
        });
      } else {
        // Role with mart access but no entity mapping (sees 0 rows unless assigned)
        const unassignedId = "rls.unassigned";
        nodes.push({
          id: unassignedId,
          label: "No Scope",
          layer: "seed",
          resource_type: "entity_scope",
          subtitle: "UNASSIGNED (0 ROWS)",
        });
        edges.push({
          source: martParent,
          target: unassignedId,
        });
        const tablesNodeId = "tables.unassigned";
        nodes.push({
          id: tablesNodeId,
          label: "* PROTECTED TABLES",
          layer: "mart",
          resource_type: "all_tables",
          subtitle: "0 ROWS VISIBLE",
        });
        edges.push({
          source: unassignedId,
          target: tablesNodeId,
        });
      }
    }

    return {
      nodes,
      edges,
      origin: "manifest",
    };
  }, [profile]);

  // Handlers
  const handleDeleteUser = async () => {
    if (!roleToDelete) return;
    try {
      await deletePgUser(roleToDelete.name);
      showToast(`User '${roleToDelete.name}' dropped successfully.`, "success");
      const deletedName = roleToDelete.name;
      setRoleToDelete(null);
      refreshAll();
      if (selectedUsername === deletedName) {
        const remaining = roles.filter((r) => r.name !== deletedName);
        const nextCustom = remaining.find((r) => !r.is_system);
        setSelectedUsername(nextCustom ? nextCustom.name : remaining[0]?.name ?? null);
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to delete user.", "error");
    }
  };

  const handleGrantEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUsername) return;
    const finalCode = (customEntityCode.trim() || selectedEntityCode).trim().toUpperCase();
    if (!finalCode) {
      showToast("Please specify or select an entity code.", "error");
      return;
    }

    setIsGrantingRls(true);
    try {
      await grantRlsMapping({
        username: selectedUsername,
        entity_code: finalCode,
        access_role: rlsRole,
        notes: rlsNotes || "Studio grant",
      });
      showToast(`Granted RLS access to entity ${finalCode}.`, "success");
      setShowAddRls(false);
      setCustomEntityCode("");
      setSelectedEntityCode("");
      setRlsNotes("");
      queryClient.invalidateQueries({ queryKey: ["access", "profile", selectedUsername] });
      queryClient.invalidateQueries({ queryKey: accessKeys.all });
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to grant RLS scope.", "error");
    } finally {
      setIsGrantingRls(false);
    }
  };

  const handleConfirmRevokeEntity = async () => {
    if (!selectedUsername || !entityToRevoke) return;
    try {
      await revokeRlsMapping(selectedUsername, entityToRevoke);
      showToast(`Revoked RLS access to ${entityToRevoke}.`, "success");
      queryClient.invalidateQueries({ queryKey: ["access", "profile", selectedUsername] });
      queryClient.invalidateQueries({ queryKey: accessKeys.all });
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to revoke RLS scope.", "error");
    } finally {
      setEntityToRevoke(null);
    }
  };

  const handleTerminateSession = async (pid: number) => {
    setTerminatingPid(pid);
    try {
      await terminateSession(pid);
      showToast(`Session PID ${pid} terminated.`, "success");
      if (selectedUsername) {
        queryClient.invalidateQueries({ queryKey: ["access", "profile", selectedUsername] });
      }
      queryClient.invalidateQueries({ queryKey: accessKeys.all });
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to terminate session.", "error");
    } finally {
      setTerminatingPid(null);
    }
  };

  const studioTabs: TabItem[] = useMemo(
    () => [
      {
        id: "rls",
        label: "RLS Scope Entitlements",
        count: profile?.rls_mappings.length ?? 0,
      },
      {
        id: "sessions",
        label: "Active Sessions",
        count: profile?.active_sessions.length ?? 0,
      },
    ],
    [profile]
  );

  return (
    <div className="flex h-screen-minus-topbar overflow-hidden">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed top-4 right-4 z-50 rounded-md border px-3 py-2 font-mono text-xs shadow-lg transition-all ${
            toastMessage.type === "success"
              ? "border-emerald-500/30 bg-surface text-emerald-400"
              : toastMessage.type === "error"
              ? "border-red-500/30 bg-surface text-red-400"
              : "border-border bg-surface text-text-primary"
          }`}
        >
          {toastMessage.text}
        </div>
      )}

      {/* 1. LEFT TREE PANEL (Exact dbt & Pipelines standard) */}
      <aside
        style={{ width: isSidebarCollapsed ? undefined : `${sidebarWidth}px` }}
        className={`shrink-0 border-r border-border bg-surface flex-col h-full select-none relative ${
          isSidebarCollapsed ? "hidden" : "hidden md:flex"
        } ${isResizingSidebar ? "transition-none" : "transition-width duration-75"}`}
      >
        <div className="flex flex-col gap-4 overflow-y-auto p-4 flex-1">
          {/* Search Box */}
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search roles..."
              className="w-full rounded-md border border-border bg-bg-app py-2 pl-8 pr-2.5 text-13 text-text-primary placeholder:text-text-disabled focus:border-primary focus:bg-surface focus:outline-none"
            />
          </div>

          {/* Section Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} className="text-primary shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold text-text-primary whitespace-nowrap">Access Studio</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={refreshAll}
                aria-label="Refresh"
                className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
              >
                <RefreshCw
                  size={14}
                  className={identitiesQuery.isFetching ? "animate-spin" : ""}
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                id="btn-access-collapse-sidebar"
                onClick={toggleSidebarCollapse}
                aria-label="Collapse roles panel"
                title="Collapse roles panel"
                className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
              >
                <PanelLeft size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Subheader ROLES & IDENTITIES with + New Button */}
          <div className="mb-1.5 flex items-center justify-between border-b border-border px-2 pb-2">
            <span className="text-2xs font-bold uppercase tracking-wider text-text-secondary">
              ROLES &amp; IDENTITIES
            </span>
            <button
              type="button"
              id="new-user-btn"
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-primary transition-colors cursor-pointer"
            >
              <Plus size={16} aria-hidden="true" />
              <span>New</span>
            </button>
          </div>

          {/* Collapsible Groups: CUSTOM USERS & SYSTEM ROLES */}
          <div className="space-y-3">
            {/* Group 1: CUSTOM USERS */}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => setIsCustomExpanded((prev) => !prev)}
                className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary hover:bg-bg/50 cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  {isCustomExpanded || Boolean(searchQuery.trim()) ? (
                    <ChevronDown size={14} className="text-text-secondary shrink-0" />
                  ) : (
                    <ChevronRight size={14} className="text-text-secondary shrink-0" />
                  )}
                  <User size={14} className="text-text-secondary shrink-0" aria-hidden="true" />
                  <span>CUSTOM USERS</span>
                </div>
                <span className="text-3xs font-mono font-normal text-text-disabled">
                  {filteredCustomUsers.length}
                </span>
              </button>

              {(isCustomExpanded || Boolean(searchQuery.trim())) && (
                <ul className="space-y-0.5 pl-3">
                  {filteredCustomUsers.length === 0 ? (
                    <li className="px-2.5 py-1.5 text-xs text-text-disabled italic">No custom users</li>
                  ) : (
                    filteredCustomUsers.map((role) => {
                      const isSelected = selectedUsername === role.name;
                      return (
                        <li key={role.name}>
                          <button
                            type="button"
                            onClick={() => setSelectedUsername(role.name)}
                            className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-13 transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-primary-light font-semibold text-primary"
                                : "text-text-secondary hover:bg-bg hover:text-text-primary"
                            }`}
                          >
                            <div className="flex items-center gap-2 truncate">
                              <span
                                className={`size-1.5 rounded-full shrink-0 ${
                                  role.connection_count > 0 ? "bg-emerald-500 animate-pulse" : "bg-text-muted/40"
                                }`}
                              />
                              <span className={`truncate font-normal ${isSelected ? "font-semibold text-primary" : "text-text-primary"}`}>
                                {role.name}
                              </span>
                            </div>
                            {role.connection_count > 0 && (
                              <span className="text-3xs font-mono text-emerald-500 shrink-0">
                                {role.connection_count}
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              )}
            </div>

            {/* Group 2: SYSTEM ROLES */}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => setIsSystemExpanded((prev) => !prev)}
                className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary hover:bg-bg/50 cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  {isSystemExpanded || Boolean(searchQuery.trim()) ? (
                    <ChevronDown size={14} className="text-text-secondary shrink-0" />
                  ) : (
                    <ChevronRight size={14} className="text-text-secondary shrink-0" />
                  )}
                  <Shield size={14} className="text-text-secondary shrink-0" aria-hidden="true" />
                  <span>SYSTEM ROLES</span>
                </div>
                <span className="text-3xs font-mono font-normal text-text-disabled">
                  {filteredSystemRoles.length}
                </span>
              </button>

              {(isSystemExpanded || Boolean(searchQuery.trim())) && (
                <ul className="space-y-0.5 pl-3">
                  {filteredSystemRoles.length === 0 ? (
                    <li className="px-2.5 py-1.5 text-xs text-text-disabled italic">No system roles</li>
                  ) : (
                    filteredSystemRoles.map((role) => {
                      const isSelected = selectedUsername === role.name;
                      return (
                        <li key={role.name}>
                          <button
                            type="button"
                            onClick={() => setSelectedUsername(role.name)}
                            className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-13 transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-primary-light font-semibold text-primary"
                                : "text-text-secondary hover:bg-bg hover:text-text-primary"
                            }`}
                          >
                            <div className="flex items-center gap-2 truncate">
                              <span
                                className={`size-1.5 rounded-full shrink-0 ${
                                  role.connection_count > 0 ? "bg-emerald-500 animate-pulse" : "bg-text-muted/40"
                                }`}
                              />
                              <span className={`truncate font-normal ${isSelected ? "font-semibold text-primary" : "text-text-primary"}`}>
                                {role.name}
                              </span>
                            </div>
                            <span className="text-4xs font-mono text-text-muted border border-border rounded px-1 shrink-0">
                              SYS
                            </span>
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              )}
            </div>
          </div>
        </div>

        {/* Bottom: Sessions Footer */}
        <div className="border-t border-border flex flex-col shrink-0 bg-surface">
          <div className="flex items-center justify-between px-3 py-2 border-b border-border/70 bg-bg/40">
            <button
              type="button"
              onClick={() => setShowSessionsDialog(true)}
              className="flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wider text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
            >
              <Activity size={13} className="text-primary shrink-0" />
              <span>Live Sessions</span>
              <span className="text-3xs font-mono font-normal px-1 py-0.2 rounded bg-bg text-text-secondary border border-border">
                {activeSessionsCount}
              </span>
            </button>
            <button
              type="button"
              onClick={refreshAll}
              className="size-5 flex items-center justify-center rounded text-text-secondary hover:text-text-primary hover:bg-bg transition-colors cursor-pointer"
              title="Refresh access data"
            >
              <RefreshCw size={11} className={identitiesQuery.isFetching ? "animate-spin" : ""} />
            </button>
          </div>
        </div>
        <SidebarResizeHandle
          onMouseDown={handleStartResize}
          onDoubleClick={handleResetWidth}
        />
      </aside>

      {/* 2. RIGHT MAIN AREA: Lineage Graph + Detail Tabs (Exact dbt style) */}
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-6">
        <AccessState
          isLoading={identitiesQuery.isLoading || (Boolean(selectedUsername) && profileQuery.isLoading && !profile)}
          error={identitiesQuery.error || profileQuery.error}
          onRetry={() => {
            identitiesQuery.refetch();
            if (selectedUsername) profileQuery.refetch();
          }}
          isEmpty={roles.length === 0}
          emptyTitle="No database identities found"
          emptyDescription="There are currently no database roles or users in the PostgreSQL cluster."
        >
          {profile ? (
            <>
              {/* LINEAGE GRAPH CONTAINER (Exact dbt & pipelines standard) */}
              {showLineage && (
                <div className="rounded-2xl border border-border bg-surface overflow-hidden shadow-xs">
                  <LineageGraph
                    data={lineageData}
                    direction="TB"
                    animatedEdges={true}
                    selectedNodeId={selectedLineageNodeId}
                    onSelectNode={(nodeId) => setSelectedLineageNodeId(nodeId)}
                    height={isLineageExpanded ? 520 : 340}
                    isExpanded={isLineageExpanded}
                    onToggleExpand={() => setIsLineageExpanded((prev) => !prev)}
                  />
                </div>
              )}

              {/* USER DETAIL SECTION (Below LineageGraph, exact dbt model style) */}
              <div className="space-y-4">
                {/* Header with Breadcrumb, Title and Action Toolbar */}
                <div className="flex flex-col gap-3.5 xl:flex-row xl:items-start xl:justify-between border-b border-border pb-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    {/* Breadcrumb Header */}
                    <div className="flex items-center gap-1.5 text-13 text-text-secondary">
                      {isSidebarCollapsed && (
                        <button
                          type="button"
                          id="btn-access-expand-sidebar"
                          onClick={toggleSidebarCollapse}
                          title="Expand roles panel"
                          aria-label="Expand roles panel"
                          className="hidden md:flex size-6 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-light transition-colors cursor-pointer mr-1"
                        >
                          <PanelLeft size={14} />
                        </button>
                      )}
                      <span>postgres</span>
                      <span>/</span>
                      <span className="text-text-secondary font-medium">access</span>
                      <span>/</span>
                      <span className="font-semibold text-text-primary font-mono">
                        {profile.role.name}
                      </span>
                    </div>

                    {/* Title Row */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <User size={20} className="shrink-0 text-text-primary" aria-hidden="true" />
                      <h1 className="text-xl font-bold tracking-tight text-text-primary font-mono break-all">
                        {profile.role.name}
                      </h1>
                      <span className="rounded border border-border bg-surface px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-text-secondary">
                        {profile.role.is_system ? "SYSTEM ROLE" : "CUSTOM USER"}
                      </span>
                      <StatusBadge
                        status={profile.role.can_login ? "success" : "default"}
                        label={profile.role.can_login ? "Login Enabled" : "Login Disabled"}
                      />
                    </div>

                    {/* Subtitle Info */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary pt-0.5">
                      <span>
                        Inherited Group:{" "}
                        <span className="font-mono font-medium text-text-primary">
                          {profile.role.member_of.join(", ") || "Direct"}
                        </span>
                      </span>
                      <span>
                        Expires:{" "}
                        <span className="font-mono font-medium text-text-primary">
                          {profile.role.valid_until
                            ? new Date(profile.role.valid_until).toLocaleDateString("en-US")
                            : "Never"}
                        </span>
                      </span>
                      <span>
                        Active Sessions:{" "}
                        <span className="font-mono font-medium text-text-primary">
                          {profile.active_sessions.length}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Action Toolbar on Header: Toggle Lineage, Run Simulator, Dropdown Menu */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setShowLineage((prev) => !prev)}
                      className="flex items-center gap-1.5 text-text-secondary"
                      title="Toggle Lineage Graph"
                    >
                      <GitBranch size={14} aria-hidden="true" />
                      <span>{showLineage ? "Hide Lineage" : "Show Lineage"}</span>
                    </Button>


                    <DropdownMenu
                      items={[
                        {
                          label: "Terminate All Sessions",
                          icon: <Activity size={14} aria-hidden="true" />,
                          disabled: profile.active_sessions.length === 0,
                          onClick: async () => {
                            for (const s of profile.active_sessions) {
                              await terminateSession(s.pid);
                            }
                            refreshAll();
                          },
                        },
                        ...(!profile.role.is_system
                          ? [
                              {
                                label: "Drop User",
                                icon: <Trash2 size={14} aria-hidden="true" />,
                                danger: true,
                                onClick: () => setRoleToDelete(profile.role),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </div>
                </div>

                {/* Underline Tabs Navigation */}
                <Tabs
                  tabs={studioTabs}
                  activeTab={activeTab}
                  onChange={setActiveTab}
                  ariaLabel="Access Studio tabs"
                />

                {/* Tab 2: RLS Scope Entitlements */}
                {activeTab === "rls" && (
                  <div className="rounded-xl border border-border bg-surface shadow-xs p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
                      <div>
                        <h3 className="text-sm font-semibold text-text-primary">
                          Row-Level Security Scope Entitlements
                        </h3>
                        <p className="text-xs text-text-secondary mt-0.5">
                          User queries on protected mart tables are restricted to rows matching these operating entities.
                        </p>
                      </div>

                      <Button
                        size="sm"
                        onClick={() => setShowAddRls((prev) => !prev)}
                        className="gap-1 text-xs h-8"
                      >
                        <Plus size={14} />
                        <span>Grant Entity Scope</span>
                      </Button>
                    </div>

                    {/* Inline Add RLS Form */}
                    {showAddRls && (
                      <form id="inline-rls-form" onSubmit={handleGrantEntity} className="rounded-lg border border-border bg-bg/50 p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-text-primary">
                            Grant Operating Entity:
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowAddRls(false)}
                            className="text-xs text-text-secondary hover:text-text-primary"
                          >
                            Cancel
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label htmlFor="access-directory-entity" className="text-2xs font-semibold text-text-secondary mb-1 block">
                              Directory Entity:
                            </label>
                            <select
                              id="access-directory-entity"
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
                            <label htmlFor="access-custom-entity" className="text-2xs font-semibold text-text-secondary mb-1 block">
                              Or Custom Code (JIT):
                            </label>
                            <Input
                              id="access-custom-entity"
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
                            <label htmlFor="access-rls-role" className="text-2xs font-semibold text-text-secondary mb-1 block">
                              Access Role:
                            </label>
                            <select
                              id="access-rls-role"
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
                          <Button
                            type="submit"
                            size="sm"
                            disabled={isGrantingRls}
                            className="h-8 text-xs shrink-0"
                          >
                            {isGrantingRls ? "Saving..." : "Confirm Grant"}
                          </Button>
                        </div>
                      </form>
                    )}

                    {/* Entities Table */}
                    {profile.rls_mappings.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-text-secondary">
                        No operating entities are mapped to this user. Queries against protected tables will return 0 rows.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-border">
                        <table className="w-full border-separate border-spacing-0 text-left text-xs">
                          <thead className="bg-surface-light text-text-muted">
                            <tr>
                              <th className="w-8 border-b border-border pl-3 pr-1 py-2 text-2xs font-semibold uppercase tracking-wider"></th>
                              <th className="border-b border-border px-3 py-2 text-2xs font-semibold uppercase tracking-wider">
                                ENTITY CODE
                              </th>
                              <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider">
                                ENTITY NAME
                              </th>
                              <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider">
                                ACCESS ROLE
                              </th>
                              <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider">
                                VALID UNTIL
                              </th>
                              <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider">
                                NOTES
                              </th>
                              <th className="border-b border-border px-4 py-2 text-2xs font-semibold uppercase tracking-wider text-right">
                                ACTIONS
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60 bg-surface">
                            {profile.rls_mappings.map((m) => {
                              const isExpanded = expandedEntities.has(m.entity_code);
                              return (
                                <Fragment key={m.entity_code}>
                                  <tr
                                    onClick={() => toggleEntityExpanded(m.entity_code)}
                                    className="hover:bg-surface-hover/40 transition-colors cursor-pointer select-none group"
                                  >
                                    <td className="pl-3 pr-1 py-2 text-text-muted group-hover:text-primary transition-colors">
                                      {isExpanded ? (
                                        <ChevronDown size={14} className="text-primary transition-transform" />
                                      ) : (
                                        <ChevronRight size={14} className="transition-transform" />
                                      )}
                                    </td>
                                    <td className="px-3 py-2 font-mono font-semibold text-text-primary flex items-center gap-1.5">
                                      <Building2 size={13} className="text-text-muted" />
                                      <span>{m.entity_code}</span>
                                    </td>
                                    <td className="px-4 py-2 text-text-secondary">
                                      {m.entity_name || m.entity_code}
                                    </td>
                                    <td className="px-4 py-2 font-mono text-2xs">
                                      <span className="rounded border border-border bg-surface-light px-1.5 py-0.5 capitalize text-text-secondary">
                                        {m.access_role}
                                      </span>
                                    </td>
                                    <td className="px-4 py-2 text-text-secondary text-2xs font-mono">
                                      {m.valid_to ? new Date(m.valid_to).toLocaleDateString("en-US") : "Never"}
                                    </td>
                                    <td className="px-4 py-2 text-text-secondary text-2xs truncate max-w-xs">
                                      {m.notes || "—"}
                                    </td>
                                    <td className="px-4 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                                      <button
                                        type="button"
                                        onClick={() => setEntityToRevoke(m.entity_code)}
                                        className="text-text-secondary hover:text-red-400 p-1 rounded transition-colors"
                                        title="Revoke entity scope"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </td>
                                  </tr>
                                  {isExpanded && (
                                    <tr className="bg-bg/40 border-b border-border/60">
                                      <td colSpan={7} className="px-5 py-3">
                                        <div className="rounded-lg border border-border bg-surface p-3 space-y-2.5 shadow-2xs">
                                          <div className="flex items-center justify-between text-2xs">
                                            <span className="font-semibold text-text-primary flex items-center gap-1.5">
                                              <ShieldCheck size={13} className="text-warning" />
                                              Governed Mart Tables for {m.entity_code} ({profile.protected_tables.length})
                                            </span>
                                            <span className="font-mono text-3xs bg-warning/10 text-warning px-1.5 py-0.5 rounded font-medium border border-warning/20">
                                              Policy: p_entity_isolation
                                            </span>
                                          </div>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                            {profile.protected_tables.map((tbl) => (
                                              <div
                                                key={tbl.table_name}
                                                className="flex items-center justify-between p-2 rounded-md border border-border/70 bg-surface-light text-xs font-mono"
                                              >
                                                <div className="flex items-center gap-1.5 min-w-0">
                                                  <Table2 size={13} className="text-primary shrink-0" />
                                                  <span className="truncate text-text-primary" title={tbl.table_name}>
                                                    {tbl.table_name}
                                                  </span>
                                                </div>
                                                <span className="text-3xs uppercase font-semibold text-success shrink-0 bg-success/10 px-1 py-0.5 rounded ml-1">
                                                  Active
                                                </span>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      </td>
                                    </tr>
                                  )}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}

                  </div>
                )}

                {/* Tab 4: Active Sessions */}
                {activeTab === "sessions" && (
                  <div className="rounded-xl border border-border bg-surface shadow-xs p-5 space-y-4">
                    <div className="flex items-center justify-between border-b border-border/60 pb-3">
                      <div>
                        <h3 className="text-sm font-semibold text-text-primary">
                          Live Client Connections
                        </h3>
                        <p className="text-xs text-text-secondary mt-0.5">
                          Open PostgreSQL backend connections for user{" "}
                          <strong className="font-mono text-text-primary">{profile.role.name}</strong>.
                        </p>
                      </div>
                    </div>

                    {profile.active_sessions.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-text-secondary">
                No active connections open for user &apos;{profile.role.name}&apos;.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-border">
                        <table className="w-full border-separate border-spacing-0 text-left font-mono text-xs">
                          <thead className="bg-surface-light text-text-muted text-2xs">
                            <tr>
                              <th className="border-b border-border px-3 py-2 font-semibold">PID</th>
                              <th className="border-b border-border px-3 py-2 font-semibold">APPLICATION</th>
                              <th className="border-b border-border px-3 py-2 font-semibold">CLIENT IP</th>
                              <th className="border-b border-border px-3 py-2 font-semibold">STATE</th>
                              <th className="border-b border-border px-3 py-2 font-semibold">STARTED</th>
                              <th className="border-b border-border px-3 py-2 font-semibold text-right">ACTION</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60 bg-surface text-2xs">
                            {profile.active_sessions.map((sess) => (
                              <tr key={sess.pid} className="hover:bg-surface-hover/30 transition-colors">
                                <td className="px-3 py-2 font-semibold text-text-primary">{sess.pid}</td>
                                <td className="px-3 py-2 text-text-secondary">{sess.application_name || "psql"}</td>
                                <td className="px-3 py-2 text-text-muted">{sess.client_addr || "local/unix"}</td>
                                <td className="px-3 py-2">
                                  <span className="inline-flex items-center gap-1 text-emerald-400">
                                    <span className="size-1 rounded-full bg-emerald-500 animate-pulse" />
                                    <span>{sess.state || "active"}</span>
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-text-muted">
                                  {sess.query_start ? new Date(sess.query_start).toLocaleTimeString() : "—"}
                                </td>
                                <td className="px-3 py-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleTerminateSession(sess.pid)}
                                    disabled={terminatingPid === sess.pid}
                                    className="px-2 py-0.5 rounded border border-border bg-surface text-text-muted hover:text-red-400 hover:border-red-500/30 transition-colors cursor-pointer"
                                  >
                                    {terminatingPid === sess.pid ? "Terminating..." : "Terminate"}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex h-full min-h-empty-state flex-col items-center justify-center text-center p-8">
              <div className="flex size-14 items-center justify-center rounded-2xl bg-surface border border-border shadow-xs mb-4">
                <Shield size={28} className="text-primary" />
              </div>
              <h1 className="text-xl font-bold tracking-tight text-text-primary mb-1">
                Access Governance Studio
              </h1>
              <p className="text-xs text-text-secondary max-w-sm mb-4">
                Manage PostgreSQL users, fine-grained layer privileges, and Row-Level Security (RLS) entity scopes.
              </p>
              <p className="text-2xs text-text-disabled">
                Select a role from the catalog on the left to inspect its security topology.
              </p>
            </div>
          )}
        </AccessState>
      </main>

      {/* Unified Modals & Dialogs */}
      <CreateUserUnifiedModal
        isOpen={showCreateModal}
        onClose={() => {
          setShowCreateModal(false);
          setAiPrefillUsername("");
          setAiPrefillValidUntil(null);
          setAiPrefillBaseRole("bi_user");
        }}
        entities={entities}
        initialUsername={aiPrefillUsername}
        initialValidUntil={aiPrefillValidUntil}
        initialBaseRole={aiPrefillBaseRole}
        onSuccess={(created) => {
          refreshAll();
          if (created?.name) {
            setSelectedUsername(created.name);
          }
        }}
      />

      <ActiveSessionsDialog
        isOpen={showSessionsDialog}
        onClose={() => setShowSessionsDialog(false)}
      />

      {roleToDelete && (
        <ConfirmDangerDialog
          isOpen={Boolean(roleToDelete)}
          onClose={() => setRoleToDelete(null)}
          onConfirm={handleDeleteUser}
          title={`Confirm Drop of User "${roleToDelete.name}"`}
          description={`Are you sure you want to permanently drop database user "${roleToDelete.name}"? Active connections will be terminated and RLS entity mappings will be deleted.`}
          expectedInput={roleToDelete.name}
          confirmLabel="Drop Database User"
          cancelLabel="Cancel"
        />
      )}

      {entityToRevoke && (
        <ConfirmDangerDialog
          isOpen={Boolean(entityToRevoke)}
          onClose={() => setEntityToRevoke(null)}
          onConfirm={handleConfirmRevokeEntity}
          title={`Revoke RLS Access: ${entityToRevoke}`}
          description={`Are you sure you want to revoke RLS access to entity '${entityToRevoke}' for user '${selectedUsername}'?`}
          confirmLabel="Revoke Scope"
          cancelLabel="Cancel"
        />
      )}
    </div>
  );
}

export default function AccessPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen-minus-topbar items-center justify-center bg-bg-app">
          <div className="flex flex-col items-center gap-2 text-text-secondary">
            <RefreshCw className="size-5 animate-spin" />
            <span className="text-xs">Loading Access Studio...</span>
          </div>
        </div>
      }
    >
      <AccessStudioContent />
    </Suspense>
  );
}
