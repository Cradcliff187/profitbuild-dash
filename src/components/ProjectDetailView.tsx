import React, { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useLocation, useMatch, Outlet, useOutletContext } from "react-router-dom";
import { useScrollToTopOnNavigate } from "@/hooks/useScrollToTopOnNavigate";
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronsUpDown, Check, ArrowLeftCircle, Building2, ChevronLeft, ChevronRight, Menu, ChevronDown, Edit } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { ChangeOrderModal } from "@/components/project-detail/ChangeOrderModal";
import { getNavigationGroups, getSectionLabel, getSectionIcon } from "@/components/project-detail/projectNavigation";
import { Separator } from "@/components/ui/separator";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatProjectLabel } from "@/components/projects/ProjectOption";
import { ProjectAddressLocator } from "@/components/projects/ProjectAddressLocator";
import { Badge } from "@/components/ui/badge";
import { ProjectStatusBadge } from "@/components/ui/status-badge";
import { useIsMobile } from "@/hooks/use-mobile";
import { useRoles } from "@/contexts/RoleContext";
import { useDbFeatureFlag } from "@/hooks/useDbFeatureFlag";
import { useProjectData } from "@/hooks/useProjectData";
import { FieldQuickActionBar } from "@/components/schedule/FieldQuickActionBar";
import { AppBreadcrumbs } from "@/components/layout/AppBreadcrumbs";
import { useProjectBreadcrumbs } from "@/components/layout/useProjectBreadcrumbs";
import { cn } from "@/lib/utils";
import { Estimate } from "@/types/estimate";
import { Quote } from "@/types/quote";
import { Expense } from "@/types/expense";
import { supabase } from "@/integrations/supabase/client";
import {
  getProjectCategoryOrFilter,
  getShowSandboxProject,
  SANDBOX_PROJECT_NUMBER,
} from "@/utils/sandboxPreferences";
import { toast } from "sonner";
import { ProjectWithFinancials } from "@/types/projectFinancials";
import type { Database } from "@/integrations/supabase/types";
import { BrandedLoader } from "@/components/ui/branded-loader";

type ChangeOrder = Database['public']['Tables']['change_orders']['Row'];

// Context type for Outlet
export interface ProjectOutletContext {
  project: ProjectWithFinancials;
  estimates: Estimate[];
  quotes: Quote[];
  expenses: Expense[];
  changeOrders: ChangeOrder[];
  pendingTimeEntries: number;
  pendingReceipts: number;
  mediaCounts: { photos: number; videos: number };
  documentCount: number;
  loadProjectData: () => Promise<void>;
  handleSaveQuote: (quote: Quote) => Promise<void>;
  onEditChangeOrder: (co: ChangeOrder) => void;
  onCreateChangeOrder: () => void;
  isChangeOrderModalOpen: boolean;
  projectId: string;
}

// Hook for child routes to access project context
export function useProjectContext(): ProjectOutletContext {
  return useOutletContext<ProjectOutletContext>();
}

// Wrapper components removed - now handled by route components in project-routes folder

