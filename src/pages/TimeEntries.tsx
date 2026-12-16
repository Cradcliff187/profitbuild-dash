import { useState, useEffect, useRef } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { ClipboardCheck, FileImage, Plus, Download, AlertCircle, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useKeepVisitedTabs } from "@/hooks/useKeepVisitedTabs";
import { MobileTabSelector } from "@/components/ui/mobile-tab-selector";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { MobilePageWrapper } from "@/components/ui/mobile-page-wrapper";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuth } from "@/contexts/AuthContext";
import { useRoles } from "@/contexts/RoleContext";
import { TimeEntrySearchFilters } from "@/components/TimeEntrySearchFilters";
import { TimeEntryBulkActions } from "@/components/TimeEntryBulkActions";
import { TimeEntryExportModal } from "@/components/TimeEntryExportModal";
import { AdminCreateTimeEntrySheet } from "@/components/time-entries/AdminCreateTimeEntrySheet";
import { AdminEditTimeEntrySheet } from "@/components/time-entries/AdminEditTimeEntrySheet";
import { RejectTimeEntryDialog } from "@/components/RejectTimeEntryDialog";
import { AddReceiptModal } from "@/components/time-tracker/AddReceiptModal";
import { ReceiptsManagement, ReceiptsManagementRef } from "@/components/ReceiptsManagement";
import { ReceiptSearchFilters, ReceiptFilters } from "@/components/ReceiptSearchFilters";
import { useTimeEntries } from "@/hooks/useTimeEntries";
import { usePagination } from "@/hooks/usePagination";
import { useDebounce } from "@/hooks/useDebounce";
import { TimeEntryFilters, TimeEntryListItem } from "@/types/timeEntry";
import { supabase } from "@/integrations/supabase/client";
import { EXCLUDE_ACTIVE_TIMERS_OR, PENDING_APPROVAL_OR } from "@/utils/timeEntries";
import { format } from "date-fns";
import { ColumnSelector } from "@/components/ui/column-selector";
import { TimeEntriesCardView } from "@/components/TimeEntriesCardView";
import { timeEntryColumnDefinitions } from "@/config/timeEntryColumns";
import { receiptColumnDefinitions } from "@/config/receiptColumns";
import { TimeEntriesTable } from "@/components/time-entries/TimeEntriesTable";
import { useTimeEntrySelection } from "@/hooks/useTimeEntrySelection";
import { useTimeEntrySorting } from "@/hooks/useTimeEntrySorting";
import { useTimeEntryActions } from "@/hooks/useTimeEntryActions";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { getProjectCategoryOrFilter } from "@/utils/sandboxPreferences";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { TeamTimesheet } from "@/components/timesheet/TimesheetWeek";
import { invalidateFieldTimeQueries, type FieldTimeEntry } from "@/components/field-time/fieldTimeData";

/**
 * The Team week hands back a lean week-row; the admin edit sheet reads only
 * the ids, date, times, hours, lunch, note and lock, all of which it carries.
 */
const toListItem = (entry: FieldTimeEntry): TimeEntryListItem =>
  ({
    ...entry,
    description: entry.description ?? "",
    note: entry.description ?? "",
    hours: entry.hours ?? 0,
    gross_hours: entry.gross_hours ?? 0,
    lunch_taken: entry.lunch_taken ?? false,
    is_locked: entry.is_locked ?? false,
    project_number: entry.project?.project_number ?? "",
    project_name: entry.project?.project_name ?? "",
  }) as unknown as TimeEntryListItem;


/** Returns `prev` when `next` holds the same data, so React skips the re-render. */
function keepIfSame<T>(prev: T, next: T): T {
  if (prev === next) return prev;
  try {
    return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
  } catch {
    return next;
  }
}

