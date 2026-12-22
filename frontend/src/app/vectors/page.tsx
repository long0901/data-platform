"use client";

import { useCallback, useState, useEffect, Suspense, useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ScanSearch,
  Sparkles,
  RefreshCw,
  Sliders,
  ExternalLink,
  History,
  FileCode,
  Table2,
  Database,
  Activity,
  CheckCircle2,
  Trash2,
  AlertTriangle,
  PanelLeft,
} from "lucide-react";
import { useTreePanelCollapse } from "@/shared/lib/persistence";
import { MasterDetailLayout } from "@/components/layout/MasterDetailLayout";
import { MasterTreeSidebar } from "@/components/layout/MasterTreeSidebar";
import { ResourceDetailHeader } from "@/components/layout/ResourceDetailHeader";
import { ResourceTabs, TabItem } from "@/components/layout/ResourceTabs";
import { Button } from "@/components/ui/Button";
import { DropdownMenu } from "@/components/ui/overlays/DropdownMenu";
import { Modal } from "@/components/ui/overlays/Modal";
import { useToast } from "@/components/ui/overlays/Toast";
import {
  VectorSearchResultItem,
  apiSearchVectorRelation,
  apiListVectorProfiles,
  apiGetVectorProfileStatus,
  apiTriggerVectorProfileSync,
  apiDeleteVectorProfilePlan,
  apiApply,
  VectorProfile,
} from "@/lib/api";
import { pgVectorRelations, PgVectorRelation } from "@/lib/pgApi";
import { EnableVectorSearchModal } from "@/components/vectors/EnableVectorSearchModal";
import { VectorSearchPlayground } from "@/components/vectors/VectorSearchPlayground";
import { VectorOverviewTab } from "@/components/vectors/VectorOverviewTab";
import { VectorSyncHistoryTab } from "@/components/vectors/VectorSyncHistoryTab";
import { VectorSchemaTab } from "@/components/vectors/VectorSchemaTab";
import { VectorYamlTab } from "@/components/vectors/VectorYamlTab";
import {
  onSpotlightVectorTarget,
  onExecuteVectorSearch,
  onAuditVectorHnsw,
  onPrefillVectorProfile,
} from "@/lib/platformCopilotBus";

type VectorTabKey = "search" | "overview" | "schema" | "history" | "yaml";

const DETAIL_TABS: TabItem<VectorTabKey>[] = [
  { key: "search", label: "Search Playground", icon: Sparkles },
  { key: "overview", label: "Overview & Coverage", icon: Activity },
  { key: "schema", label: "Schema & Index", icon: Table2 },
  { key: "history", label: "Sync History", icon: History },
  { key: "yaml", label: "Profile YAML", icon: FileCode },
];

