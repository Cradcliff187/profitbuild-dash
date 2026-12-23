import { useBusyAction } from "@/hooks/useBusyAction";
import { refreshProjectDependentData } from "@/lib/queryClient";
import { useState, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Building2, Plus, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { MobilePageWrapper } from "@/components/ui/mobile-page-wrapper";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BrandedLoader } from "@/components/ui/branded-loader";
import { ProjectsList } from "@/components/ProjectsList";
import { ProjectsTableView } from "@/components/ProjectsTableView";
import { ProjectFilters, ProjectSearchFilters } from "@/components/ProjectFilters";
import { ProjectExportModal } from "@/components/ProjectExportModal";
import { ProjectBulkActions } from "@/components/ProjectBulkActions";
import { Project, ProjectStatus, PROJECT_STATUSES } from "@/types/project";
import { useRoles } from "@/contexts/RoleContext";
import { Estimate } from "@/types/estimate";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ProjectWithFinancials } from "@/types/projectFinancials";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { usePagination } from "@/hooks/usePagination";
import { useHistoryState } from "@/hooks/useHistoryState";
import { useAuth } from "@/contexts/AuthContext";
import { getProjectCategoryOrFilter } from "@/utils/sandboxPreferences";
import { hasProjectPeopleColumns, matchesSourceFilter } from "@/utils/projectSource";
import { ProjectPeopleSheet } from "@/components/projects/ProjectPeopleSheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface ProjectsPageData {
  projects: ProjectWithFinancials[];
  estimates: Estimate[];
}

// Stable empties so memoised filtering does not re-run on every render while loading.
const NO_PROJECTS: ProjectWithFinancials[] = [];
const NO_ESTIMATES: Estimate[] = [];