const TimeEntriesPage = () => {
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const { isAdmin, isManager } = useRoles();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  
  // Tab state
  const tabFromUrl = searchParams.get("tab") === "receipts" ? "receipts" : "entries";
  // Phone only: the Time Entries tab opens on the Team week (who worked what,
  // problems first, approve a person's week); `?view=all` is the flat list.
  const mobileView: "team" | "all" = searchParams.get("view") === "all" ? "all" : "team";
  const showTeamWeek = isMobile && mobileView === "team";
  const queryClient = useQueryClient();
  const projectFromUrl = searchParams.get("project");
  const [activeTab, setActiveTab] = useState(tabFromUrl);
  
  // Filters state
  const [filters, setFilters] = useState<TimeEntryFilters>({
    dateFrom: null,
    dateTo: null,
    status: [],
    workerIds: [],
    projectIds: [],
  });

  const [receiptFilters, setReceiptFilters] = useState<ReceiptFilters>({
    dateFrom: null,
    dateTo: null,
    status: [],
    payeeIds: [],
    projectIds: [],
    submittedBy: [],
    amount: null,
  });

  // Workers and projects for filters
  const [workers, setWorkers] = useState<Array<{ id: string; name: string }>>([]);
  const [projects, setProjects] = useState<Array<{ id: string; number: string; name: string }>>([]);
  
  // Pagination state
  const [pageSize, setPageSize] = useState(50);
  const [currentPage, setCurrentPage] = useState(1);

  // Receipt management ref
  const receiptsManagementRef = useRef<ReceiptsManagementRef>(null);
  
  // Receipt state
  const [receiptStatistics, setReceiptStatistics] = useState({
    pendingCount: 0,
    approvedTodayCount: 0,
    rejectedCount: 0,
    totalThisWeekCount: 0,
  });
  const [receiptFilteredCount, setReceiptFilteredCount] = useState(0);
  const [receiptPayees, setReceiptPayees] = useState<Array<{ id: string; name: string }>>([]);
  const [receiptProjects, setReceiptProjects] = useState<Array<{ id: string; number: string; name: string }>>([]);
  const [receiptSubmitters, setReceiptSubmitters] = useState<Array<{ id: string; name: string }>>([]);
  const [receiptVisibleColumns, setReceiptVisibleColumns] = useState<string[]>(
    receiptColumnDefinitions.filter(col => col.required || col.key === "status" || col.key === "amount").map(col => col.key)
  );
  const [receiptColumnOrder, setReceiptColumnOrder] = useState<string[]>(receiptColumnDefinitions.map((col) => col.key));

  // Modals state
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<TimeEntryListItem | null>(null);
  const [rejectDialogEntry, setRejectDialogEntry] = useState<TimeEntryListItem | null>(null);
  const [addReceiptModalOpen, setAddReceiptModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  // Column state
  const [visibleColumns, setVisibleColumns] = useState<string[]>(
    timeEntryColumnDefinitions.filter(col => col.required || col.key === "status" || col.key === "hours" || col.key === "gross_hours" || col.key === "notes").map(col => col.key)
  );
  const [columnOrder, setColumnOrder] = useState<string[]>(timeEntryColumnDefinitions.map((col) => col.key));

  // Calculate totals
  const [totalHours, setTotalHours] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);

  // Receipt count for badge
  const [receiptCount, setReceiptCount] = useState(0);
  
  // Pending time entries count for badge (all pending, not filtered)
  const [pendingTimeEntriesCount, setPendingTimeEntriesCount] = useState(0);

  // Debounce filters to prevent rapid refetches (500ms delay)
  const debouncedFilters = useDebounce(filters, 500);

  // Track previous filters to detect changes and reset pagination
  const prevFiltersRef = useRef<TimeEntryFilters>(filters);

  // Use time entries hook with debounced filters
  const {
    entries: timeEntries,
    loading,
    totalCount,
    refetch: refreshTimeEntries,
  } = useTimeEntries(debouncedFilters, pageSize, currentPage);

  // Initialize pagination with totalCount (will update when totalCount changes)
  const pagination = usePagination({
    totalItems: totalCount || 0,
    pageSize: pageSize,
    initialPage: currentPage,
  });

  // Create a wrapper for goToPage that updates local state (which triggers useTimeEntries refetch)
  const handlePageChange = (page: number) => {
    setCurrentPage(page);
  };

  // Create pagination object for components that expect { currentPage, goToPage }
  const paginationProps = {
    currentPage: currentPage,
    goToPage: handlePageChange,
  };

  // Reset pagination to page 1 when filters change
  useEffect(() => {
    const filtersChanged = 
      prevFiltersRef.current.dateFrom !== filters.dateFrom ||
      prevFiltersRef.current.dateTo !== filters.dateTo ||
      JSON.stringify(prevFiltersRef.current.status) !== JSON.stringify(filters.status) ||
      JSON.stringify(prevFiltersRef.current.workerIds) !== JSON.stringify(filters.workerIds) ||
      JSON.stringify(prevFiltersRef.current.projectIds) !== JSON.stringify(filters.projectIds);

    if (filtersChanged) {
      setCurrentPage(1);
    }
    prevFiltersRef.current = filters;
  }, [filters, pagination]);

  // Use extracted hooks
  const selection = useTimeEntrySelection(timeEntries);
  const sorting = useTimeEntrySorting(timeEntries);
  const actions = useTimeEntryActions({
    user,
    // The Team week reads these rows through its own cache — refresh both.
    refreshTimeEntries: () => {
      refreshTimeEntries();
      invalidateFieldTimeQueries(queryClient);
    },
    setSelectedIds: selection.setSelectedIds,
    setRejectDialogOpen,
    setDeleteDialogOpen,
  });

  // Check permissions (based on roles)
  const canApproveTimeEntries = isAdmin || isManager;
  const canRejectTimeEntries = isAdmin || isManager;
  const canCreateTimeEntry = isAdmin || isManager;

  // A tab keeps its filters and loaded rows after a look at the other tab:
  // once opened it stays mounted, hidden.
  const keepTab = useKeepVisitedTabs(activeTab);

  // Sync tab with URL parameter changes
  useEffect(() => {
    setActiveTab(tabFromUrl);
  }, [tabFromUrl]);

  // Sync receipt data from ref when tab changes to receipts
  useEffect(() => {
    if (activeTab === "receipts") {
      // Use a retry mechanism to ensure data is loaded
      const syncData = () => {
        if (receiptsManagementRef.current) {
          const columnState = receiptsManagementRef.current.getColumnState();
          setReceiptVisibleColumns(columnState.visibleColumns);
          setReceiptColumnOrder(columnState.columnOrder);
          
          const stats = receiptsManagementRef.current.getStatistics();
          setReceiptStatistics(stats);
          const filters = receiptsManagementRef.current.getFilters();
          setReceiptFilters(filters);
          // Apply project from URL when present and not already filtered by it
          if (projectFromUrl && !filters.projectIds?.includes(projectFromUrl)) {
            const nextFilters = { ...filters, projectIds: [projectFromUrl] };
            receiptsManagementRef.current.setFilters(nextFilters);
            setReceiptFilters(nextFilters);
          }
          
          const payees = receiptsManagementRef.current.getPayees();
          const projects = receiptsManagementRef.current.getProjects();

          // Always update payees and projects (they may be empty initially, but we'll retry)
          setReceiptPayees(payees);
          setReceiptProjects(projects);
          setReceiptSubmitters(receiptsManagementRef.current.getSubmitters());

          const count = receiptsManagementRef.current.getFilteredCount();
          setReceiptFilteredCount(count);

          // Return true if data is ready, false if we need to retry
          return payees.length > 0 && projects.length > 0;
        }
        return false;
      };

      // Initial attempt with retry logic
      let attemptCount = 0;
      const maxAttempts = 10; // Try for up to 2 seconds (10 * 200ms)
      
      const trySync = () => {
        attemptCount++;
        const success = syncData();
        
        // If data not ready and we haven't exceeded max attempts, retry
        if (!success && attemptCount < maxAttempts) {
          setTimeout(trySync, 200);
        }
      };

      // Start with a small delay, then retry if needed
      const timer = setTimeout(trySync, 100);
      
      return () => clearTimeout(timer);
    }
  }, [activeTab, projectFromUrl]);

  // Apply project filter from URL when on receipts tab (e.g. from project dashboard link)
  useEffect(() => {
    if (activeTab === "receipts" && projectFromUrl && receiptsManagementRef.current) {
      const currentFilters = receiptsManagementRef.current.getFilters?.();
      if (!currentFilters?.projectIds?.includes(projectFromUrl)) {
        receiptsManagementRef.current.setFilters?.({
          ...currentFilters,
          projectIds: [projectFromUrl],
        });
      }
    }
  }, [activeTab, projectFromUrl]);

  // Sync receipt data periodically when on receipts tab
  useEffect(() => {
    if (activeTab === "receipts" && receiptsManagementRef.current) {
      const interval = setInterval(() => {
        if (receiptsManagementRef.current) {
          // keepIfSame: the child hands back fresh objects on every render, so
          // a plain set here re-rendered this page, which re-rendered the
          // child, which made new objects for the next tick — the Receipts tab
          // re-rendered twice a second for as long as it was open.
          const stats = receiptsManagementRef.current.getStatistics();
          setReceiptStatistics((prev) => keepIfSame(prev, stats));
          const filters = receiptsManagementRef.current.getFilters();
          setReceiptFilters((prev) => keepIfSame(prev, filters));
          
          // Also sync payees and projects periodically
          const payees = receiptsManagementRef.current.getPayees();
          const projects = receiptsManagementRef.current.getProjects();
          
          // Only update if we have data (don't overwrite with empty arrays)
          if (payees.length > 0) {
            setReceiptPayees((prev) => keepIfSame(prev, payees));
          }
          if (projects.length > 0) {
            setReceiptProjects((prev) => keepIfSame(prev, projects));
          }
          const submitters = receiptsManagementRef.current.getSubmitters();
          if (submitters.length > 0) {
            setReceiptSubmitters((prev) => keepIfSame(prev, submitters));
          }
          
          const count = receiptsManagementRef.current.getFilteredCount();
          setReceiptFilteredCount(count);
        }
      }, 500);
      
      return () => clearInterval(interval);
    }
  }, [activeTab]);

  // Fetch workers for filter — only payees who actually have time entries
  // (employees and subcontractors alike). Server-side DISTINCT keeps the list
  // short and avoids PostgREST's 1,000-row cap as the expenses table grows.
  useEffect(() => {
    const fetchWorkers = async () => {
      const { data, error } = await supabase.rpc("get_time_entry_workers");

      if (error) {
        console.error("Error fetching workers:", error);
        return;
      }

      if (data) {
        setWorkers(data.map((w) => ({ id: w.id, name: w.name })));
      }
    };
    fetchWorkers();
  }, []);

  // Fetch projects for filter
  useEffect(() => {
    const fetchProjects = async () => {
      const { data } = (await supabase
        .from("projects")
        .select("id, project_number, project_name, category")
        .or(getProjectCategoryOrFilter())
        .order('project_number')) as any;

      if (data) {
        setProjects(
          data.map((p: any) => ({
            id: p.id,
            number: p.project_number,
            name: p.project_name,
          })),
        );
      }
    };
    fetchProjects();
  }, []);

  // Update pagination when totalCount changes (but not when filters change, as that's handled above)
  useEffect(() => {
    const expectedTotalPages = Math.ceil(totalCount / pageSize);
    if (currentPage > expectedTotalPages && expectedTotalPages > 0) {
      setCurrentPage(1);
    }
  }, [totalCount, pageSize, currentPage, pagination]);

  // Calculate totals
  useEffect(() => {
    if (timeEntries) {
      const hours = timeEntries.reduce((sum, e) => sum + e.hours, 0);
      const amount = timeEntries.reduce((sum, e) => sum + e.amount, 0);
      setTotalHours(hours);
      setTotalAmount(amount);
    }
  }, [timeEntries]);

  // Handler for reject dialog
  const handleReject = async (reason: string) => {
    return actions.handleReject(selection.selectedIds, reason);
  };

  // Fetch pending time entries count (all pending, not filtered)
  const fetchPendingTimeEntriesCount = async () => {
    try {
      // Canonical `is_time_entry` count — matches the table exactly so the badge
      // can never again count rows the table can't display (see src/utils/timeEntries.ts).
      const { count, error } = await supabase
        .from("expenses")
        .select("*", { count: "exact", head: true })
        .eq("is_time_entry", true)
        .or(EXCLUDE_ACTIVE_TIMERS_OR)
        .or(PENDING_APPROVAL_OR);

      if (error) {
        console.error("Error fetching pending time entries count:", error);
        return;
      }
      
      setPendingTimeEntriesCount(count || 0);
    } catch (error) {
      console.error("Error fetching pending time entries count:", error);
    }
  };

  // Fetch pending receipts count (only from receipts table)
  const fetchReceiptCount = async () => {
    try {
      const { count, error } = await supabase
        .from("receipts")
        .select("*", { count: "exact", head: true })
        .or(PENDING_APPROVAL_OR);

      if (error) {
        console.error("Error fetching pending receipts count:", error);
        return;
      }
      
      setReceiptCount(count || 0);
    } catch (error) {
      console.error("Error fetching receipt count:", error);
    }
  };

  // Set up real-time updates for pending time entries count
  useEffect(() => {
    fetchPendingTimeEntriesCount();
    
    const timeEntriesChannel = supabase
      .channel("time-entries-count-updates")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          // No category filter: the count now spans internal labor AND
          // subcontractor time (via is_time_entry), so refresh on any expenses change.
          table: "expenses",
        },
        () => {
          fetchPendingTimeEntriesCount();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(timeEntriesChannel);
    };
  }, []);

  // Set up real-time updates for receipt count
  useEffect(() => {
    fetchReceiptCount();
    
    const receiptsChannel = supabase
      .channel("receipts-updates")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "receipts",
        },
        fetchReceiptCount,
      )
      .subscribe();

    return () => {
      supabase.removeChannel(receiptsChannel);
    };
  }, []);

  const tabOptions = [
    {
      value: "entries",
      label: "Time Entries",
      icon: ClipboardCheck,
      badgeCount: pendingTimeEntriesCount,
    },
    {
      value: "receipts",
      label: "Receipts",
      icon: FileImage,
      badgeCount: receiptCount,
    },
  ];

  const handleTabChange = (value: string) => {
    setActiveTab(value);
    navigate(`/time-entries${value === "receipts" ? "?tab=receipts" : ""}`);
  };

  const setMobileView = (view: "team" | "all") => {
    const next = new URLSearchParams(searchParams);
    if (view === "all") next.set("view", "all");
    else next.delete("view");
    setSearchParams(next, { replace: true });
  };

  /** Both mobile views read the same rows through different caches — refresh both. */
  const refreshEverything = async () => {
    await Promise.all([refreshTimeEntries(), invalidateFieldTimeQueries(queryClient)]);
  };

  const handleResetFilters = () => {
    setFilters({
      dateFrom: null,
      dateTo: null,
      status: [],
      workerIds: [],
      projectIds: [],
    });
  };

  return (
    <MobilePageWrapper onRefresh={refreshEverything} enablePullToRefresh>
      <PageHeader
        icon={ClipboardCheck}
        title="Time Entries"
        description="Review time entries and manage receipts"
        actions={
          <>
            {canCreateTimeEntry && activeTab === "entries" && (
              <Button onClick={() => setCreateDialogOpen(true)} size="sm" className="hidden sm:flex items-center gap-1">
                <Plus className="h-4 w-4" />
                New Entry
              </Button>
            )}
            {activeTab === "receipts" && (
              <Button onClick={() => setAddReceiptModalOpen(true)} size="sm" className="hidden sm:flex items-center gap-1">
                <Plus className="h-4 w-4" />
                Add Receipt
              </Button>
            )}
            {activeTab === "entries" && (
              <>
                <ColumnSelector
                  columns={timeEntryColumnDefinitions}
                  visibleColumns={visibleColumns}
                  columnOrder={columnOrder}
                  onVisibleColumnsChange={setVisibleColumns}
                  onColumnOrderChange={setColumnOrder}
                  className="hidden sm:flex"
                />
                <Button variant="ghost" size="sm" onClick={() => setExportModalOpen(true)} className="hidden sm:flex">
                  <Download className="h-4 w-4 mr-1" />
                  Export CSV
                </Button>
              </>
            )}
            {activeTab === "receipts" && receiptsManagementRef.current && (
              <>
                <ColumnSelector
                  columns={receiptColumnDefinitions}
                  visibleColumns={receiptVisibleColumns}
                  columnOrder={receiptColumnOrder}
                  onVisibleColumnsChange={(cols) => {
                    const columnState = receiptsManagementRef.current?.getColumnState();
                    if (columnState) {
                      columnState.setVisibleColumns(cols);
                    }
                  }}
                  onColumnOrderChange={(order) => {
                    const columnState = receiptsManagementRef.current?.getColumnState();
                    if (columnState) {
                      columnState.setColumnOrder(order);
                    }
                  }}
                  className="hidden sm:flex"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="hidden sm:flex"
                  onClick={() => receiptsManagementRef.current?.exportToCSV()}
                >
                  <Download className="h-4 w-4 mr-1" />
                  Export CSV
                </Button>
              </>
            )}
          </>
        }
      />

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="w-full sm:w-auto overflow-hidden">
            <div className="sm:hidden">
              <MobileTabSelector
                value={activeTab}
                onValueChange={handleTabChange}
                options={tabOptions}
              />
            </div>

            <TabsList className="hidden w-full flex-wrap justify-start gap-2 rounded-full bg-muted/50 p-1 sm:flex">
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
                    {tab.badgeCount > 0 && (
                      <Badge 
                        variant="secondary" 
                        className="ml-1 text-xs font-semibold h-5 px-2 min-w-[1.5rem] flex items-center justify-center bg-slate-900 text-white border-0 hover:bg-slate-800"
                      >
                        {tab.badgeCount}
                      </Badge>
                    )}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>
        </div>

        <TabsContent value="entries" {...keepTab("entries", "space-y-4 min-h-[600px]")}>
          {isMobile && (
            <div className="flex gap-2" role="tablist" aria-label="Time entries view">
              {(["team", "all"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={mobileView === v}
                  onClick={() => setMobileView(v)}
                  className={cn(
                    "min-h-[44px] flex-1 rounded-lg border text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    mobileView === v
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-muted text-muted-foreground"
                  )}
                >
                  {v === "team" ? "Team week" : "All entries"}
                </button>
              ))}
            </div>
          )}

          {showTeamWeek && (
            <TeamTimesheet
              onEditEntry={(entry) => setEditingEntry(toListItem(entry))}
              onChanged={refreshTimeEntries}
            />
          )}

          {!showTeamWeek && (
          <TimeEntrySearchFilters
            filters={filters}
            onFiltersChange={setFilters}
            onReset={handleResetFilters}
            resultCount={totalCount}
            workers={workers}
            projects={projects}
          />
          )}
          
          {/* Bulk Actions for Desktop - Right above table like Receipts */}
          {!isMobile && selection.selectedIds.length > 0 && (
            <TimeEntryBulkActions
              selectedCount={selection.selectedIds.length}
              onApprove={() => actions.handleApprove(selection.selectedIds)}
              onReject={() => setRejectDialogOpen(true)}
              onDelete={() => setDeleteDialogOpen(true)}
              onCancel={selection.clearSelection}
            />
          )}
          
          {showTeamWeek ? null : isMobile ? (
            <TimeEntriesCardView
              timeEntries={timeEntries || []}
              selectedIds={selection.selectedIds}
              onSelectOne={selection.handleSelectOne}
              onEdit={(entry) => setEditingEntry(entry as TimeEntryListItem)}
              onApprove={(entryId) => actions.handleApprove([entryId])}
              onReject={(entry) => setRejectDialogEntry(entry as TimeEntryListItem)}
              canApprove={canApproveTimeEntries}
              canReject={canRejectTimeEntries}
              loading={loading}
              totalCount={totalCount}
              pagination={paginationProps}
              pageSize={pageSize}
              setPageSize={setPageSize}
              onBulkApprove={() => actions.handleApprove(selection.selectedIds)}
              onBulkReject={() => setRejectDialogOpen(true)}
              onBulkDelete={() => setDeleteDialogOpen(true)}
              onClearSelection={selection.clearSelection}
            />
          ) : (
            <ErrorBoundary>
              <TimeEntriesTable
                entries={sorting.sortedEntries}
                visibleColumns={visibleColumns}
                columnOrder={columnOrder}
                sortColumn={sorting.sortColumn}
                sortDirection={sorting.sortDirection}
                selectedIds={selection.selectedIds}
                onSort={sorting.handleSort}
                onSelectAll={selection.handleSelectAll}
                onSelectOne={selection.handleSelectOne}
                onApprove={(entryId) => actions.handleApprove([entryId])}
                onReject={(entryId) => {
                  selection.setSelectedIds([entryId]);
                  setRejectDialogOpen(true);
                }}
                onEdit={setEditingEntry}
                onViewProject={(projectId) => navigate(`/projects/${projectId}`)}
                totalCount={totalCount}
                totalHours={totalHours}
                totalAmount={totalAmount}
                loading={loading}
                pageSize={pageSize}
                setPageSize={setPageSize}
                pagination={paginationProps}
                renderSortIcon={sorting.renderSortIcon}
              />
            </ErrorBoundary>
          )}
          
          {isMobile && canCreateTimeEntry && (
            <>
              {/* In-flow room for the floating button, so at the end of the list it
                  does not sit on top of the last row. */}
              <div className="h-20" aria-hidden="true" />
              <Button
              variant="default"
              onClick={() => setCreateDialogOpen(true)}
              size="icon"
              className="fixed bottom-6 right-6 h-14 w-14 rounded-full shadow-lg z-50"
            >
              <Plus className="h-6 w-6 !text-white" />
            </Button>
            </>
          )}
        </TabsContent>

        <TabsContent value="receipts" {...keepTab("receipts", "space-y-4 min-h-[600px]")}>
          <ReceiptSearchFilters
            filters={receiptFilters}
            onFiltersChange={(newFilters) => {
              setReceiptFilters(newFilters);
              if (receiptsManagementRef.current) {
                receiptsManagementRef.current.setFilters(newFilters);
              }
            }}
            onReset={() => {
              const resetFilters: ReceiptFilters = {
                dateFrom: null,
                dateTo: null,
                status: [],
                payeeIds: [],
                projectIds: [],
                submittedBy: [],
                amount: null,
              };
              setReceiptFilters(resetFilters);
              if (receiptsManagementRef.current) {
                receiptsManagementRef.current.resetFilters();
              }
            }}
            resultCount={receiptFilteredCount}
            payees={receiptPayees}
            projects={receiptProjects}
            submitters={receiptSubmitters}
          />
          <ErrorBoundary>
            <ReceiptsManagement ref={receiptsManagementRef} />
          </ErrorBoundary>
          
          {isMobile && (
            <>
              {/* In-flow room for the floating button, so at the end of the list it
                  does not sit on top of the last row. */}
              <div className="h-20" aria-hidden="true" />
              <Button
              variant="default"
              onClick={() => setAddReceiptModalOpen(true)}
              size="icon"
              className="fixed bottom-6 right-6 h-14 w-14 rounded-full shadow-lg z-50"
            >
              <Plus className="h-6 w-6 !text-white" />
            </Button>
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* Modals */}
      <AdminCreateTimeEntrySheet
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        onSuccess={refreshEverything}
      />
      
      {editingEntry && (
        <AdminEditTimeEntrySheet
          entry={editingEntry}
          open={!!editingEntry}
          onOpenChange={(open) => !open && setEditingEntry(null)}
          onSuccess={() => {
            setEditingEntry(null);
            refreshEverything();
          }}
        />
      )}
      
      {rejectDialogEntry && (
        <RejectTimeEntryDialog
          open={!!rejectDialogEntry}
          onOpenChange={(open) => !open && setRejectDialogEntry(null)}
          entryCount={1}
          onConfirm={async (reason) => {
            const ok = await actions.handleReject([rejectDialogEntry.id], reason);
            if (ok) setRejectDialogEntry(null);
            return ok;
          }}
        />
      )}

      {/* Bulk Reject Dialog */}
      <RejectTimeEntryDialog
        open={rejectDialogOpen}
        onOpenChange={setRejectDialogOpen}
        entryCount={selection.selectedIds.length}
        onConfirm={(reason) => handleReject(reason)}
      />

      {/* Bulk Delete Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Time Entries</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete {selection.selectedIds.length} {selection.selectedIds.length === 1 ? 'time entry' : 'time entries'}?
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={() => {
                actions.handleDelete(selection.selectedIds);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      
      <AddReceiptModal
        open={addReceiptModalOpen}
        onClose={() => setAddReceiptModalOpen(false)}
        onSuccess={() => {
          setAddReceiptModalOpen(false);
          receiptsManagementRef.current?.refresh();
          fetchReceiptCount();
        }}
      />
      
      <TimeEntryExportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        entries={timeEntries || []}
        filters={filters}
        totalCount={totalCount}
      />
    </MobilePageWrapper>
  );
};

export default TimeEntriesPage;