function VectorsPageContent() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const router = useRouter();

  const urlTarget = searchParams.get("target") || searchParams.get("collection") || "";
  const urlTab = (searchParams.get("tab") as VectorTabKey) || "search";
  const urlQuery = searchParams.get("q") || "";

  const [selectedTarget, setSelectedTarget] = useState<string>(urlTarget);
  const [activeTab, setActiveTab] = useState<VectorTabKey>(urlTab);
  const [sidebarSearch, setSidebarSearch] = useState<string>("");
  const [searchPrompt, setSearchPrompt] = useState<string>(urlQuery);
  const [distanceMetric, setDistanceMetric] = useState<"cosine" | "l2" | "inner_product">("cosine");
  const [topK, setTopK] = useState<number>(5);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchResults, setSearchResults] = useState<VectorSearchResultItem[] | null>(null);
  const [searchMeta, setSearchMeta] = useState<{
    executionTimeMs: number;
    dimensions: number;
    metric: string;
    model: string;
    index_accelerated?: boolean;
    index_warning?: string | null;
  } | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [showWizard, setShowWizard] = useState<boolean>(false);
  const [wizardRelation, setWizardRelation] = useState<string | undefined>(undefined);
  const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);
  const [deletePolicy, setDeletePolicy] = useState<"bundle_only" | "drop_index" | "drop_all">("bundle_only");
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const { isCollapsed: isSidebarCollapsed, toggleCollapse: toggleSidebarCollapse } =
    useTreePanelCollapse("dp_vectors_sidebar_collapsed");

  // Fetch vector relations from PostgreSQL catalog
  const {
    data: vectorRelations = [],
    isLoading: relationsLoading,
    refetch: refetchRelations,
    isFetching: relationsFetching,
  } = useQuery({
    queryKey: ["pg", "vector-relations"],
    queryFn: ({ signal }) => pgVectorRelations(signal),
  });

  const relationKey = (relation: PgVectorRelation) =>
    `${relation.relation_schema}.${relation.relation_name}.${relation.embedding_column}`;

  const activeRelation = useMemo(() => {
    if (!vectorRelations.length || !selectedTarget) return null;
    return vectorRelations.find((r) => relationKey(r) === selectedTarget) || null;
  }, [vectorRelations, selectedTarget]);

  // Keep selectedTarget synced
  useEffect(() => {
    if (activeRelation && selectedTarget !== relationKey(activeRelation)) {
      setSelectedTarget(relationKey(activeRelation));
    }
  }, [activeRelation, selectedTarget]);

  // Fetch vector profiles from workspace
  const { data: vectorProfilesData, refetch: refetchProfiles, isFetching: profilesFetching } = useQuery({
    queryKey: ["vectors", "profiles"],
    queryFn: ({ signal }) => apiListVectorProfiles(signal),
  });
  const vectorProfiles = useMemo(() => vectorProfilesData?.items || [], [vectorProfilesData?.items]);

  const activeRelationStr = activeRelation
    ? `${activeRelation.relation_schema}.${activeRelation.relation_name}`
    : "";
  const matchingProfile = vectorProfiles.find((p) => p.spec.relation === activeRelationStr);

  // Dynamic Profile Health & Status
  const { data: profileStatus, refetch: refetchProfileStatus } = useQuery({
    queryKey: ["vectors", "profile-status", matchingProfile?.name],
    queryFn: ({ signal }) => apiGetVectorProfileStatus(matchingProfile!.name, signal),
    enabled: !!matchingProfile,
  });

  const handleSelectTarget = (key: string) => {
    setSelectedTarget(key);
    setSearchResults(null);
    setSearchMeta(null);
    const params = new URLSearchParams(searchParams.toString());
    params.set("target", key);
    router.replace(`/vectors?${params.toString()}`);
  };

  const handleTabChange = (tab: VectorTabKey) => {
    setActiveTab(tab);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`/vectors?${params.toString()}`);
  };

  const handleRefreshAll = async () => {
    await Promise.all([refetchRelations(), refetchProfiles(), refetchProfileStatus()]);
    showToast("Refreshed vector tables catalog", "info");
  };

  const handleSearch = useCallback(async (
    targetOverride?: PgVectorRelation,
    promptOverride?: string,
    metricOverride?: "cosine" | "l2" | "inner_product",
    topKOverride?: number
  ) => {
    const rel = targetOverride || activeRelation;
    const query = promptOverride !== undefined ? promptOverride : searchPrompt;
    const metric = metricOverride || distanceMetric;
    const limit = topKOverride || topK;

    if (!rel || !query.trim()) return;

    setIsSearching(true);
    const startTime = performance.now();
    try {
      const resp = await apiSearchVectorRelation({
        relation_schema: rel.relation_schema,
        relation_name: rel.relation_name,
        embedding_column: rel.embedding_column,
        id_column: rel.id_column || "id",
        content_columns: matchingProfile?.spec?.content_columns || ["*"],
        query: query,
        top_k: limit,
        distance_metric: metric,
      });

      const latency = Math.round(performance.now() - startTime);
      setSearchResults(resp.results || []);
      setSearchMeta({
        executionTimeMs: latency,
        dimensions: resp.dimensions || rel.dimensions || 384,
        metric: metric,
        model: resp.embedding_model || matchingProfile?.spec?.embedding_model || "all-MiniLM-L6-v2",
        index_accelerated: resp.index_accelerated,
        index_warning: resp.index_warning,
      });

      if ((resp.results || []).length === 0) {
        showToast("No matching embeddings found for query.", "info");
      }
    } catch (err: any) {
      showToast(err.message || "Vector search query failed", "error");
    } finally {
      setIsSearching(false);
    }
  }, [activeRelation, distanceMetric, matchingProfile, searchPrompt, showToast, topK]);

  const findMatchingRelation = useCallback((target: string): PgVectorRelation | undefined => {
    if (!target) return undefined;
    const t = target.trim().toLowerCase();
    return vectorRelations.find((r) => {
      const fullKey = relationKey(r).toLowerCase();
      const schemaRel = `${r.relation_schema}.${r.relation_name}`.toLowerCase();
      const relOnly = r.relation_name.toLowerCase();
      return (
        fullKey === t ||
        schemaRel === t ||
        relOnly === t ||
        t.endsWith(`.${relOnly}`) ||
        t.startsWith(`${relOnly}.`)
      );
    });
  }, [vectorRelations]);

  // Platform Copilot Event Bus Listeners with Fail-Fast Target Guardrail
  useEffect(() => {
    const unsubSpotlight = onSpotlightVectorTarget((payload) => {
      const foundRel = findMatchingRelation(payload.target);
      if (!foundRel) {
        showToast(`Notice: Vector relation '${payload.target}' not found.`, "error");
        return;
      }

      setSelectedTarget(relationKey(foundRel));
      if (payload.targetTab) {
        setActiveTab(payload.targetTab as VectorTabKey);
      }
      showToast(
        `Spotlighted vector relation '${foundRel.relation_schema}.${foundRel.relation_name}'`,
        "info"
      );
    });

    const unsubSearch = onExecuteVectorSearch((payload) => {
      const foundRel = findMatchingRelation(payload.target);
      if (!foundRel) {
        showToast(`Notice: Vector relation '${payload.target}' not found.`, "error");
        return;
      }

      const metric = (payload.metric as any) || distanceMetric;
      const limit = payload.topK || topK;

      setSelectedTarget(relationKey(foundRel));
      setActiveTab("search");
      setSearchPrompt(payload.query);
      if (payload.metric) setDistanceMetric(metric);
      if (payload.topK) setTopK(limit);

      showToast(`Executing semantic similarity search on '${foundRel.relation_name}'...`, "info");
      handleSearch(foundRel, payload.query, metric, limit);
    });

    const unsubHnsw = onAuditVectorHnsw((payload) => {
      const foundRel = findMatchingRelation(payload.target);
      if (!foundRel) {
        showToast(`Notice: Vector relation '${payload.target}' not found.`, "error");
        return;
      }

      setSelectedTarget(relationKey(foundRel));
      setActiveTab("schema");
      showToast(`Inspecting HNSW acceleration index for '${foundRel.relation_name}'`, "info");
    });

    const unsubPrefill = onPrefillVectorProfile((payload) => {
      setWizardRelation(payload.targetTable);
      setShowWizard(true);
      showToast(`Opened Vector Search Profile Wizard for '${payload.targetTable}'`, "info");
    });

    return () => {
      unsubSpotlight();
      unsubSearch();
      unsubHnsw();
      unsubPrefill();
    };
  }, [activeRelation, distanceMetric, findMatchingRelation, handleSearch, searchPrompt, showToast, topK, vectorRelations]);

  const handleSyncEmbeddings = async (mode: "changed" | "pending" | "full" = "changed") => {
    if (!matchingProfile) {
      setShowWizard(true);
      return;
    }

    setIsSyncing(true);
    try {
      const res = await apiTriggerVectorProfileSync(matchingProfile.name, {
        force_full: mode === "full",
        sync_mode: mode,
      });
      showToast(
        `Sync completed for ${matchingProfile.name}: ${res.upserted} embedded, ${res.skipped} skipped (${res.duration_ms}ms)`,
        "success"
      );
      setTimeout(() => {
        refetchProfileStatus();
        queryClient.invalidateQueries({ queryKey: ["vectors"] });
      }, 500);
    } catch (err: any) {
      showToast(err.message || "Failed to trigger sync", "error");
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDeleteProfile = async () => {
    if (!matchingProfile) return;
    setIsDeleting(true);
    try {
      const res = await apiDeleteVectorProfilePlan(matchingProfile.name, deletePolicy);
      if (res.plan_id) {
        const applyRes = await apiApply(res.plan_id, true);
        if (applyRes.errors && applyRes.errors.length > 0) {
          throw new Error(applyRes.errors.join(", "));
        }
      }
      showToast(`Removed vector profile ${matchingProfile.name}`, "success");
      setShowDeleteModal(false);
      await handleRefreshAll();
      queryClient.invalidateQueries({ queryKey: ["vectors"] });
      queryClient.invalidateQueries({ queryKey: ["pg"] });
      queryClient.invalidateQueries({ queryKey: ["workspace"] });
    } catch (err: any) {
      showToast(err?.message || "Failed to delete profile", "error");
    } finally {
      setIsDeleting(false);
    }
  };

  // Convert vector relations to MasterTreeSidebar groups (Exact dbt style)
  const sidebarGroups = useMemo(() => {
    const schemaOrder = ["raw", "staging", "dwh", "mart", "ai", "public"];
    const filtered = vectorRelations.filter((r) => {
      if (!sidebarSearch.trim()) return true;
      const q = sidebarSearch.toLowerCase();
      return (
        r.relation_name.toLowerCase().includes(q) ||
        r.relation_schema.toLowerCase().includes(q) ||
        r.embedding_column.toLowerCase().includes(q)
      );
    });

    const map: Record<string, PgVectorRelation[]> = {};
    for (const r of filtered) {
      if (!map[r.relation_schema]) map[r.relation_schema] = [];
      map[r.relation_schema].push(r);
    }

    const sortedSchemas = Object.keys(map).sort((a, b) => {
      const idxA = schemaOrder.indexOf(a);
      const idxB = schemaOrder.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });

    return sortedSchemas.map((schema) => ({
      key: schema,
      label: schema.toUpperCase(),
      items: map[schema].map((rel) => {
        const key = relationKey(rel);
        const hasProfile = vectorProfiles.some(
          (p) => p.spec.relation === `${rel.relation_schema}.${rel.relation_name}`
        );

        return {
          id: key,
          label: rel.relation_name,
          icon: Database,
          badge: hasProfile ? (
            <span
              className="size-2 rounded-full bg-success shrink-0"
              title="Auto-Sync Profile Active"
            />
          ) : undefined,
        };
      }),
    }));
  }, [vectorRelations, vectorProfiles, sidebarSearch]);

  return (
    <>
      <MasterDetailLayout
        sidebar={
          <MasterTreeSidebar
            title="Vector Search"
            icon={ScanSearch}
            searchPlaceholder="Search vector tables..."
            searchQuery={sidebarSearch}
            onSearchChange={setSidebarSearch}
            groups={sidebarGroups}
            selectedId={selectedTarget}
            onSelect={handleSelectTarget}
            onNew={() => setShowWizard(true)}
            newLabel="New"
            onRefresh={handleRefreshAll}
            isRefreshing={relationsFetching || profilesFetching}
            isLoading={relationsLoading}
            isCollapsed={isSidebarCollapsed}
            onToggleCollapse={toggleSidebarCollapse}
          />
        }
      >
        {isSidebarCollapsed && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn-vectors-expand-sidebar"
              onClick={toggleSidebarCollapse}
              title="Expand vector tables catalog"
              aria-label="Expand vector tables catalog"
              className="hidden md:flex size-7 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-light transition-colors cursor-pointer"
            >
              <PanelLeft size={16} />
            </button>
            <span className="text-xs text-text-secondary font-mono">Vector Tables</span>
          </div>
        )}
        {activeRelation ? (
          <div className="space-y-6">
            {/* 1. Header (Exact dbt Model Style) */}
            <ResourceDetailHeader
              breadcrumbs={[
                { label: "vectors" },
                { label: activeRelation.relation_schema },
                { label: activeRelation.relation_name },
              ]}
              icon={ScanSearch}
              title={`${activeRelation.relation_schema}.${activeRelation.relation_name}`}
              typeBadge={activeRelation.access_method || "PGVECTOR"}
              statusBadge={
                <div className="flex items-center gap-2">
                  {activeRelation.dimensions && (
                    <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-2xs text-text-secondary">
                      {activeRelation.dimensions} dimensions
                    </span>
                  )}
                  {matchingProfile && (
                    <span className="inline-flex items-center gap-1 rounded border border-success/30 bg-success-light px-2 py-0.5 font-mono text-2xs font-medium text-success">
                      <CheckCircle2 size={10} /> Auto-Sync Active
                    </span>
                  )}
                </div>
              }
              actions={
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      router.push(
                        `/postgres?schema=${activeRelation.relation_schema}&table=${activeRelation.relation_name}&tab=schema`
                      )
                    }
                    className="gap-1.5 text-xs text-text-secondary"
                    title="Inspect in Postgres Studio"
                  >
                    <Database size={13} />
                    <span>View in Postgres</span>
                    <ExternalLink size={11} className="text-text-disabled" />
                  </Button>

                  {matchingProfile ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleSyncEmbeddings("changed")}
                        disabled={isSyncing}
                        className="gap-1.5 text-xs"
                        title="Incremental Sync: Embeds new and modified rows"
                      >
                        <RefreshCw size={12} className={isSyncing ? "animate-spin" : ""} />
                        <span>{isSyncing ? "Syncing..." : "Sync"}</span>
                      </Button>

                      <DropdownMenu
                        items={[
                          {
                            label: "Edit Profile",
                            icon: <Sliders size={14} aria-hidden="true" />,
                            onClick: () => setShowWizard(true),
                          },
                          {
                            label: "Delete Profile",
                            icon: <Trash2 size={14} aria-hidden="true" />,
                            onClick: () => setShowDeleteModal(true),
                            danger: true,
                          },
                        ]}
                        variant="secondary"
                        ariaLabel="More profile actions"
                      />
                    </>
                  ) : (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setShowWizard(true)}
                      className="gap-1.5 text-xs"
                    >
                      <Sliders size={12} />
                      <span>Enable Auto-Sync</span>
                    </Button>
                  )}
                </>
              }
            />

            {/* 2. Unified Master-Detail Tabs Area (Exact Postgres & dbt Style) */}
            <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-2xs">
              <ResourceTabs
                tabs={DETAIL_TABS}
                activeTab={activeTab}
                onTabChange={handleTabChange}
              />
              <div className="p-6">
                {activeTab === "search" && (
                  <VectorSearchPlayground
                    activeRelation={activeRelation}
                    searchPrompt={searchPrompt}
                    onSearchPromptChange={setSearchPrompt}
                    distanceMetric={distanceMetric}
                    onDistanceMetricChange={setDistanceMetric}
                    topK={topK}
                    onTopKChange={setTopK}
                    isSearching={isSearching}
                    onSearch={handleSearch}
                    searchResults={searchResults}
                    searchMeta={searchMeta}
                    contentColumns={matchingProfile?.spec?.content_columns || []}
                  />
                )}
                {activeTab === "overview" && (
                  <VectorOverviewTab
                    activeRelation={activeRelation}
                    matchingProfile={matchingProfile}
                    profileStatus={profileStatus}
                    isSyncing={isSyncing}
                    onSync={() => handleSyncEmbeddings("changed")}
                    onOpenWizard={() => setShowWizard(true)}
                  />
                )}
                {activeTab === "schema" && (
                  <VectorSchemaTab activeRelation={activeRelation} matchingProfile={matchingProfile} />
                )}
                {activeTab === "history" && (
                  <VectorSyncHistoryTab matchingProfile={matchingProfile} />
                )}
                {activeTab === "yaml" && (
                  <VectorYamlTab
                    activeRelation={activeRelation}
                    matchingProfile={matchingProfile}
                  />
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex h-full min-h-empty-state flex-col items-center justify-center text-center p-8">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-surface border border-border shadow-xs mb-4">
              <ScanSearch size={28} className="text-primary" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-text-primary mb-1">
              pgvector Semantic Studio
            </h1>
            <p className="text-xs text-text-secondary max-w-sm mb-4">
              Inspect high-dimensional vector embeddings, configure auto-sync profiles, and test semantic similarity search.
            </p>
            <p className="text-2xs text-text-disabled mb-4">
              Select a vector relation from the catalog on the left to begin.
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowWizard(true)}
              className="gap-1.5 text-xs shadow-2xs"
            >
              <Sparkles size={13} className="text-primary" />
              <span>Enable Vector Search</span>
            </Button>
          </div>
        )}
      </MasterDetailLayout>

      {/* Enable / Edit Vector Search Modal */}
      {showWizard && (
        <EnableVectorSearchModal
          isOpen={showWizard}
          onClose={() => {
            setShowWizard(false);
            setWizardRelation(undefined);
          }}
          initialRelation={
            wizardRelation ||
            (activeRelation ? `${activeRelation.relation_schema}.${activeRelation.relation_name}` : undefined)
          }
          editProfile={matchingProfile}
          onSuccess={() => {
            setShowWizard(false);
            setWizardRelation(undefined);
            handleRefreshAll();
          }}
        />
      )}

      {/* Delete Vector Profile Confirmation Modal */}
      {showDeleteModal && matchingProfile && (
        <Modal
          isOpen={showDeleteModal}
          onClose={() => setShowDeleteModal(false)}
          title={`Delete Vector Profile: ${matchingProfile.name}`}
          size="md"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-text-primary">
              <AlertTriangle size={16} className="text-warning shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-text-primary">Removal Policy</p>
                <p className="text-2xs text-text-secondary mt-0.5">
                  Choose how Data Platform should clean up this profile and its PostgreSQL database objects.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="delete-policy-bundle" aria-label="Bundle Only (Keep Table and Index)" className="flex items-start gap-3 p-3 rounded-lg border border-border hover:bg-surface-hover cursor-pointer transition-colors">
                <input
                  id="delete-policy-bundle"
                  type="radio"
                  name="policy"
                  value="bundle_only"
                  checked={deletePolicy === "bundle_only"}
                  onChange={() => setDeletePolicy("bundle_only")}
                  className="mt-0.5 text-primary focus:ring-primary"
                />
                <div>
                  <div className="text-xs font-medium text-text-primary">Bundle Only (Keep Table &amp; Index)</div>
                  <div className="text-3xs text-text-secondary mt-0.5">
                    Removes <code>workspace/vectors/{matchingProfile.name}.yaml</code> but keeps PostgreSQL embeddings and HNSW index intact.
                  </div>
                </div>
              </label>

              <label htmlFor="delete-policy-index" aria-label="Bundle and Drop HNSW Index" className="flex items-start gap-3 p-3 rounded-lg border border-border hover:bg-surface-hover cursor-pointer transition-colors">
                <input
                  id="delete-policy-index"
                  type="radio"
                  name="policy"
                  value="drop_index"
                  checked={deletePolicy === "drop_index"}
                  onChange={() => setDeletePolicy("drop_index")}
                  className="mt-0.5 text-primary focus:ring-primary"
                />
                <div>
                  <div className="text-xs font-medium text-text-primary">Bundle + Drop HNSW Index</div>
                  <div className="text-3xs text-text-secondary mt-0.5">
                    Removes YAML and executes <code>DROP INDEX</code> to reclaim database memory and disk space.
                  </div>
                </div>
              </label>

              <label htmlFor="delete-policy-all" aria-label="Bundle, Drop Index, and Drop Vector Column" className="flex items-start gap-3 p-3 rounded-lg border border-danger/30 hover:bg-red-50/30 cursor-pointer transition-colors">
                <input
                  id="delete-policy-all"
                  type="radio"
                  name="policy"
                  value="drop_all"
                  checked={deletePolicy === "drop_all"}
                  onChange={() => setDeletePolicy("drop_all")}
                  className="mt-0.5 text-danger focus:ring-danger"
                />
                <div>
                  <div className="text-xs font-medium text-danger">Bundle + Drop Index + Drop Vector Column</div>
                  <div className="text-3xs text-text-secondary mt-0.5">
                    Executes <code>ALTER TABLE ... DROP COLUMN</code> to completely purge all generated embeddings.
                  </div>
                </div>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
              <Button variant="secondary" size="sm" onClick={() => setShowDeleteModal(false)} disabled={isDeleting}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={handleDeleteProfile}
                disabled={isDeleting}
                className="gap-1.5"
              >
                {isDeleting ? <RefreshCw size={12} className="animate-spin" /> : <Trash2 size={12} />}
                <span>{isDeleting ? "Deleting..." : "Confirm Deletion"}</span>
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

export default function VectorsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center text-xs text-text-secondary font-mono">
          Loading Vector Search Studio...
        </div>
      }
    >
      <VectorsPageContent />
    </Suspense>
  );
}
