import React, { useState, useEffect, useRef } from "react";
import { useHistoryState } from "@/hooks/useHistoryState";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { EstimatesCardView } from "@/components/EstimatesCardView";
import { EstimatesTableView } from "@/components/EstimatesTableView";
import { EstimateForm } from "@/components/EstimateForm";
import { EstimateSearchFilters, type SearchFilters } from "@/components/EstimateSearchFilters";
import { EstimateExportModal } from "@/components/EstimateExportModal";
import EstimateFinancialAnalyticsDashboard from "@/components/EstimateFinancialAnalyticsDashboard";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MobileTabSelector } from "@/components/ui/mobile-tab-selector";
import { BrandedLoader } from "@/components/ui/branded-loader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CollapsibleFilterSection } from "@/components/ui/collapsible-filter-section";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { Estimate } from "@/types/estimate";
import { Plus, BarChart3, Download, Calculator } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { MobilePageWrapper } from "@/components/ui/mobile-page-wrapper";
import { useIsMobile } from "@/hooks/use-mobile";
import { getProjectCategoryOrFilter } from "@/utils/sandboxPreferences";

type ViewMode = "list" | "create" | "edit" | "view";

const EstimatesPage = () => {
  const isMobile = useIsMobile();
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [filteredEstimates, setFilteredEstimates] = useState<Estimate[]>([]);
  // The view comes from the address (this page is mounted on four routes —
  // see App.tsx): /estimates is the list, /estimates/new the blank form,
  // /estimates/:id View and /estimates/:id/edit Edit. Opening an estimate is
  // therefore a real page change, so the phone's Back gesture returns to the
  // list (it used to leave Estimates) and the router keeps the list's place.
  const navigate = useNavigate();
  const location = useLocation();
  const { estimateId } = useParams<{ estimateId?: string }>();
  const viewMode: ViewMode = estimateId
    ? location.pathname.endsWith("/edit")
      ? "edit"
      : "view"
    : location.pathname === "/estimates/new"
      ? "create"
      : "list";
  const [searchParams, setSearchParams] = useSearchParams();
  const [clients, setClients] = useState<Array<{ id: string; client_name: string }>>([]);
  const [projects, setProjects] = useState<Array<{ id: string; project_name: string; project_number: string }>>([]);
  const [showExportModal, setShowExportModal] = useState(false);
  const [loading, setLoading] = useState(true);
  // Remembered per history entry so coming Back to this list (from a project's
  // estimate page, say) brings the search and filters back with it.
  const [searchFilters, setSearchFilters, filtersRestored] = useHistoryState<SearchFilters>("estimates.filters", {
    searchText: "",
    status: [],
    projectType: "",
    clientName: [],
    projectName: [],
    categories: [],
    dateRange: { start: null, end: null },
    amountRange: { min: null, max: null },
    hasVersions: null,
  });
  const tabParam = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<"estimates" | "analytics">(
    tabParam === "analytics" ? "analytics" : "estimates",
  );
  const [analyticsTimeframe, setAnalyticsTimeframe] = useState<'30' | '90' | '365' | 'all'>('all');

  // The estimate the address names. Held as a snapshot per id — the same
  // object for as long as the form is open — because the list is reloaded in
  // the background (after a save, on return to the app) and a fresh object
  // must not re-seed a form someone is typing in (Gotcha #87).
  const openEstimateRef = useRef<Estimate | undefined>();
  if (!estimateId) openEstimateRef.current = undefined;
  else if (openEstimateRef.current?.id !== estimateId) {
    openEstimateRef.current = estimates.find((e) => e.id === estimateId);
  }
  const selectedEstimate = openEstimateRef.current;

  // Get preselected project ID from URL params

  // When the list was last loaded, and the latest load function, for the
  // "came back to the app" reload below.
  const lastLoadedAtRef = useRef(0);
  const loadEstimatesRef = useRef<(opts?: { quiet?: boolean }) => Promise<void>>(async () => {});

  const preselectedProjectId = searchParams.get("projectId");
  const createParam = searchParams.get("create");
  const preselectedProjectType = createParam === "work_order" ? "work_order" : undefined;

  useEffect(() => {
    loadEstimates();
    loadClients();
    loadProjects();
  }, [preselectedProjectId, createParam]);

  // Older links open the blank form with a query on the list address
  // (/estimates?create=work_order, /estimates?projectId=…). Move them onto
  // the New address, query kept, without adding a history entry.
  useEffect(() => {
    if (viewMode === "list" && (preselectedProjectId || createParam === "work_order")) {
      navigate({ pathname: "/estimates/new", search: location.search }, { replace: true });
    }
  }, [viewMode, preselectedProjectId, createParam]);

  // An address for an estimate that is not in the list (deleted, or a bad
  // link): say so and show the list.
  useEffect(() => {
    if (!loading && estimateId && !estimates.some((e) => e.id === estimateId)) {
      toast.error("Estimate not found.");
      navigate("/estimates", { replace: true });
    }
  }, [loading, estimateId, estimates]);

  useEffect(() => {
    const tabParam = searchParams.get("tab");
    if (tabParam === "analytics" || tabParam === "estimates") {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  useEffect(() => {
    // Back to this page: the remembered filters win over the ?status= default.
    if (filtersRestored) return;
    const statusParam = searchParams.get("status");
    if (
      statusParam &&
      (statusParam === "draft" || statusParam === "pending" || statusParam === "approved" || statusParam === "rejected")
    ) {
      setSearchFilters((prev) => ({
        ...prev,
        status: [statusParam],
      }));
    }
  }, [searchParams]);

  const loadClients = async () => {
    const { data, error } = await supabase
      .from("clients")
      .select("id, client_name")
      .eq("is_active", true)
      .order("client_name", { ascending: true });

    if (error) {
      console.error("Error loading clients:", error);
      return;
    }

    setClients(data || []);
  };

  const loadProjects = async () => {
    const { data, error } = await supabase
      .from("projects")
      .select("id, project_name, project_number")
      .or(getProjectCategoryOrFilter())
      .order("project_number", { ascending: true });

    if (error) {
      console.error("Error loading projects:", error);
      return;
    }

    setProjects(data || []);
  };

  useEffect(() => {
    applyFilters();
  }, [estimates, searchFilters]);

  const tabOptions = [
    { value: "estimates", label: "Estimates", icon: Calculator },
    { value: "analytics", label: "Analytics", icon: BarChart3 },
  ];

  const handleTabChange = (value: string) => {
    if (value === "estimates" || value === "analytics") {
      setActiveTab(value);
      const newParams = new URLSearchParams(searchParams);
      if (value === "estimates") {
        newParams.delete("tab");
      } else {
        newParams.set("tab", value);
      }
      setSearchParams(newParams);
    }
  };

  // No live (realtime) listener here: it reloaded every estimate, every line
  // item and every quote whenever anyone in the company touched any estimate,
  // and a realtime channel on a landing page is what Gotchas #53/#55 warn
  // about. The list is reloaded on pull-to-refresh, after a save or delete,
  // and quietly when the app comes back to the front (at most once a minute).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastLoadedAtRef.current < 60_000) return;
      loadEstimatesRef.current({ quiet: true });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const applyFilters = () => {
    let filtered = [...estimates];

    if (searchFilters.searchText) {
      const searchText = searchFilters.searchText.toLowerCase();
      filtered = filtered.filter(
        (estimate) =>
          estimate.estimate_number.toLowerCase().includes(searchText) ||
          estimate.project_name?.toLowerCase().includes(searchText) ||
          estimate.client_name?.toLowerCase().includes(searchText) ||
          estimate.notes?.toLowerCase().includes(searchText),
      );
    }

    if (searchFilters.status.length > 0) {
      filtered = filtered.filter((estimate) => searchFilters.status.includes(estimate.status));
    }

    if (searchFilters.clientName.length > 0) {
      filtered = filtered.filter((estimate) => {
        if (!estimate.client_name) return false;
        return searchFilters.clientName.some((client) =>
          estimate.client_name!.toLowerCase().includes(client.toLowerCase()),
        );
      });
    }

    if (searchFilters.projectName.length > 0) {
      filtered = filtered.filter((estimate) => {
        if (!estimate.project_name) return false;
        return searchFilters.projectName.some((project) =>
          estimate.project_name!.toLowerCase().includes(project.toLowerCase()),
        );
      });
    }

    if (searchFilters.dateRange.start) {
      filtered = filtered.filter((estimate) => new Date(estimate.date_created) >= searchFilters.dateRange.start!);
    }
    if (searchFilters.dateRange.end) {
      filtered = filtered.filter((estimate) => new Date(estimate.date_created) <= searchFilters.dateRange.end!);
    }

    if (searchFilters.amountRange.min !== null) {
      filtered = filtered.filter((estimate) => estimate.total_amount >= searchFilters.amountRange.min!);
    }
    if (searchFilters.amountRange.max !== null) {
      filtered = filtered.filter((estimate) => estimate.total_amount <= searchFilters.amountRange.max!);
    }

    if (searchFilters.categories.length > 0) {
      filtered = filtered.filter((estimate) => {
        return estimate.lineItems.some((lineItem) => searchFilters.categories.includes(lineItem.category));
      });
    }

    if (searchFilters.hasVersions !== null) {
      const estimatesByFamily = new Map<string, number>();
      estimates.forEach((estimate) => {
        const familyId = estimate.parent_estimate_id || estimate.id;
        estimatesByFamily.set(familyId, (estimatesByFamily.get(familyId) || 0) + 1);
      });

      filtered = filtered.filter((estimate) => {
        const familyId = estimate.parent_estimate_id || estimate.id;
        const versionCount = estimatesByFamily.get(familyId) || 1;
        return searchFilters.hasVersions ? versionCount > 1 : versionCount === 1;
      });
    }

    setFilteredEstimates(filtered);
  };

  const handleSearch = () => {
    applyFilters();
  };

  const resetFilters = () => {
    setSearchFilters({
      searchText: "",
      status: [],
      projectType: "",
      clientName: [],
      projectName: [],
      categories: [],
      dateRange: { start: null, end: null },
      amountRange: { min: null, max: null },
      hasVersions: null,
    });
  };

  const loadEstimates = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    lastLoadedAtRef.current = Date.now();
    try {
      // `loading` starts true and is only cleared below — it is never set back
      // to true. A reload (pull-to-refresh, after a save/delete, coming back to
      // the app) therefore swaps the rows in place instead of replacing the
      // whole page with the loader and throwing away search, filters and tab.
      const { data: estimatesData, error: estimatesError } = await supabase
        .from("estimates")
        .select(
          `
          *,
          projects!inner (
            project_number,
            project_name,
            client_name
          )
        `,
        )
        .or(getProjectCategoryOrFilter(), { foreignTable: "projects" })
        .order("created_at", { ascending: false });

      if (estimatesError) throw estimatesError;

      const estimateIds = estimatesData?.map((est) => est.id) || [];
      const { data: lineItemsData, error: lineItemsError } = await supabase
        .from("estimate_line_items")
        .select("*")
        .in("estimate_id", estimateIds)
        .order("sort_order");

      if (lineItemsError) throw lineItemsError;

      const { data: quotesData, error: quotesError } = await supabase
        .from("quotes")
        .select("id, estimate_id, total_amount, status");

      if (quotesError) throw quotesError;

      const lineItemsByEstimate = (lineItemsData || []).reduce((acc: any, item: any) => {
        if (!acc[item.estimate_id]) {
          acc[item.estimate_id] = [];
        }
        acc[item.estimate_id].push({
          id: item.id,
          category: item.category,
          description: item.description,
          quantity: Number(item.quantity ?? 1),
          pricePerUnit: Number(item.price_per_unit ?? 0),
          total: Number(item.total ?? 0),
          unit: item.unit,
          sort_order: item.sort_order,
          costPerUnit: Number(item.cost_per_unit ?? 0),
          markupPercent: item.markup_percent,
          markupAmount: item.markup_amount,
          totalCost: Number(item.total_cost ?? 0),
          totalMarkup: Number(item.total_markup ?? 0),
        });
        return acc;
      }, {});

      const quotesByEstimate = (quotesData || []).reduce((acc: any, quote: any) => {
        if (!acc[quote.estimate_id]) {
          acc[quote.estimate_id] = [];
        }
        acc[quote.estimate_id].push(quote);
        return acc;
      }, {});

      const formattedEstimates =
        estimatesData?.map((est: any) => ({
          id: est.id,
          project_id: est.project_id,
          estimate_number: est.estimate_number,
          date_created: new Date(est.date_created),
          total_amount: est.total_amount,
          total_cost: est.total_cost || 0,
          status: est.status,
          notes: est.notes,
          valid_until: est.valid_until ? new Date(est.valid_until) : undefined,
          revision_number: est.revision_number,
          contingency_percent: est.contingency_percent ?? 10.0,
          contingency_amount: est.contingency_amount,
          contingency_used: est.contingency_used || 0,
          version_number: est.version_number || 1,
          parent_estimate_id: est.parent_estimate_id || undefined,
          is_current_version: est.is_current_version ?? true,
          valid_for_days: est.valid_for_days || 30,
          lineItems: lineItemsByEstimate[est.id] || [],
          created_at: new Date(est.created_at),
          updated_at: new Date(est.updated_at),
          project_number: est.projects?.project_number,
          project_name: est.projects?.project_name,
          client_name: est.projects?.client_name,
          quotes: quotesByEstimate[est.id] || [],
          defaultMarkupPercent: 25,
          targetMarginPercent: 20,
          is_draft: false,
        })) || [];

      setEstimates(formattedEstimates);
    } catch (error) {
      console.error("Error loading estimates:", error);
      // A background reload that fails keeps the rows already on screen and
      // says nothing; the next pull or visit tries again.
      if (!quiet) toast.error("Failed to load estimates.");
    } finally {
      setLoading(false);
    }
  };

  loadEstimatesRef.current = loadEstimates;

  // Back to the list. When the form was opened from the list, step back in
  // history so the list returns at the place it was left (search, filters and
  // scroll position). Opened from a link or a reload, there is no list entry
  // to step back to: go to the list address instead.
  const returnToList = () => {
    if ((location.state as { fromList?: boolean } | null)?.fromList) navigate(-1);
    else navigate("/estimates", { replace: true });
  };

  const handleSaveEstimate = (estimate: Estimate) => {
    if (selectedEstimate) {
      setEstimates((prev) => prev.map((e) => (e.id === estimate.id ? estimate : e)));
    } else {
      setEstimates((prev) => [...prev, estimate]);
    }
    returnToList();
    loadEstimates();
  };

  const handleCreateNew = () => {
    navigate("/estimates/new", { state: { fromList: true } });
  };

  const getCreateButtonText = () => {
    if (estimates.length === 0) return "Create First Estimate";
    if (preselectedProjectId) return "Create New Version";
    return "Create New Estimate";
  };

  const handleEdit = (estimate: Estimate) => {
    navigate(`/estimates/${estimate.id}/edit`, { state: { fromList: true } });
  };

  const handleView = (estimate: Estimate) => {
    navigate(`/estimates/${estimate.id}`, { state: { fromList: true } });
  };

  const handleDelete = async (id: string) => {
    try {
      const estimate = estimates.find((e) => e.id === id);
      if (!estimate) {
        toast.error("Estimate not found.");
        return;
      }

      const { data: acceptedQuotes } = await supabase
        .from("quotes")
        .select("id, quote_number")
        .eq("estimate_id", id)
        .eq("status", "accepted");

      if (acceptedQuotes && acceptedQuotes.length > 0) {
        toast.error("Cannot Delete Estimate", { description: `This estimate has ${acceptedQuotes.length} accepted quote(s): ${acceptedQuotes.map((q) => q.quote_number).join(", ")}. You must reject or delete these quotes first.`, duration: 8000 });
        return;
      }

      const { data: childVersions } = await supabase
        .from("estimates")
        .select("id, estimate_number")
        .eq("parent_estimate_id", id);

      if (childVersions && childVersions.length > 0) {
        toast.error("Cannot Delete Estimate", { description: `This estimate has ${childVersions.length} child version(s). Delete the child versions first: ${childVersions.map((v) => v.estimate_number).join(", ")}`, duration: 8000 });
        return;
      }

      const { error: lineItemsError } = await supabase.from("estimate_line_items").delete().eq("estimate_id", id);
      if (lineItemsError) throw lineItemsError;

      const { error: quotesError } = await supabase.from("quotes").delete().eq("estimate_id", id);
      if (quotesError) throw quotesError;

      const { error: estimateError } = await supabase.from("estimates").delete().eq("id", id);

      if (estimateError) {
        if (estimateError.message.includes("foreign key") || estimateError.code === "23503") {
          toast.error("Cannot Delete Estimate", { description: "This estimate is referenced by other records in the database. Please contact support for assistance.", duration: 8000 });
        } else {
          throw estimateError;
        }
        return;
      }

      setEstimates((prev) => prev.filter((e) => e.id !== id));

      toast.success("Estimate Deleted", { description: "The estimate and all related data have been successfully deleted." });
    } catch (error) {
      console.error("Error deleting estimate:", error);
      toast.error(`Failed to delete estimate: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  };

  const handleCancel = () => {
    returnToList();
  };

  if (loading) {
    return (
      <MobilePageWrapper onRefresh={loadEstimates} enablePullToRefresh>
        <BrandedLoader message="Loading estimates..." />
      </MobilePageWrapper>
    );
  }

  if (viewMode !== "list") {
    // The address names an estimate the list has not produced yet (or never
    // will — the effect above then returns to the list).
    if (estimateId && !selectedEstimate) {
      return (
        <MobilePageWrapper>
          <BrandedLoader message="Loading estimate..." />
        </MobilePageWrapper>
      );
    }
    return (
      <EstimateForm
        // One form per estimate: jumping in history from one estimate to
        // another must not carry the first one's fields into the second.
        key={estimateId ?? "new"}
        mode={viewMode as "create" | "edit" | "view"}
        initialEstimate={selectedEstimate}
        preselectedProjectId={preselectedProjectId}
        preselectedProjectType={preselectedProjectType}
        onSave={handleSaveEstimate}
        onCancel={handleCancel}
      />
    );
  }

  return (
    <MobilePageWrapper onRefresh={loadEstimates} enablePullToRefresh>
      <PageHeader
        icon={Calculator}
        title="Estimates"
        description="Create and manage project estimates"
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={() => setShowExportModal(true)} className="hidden sm:flex">
              <Download className="h-4 w-4 mr-2" />
              Export
            </Button>
            <Button onClick={handleCreateNew} size="sm" className="hidden sm:flex">
              <Plus className="h-4 w-4 mr-2" />
              {getCreateButtonText()}
            </Button>
          </>
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        className="mt-4 w-full max-w-full overflow-hidden"
      >
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between w-full max-w-full min-w-0">
          <div className="w-full sm:w-auto">
            <div className="sm:hidden">
              <MobileTabSelector
                value={activeTab}
                onValueChange={handleTabChange}
                options={tabOptions}
              />
            </div>

            {!isMobile && (
              <TabsList className="w-full flex-wrap justify-start gap-2 rounded-full bg-muted/50 p-1 flex">
                {tabOptions.map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <TabsTrigger
                      key={tab.value}
                      value={tab.value}
                      className="flex items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors h-9 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm"
                    >
                      {Icon && <Icon className="h-4 w-4" />}
                      <span>{tab.label}</span>
                    </TabsTrigger>
                  );
                })}
              </TabsList>
            )}
          </div>
        </div>

        <TabsContent value="estimates" className="space-y-4 w-full max-w-full overflow-hidden">
          <EstimateSearchFilters
            filters={searchFilters}
            onFiltersChange={setSearchFilters}
            onSearch={handleSearch}
            onReset={resetFilters}
            resultCount={filteredEstimates.length}
            clients={clients}
            projects={projects}
          />
          {isMobile ? (
            <EstimatesCardView
              estimates={filteredEstimates}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onView={handleView}
              onCreateNew={handleCreateNew}
            />
          ) : (
            <EstimatesTableView
              estimates={filteredEstimates}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onView={handleView}
              onCreateNew={handleCreateNew}
            />
          )}
          
          {isMobile && (
            <>
              {/* In-flow room for the floating button, so at the end of the list it
                  does not sit on top of the last row. */}
              <div className="h-20" aria-hidden="true" />
              <Button
              variant="default"
              onClick={handleCreateNew}
              size="icon"
              className="fixed bottom-6 right-6 h-14 w-14 rounded-full shadow-lg z-50"
            >
              <Plus className="h-6 w-6 !text-white" />
            </Button>
            </>
          )}
        </TabsContent>

        <TabsContent value="analytics" className="space-y-4">
          <Card>
            <CardHeader className="p-3 pb-2">
              <CardTitle className="text-sm font-semibold">Time Period</CardTitle>
            </CardHeader>
            <CardContent className="p-3 pt-0">
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={analyticsTimeframe === "30" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setAnalyticsTimeframe("30")}
                  className="text-xs"
                >
                  30 Days
                </Button>
                <Button
                  variant={analyticsTimeframe === "90" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setAnalyticsTimeframe("90")}
                  className="text-xs"
                >
                  90 Days
                </Button>
                <Button
                  variant={analyticsTimeframe === "365" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setAnalyticsTimeframe("365")}
                  className="text-xs"
                >
                  1 Year
                </Button>
                <Button
                  variant={analyticsTimeframe === "all" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setAnalyticsTimeframe("all")}
                  className="text-xs"
                >
                  All Time
                </Button>
              </div>
            </CardContent>
          </Card>

          <EstimateFinancialAnalyticsDashboard timeframe={analyticsTimeframe} />
        </TabsContent>
      </Tabs>

      <EstimateExportModal isOpen={showExportModal} onClose={() => setShowExportModal(false)} filters={searchFilters} />
    </MobilePageWrapper>
  );
};

export default EstimatesPage;
