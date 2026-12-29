import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/sonner";
import { AppUpdatePrompt } from "@/components/AppUpdatePrompt";
import { TooltipProvider } from "@/components/ui/tooltip";
import ErrorBoundary from "@/components/ui/error-boundary";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { BrowserRouter, Routes, Route, Navigate, useParams, useLocation } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { RoleProvider } from "@/contexts/RoleContext";
import AppLayout from "@/components/AppLayout";
import { OfflineIndicator } from "@/components/OfflineIndicator";
import { BrandedLoader } from "@/components/ui/branded-loader";
import IndexGate from "./pages/IndexGate";
import Auth from "./pages/Auth";
import ChangePassword from "./pages/ChangePassword";
import Projects from "./pages/Projects";
import NotFound from "./pages/NotFound";

// Lazy load heavy pages
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const WorkOrders = lazy(() => import("./pages/WorkOrders"));
const TimeTracker = lazy(() => import("./pages/TimeTracker"));
const TimeEntries = lazy(() => import("./pages/TimeEntries"));
const Estimates = lazy(() => import("./pages/Estimates"));
const Quotes = lazy(() => import("./pages/Quotes"));
const Expenses = lazy(() => import("./pages/Expenses"));
const Payees = lazy(() => import("./pages/Payees"));
const KPIGuide = lazy(() => import("./pages/KPIGuide"));
const Clients = lazy(() => import("./pages/Clients"));
const ProfitAnalysis = lazy(() => import("./pages/ProfitAnalysis"));
const Settings = lazy(() => import("./pages/Settings"));
const FeatureFlagsSettings = lazy(() => import("./pages/FeatureFlagsSettings"));
const DispatchBoard = lazy(() => import("./pages/DispatchBoard"));
const TodayHome = lazy(() => import("./pages/TodayHome"));
const AssignmentDetail = lazy(() => import("./pages/AssignmentDetail"));
const FieldReceipts = lazy(() => import("./pages/FieldReceipts"));
const MyProjects = lazy(() => import("./pages/MyProjects"));
const FieldNotes = lazy(() => import("./pages/FieldNotes"));
const ProjectDetail = lazy(() => import("./pages/ProjectDetail"));
const FieldPhotoCapture = lazy(() => import("./pages/FieldPhotoCapture"));
const FieldVideoCapture = lazy(() => import("./pages/FieldVideoCapture"));
const BidPhotoCapture = lazy(() => import("./pages/BidPhotoCapture"));
const BidVideoCapture = lazy(() => import("./pages/BidVideoCapture"));
const RoleManagement = lazy(() => import("./pages/RoleManagement"));
const FieldMedia = lazy(() => import("./pages/FieldMedia"));
const Mentions = lazy(() => import("./pages/Mentions"));
const BranchBids = lazy(() => import("./pages/BranchBids"));
const EstimatesOut = lazy(() => import("./pages/EstimatesOut"));
const Finds = lazy(() => import("./pages/Finds"));
const BranchBidDetail = lazy(() => import("./pages/BranchBidDetail"));
const Reports = lazy(() => import("./pages/Reports"));
const AllExpensesLineItemsReport = lazy(() => import("./pages/AllExpensesLineItemsReport"));
const AllRevenuesLineItemsReport = lazy(() => import("./pages/AllRevenuesLineItemsReport"));
const SMSAdmin = lazy(() => import("./pages/SMSAdmin"));
const Training = lazy(() => import("./pages/Training"));
const TrainingAdmin = lazy(() => import("./pages/TrainingAdmin"));
const TrainingViewer = lazy(() => import("./pages/TrainingViewer"));
const DevMobileCards = lazy(() => import("./pages/DevMobileCards"));
const ProjectNew = lazy(() => import("./pages/ProjectNew"));

/**
 * Redirects legacy `/branch-bids/:id[/suffix]` URLs to `/leads/:id[/suffix]`.
 * Keeps deep-links (emails, bookmarks) working after the Bids → Leads UI rename.
 */
const LegacyBidRedirect = ({ suffix }: { suffix: string }) => {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={`/leads/${id}${suffix}`} replace />;
};

/**
 * Redirects legacy `/field-schedule/:projectId[?tab=...]` URLs to the canonical
 * `/projects/:projectId/schedule[?tab=...]`. The schedule route itself is now
 * device-aware — mobile renders the Tasks/Notes/Media/Docs tab experience, desktop
 * renders the Gantt — so existing deep-links (e.g. mention notifications with
 * `?tab=notes`) survive the URL merge.
 */
const LegacyFieldScheduleRedirect = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const location = useLocation();
  const qs = location.search;
  return <Navigate to={`/projects/${projectId}/schedule${qs}`} replace />;
};

