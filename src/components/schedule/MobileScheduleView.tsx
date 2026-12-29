import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  Calculator,
  Camera,
  ChevronRight,
  ClipboardCheck,
  Clock,
  DollarSign,
  FileEdit,
  FileText,
  FolderOpen,
  Package,
  Receipt,
  StickyNote,
  Target,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { HubRow } from "@/components/ui/hub-row";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { useProjectContext } from "@/components/ProjectDetailView";
import { format } from "date-fns";
import { useRoles } from "@/contexts/RoleContext";
import { useDbFeatureFlag } from "@/hooks/useDbFeatureFlag";
import { useJobEstimateSends } from "@/hooks/useJobEstimateSends";
import { ordinalWord, summarizeSends } from "@/utils/estimateSends";
import { isFeatureEnabled } from "@/lib/featureFlags";
import { getExpiringQuotes } from "@/utils/projectDashboard";
import { useScheduleTasks } from "@/components/schedule/hooks/useScheduleTasks";
import { FieldScheduleTable } from "@/components/schedule/FieldScheduleTable";
import { FieldMediaGallery } from "@/components/schedule/FieldMediaGallery";
import { FieldDocumentsList } from "@/components/schedule/FieldDocumentsList";
import { ProjectNotesTimeline } from "@/components/ProjectNotesTimeline";
import { ProjectMaterialsList } from "@/components/materials/ProjectMaterialsList";
import { useProjectMaterials } from "@/hooks/useProjectMaterials";
import { useAuth } from "@/contexts/AuthContext";
import { formatDateForDB, parseDateOnly } from "@/utils/dateUtils";
import {
  formatStartTime12h,
  useProjectDayAssignment,
} from "@/components/today/todayData";
import { ScheduleTask } from "@/types/schedule";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ProjectPeopleCard } from "@/components/projects/ProjectPeopleCard";
import { hasProjectPeopleColumns } from "@/utils/projectSource";

/**
 * Project field view — the "what am I doing here?" screen (`/projects/:id/schedule`
 * on mobile, and at every width for pure field workers).
 *
 * Shape (Jul 2026): a HUB plus drill-down sub-pages. It replaced a five-tab
 * strip that was a second tab bar nested inside the app's `FieldTabBar` — two
 * identical interaction patterns 500px apart, in different visual languages.
 * At 390px the strip also scrolled horizontally, which parked Materials off the
 * right edge with no affordance: a shipped feature that was undiscoverable on
 * the exact device it was built for.
 *
 * The hub follows the Today home's rules (Rule 35): the hero answers the
 * question, payload beats counts, and there is ONE navigation layer per screen.
 * Verbs live in the `FieldQuickActionBar` (Note / Camera / Attach) mounted by
 * ProjectDetailView — this surface is reference + navigation only.
 *
 *   hub          → "Today here" dispatch note · peer rows for everything else
 *   sub-page     → one section, full viewport, with a back row
 *
 * The SCHEDULE IS A PEER ROW, not the hub's payload (Jul 16 2026). It was
 * inline, on the theory that tasks are why this screen exists. The data says
 * otherwise: of 65 schedulable lines on active construction projects, TWO have
 * ever been marked complete, and 2 of 18 active projects have dated tasks — and
 * the inline list was actively misleading, showing bulk-defaulted past dates
 * under "Upcoming". Dispatch (`crew_day_assignments`) is the real scheduling
 * model here, and it's the hero. If estimate scheduling ever gets adopted,
 * promoting this row back to inline is a small change — revisit on evidence,
 * not on principle.
 *
 * URL contract is UNCHANGED — `?tab=` still selects the section, so mention
 * notifications deep-linking to `?tab=notes` (Rule 18 / the legacy
 * `/field-schedule/:id` redirect) land exactly where they always did. The
 * param picks a sub-page; absent means the hub. The pre-hub `?tab=tasks`
 * aliases to the schedule sub-page.
 *
 * House rules shared with Today (Gotchas #53/#54/#55/#56/#63): no realtime,
 * user from `useAuth()` context — never `supabase.auth.getUser()` — plain
 * `useQuery`, errors thrown.
 *
 * ONE PROJECT HOME (Aug 2026): this hub is now the mobile project home for
 * EVERY role — `/projects/:id` redirects here (ProjectOverviewRoute), which
 * retired the separate mobile Overview dashboard. Admin/manager users get a
 * money-pulse hero + "Manage" section rows composed ON TOP of the field hub
 * (Rule 24 additive-combo behavior: an admin who's also dispatched sees the
 * dispatch hero AND the money pulse). All admin data rides the outlet
 * context ProjectDetailView already loads — zero queries were added, and
 * field-only crews see no cost data anywhere on this surface.
 */