const Projects = () => {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isFieldWorkerOnly } = useRoles();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  // `expenses` state was fetched but never read — the unused data is sourced
  // from reporting.project_financials (via get_profit_analysis_data RPC) instead.
  // Removed to avoid fetching up to 1,000 rows per page load and to eliminate
  // the silent row-drop risk from the PostgREST default cap.
  const [clients, setClients] = useState<Array<{ id: string; client_name: string; }>>([]);
  const [showExportModal, setShowExportModal] = useState(false);
  // Search, filters and sort are remembered per history entry, so going Back
  // from a project returns to the list as it was left (useHistoryState).
  // Field workers default to active statuses (in_progress + approved) — jobs
  // currently in flight, the only ones they're likely to be working on. They
  // can clear/widen the filter manually. Admins/managers get unfiltered.
  const [filters, setFilters, filtersRestored] = useHistoryState<ProjectSearchFilters>("projects.filters", () => ({
    searchText: "",
    status: isFieldWorkerOnly ? ['in_progress', 'approved'] : [],
    jobType: [],
    clientName: [],
    source: [],
    dateRange: { start: null, end: null },
    budgetRange: { min: null, max: null },
    sortBy: 'date',
    sortOrder: 'desc',
  }));
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false);
  const [bulkSourceOpen, setBulkSourceOpen] = useState(false);
  const [pageSize, setPageSize] = useHistoryState("projects.pageSize", 50);

  // Apply URL parameters to filters on mount
  useEffect(() => {
    // Coming Back to this entry: the filters are already as the user left them.
    if (filtersRestored) return;
    const statusParam = searchParams.get('status');
    
    if (statusParam) {
      setFilters(prev => ({
        ...prev,
        status: [statusParam as ProjectStatus]
      }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Load clients from Supabase (projects load through the query below)
  useEffect(() => {
    loadClients();
  }, []);

  const loadClients = async () => {
    const { data, error } = await supabase
      .from('clients')
      .select('id, client_name')
      .eq('is_active', true)
      .order('client_name', { ascending: true });
    
    if (error) {
      console.error('Error loading clients:', error);
      return;
    }
    
    setClients(data || []);
  };

  // Everything the list needs, in one cached query. Cached so that coming
  // Back from a project paints the list at once (and the scroll position can
  // be put back before the first frame) instead of showing the loader again.
  // The user id is part of the key so one person's rows are never shown to the
  // next person who signs in on the same device.
  const fetchProjectsPage = async (): Promise<ProjectsPageData> => {
    // Load all related data (exclude unassigned project and work orders)
    // Include reporting financials (total_invoiced, total_expenses) for complete/cancelled display.
    // The Settings > Developer toggle adds the SYS-TEST sandbox project (category=system) alongside
    // normal construction projects so it can be clicked into for testing reactive UI flows.
    const [projectsRes, estimatesRes, changeOrdersRes, financialsRes, coLineItemsRes] = await Promise.all([
      supabase.from('projects').select('*').or(getProjectCategoryOrFilter()).or('project_type.eq.construction_project,project_type.is.null').order('created_at', { ascending: false }),
      supabase.from('estimates').select('*, estimate_line_items(id, category)'),
      // (removed: every quote was downloaded here and never read)
      // (dead-code removed: the `expenses` fetch was unused — see state declaration comment above)
      supabase.from('change_orders').select('project_id, client_amount, cost_impact, status').eq('status', 'approved'),
      supabase.rpc('get_profit_analysis_data', { status_filter: ['estimating', 'approved', 'in_progress', 'complete', 'on_hold', 'cancelled'] }),
      supabase.from('change_order_line_items').select('id, category, change_orders!inner(project_id, status)').eq('change_orders.status', 'approved')
    ]);

    if (projectsRes.error) throw projectsRes.error;
    if (estimatesRes.error) throw estimatesRes.error;
    if (changeOrdersRes.error) throw changeOrdersRes.error;
    if (financialsRes.error) throw financialsRes.error;

    // Map project id -> { total_invoiced, total_expenses } for merge into projects
    const financialsByProjectId = (financialsRes.data || []).reduce((acc: Record<string, { total_invoiced: number; total_expenses: number }>, row: any) => {
      acc[row.id] = { total_invoiced: row.total_invoiced ?? 0, total_expenses: row.total_expenses ?? 0 };
      return acc;
    }, {});

    const formattedProjects = projectsRes.data?.map((project: any) => {
      const financials = financialsByProjectId[project.id] || { total_invoiced: 0, total_expenses: 0 };
      // Calculate change order aggregates for this project
      const projectChangeOrders = (changeOrdersRes.data || []).filter(co => co.project_id === project.id);
      const changeOrderCount = projectChangeOrders.length;
      const changeOrderRevenue = projectChangeOrders.reduce((sum, co) => sum + (co.client_amount || 0), 0);
      const changeOrderCosts = projectChangeOrders.reduce((sum, co) => sum + (co.cost_impact || 0), 0);
      
      // Get original contract amount (estimate total before change orders)
      const approvedEstimate = estimatesRes.data?.find(e => 
        e.project_id === project.id && e.status === 'approved'
      );
      const originalContractAmount = approvedEstimate?.total_amount || 0;

      return {
        ...project, // Keep all database fields including calculated financials
        start_date: project.start_date ? new Date(project.start_date) : undefined,
        end_date: project.end_date ? new Date(project.end_date) : undefined,
        created_at: new Date(project.created_at),
        updated_at: new Date(project.updated_at),
        // From reporting.project_financials (via get_profit_analysis_data) for complete/cancelled display
        total_invoiced: financials.total_invoiced,
        total_expenses: financials.total_expenses,
        actualExpenses: financials.total_expenses,
        // Map database fields to ProjectWithFinancials interface
        originalContractAmount,
        changeOrderRevenue,
        changeOrderCount,
        changeOrderCosts,
        changeOrderNetMargin: changeOrderRevenue - changeOrderCosts,
        originalEstimatedCosts: project.original_est_costs || 0,
        adjustedEstCosts: project.adjusted_est_costs || 0,
        costVariance: (project.adjusted_est_costs || 0) - (project.original_est_costs || 0),
      };
    }) || [];

    const formattedEstimates = estimatesRes.data?.map((estimate: any) => ({
      id: estimate.id,
      project_id: estimate.project_id,
      estimate_number: estimate.estimate_number,
      revision_number: estimate.revision_number,
      date_created: new Date(estimate.date_created),
      valid_until: estimate.valid_until ? new Date(estimate.valid_until) : undefined,
      status: estimate.status,
      total_amount: estimate.total_amount,
      total_cost: estimate.total_cost || 0,
      notes: estimate.notes,
      created_by: estimate.created_by,
      contingency_percent: estimate.contingency_percent ?? 10.0,
      contingency_amount: estimate.contingency_amount,
      contingency_used: estimate.contingency_used || 0,
      version_number: estimate.version_number || 1,
      parent_estimate_id: estimate.parent_estimate_id || undefined,
      is_current_version: estimate.is_current_version ?? true,
      valid_for_days: estimate.valid_for_days || 30,
      created_at: new Date(estimate.created_at),
      updated_at: new Date(estimate.updated_at),
      project_name: formattedProjects.find(p => p.id === estimate.project_id)?.project_name,
      client_name: formattedProjects.find(p => p.id === estimate.project_id)?.client_name,
      lineItems: (estimate.estimate_line_items || []).map((item: any) => ({
        id: item.id,
        category: item.category,
      })),
      defaultMarkupPercent: 25,
      targetMarginPercent: 20
    })) || [];

    // (dead-code removed: formattedExpenses / displayableExpenses derivation
    // previously ended at setExpenses(...) below, which was never read anywhere.)

    // Projects already have financial fields from database triggers.
    // Add display-only enrichment (e.g. line item counts).
    const changeOrderLineItems = coLineItemsRes.data || [];

    const enrichedProjects = formattedProjects.map((project: any) => {
      const projectEstimates = formattedEstimates.filter((e: any) => e.project_id === project.id);
      const approvedEstimate = projectEstimates.find((e: any) =>
        e.status === 'approved' && e.is_current_version
      ) ?? projectEstimates.find((e: any) => e.status === 'approved');

      const totalLineItemCount = (() => {
        // Non-labor estimate line items
        const estimateSource = approvedEstimate
          || projectEstimates.find((e: any) => e.is_current_version);
        const estCount = (estimateSource?.lineItems || [])
          .filter((li: any) => li.category !== 'labor_internal').length;

        // Approved change order line items for this project
        const coCount = changeOrderLineItems
          .filter((cli: any) => {
            const co = Array.isArray(cli.change_orders) ? cli.change_orders[0] : cli.change_orders;
            return co?.project_id === project.id;
          }).length;

        return estCount + coCount;
      })();

      return { ...project, totalLineItemCount };
    });

    return {
      projects: enrichedProjects as ProjectWithFinancials[],
      estimates: formattedEstimates as Estimate[],
    };
  };

  const projectsQueryKey = ['projects-page', user?.id ?? null, getProjectCategoryOrFilter()] as const;
  const projectsQuery = useQuery({
    queryKey: projectsQueryKey,
    queryFn: fetchProjectsPage,
    enabled: !!user,
    staleTime: 30 * 1000,
    retry: 1,
  });
  const projects = projectsQuery.data?.projects ?? NO_PROJECTS;
  const estimates = projectsQuery.data?.estimates ?? NO_ESTIMATES;
  // True only until the first result arrives. A reload (pull-to-refresh, after
  // a bulk change, coming back to a cached list) keeps the rows on screen.
  const isLoading = projectsQuery.isPending;

  useEffect(() => {
    if (!projectsQuery.error) return;
    console.error('Error loading projects:', projectsQuery.error);
    toast.error("Failed to load projects.");
  }, [projectsQuery.error]);

  const refetchProjects = projectsQuery.refetch;
  const loadProjects = async () => {
    await refetchProjects();
  };

  const handleCreateNew = () => {
    navigate("/projects/new");
  };

  const handleEdit = (project: Project) => {
    // Navigate to the dedicated edit page
    navigate(`/projects/${project.id}/edit`);
  };

  // Click-through routing is role-aware. Field workers land on /schedule
  // (their safe sub-route per Rule 18) — admins/managers preserve the
  // legacy click-through to /edit. Tapping a card always works the same
  // way as the explicit "View" action in the row menu.
  const handleViewDetails = (project: Project) => {
    if (isFieldWorkerOnly) {
      navigate(`/projects/${project.id}/schedule`);
    } else {
      handleEdit(project);
    }
  };

  const handleDeleteOnce = async (projectId: string) => {
    try {
      console.log('Deleting project:', projectId);
      
      // Use the secure RPC function for atomic deletion
      const { error } = await supabase.rpc('delete_project_cascade', {
        p_project_id: projectId
      });

      if (error) {
        console.error('Error deleting project:', error);
        throw error;
      }

      // Drop the row from the cached list right away
      queryClient.setQueryData<ProjectsPageData>(projectsQueryKey, (old) =>
        old ? { ...old, projects: old.projects.filter((p) => p.id !== projectId) } : old,
      );

      toast.success("Project and all related data deleted successfully");
    } catch (error: any) {
      console.error('Failed to delete project:', error);
      toast.error(error?.message || "Failed to delete project. Please try again.");
    }
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(paginatedProjects.map((p) => p.id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleSelectOne = (id: string, checked: boolean) => {
    if (checked) {
      setSelectedIds([...selectedIds, id]);
    } else {
      setSelectedIds(selectedIds.filter((sid) => sid !== id));
    }
  };

  const handleBulkStatusUpdateOnce = async (status: ProjectStatus) => {
    if (selectedIds.length === 0) return;

    try {
      const { error } = await supabase
        .from('projects')
        .update({ status })
        .in('id', selectedIds);

      if (error) throw error;

      toast.success(`${selectedIds.length} ${selectedIds.length === 1 ? 'project' : 'projects'} updated to ${PROJECT_STATUSES.find(s => s.value === status)?.label || status}`);

      setSelectedIds([]);
      // Marks every cached query stale, this page's list included — it refetches in place.
      refreshProjectDependentData();
    } catch (error: any) {
      console.error('Error updating project status:', error);
      toast.error(error.message || "Failed to update project status");
    }
  };

  const handleBulkDeleteOnce = async () => {
    if (selectedIds.length === 0) return;

    try {
      // Use the secure RPC function for atomic deletion
      for (const projectId of selectedIds) {
        const { error } = await supabase.rpc('delete_project_cascade', {
          p_project_id: projectId
        });
        if (error) throw error;
      }

      toast.success(`${selectedIds.length} ${selectedIds.length === 1 ? 'project' : 'projects'} deleted successfully`);

      setSelectedIds([]);
      setBulkDeleteDialogOpen(false);
      // Marks every cached query stale, this page's list included — it refetches in place.
      refreshProjectDependentData();
    } catch (error: any) {
      console.error('Error deleting projects:', error);
      toast.error(error.message || "Failed to delete projects");
    }
  };

  // One tap, one action (Gotcha #89): a second click while the first is still
  // running is ignored.
  const [handleDelete] = useBusyAction(handleDeleteOnce);
  const [handleBulkStatusUpdate] = useBusyAction(handleBulkStatusUpdateOnce);
  const [handleBulkDelete] = useBusyAction(handleBulkDeleteOnce);

  // Source facet + bulk action: office-only, and dormant until the project
  // source columns exist in the database (Rule 45).
  const sourceEnabled = !isFieldWorkerOnly && hasProjectPeopleColumns(projects[0]);

  // Filter and sort projects based on search criteria
  const filteredAndSortedProjects = useMemo(() => {
    const filtered = projects.filter(project => {
      // Search text filter
      if (filters.searchText) {
        const searchLower = filters.searchText.toLowerCase();
        const matchesSearch = 
          project.project_name.toLowerCase().includes(searchLower) ||
          project.client_name.toLowerCase().includes(searchLower) ||
          (project.address && project.address.toLowerCase().includes(searchLower)) ||
          project.project_number.toLowerCase().includes(searchLower);
        if (!matchesSearch) return false;
      }

      // Source filter ("Not set" matches projects with no source recorded)
      if (!matchesSourceFilter(project.source, filters.source)) return false;

      // Status filter
      if (filters.status.length > 0 && !filters.status.includes(project.status)) {
        return false;
      }

      // Job type filter
      if (filters.jobType.length > 0 && !filters.jobType.includes(project.job_type || '')) {
        return false;
      }

      // Client name filter
      if (filters.clientName.length > 0) {
        const matchesClient = filters.clientName.some(client =>
          project.client_name.toLowerCase().includes(client.toLowerCase())
        );
        if (!matchesClient) return false;
      }

      // Date range filter
      if (filters.dateRange.start && project.start_date) {
        if (project.start_date < filters.dateRange.start) return false;
      }
      if (filters.dateRange.end && project.start_date) {
        if (project.start_date > filters.dateRange.end) return false;
      }

      // Budget range filter
      if (filters.budgetRange.min !== null && project.contracted_amount) {
        if (project.contracted_amount < filters.budgetRange.min) return false;
      }
      if (filters.budgetRange.max !== null && project.contracted_amount) {
        if (project.contracted_amount > filters.budgetRange.max) return false;
      }

      return true;
    });

    // Sort the filtered projects
    const sorted = [...filtered].sort((a, b) => {
      const modifier = filters.sortOrder === 'asc' ? 1 : -1;
      
      switch (filters.sortBy) {
        case 'name':
          return a.project_name.localeCompare(b.project_name) * modifier;
        case 'date':
          return (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * modifier;
        case 'status':
          return a.status.localeCompare(b.status) * modifier;
        case 'margin':
          const aMarginPct = a.margin_percentage ?? -999;
          const bMarginPct = b.margin_percentage ?? -999;
          return (aMarginPct - bMarginPct) * modifier;
        default:
          return 0;
      }
    });

    return sorted;
  }, [projects, filters]);

  // Pagination
  const pagination = usePagination({
    totalItems: filteredAndSortedProjects.length,
    pageSize,
    initialPage: 1,
    historyKey: 'projects.page',
  });

  // Get paginated projects
  const paginatedProjects = useMemo(() => {
    const start = pagination.startIndex;
    const end = pagination.endIndex;
    return filteredAndSortedProjects.slice(start, end);
  }, [filteredAndSortedProjects, pagination.startIndex, pagination.endIndex]);

  return (
    <MobilePageWrapper onRefresh={loadProjects} enablePullToRefresh>
      <PageHeader
        icon={Building2}
        title="Projects"
        description="Manage construction projects and track financials"
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowExportModal(true)}
              className="hidden sm:flex"
            >
              <Download className="h-4 w-4 mr-2" />
              Export
            </Button>
            <Button onClick={handleCreateNew} size="sm" className="hidden sm:flex">
              <Plus className="h-4 w-4 mr-2" />
              New Project
            </Button>
          </>
        }
      />


      {(
        <>
          {isLoading ? (
            <BrandedLoader message="Loading projects..." />
          ) : (
            <div className="space-y-2">
              {/* Project Filters */}
              <ProjectFilters
                filters={filters}
                onFiltersChange={setFilters}
                resultCount={filteredAndSortedProjects.length}
                clients={clients}
                showSource={sourceEnabled}
              />

              {/* Bulk Actions */}
              <ProjectBulkActions
                selectedCount={selectedIds.length}
                onStatusUpdate={(status) => handleBulkStatusUpdate(status)}
                onSetSource={sourceEnabled ? () => setBulkSourceOpen(true) : undefined}
                onDelete={() => setBulkDeleteDialogOpen(true)}
                onCancel={() => setSelectedIds([])}
              />

              {/* Display Projects */}
              {isMobile ? (
                <ProjectsList
                  projects={filteredAndSortedProjects}
                  estimates={estimates}
                  onEdit={handleViewDetails}
                  onDelete={handleDelete}
                  onCreateNew={handleCreateNew}
                  onRefresh={loadProjects}
                />
              ) : (
                <ProjectsTableView
                  projects={paginatedProjects}
                  estimates={estimates}
                  onEdit={handleEdit}
                  onView={handleViewDetails}
                  onDelete={handleDelete}
                  onCreateNew={handleCreateNew}
                  isLoading={isLoading}
                  selectedIds={selectedIds}
                  onSelectAll={handleSelectAll}
                  onSelectOne={handleSelectOne}
                  totalCount={filteredAndSortedProjects.length}
                  pageSize={pageSize}
                  onPageSizeChange={(size) => {
                    setPageSize(size);
                    pagination.goToPage(1);
                  }}
                  currentPage={pagination.currentPage}
                  totalPages={Math.ceil(filteredAndSortedProjects.length / pageSize)}
                  onPageChange={pagination.goToPage}
                  onRefresh={loadProjects}
                />
              )}

              {/* Mobile FAB — admins/managers only. Field workers don't create
                  projects; their primary actions live on /time-tracker. */}
              {isMobile && !isFieldWorkerOnly && (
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
            </div>
          )}
        </>
      )}

      {/* Bulk "Set source" — source only; each project keeps its own contact. */}
      <ProjectPeopleSheet
        open={bulkSourceOpen}
        onOpenChange={setBulkSourceOpen}
        projectIds={selectedIds}
        mode="bulk"
        onSaved={() => {
          setSelectedIds([]);
          loadProjects();
        }}
      />

      {/* Bulk Delete Confirmation Dialog */}
      <AlertDialog open={bulkDeleteDialogOpen} onOpenChange={setBulkDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Projects</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete {selectedIds.length} {selectedIds.length === 1 ? 'project' : 'projects'}? 
              This action cannot be undone and will also delete all associated estimates, expenses, and change orders.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ProjectExportModal 
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        filters={filters}
      />
    </MobilePageWrapper>
  );
};

export default Projects;