export const ProjectDetailView = () => {
  const { id: projectId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  // ProjectDetailView owns its own scroll container (h-full + inner overflow-auto),
  // so AppLayout's reset can't reach it — reset the inner scroller here too.
  const innerScrollRef = useRef<HTMLDivElement | null>(null);
  // AppLayout's instance owns the window; this one owns the project scroller.
  useScrollToTopOnNavigate(innerScrollRef, { id: 'project', includeWindow: false });
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const { isFieldWorker, isFieldWorkerOnly } = useRoles();
  // v2 field shell (PR 3): when the bottom FieldTabBar is mounted by AppLayout,
  // this view's own FieldQuickActionBar must sit ABOVE it, not under it.
  const { enabled: fieldHomeEnabled } = useDbFeatureFlag('field_worker_v2');
  const fieldShellActive = isFieldWorkerOnly && fieldHomeEnabled;

  const {
    project,
    estimates,
    quotes,
    expenses,
    changeOrders,
    pendingTimeEntries,
    pendingReceipts,
    mediaCounts,
    documentCount,
    isLoading,
    loadProjectData,
    handleSaveQuote,
  } = useProjectData(projectId, {
    // A field-only user's project screens show the job, not its money: skip
    // the estimates, quotes, expenses, change orders and financials entirely.
    officeData: !isFieldWorkerOnly,
  });

  const [projectOptions, setProjectOptions] = useState<Array<{ id: string; project_number: string | null; project_name: string | null; client_name: string | null }>>([]);
  const [projectSwitcherOpen, setProjectSwitcherOpen] = useState(false);

  // Secondary panel collapse state with persistence
  const [panelCollapsed, setPanelCollapsed] = useState(() => {
    const saved = localStorage.getItem('projectSidebarCollapsed');
    return saved === 'true';
  });

  // Force-collapse the sidebar on estimate/quote edit & new routes so the form
  // gets more horizontal breathing room. User preference in panelCollapsed stays
  // untouched — on route exit, effectiveCollapsed falls back to it automatically.
  const matchEstimateEdit = useMatch('/projects/:id/estimates/:estimateId/edit');
  const matchEstimateNew = useMatch('/projects/:id/estimates/new');
  const matchQuoteEdit = useMatch('/projects/:id/estimates/quotes/:quoteId/edit');
  const matchQuoteNew = useMatch('/projects/:id/estimates/quotes/new');
  // Pure field workers also force-collapse: their rail holds a single item
  // (Schedule) and the v2 bottom tabs own navigation — a one-item rail is
  // dead weight on a 768px iPad.
  const forceCollapsed = Boolean(matchEstimateEdit || matchEstimateNew || matchQuoteEdit || matchQuoteNew) || isFieldWorkerOnly;
  const effectiveCollapsed = forceCollapsed || panelCollapsed;

  // Mobile nav sheet state
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Change Order Modal State
  const [showChangeOrderModal, setShowChangeOrderModal] = useState(false);

  const [editingChangeOrder, setEditingChangeOrder] = useState<ChangeOrder | null>(null);

  // Breadcrumbs for current project route. Returns [] when project hasn't
  // loaded yet; the AppBreadcrumbs component renders null for <2 items.
  const breadcrumbItems = useProjectBreadcrumbs(project, estimates, quotes, isMobile);

  // The project switcher exists only in the desktop layout. The phone layout
  // returns before it, so loading every project for it there was pure waste
  // (a couple of hundred rows on each project page).
  useEffect(() => {
    if (projectId && !isMobile) {
      loadProjectOptions();
    }
  }, [projectId, isMobile]);

  // Sandbox-toggle gate. When the Settings → Developer toggle is OFF and the
  // user navigates to the SYS-TEST project (via direct URL, browser history,
  // a stale tab, or any cross-link surface that didn't filter), bounce them
  // back to /projects. This is the same intent as the global filters on
  // /projects, /quotes, and /expenses?tab=invoices — turning the sandbox
  // toggle off should hide everything associated with the test project, not
  // just the listings.
  const isSandboxProject = project?.project_number === SANDBOX_PROJECT_NUMBER;
  const sandboxBlocked = isSandboxProject && !getShowSandboxProject();
  useEffect(() => {
    if (sandboxBlocked) {
      toast.info("Sandbox project is hidden. Enable it in Settings → Developer.");
      navigate('/projects', { replace: true });
    }
  }, [sandboxBlocked, navigate]);

  // Invalidate media queries when returning from capture pages
  useEffect(() => {
    if (location.state?.activeTab === 'photos' || location.state?.activeTab === 'videos') {
      queryClient.invalidateQueries({ queryKey: ['project-media'] });
    }
  }, [location.state, queryClient]);

  // Persist sidebar collapse state
  useEffect(() => {
    localStorage.setItem('projectSidebarCollapsed', String(panelCollapsed));
  }, [panelCollapsed]);

  // Keyboard shortcut: Cmd/Ctrl+B to toggle sidebar
  useEffect(() => {
    const handleKeyboard = (e: KeyboardEvent) => {
      if (forceCollapsed) return; // No-op while force-collapsed on edit/new routes
      if ((e.metaKey || e.ctrlKey) && e.key === 'b') {
        e.preventDefault();
        setPanelCollapsed(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyboard);
    return () => window.removeEventListener('keydown', handleKeyboard);
  }, [forceCollapsed]);


  const loadProjectOptions = async () => {
    try {
      const { data, error } = await supabase
        .from('projects')
        .select('id, project_number, project_name, client_name, category')
        .or(getProjectCategoryOrFilter())
        .order('project_number', { ascending: true });

      if (error) throw error;
      setProjectOptions(data || []);
    } catch (error) {
      console.error('Error loading project options', error);
    }
  };

  const handleProjectSwitch = (targetProjectId: string) => {
    setProjectSwitcherOpen(false);
    if (targetProjectId && targetProjectId !== project.id) {
      navigate(`/projects/${targetProjectId}`);
    }
  };

  if (isLoading) {
    return <BrandedLoader message="Loading project details..." />;
  }

  // Render a loader (not the project content) while the sandbox-blocked
  // redirect effect runs. Without this guard, the user briefly sees the
  // SYS-TEST project's UI before the bounce kicks in.
  if (sandboxBlocked) {
    return <BrandedLoader message="Loading project details..." />;
  }

  if (!project) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <p className="text-lg font-medium mb-2">Project not found</p>
          <Button onClick={() => navigate('/projects')}>Back to Projects</Button>
        </div>
      </div>
    );
  }

  // Secondary panel navigation logic
  const currentSection = location.pathname.split("/").pop() || "";
  // isFieldWorkerOnly, NOT isFieldWorker (Rule 24). This filters the sheet down
  // to fieldWorkerSafe items — today a single entry — so passing isFieldWorker
  // gave an admin who ALSO holds field_worker a one-item "Navigate to" sheet on
  // mobile: no Overview, Expenses, Estimates, Cost Tracking, Documents or
  // Billing. That contradicted this view's own contract ("Admins-who-also-clock-
  // time keep the section selector and can navigate the full project") and made
  // the whole project unreachable from a phone for that account. Pure field
  // workers never reach this — their selector is hidden entirely below.
  // isMobile renames the `schedule` section to "Job" — same route, different
  // screen (Gantt vs field hub). See NavigationOptions.isMobile.
  const navigationGroups = getNavigationGroups({ isFieldWorker: isFieldWorkerOnly, isMobile });

  const isActive = (sectionUrl: string) => {
    if (sectionUrl === "" && currentSection === projectId) return true;
    return currentSection === sectionUrl;
  };

  const handleNavigation = (sectionUrl: string) => {
    const path = sectionUrl
      ? `/projects/${projectId}/${sectionUrl}`
      : `/projects/${projectId}`;
    navigate(path);
    setMobileNavOpen(false); // Auto-close mobile nav
  };

  // Mobile NavContent - Optimized for touch with 48px targets and 16px fonts
  const MobileNavContent = () => (
    <div className="flex flex-col h-full bg-white">
      {/* Back to Projects - Large touch target */}
      <div className="px-4 py-4 border-b border-border/40">
        <Button
          variant="ghost"
          size="lg"
          className="w-full justify-start gap-3 h-12 text-base text-muted-foreground hover:text-foreground hover:bg-muted/50"
          onClick={() => {
            navigate("/projects");
            setMobileNavOpen(false);
          }}
        >
          <ArrowLeft className="h-5 w-5" />
          Back to Projects
        </Button>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-5">
        {navigationGroups.map((group, groupIndex) => (
          <div key={group.label} className={cn("mb-8", groupIndex === 0 && "mt-0")}>
            {/* Section Header - Visible and clear */}
            <h3 className="px-4 mb-3 text-xs font-semibold text-muted-foreground/80 uppercase tracking-wider">
              {group.label}
            </h3>
            
            {/* Nav Items - 48px touch targets */}
            <div className="space-y-1">
              {group.items.map((item) => {
                const active = isActive(item.url);
                const Icon = item.icon;
                return (
                  <Button
                    key={item.title}
                    variant="ghost"
                    className={cn(
                      // Base - 48px min height, 16px font
                      "w-full justify-start gap-4 min-h-[48px] px-4",
                      "text-base font-normal rounded-lg",
                      "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                      // Active state
                      active && [
                        "bg-primary/8 text-foreground font-medium",
                        "border-l-[3px] border-primary -ml-[3px] pl-[calc(1rem+3px)]",
                      ]
                    )}
                    onClick={() => handleNavigation(item.url)}
                  >
                    <Icon className={cn(
                      "h-5 w-5 shrink-0",
                      active ? "text-primary" : "text-muted-foreground"
                    )} />
                    <span>{item.title}</span>
                  </Button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </div>
  );

  // Desktop NavContent - Compact for mouse with 36px targets and 14px fonts
  const DesktopNavContent = () => (
    <div className="flex flex-col h-full bg-[hsl(217,25%,15%)]">
      {/* Back to Projects */}
      <div className="px-3 py-3 border-b border-white/10">
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            "w-full justify-start gap-2 h-9 text-sm text-slate-400 hover:text-white hover:bg-white/5",
            effectiveCollapsed && "justify-center px-0"
          )}
          onClick={() => navigate("/projects")}
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          {!effectiveCollapsed && <span>Back to Projects</span>}
        </Button>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-2 py-3">
        {navigationGroups.map((group, groupIndex) => (
          <div key={group.label} className={cn("mb-5", groupIndex === 0 && "mt-0")}>
            {/* Section Header */}
            {!effectiveCollapsed && (
              <h3 className="px-3 mb-2 text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                {group.label}
              </h3>
            )}

            {/* Nav Items - 36px for mouse */}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(item.url);
                const Icon = item.icon;
                return (
                  <Button
                    key={item.title}
                    variant="ghost"
                    size="sm"
                    className={cn(
                      // Base - compact for desktop
                      "w-full justify-start gap-2.5 h-9 text-sm font-normal rounded-md",
                      "text-slate-300 hover:text-white hover:bg-white/8",
                      // Active state
                      active && [
                        "bg-orange-500/10 text-white font-medium",
                        "border-l-[3px] border-orange-500 -ml-[3px] pl-[calc(0.75rem+3px)]",
                      ],
                      // Collapsed mode
                      effectiveCollapsed && "justify-center px-0 w-10 mx-auto"
                    )}
                    onClick={() => handleNavigation(item.url)}
                    title={effectiveCollapsed ? item.title : undefined}
                  >
                    <Icon className={cn(
                      "h-4 w-4 shrink-0",
                      active ? "text-orange-400" : "text-slate-400"
                    )} />
                    {!effectiveCollapsed && <span>{item.title}</span>}
                  </Button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </div>
  );

  // Mobile: Use Sheet for navigation
  if (isMobile) {
    // Read the SECTION segment (position [2] after "projects" / ":id"), not the
    // last segment — deep routes like /estimates/new or /estimates/quotes/:id
    // otherwise collapse to "new" / ":id" and fall through to the default
    // "Overview" label in getSectionLabel.
    const segmentsForSection = location.pathname.split('/').filter(Boolean);
    const currentSection = segmentsForSection[2] || '';
    // The Job hub (schedule section) owns its own navigation — its "On this
    // job" + "Manage" rows cover every destination the section sheet offers
    // (Aug 2026, one-project-home model), so rendering the selector pill
    // there duplicates the nav and costs ~52px of chrome. It stays on
    // drilled-in sections (Expenses, Estimates, …) where it's the only
    // one-tap lateral move between sections.
    const onJobSection = currentSection === 'schedule';

    return (
      <div className="flex flex-col h-full bg-background">
        {/* Mobile Project Header - Redesigned */}
        <header className="border-b border-border/60 bg-background">
          {/* Project Identity Row */}
          <div className="flex items-start gap-3 px-4 py-3">
            {/* Back Button - replaces hamburger. Natural "back": return to
               wherever they tapped in from (Today, an assignment, the
               Notifications list). Only when there's no in-app history
               (location.key === 'default' — a cold deep-link) do we fall back
               to a role-appropriate home. Never force /time-tracker: for an
               admin-who-also-holds-field that route renders the OLD
               MobileTimeTracker (Rule 24 isFieldWorker vs isFieldWorkerOnly). */}
            <Button
              variant="ghost"
              size="icon"
              className="h-10 w-10 shrink-0 -ml-2 -mt-0.5"
              onClick={() => {
                if (location.key !== "default") {
                  navigate(-1);
                } else {
                  navigate(isFieldWorkerOnly ? "/" : "/projects");
                }
              }}
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>

            {/* Project Info. This header is PERSISTENT (it sits outside the
                scroll container), so every row it carries is permanent chrome.
                Pure field workers get two rows — identity and address — because
                client name and contract status are admin data on a field
                screen, and at 390px they were costing ~40px of the viewport for
                the whole session. Admins (incl. admins who also clock time,
                Rule 24) keep the full four-row header. */}
            <div className="flex-1 min-w-0">
              {isFieldWorkerOnly ? (
                /* Row 1: Number + Name on one line — number is fixed-width and
                   short, so the name gets the rest and truncates alone. */
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="font-mono text-xs font-semibold text-muted-foreground shrink-0">
                    {project.project_number}
                  </span>
                  <h1 className="text-base font-semibold text-foreground leading-tight truncate min-w-0">
                    {project.project_name}
                  </h1>
                </div>
              ) : (
                <>
                  {/* Row 1: Number + Status */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-semibold text-muted-foreground">
                      {project.project_number}
                    </span>
                    <ProjectStatusBadge status={project.status} size="sm" />
                  </div>

                  {/* Row 2: Project Name — prominent, allows wrapping */}
                  <h1 className="text-base font-semibold text-foreground leading-tight mt-1 line-clamp-2">
                    {project.project_name}
                  </h1>

                  {/* Row 3: Client Name */}
                  <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                    <span className="text-sm text-muted-foreground truncate min-w-0">
                      {project.client_name}
                    </span>
                  </div>
                </>
              )}

              {/* Address — FULL text, wraps, always visible (restored Jul 2026
                  per Chris: the pin-only badge hid the address behind a tap;
                  field crews glance at this row constantly). Tap opens the
                  directions/copy sheet. Kept for BOTH personas — it's the one
                  header row a field worker actually reads. */}
              <ProjectAddressLocator
                address={project.address}
                variant="header-inline"
                className="mt-1"
              />
            </div>

            {/* Edit Project — direct icon button. Used to be wrapped in a
                DropdownMenu with a single item, which cost an extra tap and
                added visual noise. Hidden for pure field workers (R3) — they
                can't reach /edit. Admins-who-also-clock-time still see it. */}
            {!isFieldWorkerOnly && (
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 shrink-0"
                onClick={() => navigate(`/projects/${project.id}/edit`)}
                aria-label="Edit project"
              >
                <Edit className="h-5 w-5" />
              </Button>
            )}
          </div>

          {/* Section Selector — opens the navigation sheet. Hidden for pure
              field workers (R3): the only fieldWorkerSafe item is Schedule, so
              the dropdown would show a single entry — empty UI. Admins-who-
              also-clock-time keep the section selector and can navigate the
              full project. Also hidden on the Job section — see onJobSection
              above (the hub rows are the nav there). */}
          {!isFieldWorkerOnly && !onJobSection && (
          <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
            <SheetTrigger asChild>
              <button
                className={cn(
                  "w-full flex items-center justify-between",
                  "min-h-[52px] px-4 py-3",
                  "bg-gradient-to-r from-white to-slate-50",
                  "border-2 border-slate-200",
                  "hover:border-primary hover:shadow-md",
                  "active:from-primary/5 active:to-primary/10",
                  "transition-all duration-200"
                )}
              >
                <div className="flex items-center gap-3">
                  {(() => {
                    const Icon = getSectionIcon(currentSection);
                    return (
                      <div className="p-2 bg-primary/10 rounded-lg transition-colors flex-shrink-0">
                        <Icon className="h-5 w-5 text-primary" />
                      </div>
                    );
                  })()}
                  <span className="text-base font-semibold text-foreground">
                    {getSectionLabel(currentSection, true)}
                  </span>
                </div>
                <ChevronDown className="h-5 w-5 text-primary transition-transform duration-300" />
              </button>
            </SheetTrigger>
            
            <SheetContent
              side="bottom"
              className="h-auto max-h-[70vh] rounded-t-2xl p-0"
            >
              {/* Drag Handle + Title */}
              <div className="px-4 py-4 border-b border-border/40">
                <div className="w-12 h-1 bg-muted-foreground/30 rounded-full mx-auto mb-3" />
                <h2 className="text-lg font-semibold text-center">Navigate to</h2>
              </div>
              
              {/* Navigation Options - Enhanced for touch */}
              <nav className="px-2 py-3 overflow-y-auto">
                {navigationGroups.map((group) => (
                  <div key={group.label} className="mb-4">
                    <h3 className="px-4 mb-2 text-xs font-semibold text-muted-foreground/70 uppercase tracking-wide">
                      {group.label}
                    </h3>
                    <div className="space-y-0.5">
                      {group.items.map((item) => {
                        const active = isActive(item.url);
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.title}
                            className={cn(
                              "w-full flex items-center gap-4 min-h-[52px] px-4 rounded-xl",
                              "text-base transition-colors",
                              active 
                                ? "bg-primary/10 text-primary font-medium" 
                                : "text-foreground active:bg-muted/50"
                            )}
                            onClick={() => handleNavigation(item.url)}
                          >
                            <Icon className={cn(
                              "h-5 w-5 shrink-0",
                              active ? "text-primary" : "text-muted-foreground"
                            )} />
                            <span>{item.title}</span>
                            {active && (
                              <Check className="h-5 w-5 ml-auto text-primary" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </nav>
              
              {/* Safe area padding for iOS bottom */}
              <div className="h-6" />
            </SheetContent>
          </Sheet>
          )}
        </header>

        {/* Breadcrumbs — only shown on mobile when we're drilled in past the
           section (4+ items: Projects › Project › Section › …). At 3 items the
           section selector above is redundant with the terminal crumb, so we
           suppress to keep the mobile header dense. */}
        {breadcrumbItems.length >= 4 && (
          <div className="px-4 py-2 border-b border-border/40 bg-background">
            <AppBreadcrumbs items={breadcrumbItems} />
          </div>
        )}

        {/* Content — bottom padding covers the FieldQuickActionBar (h-14 +
           py-2.5 + border ≈ 77px) PLUS the iOS home-indicator inset, which
           the bar now really carries since `.pb-safe` became a live utility
           (Aug 2026, index.css). Plain pb-20 left content hidden behind the
           bar on notched iPhones. */}
        <div
          ref={innerScrollRef}
          className={cn(
            "flex-1 overflow-auto w-full max-w-full box-border min-w-0",
            "pb-[calc(5rem_+_env(safe-area-inset-bottom))]",
            // Extra clearance when BOTH bottom bars are present (v2 shell):
            // FieldTabBar (~64px + inset) + lifted FieldQuickActionBar above.
            fieldShellActive && "pb-[calc(10rem_+_env(safe-area-inset-bottom))]"
          )}
          data-project-detail-content
          style={{ maxWidth: '100%', width: '100%' }}
        >
          <Outlet context={{
            project,
            estimates,
            quotes,
            expenses,
            changeOrders,
            pendingTimeEntries,
            pendingReceipts,
            mediaCounts,
            documentCount,
            loadProjectData,
            handleSaveQuote,
            onEditChangeOrder: (co: ChangeOrder) => {
              setEditingChangeOrder(co);
              setShowChangeOrderModal(true);
            },
            onCreateChangeOrder: () => {
              setEditingChangeOrder(null);
              setShowChangeOrderModal(true);
            },
            isChangeOrderModalOpen: showChangeOrderModal,
            projectId: projectId!,
          }} />
        </div>

        {/* Global Quick Action Bar — single capture/note affordance for the
           entire project detail nav tree on mobile. Persistent bottom bar with
           three large pills: Note, Camera, Attach. Replaces per-page FABs and
           per-card inline inputs. Not rendered on /field-schedule/:id because
           that route lives outside ProjectDetailView and has its own bar. */}
        {/* Under the v2 shell the AppLayout FieldTabBar owns bottom-0; lift the
            capture bar to sit directly above it (Rule 14 override pattern).
            The lift's bottom offset already includes the safe-area inset, so
            also zero out the bar's own `.pb-safe` padding — since that class
            became a live utility (Aug 2026) it would otherwise count the
            inset twice and fatten the lifted bar by ~34px on notched phones. */}
        <div
          className={
            fieldShellActive
              ? "[&>div:first-child]:!bottom-[calc(64px+env(safe-area-inset-bottom))] [&>div:first-child]:!pb-0"
              : undefined
          }
        >
          <FieldQuickActionBar projectId={project.id} onNoteCreated={loadProjectData} />
        </div>

        {/* Change Order Modal */}
        <ChangeOrderModal
          open={showChangeOrderModal && !!project}
          onOpenChange={setShowChangeOrderModal}
          projectId={project?.id || ''}
          editingChangeOrder={editingChangeOrder}
          onSuccess={() => {
            setEditingChangeOrder(null);
            loadProjectData();
          }}
          onCancel={() => {
            setEditingChangeOrder(null);
          }}
        />
      </div>
    );
  }

  // Desktop: Secondary panel with main content
  return (
    <TooltipProvider>
    <div className="flex h-screen overflow-hidden">
      {/* Secondary Navigation Panel - Sticky */}
      <aside
          className={cn(
            "sticky top-0 self-start h-screen border-r border-white/10",
            "bg-[hsl(217,25%,15%)] transition-all duration-200 flex flex-col shrink-0 relative",
            effectiveCollapsed ? "w-14" : "w-52"  // 56px collapsed, 208px expanded
          )}
      >
        <DesktopNavContent />

        {/* Hover-Revealed Collapse Toggle Handle — hidden on force-collapsed routes */}
        {!forceCollapsed && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={() => setPanelCollapsed(!panelCollapsed)}
                className={cn(
                  "absolute top-1/2 -translate-y-1/2 -right-3 z-50",
                  "w-6 h-16 flex items-center justify-center",
                  "opacity-0 hover:opacity-100 focus:opacity-100 transition-opacity duration-200",
                  "group cursor-pointer outline-none"
                )}
                aria-label={panelCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                <div className={cn(
                  "w-1 h-12 rounded-full bg-white/20 group-hover:bg-orange-500/60 group-focus:bg-orange-500/60 transition-all",
                  panelCollapsed && "bg-orange-500/40"
                )} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}>
              <p className="text-xs">
                {panelCollapsed ? "Expand" : "Collapse"} sidebar
                <kbd className="ml-1.5 px-1 py-0.5 text-[10px] bg-muted rounded border">⌘B</kbd>
              </p>
            </TooltipContent>
          </Tooltip>
        )}

        {/* Compact Bottom Toggle (fallback) — hidden on force-collapsed routes */}
        {!forceCollapsed && (
          <div className="p-2 border-t border-white/10 mt-auto">
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "w-full justify-center h-8 text-xs text-slate-400 hover:text-white hover:bg-white/5",
                panelCollapsed && "px-0"
              )}
              onClick={() => setPanelCollapsed(!panelCollapsed)}
              title={panelCollapsed ? "Expand (⌘B)" : "Collapse (⌘B)"}
            >
              {panelCollapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <>
                  <ChevronLeft className="h-4 w-4 mr-1" />
                  <span>Collapse</span>
                </>
              )}
            </Button>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Compact Header */}
        <header className="sticky top-0 z-10 bg-background shadow-sm">
          <div className="px-3 py-3 sm:px-4 sm:py-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            {/* Left: Project Switcher */}
            <div className={cn("min-w-0", isMobile ? "w-full" : "flex-1 max-w-xl")}>
              <Popover open={projectSwitcherOpen} onOpenChange={setProjectSwitcherOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn(
                      "h-10 gap-2 truncate border-border focus-visible:border-foreground/40 focus-visible:shadow-[inset_0_0_0_1px_hsl(var(--foreground)/0.15)]", 
                      isMobile ? "w-full justify-between" : "justify-between max-w-[480px]"
                    )}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Building2 className="h-4 w-4 text-muted-foreground" />
                      <span className="truncate text-left">
                        {formatProjectLabel(project.project_number, project.project_name)}
                      </span>
                    </div>
                    <ChevronsUpDown className="h-3 w-3 opacity-60" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[320px] sm:w-[480px] overflow-hidden p-0 border border-border rounded-lg shadow-md" align="start">
                  <Command className="bg-background">
                    <div className="px-2 py-2">
                      <CommandInput placeholder="Search projects..." className="h-9 text-sm rounded-md border border-border focus-visible:border-foreground/40 focus-visible:shadow-[inset_0_0_0_1px_hsl(var(--foreground)/0.15)]" />
                    </div>
                    <CommandEmpty>No projects found.</CommandEmpty>
                    <CommandList>
                      <CommandGroup>
                        {projectOptions.map((proj) => (
                          <CommandItem
                            key={proj.id}
                            value={formatProjectLabel(proj.project_number, proj.project_name)}
                            onSelect={() => handleProjectSwitch(proj.id)}
                          >
                            <div className="flex w-full items-center gap-2">
                              <span className="flex-1 min-w-0 truncate text-sm font-medium">
                                {formatProjectLabel(proj.project_number, proj.project_name)}
                              </span>
                              {proj.id === project.id && (
                                <Check className="h-4 w-4 text-primary shrink-0" />
                              )}
                            </div>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            {/* Right: Metadata */}
            <div className="flex items-start justify-between gap-3 sm:items-center sm:gap-3">
              {/* Client Info + Address Group */}
              <div className="flex-1 min-w-0 space-y-1.5 sm:flex-initial sm:space-y-1.5">
                <div className={cn(
                  "flex flex-wrap items-center gap-x-2 gap-y-1",
                  isMobile ? "text-sm" : "text-sm sm:justify-end"
                )}>
                  <span className={cn(
                    "truncate font-medium",
                    isMobile ? "max-w-[200px]" : ""
                  )}>
                    {project.client_name}
                  </span>
                </div>
                {/* Address chip — always rendered (muted "No address" when the
                    project has none). Whole chip deep-links to Google Maps. */}
                <div className="flex sm:justify-end">
                  <ProjectAddressLocator address={project.address} variant="header-chip" />
                </div>
              </div>

              {/* Edit Project — direct icon button (was a single-item dropdown
                  menu; one click instead of two). */}
              {!isMobile && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                  onClick={() => navigate(`/projects/${project.id}/edit`)}
                  aria-label="Edit project"
                >
                  <Edit className="h-4 w-4" />
                </Button>
              )}

              {/* Divider (Desktop only) */}
              {!isMobile && (
                <div className="hidden sm:block h-10 w-px bg-border flex-shrink-0" />
              )}

              {/* Status Badge */}
              <ProjectStatusBadge
                status={project.status}
                size="sm"
                className="flex-shrink-0"
              />
            </div>
          </div>
          </div>
          <div className="h-[3px] bg-gradient-to-r from-primary to-orange-400" />
        </header>

        {/* Main Content Area */}
        <main ref={innerScrollRef as React.RefObject<HTMLElement | null>} className="flex-1 overflow-auto p-3 space-y-3">
          {/* Breadcrumbs — always rendered on desktop when we're inside a
             project (hidden by AppBreadcrumbs itself when fewer than 2 items). */}
          {breadcrumbItems.length >= 2 && (
            <AppBreadcrumbs items={breadcrumbItems} className="px-1" />
          )}
          <Outlet context={{
            project,
            estimates,
            quotes,
            expenses,
            changeOrders,
            pendingTimeEntries,
            pendingReceipts,
            mediaCounts,
            documentCount,
            loadProjectData,
            handleSaveQuote,
            onEditChangeOrder: (co: ChangeOrder) => {
              setEditingChangeOrder(co);
              setShowChangeOrderModal(true);
            },
            onCreateChangeOrder: () => {
              setEditingChangeOrder(null);
              setShowChangeOrderModal(true);
            },
            isChangeOrderModalOpen: showChangeOrderModal,
            projectId: projectId!,
          }} />
        </main>


      {/* Change Order Modal */}
      <ChangeOrderModal
        open={showChangeOrderModal && !!project}
        onOpenChange={setShowChangeOrderModal}
        projectId={project?.id || ''}
        editingChangeOrder={editingChangeOrder}
        onSuccess={() => {
          setEditingChangeOrder(null);
          loadProjectData();
        }}
        onCancel={() => {
          setEditingChangeOrder(null);
        }}
      />
      </div>
    </div>
    </TooltipProvider>
  );
};