type SubPage = "schedule" | "notes" | "media" | "docs" | "materials";

const SUB_PAGES: {
  id: SubPage;
  icon: React.ElementType;
  label: string;
  blurb: string;
}[] = [
  {
    id: "schedule",
    icon: ClipboardCheck,
    label: "Schedule",
    blurb: "Tasks and dates for this job",
  },
  {
    id: "media",
    icon: Camera,
    label: "Photos & video",
    blurb: "Site progress and issues",
  },
  {
    id: "docs",
    icon: FileText,
    label: "Drawings & docs",
    blurb: "Plans, permits, specs",
  },
  {
    id: "materials",
    icon: Package,
    label: "Materials",
    blurb: "Deliveries and long-lead items",
  },
  {
    id: "notes",
    icon: StickyNote,
    label: "Notes",
    blurb: "Messages about this job",
  },
];

/** `?tab=tasks` was the pre-hub default. Tasks now live on the schedule sub-page. */
const LEGACY_TAB_ALIASES: Record<string, SubPage> = { tasks: "schedule" };


interface MobileScheduleViewProps {
  projectId: string;
  projectStartDate: Date | null | undefined;
  projectEndDate: Date | null | undefined;
}

export function MobileScheduleView({
  projectId,
  projectStartDate,
  projectEndDate,
}: MobileScheduleViewProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin, isManager } = useRoles();

  // One project home (Aug 2026): /projects/:id on mobile redirects here, so
  // this hub carries the admin/manager view too — a money-pulse hero + Manage
  // rows composed ON TOP of the field hub, never replacing it (Rule 24:
  // combo users are additive — an admin who's also dispatched sees the
  // dispatch hero AND the money pulse). Data comes from the outlet context
  // that ProjectDetailView already loads — zero new queries, keeping the
  // field-path house rules (no realtime, no auth calls) intact.
  const {
    project,
    estimates,
    quotes,
    expenses,
    changeOrders,
    pendingTimeEntries,
    pendingReceipts,
    documentCount,
  } = useProjectContext();
  const showManage = isAdmin || isManager;
  // When the proposal last went out, on the Estimates row (Rule 56). Office roles only, behind the
  // flag: a field worker's phone asks for nothing here.
  const { enabled: estimatesOutOn } = useDbFeatureFlag("estimates_out", { ask: showManage });
  const { data: jobSends } = useJobEstimateSends(projectId, showManage && estimatesOutOn);
  const sentSummary = summarizeSends(jobSends);
  const sentBlurb = sentSummary
    ? `Sent ${format(new Date(sentSummary.current.sent_at), "MMM d, yyyy")}${sentSummary.count > 1 ? ` · ${ordinalWord(sentSummary.count)} send` : ""}`
    : null;

  const urlTab = searchParams.get("tab");
  const resolvedTab = urlTab ? (LEGACY_TAB_ALIASES[urlTab] ?? urlTab) : null;
  // Anything that isn't a known sub-page resolves to the hub.
  const subPage: SubPage | null = SUB_PAGES.some((p) => p.id === resolvedTab)
    ? (resolvedTab as SubPage)
    : null;

  const openSubPage = (id: SubPage) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", id);
        return next;
      },
      // Push (not replace) so the device Back gesture returns to the hub —
      // matching the back row and the platform expectation for a drill-down.
      { replace: false },
    );
  };

  const closeSubPage = () => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("tab");
        return next;
      },
      { replace: false },
    );
  };

  const { tasks, isLoading, error, updateTask, loadTasks } = useScheduleTasks({
    projectId,
    projectStartDate: projectStartDate ?? new Date(),
    projectEndDate: projectEndDate ?? new Date(),
  });

  // Today's dispatch instruction for THIS project, if this worker is on it.
  // Recomputed each render so a focus refetch after midnight rolls forward.
  const todayISO = formatDateForDB(new Date());
  // Anchors the Tasks section's RELATIVE groupings — "Today / Active" and
  // "This Week" only mean something against a stated date, and this view can
  // sit open on a phone in a truck for hours before a focus refetch.
  const friendlyDate = parseDateOnly(todayISO).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
  const assignmentQuery = useProjectDayAssignment(
    user?.id,
    projectId,
    todayISO,
  );
  const assignment = assignmentQuery.data ?? null;
  const assignmentTime = assignment
    ? formatStartTime12h(assignment.start_time)
    : null;

  const notesCount = useQuery({
    queryKey: ["project-notes-count", projectId],
    queryFn: async () => {
      // Ask for the number, not the rows: a count needs no download (and is
      // not cut off at 1,000 the way a list of ids is).
      const { count, error } = await supabase
        .from("project_notes")
        .select("id", { count: "exact", head: true })
        .eq("project_id", projectId);
      if (error) throw error;
      return count || 0;
    },
    enabled: !!projectId,
  });

  // Counts both real media rows AND image/video note attachments, matching
  // what getProjectMediaList returns for the grid so the count stays honest.
  const mediaCount = useQuery({
    queryKey: ["project-media-count", projectId],
    queryFn: async () => {
      const [mediaRes, notesRes] = await Promise.all([
        supabase.from("project_media").select("id", { count: "exact", head: true }).eq("project_id", projectId),
        supabase
          .from("project_notes")
          .select("id", { count: "exact", head: true })
          .eq("project_id", projectId)
          .not("attachment_url", "is", null)
          .in("attachment_type", ["image", "video"]),
      ]);
      if (mediaRes.error) throw mediaRes.error;
      if (notesRes.error) throw notesRes.error;
      return (mediaRes.count || 0) + (notesRes.count || 0);
    },
    enabled: !!projectId,
  });

  // Includes "other" so field-attached PDFs/docs (via FieldQuickActionBar's
  // Attach button) are visible alongside the reference docs (drawing, permit,
  // license, specification) field workers already see.
  const docsCount = useQuery({
    queryKey: ["project-docs-count", projectId],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("project_documents")
        .select("id", { count: "exact", head: true })
        .eq("project_id", projectId)
        .in("document_type", [
          "drawing",
          "permit",
          "license",
          "specification",
          "other",
        ]);
      if (error) throw error;
      return count || 0;
    },
    enabled: !!projectId,
  });

  const { materials } = useProjectMaterials(projectId);

  const counts: Record<SubPage, number | undefined> = {
    schedule: tasks.length || undefined,
    notes: notesCount.data,
    media: mediaCount.data,
    docs: docsCount.data,
    materials: materials.length || undefined,
  };

  const handleTaskUpdate = async (task: ScheduleTask) => {
    try {
      await updateTask(task);
      toast.success("Task updated");
    } catch (err) {
      console.error("Error updating task:", err);
      toast.error("Failed to update task");
    }
  };

  // --- Admin money pulse + Manage rows (hub only, admin/manager only) ---
  // Mirrors what the retired mobile Overview showed (Contract/Estimate,
  // PO #, contingency, final margin when closed) — same fields, same
  // formatting rules, folded into the hub's visual grammar. Financial math
  // stays in the DB per Rule 1; these are display-only reads.
  const money0 = (v?: number | string | null) =>
    "$" + Math.round(Number(v) || 0).toLocaleString("en-US");
  const currentEstimate = estimates?.find((e) => e.is_current_version);
  const isClosed =
    project?.status === "complete" || project?.status === "cancelled";
  const moneyLabel = project?.status === "estimating" ? "Estimate" : "Contract";
  const moneyValue =
    project?.status === "estimating"
      ? Number(currentEstimate?.total_amount)
        ? money0(currentEstimate!.total_amount)
        : "—"
      : Number(project?.contracted_amount)
        ? money0(project!.contracted_amount)
        : "—";
  const contingencyTotal = Number(project?.contingency_amount) || 0;
  const contingencyRemaining = Number(project?.contingency_remaining) || 0;
  const contingencyUsed = Math.max(contingencyTotal - contingencyRemaining, 0);
  const contingencyUsedPct =
    contingencyTotal > 0 ? (contingencyUsed / contingencyTotal) * 100 : 0;
  const hasContingency = contingencyTotal > 0;
  // total_invoiced rides the projects row but isn't on the Project TS type
  // (same gap ProjectOperationalDashboard works around).
  const totalInvoiced =
    Number((project as { total_invoiced?: number | null })?.total_invoiced) ||
    0;
  const actualMargin = Number(project?.actual_margin) || 0;

  // Tappable needs-attention chips — context-derived only (the retired mobile
  // Overview rendered these as one dead joined string; here each chip
  // navigates). Deliberately omits the stale-data checks that needed extra
  // queries — this surface stays zero-fetch.
  const attention: { key: string; label: string; onClick: () => void }[] = [];
  if (showManage && project) {
    if (pendingTimeEntries > 0) {
      attention.push({
        key: "time",
        label: `${pendingTimeEntries} pending time ${pendingTimeEntries === 1 ? "entry" : "entries"}`,
        onClick: () => navigate("/time-entries?status=pending"),
      });
    }
    if (pendingReceipts > 0) {
      attention.push({
        key: "receipts",
        label: `${pendingReceipts} pending ${pendingReceipts === 1 ? "receipt" : "receipts"}`,
        onClick: () =>
          navigate(`/time-entries?tab=receipts&project=${projectId}`),
      });
    }
    const pendingCOs = changeOrders.filter(
      (co) => co.status === "pending",
    ).length;
    if (pendingCOs > 0) {
      attention.push({
        key: "cos",
        label: `${pendingCOs} pending CO${pendingCOs === 1 ? "" : "s"}`,
        onClick: () => navigate(`/projects/${projectId}/changes`),
      });
    }
    const expiringQuotes = getExpiringQuotes(quotes, 7).length;
    if (expiringQuotes > 0) {
      attention.push({
        key: "quotes",
        label: `${expiringQuotes} expiring quote${expiringQuotes === 1 ? "" : "s"}`,
        onClick: () => navigate(`/projects/${projectId}/estimates`),
      });
    }
    if (hasContingency) {
      const remainingPct = (contingencyRemaining / contingencyTotal) * 100;
      if (remainingPct <= 25) {
        attention.push({
          key: "contingency",
          label: `Contingency ${remainingPct.toFixed(0)}% left`,
          onClick: () => navigate(`/projects/${projectId}/changes`),
        });
      }
    }
  }

  // Admin sections as peer drill-down rows. Same role filter philosophy as
  // getNavigationGroups; counts come free from the outlet context. "All
  // documents" is the full Documents hub (contracts, invoices, reports) —
  // distinct from the field "Drawings & docs" sub-page, which stays limited
  // to field-relevant types (Rule 29/37).
  const manageRows: {
    key: string;
    icon: React.ElementType;
    label: string;
    blurb: string;
    to: string;
    count?: number;
  }[] = showManage
    ? [
        {
          key: "control",
          icon: Target,
          label: "Cost analysis",
          blurb: "Budget vs actual, by line",
          to: "control",
        },
        {
          key: "estimates",
          icon: Calculator,
          label: "Estimates & quotes",
          blurb: sentBlurb ?? "Versions and vendor quotes",
          to: "estimates",
          count: estimates?.length || undefined,
        },
        {
          key: "changes",
          icon: FileEdit,
          label: "Change orders",
          blurb: "Scope and contract changes",
          to: "changes",
          count: changeOrders?.length || undefined,
        },
        {
          key: "expenses",
          icon: DollarSign,
          label: "Expenses",
          blurb: "Costs booked to this job",
          to: "expenses",
          count: expenses?.length || undefined,
        },
        ...(isFeatureEnabled("aiaBilling")
          ? [
              {
                key: "billing",
                icon: Receipt,
                label: "Billing (AIA)",
                blurb: "Pay applications",
                to: "billing",
              },
            ]
          : []),
        {
          key: "documents",
          icon: FolderOpen,
          label: "All documents",
          blurb: "Contracts, invoices, reports",
          to: "documents",
          count: documentCount || undefined,
        },
      ]
    : [];

  // --- Sub-page: one section, full viewport ---
  if (subPage) {
    const meta = SUB_PAGES.find((p) => p.id === subPage)!;
    return (
      <div className="mx-auto max-w-2xl md:max-w-3xl lg:max-w-5xl">
        <div className="flex items-center gap-1 mb-3">
          <Button
            variant="ghost"
            size="icon"
            className="h-10 w-10 shrink-0 -ml-2"
            onClick={closeSubPage}
            aria-label="Back to project"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h2 className="text-lg font-semibold">{meta.label}</h2>
          {subPage === "schedule" && (
            <span className="ml-auto text-xs text-muted-foreground shrink-0">
              {friendlyDate}
            </span>
          )}
        </div>

        {subPage === "schedule" &&
          // The error card only when there is nothing to show. A failed
          // background reload must not replace tasks that are still in memory
          // (and unmount an open task or note sheet with them).
          (error && !tasks.length ? (
            <Card className="p-6 text-center">
              <p className="text-sm font-medium mb-1">
                Couldn't load the schedule
              </p>
              <p className="text-xs text-muted-foreground mb-3">
                Check your connection and try again.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="min-h-[44px]"
                onClick={() => loadTasks()}
              >
                Try again
              </Button>
            </Card>
          ) : isLoading && !tasks.length ? (
            <div className="space-y-2">
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
            </div>
          ) : (
            <FieldScheduleTable
              tasks={tasks}
              projectId={projectId}
              onTaskUpdate={handleTaskUpdate}
            />
          ))}
        {subPage === "media" && <FieldMediaGallery projectId={projectId} />}
        {subPage === "docs" && <FieldDocumentsList projectId={projectId} />}
        {subPage === "materials" && (
          <ProjectMaterialsList projectId={projectId} />
        )}
        {subPage === "notes" && (
          <ProjectNotesTimeline projectId={projectId} inSheet hideComposer />
        )}
      </div>
    );
  }

  // --- Hub ---
  // Layout mirrors the Today home exactly (Rule 35's iPad-first directive):
  // phones stack, iPad portrait (md:) widens, iPad landscape / desktop (lg:)
  // splits into main + rail. Field-only users reach this at EVERY width
  // (ProjectScheduleRoute branches on isMobile || isFieldWorkerOnly), so
  // without this it was a full-bleed phone column stretched across 1024px.
  // Tailwind breakpoints only — never useIsMobile() (it breaks at 768 and
  // buckets iPads as desktop).
  return (
    <div className="mx-auto max-w-2xl md:max-w-3xl lg:max-w-5xl space-y-4">
      {/* Hero — the dispatcher's instruction, carried from Today to the site.
          Rendered only when this worker is actually dispatched here today; an
          admin browsing a project never has an assignment, so an empty state
          would be pure noise. Note treatment matches AssignmentHeroCard and
          AssignmentDetail so the same content wears the same chrome on all
          three screens. */}
      {assignment && (
        <div className="rounded-xl border border-primary/40 bg-card shadow-sm overflow-hidden">
          {/* The WHOLE hero is one nav button to `/my-day/:assignmentId`.
                  Rule 35: everything representing an assignment routes to the
                  canonical detail screen — it's the only place a worker gets
                  the date, Call owner, and the untruncated note for ANY date.
                  Structure mirrors AssignmentHeroCard so the same object
                  behaves identically on Today and on the project. */}
          <button
            type="button"
            onClick={() => navigate(`/my-day/${assignment.id}`)}
            className="w-full text-left p-4 hover:bg-accent/50 active:bg-accent transition-colors min-h-[44px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-primary">
                Today here
              </span>
              {assignmentTime && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2.5 py-1 text-xs font-semibold shrink-0">
                  <Clock className="h-3 w-3" />
                  {assignmentTime}
                </span>
              )}
            </div>

            {/* Never truncate — may carry gate codes. Line breaks preserved. */}
            {assignment.task_note ? (
              <div className="mt-3 flex items-start gap-2">
                <div className="flex-1 min-w-0 rounded-lg border-l-2 border-primary bg-primary/5 px-3 py-2">
                  <p className="text-sm whitespace-pre-wrap break-words">
                    {assignment.task_note}
                  </p>
                </div>
                <ChevronRight className="h-5 w-5 text-muted-foreground shrink-0 mt-2" />
              </div>
            ) : (
              <div className="mt-2 flex items-center gap-2">
                <p className="flex-1 text-sm text-muted-foreground">
                  You're on this site today. No note from the office.
                </p>
                <ChevronRight className="h-5 w-5 text-muted-foreground shrink-0" />
              </div>
            )}
          </button>
        </div>
      )}

      {/* Money pulse — admin/manager only, field-only crews never see cost
          (same discipline as the Materials cost gate, Rule 32; the UI gate is
          UX, RLS stays the security boundary). Folds in what the retired
          mobile Overview showed, with the needs-attention items as tappable
          chips instead of a dead joined string. */}
      {showManage && project && (
        <section aria-label="Job financials">
          <div className="rounded-xl border bg-card shadow-sm p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {moneyLabel}
                </div>
                <div className="text-2xl font-bold tabular-nums leading-tight">
                  {moneyValue}
                </div>
              </div>
              {project.customer_po_number && (
                <div className="text-right shrink-0">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    PO #
                  </div>
                  <div className="text-sm font-medium">
                    {project.customer_po_number}
                  </div>
                </div>
              )}
            </div>

            {(hasContingency || isClosed) && (
              <div className="mt-3 space-y-1.5">
                {hasContingency && (
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">
                      Contingency used
                    </span>
                    <span
                      className={cn(
                        "font-medium tabular-nums",
                        contingencyUsedPct >= 75 && "text-destructive",
                      )}
                    >
                      {money0(contingencyUsed)} ({contingencyUsedPct.toFixed(0)}
                      %)
                    </span>
                  </div>
                )}
                {isClosed && (
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">Final margin</span>
                    <span
                      className={cn(
                        "font-medium tabular-nums",
                        actualMargin >= 0 ? "text-success" : "text-destructive",
                      )}
                    >
                      {(actualMargin >= 0 ? "+" : "-") +
                        "$" +
                        Math.abs(Math.round(actualMargin)).toLocaleString(
                          "en-US",
                        )}
                      {totalInvoiced > 0 &&
                        ` (${((actualMargin / totalInvoiced) * 100).toFixed(1)}%)`}
                    </span>
                  </div>
                )}
              </div>
            )}

            {attention.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {attention.map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    onClick={a.onClick}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full",
                      "bg-destructive/10 text-destructive px-3 py-2 min-h-[44px]",
                      "text-xs font-semibold hover:bg-destructive/15 active:bg-destructive/20 transition-colors",
                    )}
                  >
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    {a.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Contact + source (Rule 45) — admin/manager only, same gate as the
          money pulse above. */}
      {showManage && project && hasProjectPeopleColumns(project) && (
        <section aria-label="Contact and source" className="rounded-xl border bg-card shadow-sm p-4">
          <ProjectPeopleCard project={project} />
        </section>
      )}

      {/* Everything on the job, as peers. Counts are context on the row,
              not a nav badge — and each section gets the full viewport rather
              than being nested inside this scroll container (Gotcha #40's
              nested-scroll class). */}
      <section>
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-2">
          On this job
        </h2>
        <div className="rounded-xl border bg-card overflow-hidden">
          {SUB_PAGES.map((p, i) => (
            <HubRow
              key={p.id}
              icon={p.icon}
              label={p.label}
              blurb={p.blurb}
              count={counts[p.id]}
              withDivider={i > 0}
              onClick={() => openSubPage(p.id)}
            />
          ))}
        </div>
      </section>

      {/* Admin sections as peer rows — replaces the mobile Overview + the
          bottom-sheet section selector as the primary way into Cost analysis,
          Estimates, COs, Expenses, Billing, and the full Documents hub. */}
      {manageRows.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-2">
            Manage
          </h2>
          <div className="rounded-xl border bg-card overflow-hidden">
            {manageRows.map((r, i) => (
              <HubRow
                key={r.key}
                icon={r.icon}
                label={r.label}
                blurb={r.blurb}
                count={r.count}
                withDivider={i > 0}
                onClick={() => navigate(`/projects/${projectId}/${r.to}`)}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