// Project route components
const ProjectOverviewRoute = lazy(() => import("./components/project-routes/ProjectOverviewRoute").then(m => ({ default: m.ProjectOverviewRoute })));
const ProjectEstimatesRoute = lazy(() => import("./components/project-routes/ProjectEstimatesRoute").then(m => ({ default: m.ProjectEstimatesRoute })));
const ProjectExpensesRoute = lazy(() => import("./components/project-routes/ProjectExpensesRoute").then(m => ({ default: m.ProjectExpensesRoute })));
const ProjectControlRoute = lazy(() => import("./components/project-routes/ProjectControlRoute").then(m => ({ default: m.ProjectControlRoute })));
const CostLineDetailRoute = lazy(() => import("./components/project-routes/CostLineDetailRoute").then(m => ({ default: m.CostLineDetailRoute })));
const ProjectChangesRoute = lazy(() => import("./components/project-routes/ProjectChangesRoute").then(m => ({ default: m.ProjectChangesRoute })));
const ProjectDocumentsRoute = lazy(() => import("./components/project-routes/ProjectDocumentsRoute").then(m => ({ default: m.ProjectDocumentsRoute })));
const ProjectScheduleRoute = lazy(() => import("./components/project-routes/ProjectScheduleRoute").then(m => ({ default: m.ProjectScheduleRoute })));
const ProjectBillingRoute = lazy(() => import("./components/project-routes/ProjectBillingRoute").then(m => ({ default: m.ProjectBillingRoute })));
const ProjectEditRoute = lazy(() => import("./components/project-routes/ProjectEditRoute").then(m => ({ default: m.ProjectEditRoute })));
const EstimateEditRoute = lazy(() => import("./components/project-routes/EstimateEditRoute").then(m => ({ default: m.EstimateEditRoute })));
const EstimateNewRoute = lazy(() => import("./components/project-routes/EstimateNewRoute").then(m => ({ default: m.EstimateNewRoute })));
const QuoteViewRoute = lazy(() => import("./components/project-routes/QuoteViewRoute").then(m => ({ default: m.QuoteViewRoute })));
const QuoteEditRoute = lazy(() => import("./components/project-routes/QuoteEditRoute").then(m => ({ default: m.QuoteEditRoute })));
const QuoteNewRoute = lazy(() => import("./components/project-routes/QuoteNewRoute").then(m => ({ default: m.QuoteNewRoute })));
const QuoteComparePeerRoute = lazy(() => import("./components/project-routes/QuoteComparePeerRoute").then(m => ({ default: m.QuoteComparePeerRoute })));
const LazyRoute = ({ component: Component }: { component: React.ComponentType }) => (
  <Suspense fallback={<BrandedLoader message="Loading..." />}>
    <Component />
  </Suspense>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <RoleProvider>
        <TooltipProvider>
        <Toaster />
        <OfflineIndicator />
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <AppUpdatePrompt />
          <ErrorBoundary>
            <div className="min-h-screen bg-background w-full overflow-x-hidden">
              <Routes>
                <Route path="/auth" element={<Auth />} />
                <Route path="/change-password" element={<ChangePassword />} />
                <Route path="/reset-password" element={<LazyRoute component={ResetPassword} />} />
                <Route path="/" element={<AppLayout />}>
                  <Route index element={<IndexGate />} />
                  <Route path="dashboard" element={<Navigate to="/" replace />} />
                  <Route path="work-orders" element={<LazyRoute component={WorkOrders} />} />
                  <Route path="time-tracker" element={<LazyRoute component={TimeTracker} />} />
                  <Route path="receipts" element={<LazyRoute component={FieldReceipts} />} />
                  <Route path="my-projects" element={<LazyRoute component={MyProjects} />} />
                  <Route path="my-day/:assignmentId" element={<LazyRoute component={AssignmentDetail} />} />
                  <Route path="notes" element={<LazyRoute component={FieldNotes} />} />
                  <Route path="time-entries" element={<LazyRoute component={TimeEntries} />} />
                  <Route path="field-schedule/:projectId" element={<LegacyFieldScheduleRedirect />} />
                  <Route path="mentions" element={<LazyRoute component={Mentions} />} />
                  {/* Admin/Manager Project Routes - use :id parameter for consistency with existing routes */}
                  <Route path="projects" element={<Projects />} />
                  <Route path="projects/new" element={<LazyRoute component={ProjectNew} />} />
                  <Route path="projects/:id" element={<LazyRoute component={ProjectDetail} />}>
                    <Route index element={<LazyRoute component={ProjectOverviewRoute} />} />
                    <Route path="estimates" element={<LazyRoute component={ProjectEstimatesRoute} />} />
                    <Route path="estimates/:estimateId/edit" element={<LazyRoute component={EstimateEditRoute} />} />
                    <Route path="estimates/new" element={<LazyRoute component={EstimateNewRoute} />} />
                    <Route path="estimates/quotes/:quoteId" element={<LazyRoute component={QuoteViewRoute} />} />
                    <Route path="estimates/quotes/:quoteId/edit" element={<LazyRoute component={QuoteEditRoute} />} />
                    <Route path="estimates/quotes/:quoteId/compare" element={<LazyRoute component={QuoteComparePeerRoute} />} />
                    <Route path="estimates/quotes/new" element={<LazyRoute component={QuoteNewRoute} />} />
                    <Route path="expenses" element={<LazyRoute component={ProjectExpensesRoute} />} />
                    <Route path="control" element={<LazyRoute component={ProjectControlRoute} />} />
                    <Route path="control/:lineId" element={<LazyRoute component={CostLineDetailRoute} />} />
                    <Route path="changes" element={<LazyRoute component={ProjectChangesRoute} />} />
                    <Route path="documents" element={<LazyRoute component={ProjectDocumentsRoute} />} />
                    <Route path="schedule" element={<LazyRoute component={ProjectScheduleRoute} />} />
                    <Route path="billing" element={<LazyRoute component={ProjectBillingRoute} />} />
                    <Route path="edit" element={<LazyRoute component={ProjectEditRoute} />} />
                  </Route>
                  <Route path="projects/:id/capture" element={<LazyRoute component={FieldPhotoCapture} />} />
                  <Route path="projects/:id/capture-video" element={<LazyRoute component={FieldVideoCapture} />} />
                  
                  {/* Field Worker Media Routes - use :id parameter (same as admin routes for consistency) */}
                  <Route path="field-media" element={<LazyRoute component={FieldMedia} />} />
                  <Route path="field-media/:id" element={<LazyRoute component={FieldMedia} />} />
                  <Route path="field-media/:id/capture" element={<LazyRoute component={FieldPhotoCapture} />} />
                  <Route path="field-media/:id/capture-video" element={<LazyRoute component={FieldVideoCapture} />} />
                  
                  {/* Leads Routes (primary). Legacy /branch-bids/* paths redirect below for back-compat. */}
                  <Route path="leads" element={<LazyRoute component={BranchBids} />} />
                  <Route path="estimates-out" element={<LazyRoute component={EstimatesOut} />} />
                  <Route path="finds" element={<LazyRoute component={Finds} />} />
                  <Route path="leads/:id" element={<LazyRoute component={BranchBidDetail} />} />
                  <Route path="leads/:id/capture" element={<LazyRoute component={BidPhotoCapture} />} />
                  <Route path="leads/:id/capture-video" element={<LazyRoute component={BidVideoCapture} />} />
                  <Route path="branch-bids" element={<Navigate to="/leads" replace />} />
                  <Route path="branch-bids/:id" element={<LegacyBidRedirect suffix="" />} />
                  <Route path="branch-bids/:id/capture" element={<LegacyBidRedirect suffix="/capture" />} />
                  <Route path="branch-bids/:id/capture-video" element={<LegacyBidRedirect suffix="/capture-video" />} />
                  
                  {/* One page on four addresses (same pattern as Quotes below): the
                      view is derived from the address, so opening an estimate is a
                      real page change and Back returns to the list. */}
                  <Route path="estimates" element={<LazyRoute component={Estimates} />} />
                  <Route path="estimates/new" element={<LazyRoute component={Estimates} />} />
                  <Route path="estimates/:estimateId" element={<LazyRoute component={Estimates} />} />
                  <Route path="estimates/:estimateId/edit" element={<LazyRoute component={Estimates} />} />
                  <Route path="quotes" element={<LazyRoute component={Quotes} />} />
                  <Route path="quotes/new" element={<LazyRoute component={Quotes} />} />
                  <Route path="quotes/:id" element={<LazyRoute component={Quotes} />} />
                  <Route path="quotes/:id/edit" element={<LazyRoute component={Quotes} />} />
                  <Route path="quotes/:id/compare" element={<LazyRoute component={Quotes} />} />
                  <Route path="reports" element={<LazyRoute component={Reports} />} />
                  <Route path="reports/all-expenses-line-items" element={<LazyRoute component={AllExpensesLineItemsReport} />} />
                  <Route path="reports/all-revenues-line-items" element={<LazyRoute component={AllRevenuesLineItemsReport} />} />
                  <Route path="expenses" element={<LazyRoute component={Expenses} />} />
                  <Route path="payees" element={<LazyRoute component={Payees} />} />
                  <Route path="clients" element={<LazyRoute component={Clients} />} />
                  <Route path="profit-analysis" element={<LazyRoute component={ProfitAnalysis} />} />
                  <Route path="settings" element={<LazyRoute component={Settings} />} />
                  <Route path="settings/feature-flags" element={<LazyRoute component={FeatureFlagsSettings} />} />
                  <Route path="dispatch" element={<LazyRoute component={DispatchBoard} />} />
                  <Route path="today" element={<LazyRoute component={TodayHome} />} />
                  <Route path="role-management" element={<LazyRoute component={RoleManagement} />} />
                  <Route path="sms" element={<LazyRoute component={SMSAdmin} />} />
                  <Route path="kpi-guide" element={<LazyRoute component={KPIGuide} />} />
                  <Route path="training" element={<LazyRoute component={Training} />} />
                  <Route path="training/admin" element={<LazyRoute component={TrainingAdmin} />} />
                  <Route path="training/:id" element={<LazyRoute component={TrainingViewer} />} />
                  <Route path="dev/mobile-cards" element={<LazyRoute component={DevMobileCards} />} />
                </Route>
                <Route path="*" element={<NotFound />} />
              </Routes>
            </div>
          </ErrorBoundary>
        </BrowserRouter>
      </TooltipProvider>
      </RoleProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
